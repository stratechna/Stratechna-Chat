#!/bin/sh
# Gera os ícones da app do Stratechna Chat (PWA), 27-11-2026. Corre-se no Mac
# (rsvg-convert, python3) e o resultado entra no repositório; a construção da
# imagem só copia os ficheiros.
#
#   ícones: node gerar-icones.mjs (fundo branco, 27-11); o bloco abaixo era o estilo escuro antigo
#                      orbit/public/icons/apps/chat.svg da app orbit)
#   ecrãs de arranque — os mesmos do Orbit Mail (logótipo vertical da Stratechna
#                      sobre #1a2a33), copiados de Stratechna-Mail/marca/app/arranque
set -eu
cd "$(dirname "$0")"
FONTE=fonte/chat.svg
FUNDO='#22303d'
CORPO=$(sed 's/<?xml[^>]*>//' "$FONTE")
cheio() {  # escala, ficheiro svg — quadrado cheio (o sistema arredonda os cantos)
	m=$(python3 -c "print(256-256*$1)")
	printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="%s"/><g transform="translate(%s %s) scale(%s)">%s</g></svg>' \
		"$FUNDO" "$m" "$m" "$1" "$CORPO" > "$2"
}
cp "$FONTE" icone.svg
rsvg-convert -w 192 -h 192 -o icone-192.png "$FONTE"
rsvg-convert -w 512 -h 512 -o icone-512.png "$FONTE"
rsvg-convert -w 96 -h 96 -o icone-96.png "$FONTE"
cheio 1 /tmp/chat-cheio.svg; cheio 0.8 /tmp/chat-mask.svg
rsvg-convert -w 180 -h 180 -o apple-touch-icon.png /tmp/chat-cheio.svg
rsvg-convert -w 512 -h 512 -o icone-maskable-512.png /tmp/chat-mask.svg
echo "ícones gerados"
