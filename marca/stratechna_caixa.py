"""Stratechna Chat (30-11-2026): entrar com a palavra-passe da caixa de correio.

Regra do Vítor (30-11): todas as apps do Orbit herdam as credenciais estabelecidas uma única vez — a da caixa.
As contas do Chat nascem sem palavra-passe (chat-pessoas.sh, R4), por isso quem entrava direito em
chat.<…> não tinha com que entrar. Igual ao Docs (Stratechna-Docs/branding/stratechna_caixa.py):
quando a palavra-passe do Chat não serve, confirma-se no IMAP do BDS (rede privada 10.0.0.4, certificado
StratechnaHostingBDS) ou no fornecedor de fora pelo MX (Zoho, iCloud, Fastmail) e, se a caixa a aceitar,
grava-se no Chat: a partir daí entra-se como sempre, também na app do telemóvel (/api/v1/fetch_api_key usa os
mesmos backends). Se a pessoa mudar a palavra-passe da caixa, a nova volta a passar por aqui e substitui a antiga.

Ligado pelo CUSTOM_AUTHENTICATION_WRAPPER_FUNCTION do Zulip (definições, acrescentado ao
prod_settings_template.py na imagem). Só envolve o EmailAuthBackend, só para contas que JÁ existem e estão
activas na organização (nunca cria contas, nunca robôs). No máximo 5 confirmações no correio por pessoa a cada
10 minutos, além do limite próprio do Zulip. Desliga-se com CHAT_ENTRADA_CAIXA=0.

Nada aqui importa o Django no carregamento: o módulo é importado pelas definições, antes de as apps existirem.
"""
import imaplib
import logging
import os
import socket
import ssl

log = logging.getLogger("zulip.auth.stratechna_caixa")

_IMAP = {"host": os.environ.get("CHAT_ENTRADA_CAIXA_HOST", "10.0.0.4"),
         "porta": int(os.environ.get("CHAT_ENTRADA_CAIXA_PORTA", "993")),
         "nome": "StratechnaHostingBDS"}
_CERT = os.path.join(os.path.dirname(__file__), "bds-mail.crt")
_FORA = ("consumer", "AnonymousUser")


# (sufixos do MX, IMAP do fornecedor) — o mesmo quadro do Orbit (orbit/interface/calendario.py::FORNECEDORES)
_FORNECEDORES = [
    (("zoho.eu",), ("imap.zoho.eu", 993)), (("zoho.com",), ("imap.zoho.com", 993)), (("zoho.in",), ("imap.zoho.in", 993)),
    (("icloud.com", "me.com"), ("imap.mail.me.com", 993)), (("messagingengine.com",), ("imap.fastmail.com", 993)),
]


def _mx(dominio: str) -> list:
    """Servidores MX pelo resolvedor do sistema, sem bibliotecas (a imagem não tem o dnspython)."""
    import random
    import struct
    servidores = []
    try:
        for l in open("/etc/resolv.conf"):
            if l.startswith("nameserver"):
                servidores.append(l.split()[1])
    except OSError:
        pass
    pid = random.randint(0, 0xFFFF)
    q = struct.pack(">HHHHHH", pid, 0x0100, 1, 0, 0, 0) + b"".join(
        bytes([len(p)]) + p.encode() for p in dominio.strip(".").split(".")) + b"\0" + struct.pack(">HH", 15, 1)

    def nome(buf, i):
        partes, saltou, fim = [], False, None
        for _ in range(64):
            n = buf[i]
            if n == 0:
                i += 1
                break
            if n & 0xC0 == 0xC0:
                if not saltou:
                    fim = i + 2
                i, saltou = ((n & 0x3F) << 8) | buf[i + 1], True
                continue
            partes.append(buf[i + 1:i + 1 + n].decode(errors="replace"))
            i += 1 + n
        return ".".join(partes).lower(), (fim if saltou else i)

    for ns in (servidores or ["127.0.0.11"])[:3]:
        try:
            s = socket.socket(socket.AF_INET6 if ":" in ns else socket.AF_INET, socket.SOCK_DGRAM)
            s.settimeout(3)
            s.sendto(q, (ns, 53))
            buf = s.recv(4096)
            s.close()
            if struct.unpack(">H", buf[:2])[0] != pid:
                continue
            qd, an = struct.unpack(">HH", buf[4:8])
            i = 12
            for _ in range(qd):
                _, i = nome(buf, i)
                i += 4
            out = []
            for _ in range(an):
                _, i = nome(buf, i)
                tipo, _c, _t, tam = struct.unpack(">HHIH", buf[i:i + 10])
                i += 10
                if tipo == 15:
                    out.append(nome(buf, i + 2)[0])
                i += tam
            return out
        except Exception:  # noqa: BLE001
            continue
    return []


def _imap_de_fora(endereco: str):
    from django.core.cache import cache

    dominio = endereco.rsplit("@", 1)[-1].lower()
    chave = f"stratechna_caixa:mx:{dominio}"
    mx = cache.get(chave)
    if mx is None:
        mx = _mx(dominio)
        cache.set(chave, mx, 86400 if mx else 600)
    for sufixos, imap in _FORNECEDORES:
        if any(h == s or h.endswith("." + s) for h in mx for s in sufixos):
            return imap
    return None


def fora_aceita(endereco: str, pwd: str) -> bool:
    imap = _imap_de_fora(endereco)
    if not imap:
        return False
    try:
        m = imaplib.IMAP4_SSL(imap[0], imap[1], ssl_context=ssl.create_default_context(), timeout=10)
    except Exception as e:  # noqa: BLE001
        log.warning("caixa de fora: IMAP indisponível (%s)", e.__class__.__name__)
        return False
    try:
        m.login(endereco, pwd)
        return True
    except imaplib.IMAP4.error:
        return False
    finally:
        try:
            m.logout()
        except Exception:  # noqa: BLE001
            pass


def caixa_aceita(endereco: str, pwd: str) -> bool:
    return _caixa_bds(endereco, pwd) or fora_aceita(endereco, pwd)


def _caixa_bds(endereco: str, pwd: str) -> bool:
    ctx = ssl.create_default_context(cafile=_CERT)

    class _Imap(imaplib.IMAP4_SSL):
        # liga ao endereço privado mas verifica o certificado pelo nome do BDS (não há DNS para ele aqui)
        def _create_socket(self, timeout):
            return self.ssl_context.wrap_socket(socket.create_connection((_IMAP["host"], _IMAP["porta"]), timeout),
                                                server_hostname=_IMAP["nome"])

    try:
        m = _Imap(_IMAP["nome"], _IMAP["porta"], ssl_context=ctx, timeout=10)
    except Exception as e:  # noqa: BLE001 — sem correio, a entrada só não usa a caixa
        log.warning("caixa: IMAP indisponível (%s)", e.__class__.__name__)
        return False
    try:
        m.login(endereco, pwd)
        return True
    except imaplib.IMAP4.error:
        return False
    finally:
        try:
            m.logout()
        except Exception:  # noqa: BLE001
            pass


def envolver(auth_func, *args, **kwargs):
    """CUSTOM_AUTHENTICATION_WRAPPER_FUNCTION: corre o backend e, se o EmailAuthBackend recusar, tenta a caixa."""
    u = auth_func(*args, **kwargs)
    if u is not None or os.environ.get("CHAT_ENTRADA_CAIXA", "1") == "0":
        return u
    backend = args[0] if args else None
    if getattr(backend, "name", None) != "email":
        return u
    username = (kwargs.get("username") or "").strip().lower()
    password = kwargs.get("password") or ""
    realm = kwargs.get("realm")
    if realm is None or "@" not in username or not password or len(password) > 128:
        return None
    try:
        from django.core.cache import cache
        from zproject.backends import common_get_active_user, email_auth_enabled, password_auth_enabled

        if not (password_auth_enabled(realm) and email_auth_enabled(realm)):
            return None
        perfil = common_get_active_user(username, realm)
        if perfil is None or perfil.is_bot:
            return None
        chave = f"stratechna_caixa:tentativas:{perfil.id}"
        n = cache.get(chave, 0)
        if n >= 5:
            return None
        cache.set(chave, n + 1, 600)
        if not caixa_aceita((perfil.delivery_email or username).lower(), password):
            return None
        perfil.set_password(password)
        perfil.save(update_fields=["password"])
        cache.delete(chave)
        log.info("caixa: palavra-passe do Chat gravada a partir da caixa (utilizador %s)", perfil.id)
        return perfil
    except Exception as e:  # noqa: BLE001 — a entrada normal nunca pode partir por causa disto
        log.warning("caixa: falhou (%s)", e.__class__.__name__)
        return None
