#!/usr/bin/env python3
"""Recalcula a barra e a tabela de andamento de contexto/ROADMAP.md a partir dos checkboxes.

Uso: python scripts/atualizar-roadmap.py
Conta `- [x]` e `- [ ]` das secoes "## ..." ate a secao "## Backlog" (que nao entra na conta). Cada item pesa o mesmo.
"""
import re
import sys
from pathlib import Path

ARQ = Path(__file__).resolve().parent.parent / "contexto" / "ROADMAP.md"
INI, FIM = "<!-- BARRA:INICIO", "<!-- BARRA:FIM -->"


def barra(pct: float, largura: int = 30) -> str:
    cheios = round(pct / 100 * largura)
    return "█" * cheios + "░" * (largura - cheios)


def main() -> int:
    texto = ARQ.read_text(encoding="utf-8")
    nl = "\r\n" if "\r\n" in texto else "\n"
    linhas = texto.splitlines()
    secoes: list[tuple[str, int, int]] = []
    atual: str | None = None
    feitos = total = 0
    for ln in linhas:
        m = re.match(r"^## (.+)", ln)
        if m:
            atual = m.group(1).strip()
            if atual.startswith("Backlog"):
                atual = None
                continue
            secoes.append((atual, 0, 0))
            continue
        if atual is None:
            continue
        c = re.match(r"^- \[( |x)\] ", ln)
        if c:
            nome, f, t = secoes[-1]
            secoes[-1] = (nome, f + (c.group(1) == "x"), t + 1)
    secoes = [s for s in secoes if s[2] > 0]
    feitos = sum(s[1] for s in secoes)
    total = sum(s[2] for s in secoes)
    if total == 0:
        print("nenhum item encontrado", file=sys.stderr)
        return 1
    pct = feitos / total * 100
    bloco = [
        f"{INI} (gerado por scripts/atualizar-roadmap.py; não edite à mão) -->",
        "",
        f"**Andamento do projeto: {pct:.0f}% feito · {100 - pct:.0f}% falta** ({feitos} de {total} itens)",
        "",
        f"`{barra(pct)}` {pct:.0f}%",
        "",
        "| Etapa | Feito | Andamento |",
        "|---|---|---|",
    ]
    for nome, f, t in secoes:
        p = f / t * 100
        bloco.append(f"| {nome} | {f}/{t} | `{barra(p, 10)}` {p:.0f}% |")
    bloco += ["", FIM]
    novo = []
    dentro = False
    inserido = False
    for ln in linhas:
        if ln.startswith(INI):
            dentro = True
            if not inserido:
                novo += bloco
                inserido = True
            continue
        if dentro:
            if ln.startswith(FIM):
                dentro = False
            continue
        novo.append(ln)
    ARQ.write_text(nl.join(novo) + nl, encoding="utf-8", newline="")
    print(f"{pct:.0f}% ({feitos}/{total})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
