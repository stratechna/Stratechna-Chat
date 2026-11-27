#!/usr/bin/env python3
"""chat-avisos — avisos de mensagem nova do Stratechna Chat na app instalada (PWA).

27-11-2026 · docs/PLANO-CHAT-PWA.md §8 (repositório stratechna-work).

O Zulip não tem Web Push. Mas, quando alguém está fora, entrega a mensagem ao
«bouncer» configurado em ZULIP_SERVICES_URL (até aqui push.zulipchat.com), só
para os dispositivos registados. Este serviço fica nesse lugar:

  * pedidos /api/v1/remotes/* — reencaminhados TAL E QUAL para a Zulip
    (UPSTREAM), excepto o que diz respeito a tokens `wp:…` (os nossos):
      - push/register | push/unregister de um `wp:` → respondidos aqui;
      - push/unregister/all → apaga os nossos e reencaminha;
      - push/notify → os `wp:` vão por Web Push, os outros (app oficial)
        continuam para a Zulip; as duas respostas juntam-se numa só.
  * /orbit-avisos/chave — a chave pública VAPID (a página precisa dela);
  * /orbit-avisos/ligar — a página entrega a subscrição Web Push com o token
    `wp:` que acabou de registar no Zulip. Só fica guardada se o Zulip já
    tiver feito o push/register desse token (o que exige sessão no Chat).

Só o caminho /orbit-avisos/ é público (pelo nginx do chat-app); os /remotes
chegam só pela rede chat-net e exigem as credenciais do servidor Zulip.

Nada de dependências além de `requests` e `pywebpush`; estado em SQLite.
"""

import base64
import hmac
import json
import logging
import os
import sqlite3
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests
from pywebpush import WebPushException, webpush
from py_vapid import Vapid, b64urlencode
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

UPSTREAM = os.environ.get("UPSTREAM", "https://push.zulipchat.com").rstrip("/")
ORG_ID = os.environ.get("ZULIP_ORG_ID", "")
ORG_KEY = os.environ.get("ZULIP_ORG_KEY", "")
DADOS = os.environ.get("DADOS", "/dados")
VAPID_SUB = os.environ.get("VAPID_SUB", "mailto:it@stratechna.pt")
PORTA = int(os.environ.get("PORTA", "8080"))
PREFIXO = "wp:"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("chat-avisos")
_bd_lock = threading.Lock()


# ── Estado ────────────────────────────────────────────────────────────────────

def bd() -> sqlite3.Connection:
    c = sqlite3.connect(os.path.join(DADOS, "avisos.sqlite3"), timeout=10)
    c.execute("""CREATE TABLE IF NOT EXISTS aparelho (
        token TEXT PRIMARY KEY,
        user_uuid TEXT, user_id TEXT, realm_uuid TEXT,
        subscricao TEXT,               -- JSON da PushSubscription (NULL até a página a entregar)
        criado REAL, ligado REAL, ultimo_envio REAL)""")
    return c


def vapid() -> tuple[Vapid, str]:
    """Chaves VAPID próprias do Chat, geradas uma vez e guardadas no volume."""
    caminho = os.path.join(DADOS, "vapid.pem")
    if not os.path.exists(caminho):
        # gera-se com o cryptography directamente: o generate_keys() do py_vapid
        # 1.9 parte com as versões novas do cryptography
        k = ec.generate_private_key(ec.SECP256R1())
        with open(caminho, "wb") as f:
            f.write(k.private_bytes(serialization.Encoding.PEM,
                                    serialization.PrivateFormat.PKCS8,
                                    serialization.NoEncryption()))
        os.chmod(caminho, 0o600)
        log.info("chaves VAPID novas geradas")
    v = Vapid.from_file(caminho)
    publica = v.public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return v, b64urlencode(publica)


VAPID, VAPID_PUBLICA = None, None


# ── Web Push ──────────────────────────────────────────────────────────────────

def _hash(s: str) -> str:
    """Componente de endereço à moda do Zulip (hash_util.encodeHashComponent)."""
    return urllib.parse.quote(s, safe="").replace(".", "%2E").replace("%", ".")


def montar_aviso(p: dict) -> dict | None:
    """Do `gcm_payload` (legado) do Zulip para o que o sw.js mostra."""
    if p.get("event") != "message":
        # «remove» (mensagem lida noutro sítio): o iPhone retira a subscrição a
        # quem manda avisos sem nada para mostrar, por isso não se envia.
        return None
    base = (p.get("realm_url") or p.get("realm_uri") or "").rstrip("/")
    mid = p.get("zulip_message_id")
    nome = p.get("sender_full_name") or ""
    texto = (p.get("content") or "").strip()
    if p.get("recipient_type") in ("stream", "channel"):
        canal = p.get("stream") or p.get("channel_name") or ""
        cid = p.get("stream_id") or p.get("channel_id")
        topico = p.get("topic") or ""
        titulo = f"#{canal} › {topico}" if topico else f"#{canal}"
        corpo = f"{nome}: {texto}" if nome else texto
        narrow = f"channel/{cid}-{_hash(canal)}/topic/{_hash(topico)}/near/{mid}"
    else:
        titulo = nome or "Stratechna Chat"
        corpo = texto
        quem = p.get("pm_users") or str(p.get("sender_id") or "")
        narrow = f"dm/{quem}/near/{mid}"
    return {
        "tipo": "mensagem",
        "titulo": titulo,
        "corpo": corpo[:240],
        "etiqueta": f"zm-{mid}",
        "url": f"{base}/#narrow/{narrow}" if base else "/",
    }


def enviar_web_push(tokens: list[str], payload: dict) -> tuple[int, list[str]]:
    """Envia a cada `wp:` ligado; devolve (enviados, tokens a apagar no Zulip)."""
    aviso = montar_aviso(payload)
    if not tokens:
        return 0, []
    with _bd_lock, bd() as c:
        linhas = c.execute(
            f"SELECT token, subscricao FROM aparelho WHERE token IN ({','.join('?' * len(tokens))})",
            tokens).fetchall()
    conhecidos = {t: s for t, s in linhas}
    apagar = [t for t in tokens if t not in conhecidos]       # o Zulip tem-no, nós não: fora
    enviados = 0
    if aviso is None:
        return 0, apagar
    dados = json.dumps(aviso, ensure_ascii=False)
    for token, sub in conhecidos.items():
        if not sub:
            continue                                          # registado mas a página ainda não entregou a subscrição
        try:
            webpush(subscription_info=json.loads(sub), data=dados,
                    vapid_private_key=VAPID, vapid_claims={"sub": VAPID_SUB},
                    ttl=3600, headers={"Urgency": "high", "Topic": aviso["etiqueta"][:32]},
                    timeout=10)
            enviados += 1
            with _bd_lock, bd() as c:
                c.execute("UPDATE aparelho SET ultimo_envio=? WHERE token=?", (time.time(), token))
        except WebPushException as e:
            estado = e.response.status_code if e.response is not None else None
            if estado in (404, 410):                          # subscrição expirada ou retirada
                log.info("subscrição morta (%s), a apagar %s…", estado, token[:10])
                apagar.append(token)
                with _bd_lock, bd() as c:
                    c.execute("DELETE FROM aparelho WHERE token=?", (token,))
            else:
                log.warning("web push falhou (%s) para %s…", estado, token[:10])
        except Exception as e:  # noqa: BLE001 — um aparelho não trava os outros
            log.warning("web push falhou para %s…: %s", token[:10], e)
    return enviados, apagar


# ── HTTP ──────────────────────────────────────────────────────────────────────

class Pedido(BaseHTTPRequestHandler):
    server_version = "chat-avisos"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # sem corpo nem cabeçalhos nos registos
        log.info("%s %s", self.command, self.path.split("?")[0])

    # respostas
    def _json(self, codigo: int, corpo: dict) -> None:
        b = json.dumps(corpo).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def _corpo(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def _credenciais_ok(self) -> bool:
        a = self.headers.get("Authorization", "")
        if not (a.startswith("Basic ") and ORG_ID and ORG_KEY):
            return False
        try:
            u, _, k = base64.b64decode(a[6:]).decode().partition(":")
        except Exception:  # noqa: BLE001
            return False
        return hmac.compare_digest(u, ORG_ID) and hmac.compare_digest(k, ORG_KEY)

    def _reencaminhar(self, corpo: bytes) -> tuple[int, bytes, str]:
        cab = {k: v for k, v in self.headers.items()
               if k.lower() in ("authorization", "content-type", "user-agent")}
        r = requests.request(self.command, UPSTREAM + self.path, data=corpo or None,
                             headers=cab, timeout=90 if "analytics" in self.path else 30)
        return r.status_code, r.content, r.headers.get("Content-Type", "application/json")

    def _devolver(self, codigo: int, conteudo: bytes, tipo: str) -> None:
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(conteudo)))
        self.end_headers()
        self.wfile.write(conteudo)

    # roteamento
    def do_GET(self):
        caminho = self.path.split("?")[0]
        if caminho == "/orbit-avisos/chave":
            return self._json(200, {"chave": VAPID_PUBLICA})
        if caminho == "/saude":
            return self._json(200, {"ok": True})
        if caminho.startswith("/api/v1/remotes/"):
            return self._devolver(*self._reencaminhar(b""))
        return self._json(404, {"result": "error", "msg": "Não existe"})

    def do_DELETE(self):
        return self._remotes()

    def do_POST(self):
        caminho = self.path.split("?")[0]
        if caminho == "/orbit-avisos/ligar":
            return self._ligar()
        if caminho.startswith("/api/v1/remotes/"):
            return self._remotes()
        return self._json(404, {"result": "error", "msg": "Não existe"})

    def _ligar(self):
        try:
            d = json.loads(self._corpo() or b"{}")
            token, sub = str(d.get("token") or ""), d.get("subscricao") or {}
            assert token.startswith(PREFIXO) and 20 < len(token) < 200
            assert str(sub.get("endpoint", "")).startswith("https://")
            assert sub.get("keys", {}).get("p256dh") and sub["keys"].get("auth")
        except Exception:  # noqa: BLE001
            return self._json(400, {"result": "error", "msg": "Pedido inválido"})
        with _bd_lock, bd() as c:
            n = c.execute("UPDATE aparelho SET subscricao=?, ligado=? WHERE token=?",
                          (json.dumps(sub), time.time(), token)).rowcount
        if not n:
            return self._json(404, {"result": "error", "msg": "Aparelho por registar no Chat"})
        return self._json(200, {"result": "success"})

    def _remotes(self):
        corpo = self._corpo()
        caminho = self.path.split("?")[0][len("/api/v1/remotes/"):]

        if caminho in ("push/register", "push/unregister", "push/unregister/all", "push/notify"):
            if not self._credenciais_ok():
                return self._json(401, {"result": "error", "msg": "Credenciais inválidas",
                                        "code": "INVALID_ZULIP_SERVER"})
            form = {}
            if caminho != "push/notify":
                form = {k: v[0] for k, v in urllib.parse.parse_qs(corpo.decode()).items()}

            if caminho == "push/register" and form.get("token", "").startswith(PREFIXO):
                with _bd_lock, bd() as c:
                    c.execute("""INSERT INTO aparelho(token,user_uuid,user_id,realm_uuid,criado)
                                 VALUES(?,?,?,?,?) ON CONFLICT(token) DO UPDATE SET
                                 user_uuid=excluded.user_uuid, user_id=excluded.user_id,
                                 realm_uuid=excluded.realm_uuid""",
                              (form["token"], form.get("user_uuid"), form.get("user_id"),
                               form.get("realm_uuid"), time.time()))
                log.info("aparelho registado (utilizador %s)", form.get("user_id"))
                return self._json(200, {"result": "success", "msg": ""})

            if caminho == "push/unregister" and form.get("token", "").startswith(PREFIXO):
                with _bd_lock, bd() as c:
                    c.execute("DELETE FROM aparelho WHERE token=?", (form["token"],))
                return self._json(200, {"result": "success", "msg": ""})

            if caminho == "push/unregister/all":
                with _bd_lock, bd() as c:
                    c.execute("DELETE FROM aparelho WHERE user_uuid=? OR user_id=?",
                              (form.get("user_uuid"), str(form.get("user_id"))))
                return self._devolver(*self._reencaminhar(corpo))

            if caminho == "push/notify":
                return self._notificar(corpo)

        # tudo o resto (analytics, billing, e2ee, register da app oficial…): tal e qual
        return self._devolver(*self._reencaminhar(corpo))

    def _notificar(self, corpo: bytes):
        d = json.loads(corpo)
        android = d.get("android_devices") or []
        nossos = [t for t in android if t.startswith(PREFIXO)]
        outros = [t for t in android if not t.startswith(PREFIXO)]
        apple = d.get("apple_devices") or []

        resposta = {"result": "success", "msg": "", "total_android_devices": 0,
                    "total_apple_devices": 0,
                    "deleted_devices": {"android_devices": [], "apple_devices": []}}
        if outros or apple:
            d2 = dict(d, android_devices=outros)
            codigo, conteudo, tipo = self._reencaminhar(json.dumps(d2).encode())
            if codigo != 200:
                # a Zulip recusou/falhou: devolve-se a resposta dela (o Zulip trata o erro),
                # mas os nossos seguem na mesma
                enviar_web_push(nossos, d.get("gcm_payload") or {})
                return self._devolver(codigo, conteudo, tipo)
            resposta = json.loads(conteudo)

        enviados, apagar = enviar_web_push(nossos, d.get("gcm_payload") or {})
        resposta["total_android_devices"] = int(resposta.get("total_android_devices") or 0) + enviados
        resposta.setdefault("deleted_devices", {"android_devices": [], "apple_devices": []})
        resposta["deleted_devices"]["android_devices"] = list(
            resposta["deleted_devices"].get("android_devices") or []) + apagar
        return self._json(200, resposta)


def main():
    global VAPID, VAPID_PUBLICA
    os.makedirs(DADOS, exist_ok=True)
    VAPID, VAPID_PUBLICA = vapid()
    with bd():
        pass
    if not (ORG_ID and ORG_KEY):
        log.warning("sem ZULIP_ORG_ID/ZULIP_ORG_KEY: os /remotes vão ser recusados")
    log.info("chat-avisos à escuta em :%s (upstream %s)", PORTA, UPSTREAM)
    ThreadingHTTPServer(("0.0.0.0", PORTA), Pedido).serve_forever()


if __name__ == "__main__":
    main()
