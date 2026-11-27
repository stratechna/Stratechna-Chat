#!/usr/bin/env python3
"""Completa o português de Portugal do Zulip com as nossas traduções (27-11-2026).

Uso: traducoes_aplicar.py <pasta-locale> <pasta-traducoes>

  * app (translations.json): só PREENCHE as chaves que o Zulip deixou vazias —
    se o upstream vier a traduzir uma frase, fica a dele;
  * servidor (django.po): as nossas entradas ganham às do Zulip
    (`msgcat --use-first`), e retira-se a marca «fuzzy» — o Django ignora as
    entradas fuzzy e mostra inglês. Falha se sobrar alguma fuzzy que não seja
    nossa (seria uma tradução provisória errada a passar a valer).

As traduções foram feitas pela IA e revistas; entram no livro de créditos
(lote traducoes-chat-20261127). Ver docs/PLANO-CHAT-PWA.md.
"""
import json
import pathlib
import subprocess
import sys

locale, trad = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])

# app
alvo = locale / "pt_PT" / "translations.json"
d = json.loads(alvo.read_text(encoding="utf-8"))
nossas = json.loads((trad / "pt_PT-frontend.json").read_text(encoding="utf-8"))
preenchidas = sum(1 for k, v in nossas.items() if k in d and not d[k] and v)
for k, v in nossas.items():
    if k in d and not d[k] and v:
        d[k] = v
alvo.write_text(json.dumps(d, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
vazias = sum(1 for v in d.values() if not v)
print(f"app: {preenchidas} preenchidas, {vazias} ainda vazias, {len(set(nossas) - set(d))} das nossas já não existem")
if preenchidas == 0:
    print("ERRO: nenhuma tradução da app aplicada — a forma do translations.json mudou?")
    sys.exit(1)

# servidor
po = locale / "pt_PT" / "LC_MESSAGES" / "django.po"
tmp = po.with_suffix(".po.novo")
subprocess.run(["msgcat", "--use-first", "-o", str(tmp), str(trad / "pt_PT-django.po"), str(po)], check=True)
fuzzy = subprocess.run(["msgattrib", "--only-fuzzy", "--no-obsolete", str(tmp)],
                       check=True, capture_output=True, text=True).stdout
nossos_ids = subprocess.run(["msgattrib", "--no-obsolete", str(trad / "pt_PT-django.po")],
                            check=True, capture_output=True, text=True).stdout
estranhas = [l for l in fuzzy.splitlines() if l.startswith("msgid ") and l != 'msgid ""' and l not in nossos_ids]
if estranhas:
    print(f"ERRO: {len(estranhas)} entradas fuzzy do Zulip sem tradução nossa, ex.: {estranhas[:3]}")
    sys.exit(1)
subprocess.run(["msgattrib", "--clear-fuzzy", "--clear-previous", "-o", str(po), str(tmp)], check=True)
tmp.unlink()
falta = subprocess.run(["msgattrib", "--untranslated", "--no-obsolete", str(po)],
                       capture_output=True, text=True).stdout.count("\nmsgid ")
print(f"servidor: catálogo completado ({falta} ainda por traduzir)")
