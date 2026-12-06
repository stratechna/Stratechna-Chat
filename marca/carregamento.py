"""Troca o «Z» do Zulip no ecrã de carregamento (#app-loading) pelo símbolo do Chat (06-12-2026)."""
import re
import sys

p = sys.argv[1]
s = open(p, encoding="utf-8").read()
novo = '<img class="app-loading-logo" src="/static/orbit-app/icone.svg?v=3" alt="" style="border-radius:14px" />'
s2, n = re.subn(r'<svg class="app-loading-logo".*?</svg>', novo, s, count=1, flags=re.S)
if n != 1:
    sys.exit("ERRO: o index.html deixou de ter o svg.app-loading-logo")
open(p, "w", encoding="utf-8").write(s2)
print("ecrã de carregamento com o símbolo do Chat")
