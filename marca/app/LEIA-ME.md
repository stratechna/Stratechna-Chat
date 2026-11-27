# Stratechna Chat como app (PWA)

27-11-2026 · `docs/PLANO-CHAT-PWA.md` (repositório stratechna-work).

| Ficheiro | O quê |
|---|---|
| `manifest.json` | «Stratechna Chat», alcance `/`, cores da marca; servido em `/static/orbit-app/` |
| `icone*.png`, `apple-touch-icon.png`, `icone.svg` | ícone do Chat da grelha do Orbit — `gerar.sh` (fonte em `fonte/chat.svg`) |
| `arranque/` | ecrãs de arranque do iPhone, iguais aos do Orbit Mail |
| `sw.js` | service worker: página «sem ligação» e avisos Web Push; servido em `/orbit-sw.js` |
| `orbit-app.js` | regista o service worker, propõe instalar (telemóvel) e ligar os avisos (app instalada) |
| `cabeca.html` | o que o Dockerfile insere no `<head>` do `templates/zerver/base.html` |
| `nginx-orbit-app.conf` | `/orbit-sw.js` e `/orbit-avisos/` → serviço `chat-avisos` |

Trocar um ícone = subir o `?v=` no manifesto e no `cabeca.html` (uma app instalada só troca de ícone quando o endereço muda).
