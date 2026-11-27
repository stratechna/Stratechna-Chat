# Stratechna Chat

Conversas internas do Stratechna Orbit: canais gerais, grupos e mensagens
privadas, com um administrador por organização. É o
[Zulip](https://github.com/zulip/zulip) com a marca Stratechna.

## Porque é que aqui NÃO há imagem com marca

Nos outros produtos (`Stratechna-Social`, `Stratechna-Meet`) a marca entra numa
camada de imagem, porque a superfície é pequena e estável — meia dúzia de
ficheiros de configuração e alguns ficheiros de idioma.

**No Zulip isso seria um erro.** O nome do produto está espalhado por milhares
de referências no frontend, e o que o browser recebe são *bundles* de webpack
com o nome baseado no conteúdo: mudar um texto muda o hash de todos os ficheiros
que o incluem. Uma camada que reescrevesse strings partir-se-ia a cada
actualização, e partir-se-ia **em silêncio** — que é a pior maneira.

O Zulip resolve isto de outra forma, e é a forma suportada: **a marca é por
organização, em runtime.** Nome, ícone, logótipo claro e escuro são definições
do realm, sobrevivem a qualquer actualização, e podem ser diferentes de cliente
para cliente — que é precisamente o que um produto multi-organização precisa.

É isso que o `marca/aplicar.sh` faz.

## Uso

```bash
marca/aplicar.sh <subdominio> <chave-api-do-admin>
```

Por exemplo, `marca/aplicar.sh stratechna zulip_api_key...`. A chave obtém-se em
*Definições pessoais → Conta e privacidade → Chave de API* de uma conta com
perfil de administrador da organização.

O guião usa a **API HTTP documentada** e não os internos do Django, de propósito:
os endpoints `PATCH /api/v1/realm` e `POST /api/v1/realm/icon` são contrato
público e mantêm-se entre versões; `manage.py shell` a mexer em modelos não.

## Ficheiros

| Ficheiro | Papel |
|---|---|
| `marca/aplicar.sh` | aplica nome, ícone e logótipos a uma organização |
| `marca/ficheiros/` | os desenhos (ícone e logótipo claro/escuro) |

## O que fica de fora

A instalação e a configuração de produção vivem no `docker-compose.yml` do Orbit
(`/opt/orbit/compose/chat`). Dois pontos que custaram um arranque falhado cada e
que estão lá documentados: o `LOADBALANCER_IPS` é **obrigatório** atrás do
Traefik (sem ele o Zulip devolve 500 a tudo), e o memcached com SASL exige a base
de utilizadores criada antes do arranque.

## Imagem e construção (16-11-2026)

A camada de marca (ver `Dockerfile`) constrói-se no GitHub Actions
(`.github/workflows/build.yml`) e publica-se em
`ghcr.io/stratechna/stratechna-chat:<versão>` só depois de `marca/verificar.sh`
passar. **Nunca se constrói no StratechnaApps02** — o servidor só faz `docker pull`.
A letra DM Sans (`marca/ficheiros/fontes/`, SIL OFL) e a paleta ardósia
(`marca/orbit.css` + `marca/paleta.py`, que converte as fichas neutras do Zulip
desta versão) seguem `docs/PLANO-ASPECTO-ORBIT-APPS.md` §1 do stratechna-work.

## App instalável (PWA) e avisos — 27-11-2026

- `marca/app/` — manifesto, ícones, ecrãs de arranque, service worker e `orbit-app.js` (passo 10 do Dockerfile); ver `marca/app/LEIA-ME.md`.
- `marca/traducoes/` — o pt-PT que faltava ao Zulip (640 textos da app, 196 do servidor), aplicado no passo 0 por `marca/traducoes_aplicar.py`. `origem/` e `por-traduzir-*` são o estado do Zulip 11.2 de onde se partiu.
- `avisos/` — serviço `chat-avisos` (imagem `ghcr.io/stratechna/stratechna-chat-avisos`): fica em `ZULIP_SERVICES_URL`, envia por Web Push os avisos dos aparelhos `wp:` e reencaminha tudo o resto para `push.zulipchat.com`.
- Plano e decisões: `docs/PLANO-CHAT-PWA.md` no repositório stratechna-work.
