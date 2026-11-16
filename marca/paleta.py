#!/usr/bin/env python3
"""Gera a paleta Stratechna para o Chat a partir das fichas do próprio Zulip.

Uso: paleta.py <pasta-webpack-bundles> <saída.css>

O Zulip pinta tudo com fichas `--color-*` definidas uma vez, em `:root`, como
`light-dark(<claro>, <escuro>)`. A regra da casa (PLANO-ASPECTO-ORBIT-APPS.md
§1) é: os cinzentos NEUTROS passam a cinzentos-ardósia (matiz 235) com a MESMA
luminosidade — o contraste texto/fundo fica igual ao original —, e as cores de
informação (azul, verde, âmbar, vermelho de erro) não se tocam.

Em vez de copiar 600 valores à mão (que envelheciam na actualização seguinte),
lê-se o que o Zulip desta versão define e converte-se só o que é cinzento puro
(saturação 0). Sai uma folha com as mesmas fichas redefinidas em `html:root`,
que ganha ao `:root` do upstream por especificidade — nenhum ficheiro do Zulip
é alterado.

Falha a construção se as fichas deixarem de ter a forma esperada.
"""
import math
import pathlib
import re
import sys

MATIZ = 235
MINIMO = 120  # o Zulip 11.2 tem ~250 fichas neutras; menos é sinal de mudança


def _lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _oklab_l(r: float, g: float, b: float) -> float:
    r, g, b = _lin(r), _lin(g), _lin(b)
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    return 0.2104542553 * l ** (1 / 3) + 0.7936177850 * m ** (1 / 3) - 0.0040720468 * s ** (1 / 3)


def _ardosia(L: float) -> str:
    """Cinzento-ardósia com a luminosidade OKLab L. Croma como no orbit-apps.css:
    ~0,025 nos tons médios, a descer para os extremos (o branco fica branco)."""
    if L >= 0.995:
        return "#ffffff"
    if L <= 0.005:
        L = 0.0
    C = 0.026 if 0.25 <= L <= 0.70 else (
        0.026 - (L - 0.70) * 0.073 if L > 0.70 else 0.010 + L * 0.064)
    C = max(0.004, min(0.026, C))
    a = C * math.cos(math.radians(MATIZ))
    b = C * math.sin(math.radians(MATIZ))
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l, m, s = l_ ** 3, m_ ** 3, s_ ** 3
    rgb = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
           -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
           -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)

    def f(x: float) -> int:
        x = min(1.0, max(0.0, x))
        return round(255 * (12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055))

    return "#%02x%02x%02x" % tuple(f(x) for x in rgb)


def _com_alfa(hexa: str, alfa: str | None) -> str:
    if alfa is None:
        return hexa
    r, g, b = (int(hexa[i:i + 2], 16) for i in (1, 3, 5))
    return f"rgb({r} {g} {b} / {alfa})"


# hsl(<h>deg 0% <L>% [/ <a>])  ·  #rgb / #rrggbb cinzentos  ·  rgba(n, n, n, a) cinzentos
HSL_NEUTRO = re.compile(r"hsl\(\s*-?[\d.]+(?:deg)?\s+0%\s+([\d.]+)%\s*(?:/\s*([\d.]+%?))?\s*\)")
HEX = re.compile(r"#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")
RGB = re.compile(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+%?))?\s*\)")


def converter(valor: str) -> tuple[str, int]:
    n = 0

    def hsl(m: re.Match) -> str:
        nonlocal n
        n += 1
        v = float(m.group(1)) / 100
        return _com_alfa(_ardosia(_oklab_l(v, v, v)), m.group(2))

    def hx(m: re.Match) -> str:
        nonlocal n
        h = m.group(1)
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
        if not (r == g == b):
            return m.group(0)
        n += 1
        return _ardosia(_oklab_l(r / 255, g / 255, b / 255))

    def rgb(m: re.Match) -> str:
        nonlocal n
        r, g, b = (int(m.group(i)) for i in (1, 2, 3))
        if not (r == g == b):
            return m.group(0)
        n += 1
        return _com_alfa(_ardosia(_oklab_l(r / 255, g / 255, b / 255)), m.group(4))

    valor = HSL_NEUTRO.sub(hsl, valor)
    valor = HEX.sub(hx, valor)
    valor = RGB.sub(rgb, valor)
    return valor, n


def fichas(css: str):
    """Pares (nome, valor) de `--color-*:light-dark(...)`, com parênteses
    equilibrados (os valores têm hsl(...) dentro)."""
    i = 0
    marca = re.compile(r"(--color-[a-z0-9-]+):light-dark\(")
    while True:
        m = marca.search(css, i)
        if not m:
            return
        j = m.end()
        nivel = 1
        while nivel and j < len(css):
            nivel += {"(": 1, ")": -1}.get(css[j], 0)
            j += 1
        yield m.group(1), css[m.end() - len("light-dark("):j]
        i = j


def main() -> int:
    pasta, saida = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    vistas: dict[str, str] = {}
    for f in sorted(pasta.glob("*.css")):
        for nome, valor in fichas(f.read_text(encoding="utf-8")):
            vistas.setdefault(nome, valor)
    linhas = []
    for nome, valor in sorted(vistas.items()):
        novo, n = converter(valor)
        if n:
            linhas.append(f"\t{nome}: {novo};")
    print(f"fichas light-dark lidas: {len(vistas)}; neutras convertidas: {len(linhas)}")
    if len(vistas) < 300 or len(linhas) < MINIMO:
        print("ERRO: as fichas do Zulip mudaram de forma — rever o paleta.py")
        return 1
    saida.write_text(
        "/* Gerado na construção por marca/paleta.py a partir das fichas do Zulip:\n"
        "   cinzentos neutros → cinzentos-ardósia (matiz 235), mesma luminosidade. */\n"
        "html:root {\n" + "\n".join(linhas) + "\n}\n",
        encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
