#!/bin/bash
# Verificação depois do build, sem arrancar o Zulip (precisa de PostgreSQL,
# RabbitMQ, memcached e Redis): inspecciona a imagem por dentro e falha se
# alguma peça da marca faltar.
# Uso: marca/verificar.sh <imagem>     (corre no workflow antes de publicar)
set -uo pipefail
IMG=${1:?uso: verificar.sh <imagem>}
docker run --rm --entrypoint bash "$IMG" -c '
F=0; falha() { F=$((F+1)); echo "  FALHA: $1"; }; ok() { echo "  ok: $1"; }
S=/home/zulip/prod-static; D=/home/zulip/deployments/current
C=$S/orbit-marca.css
[ -s "$C" ] && ok "folha da marca" || falha "falta $C"
grep -q "#b20009" "$C" && ok "vermelho de acção" || falha "folha sem #b20009"
n=$(grep -c "^\s*--color-.*light-dark(" "$C"); [ "$n" -ge 120 ] && ok "paleta ardósia: $n fichas" || falha "paleta com só $n fichas"
grep -q "font-family: \"DM Sans\"" "$C" && ok "DM Sans na folha" || falha "folha sem DM Sans"
grep -qi "googleapis\|gstatic" "$C" && falha "pedido ao Google Fonts" || ok "nada vai ao Google Fonts"
for f in dm-sans-latin-wght-normal.woff2 dm-sans-latin-ext-wght-normal.woff2 dm-sans-latin-wght-italic.woff2 LICENSE-DM-Sans.txt; do
  [ -s "$S/orbit-fontes/$f" ] && ok "orbit-fontes/$f" || falha "falta orbit-fontes/$f"
done
grep -q "orbit-marca.css?v=6" $D/templates/zerver/base.html && ok "base.html na versão 6" || falha "base.html sem a folha v6"
grep -q "orbit-app/manifest.json" $D/templates/zerver/base.html && ok "app (PWA) no base.html" || falha "base.html sem o manifesto"
for f in manifest.json sw.js orbit-app.js sem-ligacao.html icone-192.png icone-512.png icone-maskable-512.png apple-touch-icon.png logotipo.png; do [ -s "$S/orbit-app/$f" ] && ok "orbit-app/$f" || falha "falta orbit-app/$f"; done
cmp -s "$S/images/logo/apple-touch-icon-precomposed.png" "$S/orbit-app/apple-touch-icon.png" && ok "ícone do iPhone na página da app é o do Chat" || falha "apple-touch-icon-precomposed ainda é o do Zulip"
grep -q "M688.52" $S/webpack-bundles/files/favicon.*.svg && falha "favicon da app ainda é o do Zulip" || ok "favicon da app (sem número) é o do Chat"
grep -lq "M688.52" $S/webpack-bundles/app.*.js && falha "favicon com número ainda é o do Zulip" || ok "favicon com número é o do Chat"
grep -q "apple-touch-icon-precomposed" $D/templates/zerver/app/index.html && falha "a app ainda tem o precomposed do Zulip" || ok "app sem o precomposed do Zulip"
grep -q "location = /orbit-sw.js" /etc/nginx/zulip-include/app.d/orbit-app.conf && ok "nginx: service worker" || falha "nginx sem /orbit-sw.js"
grep -q "signup-link-wrapper" "$C" && ok "registo escondido (só convites)" || falha "folha sem o registo escondido"
n=$(grep -rl "Zulip</title>" $D/templates | wc -l); [ "$n" = 0 ] && ok "títulos sem o nome do fabricante" || falha "$n títulos com «Zulip»"
grep -q "from_name = settings.INSTALLATION_NAME" $D/zerver/lib/send_email.py && ok "remetente do correio" || falha "remetente do correio"
grep -q "Powered by <a href=\"https://stratechna.com/orbit/\">" $D/templates/zerver/footer.html && ok "rodapé" || falha "rodapé"
grep -q "app-loading-logo\" xmlns" $D/templates/zerver/app/index.html && falha "ecrã de carregamento ainda com o logótipo do Zulip" || ok "ecrã de carregamento com o símbolo do Chat"
for f in index.html app.js app.css; do [ -s "$S/orbit-conversas/$f" ] && ok "orbit-conversas/$f" || falha "falta orbit-conversas/$f"; done
grep -q "location = /c/" /etc/nginx/zulip-include/app.d/orbit-app.conf && ok "nginx: Conversas em /c/" || falha "nginx sem /c/"
grep -q "\"start_url\": \"/c/\"" $S/orbit-app/manifest.json && ok "app instalada abre nas Conversas" || falha "manifesto sem /c/"
echo; [ $F = 0 ] && echo "VERIFICAÇÃO OK" || { echo "VERIFICAÇÃO FALHOU ($F)"; exit 1; }
'
