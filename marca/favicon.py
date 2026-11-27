#!/usr/bin/env python3
"""O ícone do separador depois de entrar (27-11-2026).

A app do Zulip troca o `#favicon` por um desenho seu: com 0 por ler, o ficheiro `files/favicon.<hash>.svg`; com
mensagens por ler, um SVG montado de um modelo (no pacote `app.*.js`) com o logótipo do fabricante e o número por
cima. O iPhone e o Android usavam-no ao instalar o Chat. Trocam-se os dois pelo ícone do Chat — o número fica.

Uso: favicon.py <pasta-webpack-bundles> <icone.svg>
Falha se o desenho do fabricante não for encontrado (a forma mudou numa actualização).
"""
import gzip
import pathlib
import re
import sys

pasta, icone = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
svg = re.sub(r"<\?xml[^>]*>", "", icone.read_text(encoding="utf-8")).strip()
m = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S)
interior = re.sub(r"\s+", " ", m.group(1)).strip()
assert "'" not in interior, "o ícone tem plicas — partia a string do pacote"


def gravar(f: pathlib.Path, texto: str):
    f.write_text(texto, encoding="utf-8")
    gz = f.with_name(f.name + ".gz")
    if gz.exists():                       # o nginx serve o .gz (gzip_static): tem de acompanhar
        gz.write_bytes(gzip.compress(texto.encode("utf-8"), 9))


# 1. o ficheiro do «0 por ler»
fs = list((pasta / "files").glob("favicon.*.svg"))
assert fs, "ERRO: files/favicon.*.svg não existe"
for f in fs:
    gravar(f, svg)
print(f"favicon sem número: {len(fs)} ficheiro(s)")

# 2. o modelo com o número: o gradiente e o caminho do logótipo dão lugar ao ícone (16x16, viewBox 512 → 0.03125)
padrao = re.compile(r'<linearGradient id="a".*?</linearGradient>\\n\s*<path d="M688\.52[^"]*" fill="url\(#a\)"[^/]*/>', re.S)
n = 0
for js in pasta.glob("app.*.js"):
    t = js.read_text(encoding="utf-8")
    t2, k = padrao.subn('<g transform="scale(0.03125)">' + interior + '</g>', t)
    if k:
        gravar(js, t2)
        n += k
assert n >= 1, "ERRO: o modelo do favicon com o número mudou de forma"
print(f"favicon com o número: {n} modelo(s)")
