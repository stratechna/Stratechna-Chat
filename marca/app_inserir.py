#!/usr/bin/env python3
"""Insere o <head> da app (PWA) no base.html do Zulip, antes da folha da marca.

Uso: app_inserir.py <cabeca.html> <base.html>
Falha se a folha da marca não estiver lá uma e uma só vez (regra do repo: o
padrão verifica-se antes, e a construção fica vermelha se ele desaparecer).
"""
import sys

cab, base = sys.argv[1], sys.argv[2]
s = open(base, encoding="utf-8").read()
if "orbit-app/manifest.json" in s:
    print("base.html ja tem a app")
    sys.exit(0)
alvo = '<link rel="stylesheet" href="/static/orbit-marca.css'
if s.count(alvo) != 1:
    print("ERRO: o base.html mudou de forma (folha da marca)")
    sys.exit(1)
s = s.replace(alvo, open(cab, encoding="utf-8").read().strip() + "\n        " + alvo, 1)
open(base, "w", encoding="utf-8").write(s)
print("app (PWA) inserida no base.html")
