# -*- coding: utf-8 -*-
"""
Conferência: o LOP vai ler este arquivo do jeito certo?

Este programa é uma cópia fiel, em Python, do leitor do app
(manutencoes/js/horimetro.js): mesma detecção de separador, mesmo
achatamento do relatório da Realtec, mesmo palpite de colunas, mesma
regra de casar o código do bem e mesma regra de leitura.

Serve para provar, antes de clicar em importar, que o arquivo gerado
é entendido corretamente — e para mostrar o que entraria e o que não.

Não escreve nada em lugar nenhum.

Uso:  python conferir.py "saida\\horimetros 2026-12-09.csv"
"""

import csv
import re
import sys
import unicodedata

for _f in (sys.stdout, sys.stderr):
    try:
        _f.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


# ---------------------------------------------------------- cópias do horimetro.js

def chave(t):
    """Igual ao chave() do app: sem acento, caixa alta, espaços normalizados."""
    s = unicodedata.normalize("NFD", str(t or ""))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s.upper()).strip()


def numero_br(v):
    if v is None:
        return None
    s = str(v).strip()
    if not s:
        return None
    s = re.sub(r"\s", "", s)
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def data_iso(v):
    if not v:
        return None
    s = str(v).strip()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    m = re.match(r"^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})", s)
    if m:
        a = m.group(3)
        if len(a) == 2:
            a = "20" + a
        return f"{a}-{m.group(2).zfill(2)}-{m.group(1).zfill(2)}"
    return None


def ler_csv(texto):
    """Separador detectado sozinho, como no app."""
    texto = texto.lstrip("﻿").replace("\r\n", "\n").replace("\r", "\n")
    primeira = texto.split("\n", 1)[0]
    sep = max((";", "\t", ","), key=lambda s: len(primeira.split(s)))
    return [l for l in csv.reader(texto.split("\n"), delimiter=sep)]


def achatar(linhas):
    """Cópia do achatarRelatorioRealtec()."""
    def txt(c):
        return str(c if c is not None else "").strip()

    eh_relatorio = any(re.match(r"^Bem:\s*", txt(l[0])) for l in linhas if l)
    if not eh_relatorio:
        return linhas, False

    def eh_data(v):
        return bool(re.match(r"^\d{2}/\d{2}/\d{4}$", txt(v)))

    saida = [["Bem", "Data", "Documento", "Início", "Fim", "Quantidade",
              "Implemento 1", "Implemento 2", "Implemento 3"]]
    bem, atual = "", None

    def fecha():
        nonlocal atual
        if atual:
            imps = atual["imps"][:3]
            saida.append(atual["linha"] + imps + [""] * (3 - len(imps)))
            atual = None

    for l in linhas:
        if not l:
            continue
        c0 = txt(l[0])
        mb = re.match(r"^Bem:\s*(.+)$", c0)
        if mb:
            fecha()
            bem = re.split(r"\s+-\s+", mb.group(1))[0].strip()
            continue
        if not bem:
            continue
        if not c0 and (eh_data(l[4] if len(l) > 4 else "") or eh_data(l[7] if len(l) > 7 else "")):
            fecha()
            qtd = ""
            for j in range(19, len(l)):
                if txt(l[j]):
                    qtd = txt(l[j])
                    break
            atual = {"linha": [bem,
                               txt(l[4]) or txt(l[7]),
                               txt(l[9]) if len(l) > 9 else "",
                               txt(l[14]) if len(l) > 14 else "",
                               txt(l[18]) if len(l) > 18 else "",
                               qtd],
                     "imps": []}
            continue
        if atual and c0 and re.match(r"^[A-Z]{1,4}\.?\s*\d+", c0, re.I) \
                and not re.match(r"^(total|\*?m[eé]dia)", c0, re.I):
            atual["imps"].append(re.split(r"\s+-\s+", c0)[0].strip())
            continue
        if re.match(r"^(total geral|\*?m[eé]dia)", c0, re.I):
            fecha()
            bem = ""
    fecha()
    return saida, True


CAMPOS = [
    ("bem", ["BEM", "CODIGO DO BEM", "CODIGO", "MAQUINA", "EQUIPAMENTO", "PATRIMONIO"], True),
    ("data", ["DATA", "LANCAMENTO", "DATA LANCAMENTO", "EFETIVACAO", "DATA EFETIVACAO"], True),
    ("documento", ["DOCUMENTO", "DOC", "NUMERO DOCUMENTO", "N DOCUMENTO"], True),
    ("inicio", ["INICIO", "HORIMETRO INICIAL", "INICIAL"], False),
    ("fim", ["FIM", "HORIMETRO FINAL", "FINAL"], True),
    ("quantidade", ["QUANTIDADE", "QTDE", "QTD", "HORAS", "TOTAL"], True),
    ("implemento1", ["IMPLEMENTO", "IMPLEMENTO 1", "IMPLEMENTO1"], False),
    ("implemento2", ["IMPLEMENTO 2", "IMPLEMENTO2"], False),
    ("implemento3", ["IMPLEMENTO 3", "IMPLEMENTO3"], False),
]


def mapear(cabecalho):
    norm = [chave(c) for c in cabecalho]
    mapa = {}
    for ident, apelidos, _ in CAMPOS:
        i = next((k for k, h in enumerate(norm) if h in apelidos), -1)
        if i < 0:
            i = next((k for k, h in enumerate(norm) if any(a in h for a in apelidos)), -1)
        if i >= 0:
            mapa[ident] = i
    return mapa


def carregar_bens(caminho="bens.txt"):
    bens = {}
    with open(caminho, encoding="utf-8") as f:
        for item in f.read().strip().split(";"):
            if not item.strip():
                continue
            p = (item.split("|") + ["", "", ""])[:4]
            bens[chave(p[0])] = {
                "codigo": p[0],
                "unidade": p[1],
                "leitura_atual": float(p[2]) if p[2] else None,
                "por_importacao": p[3] != "N",
            }
    return bens


def achar(bens, txt):
    k = chave(txt)
    if not k:
        return None
    if k in bens:
        return bens[k]
    primeiro = re.split(r"[\s\-–—]", k)[0]
    return bens.get(primeiro)


# ---------------------------------------------------------- conferência

def main(caminho):
    with open(caminho, "rb") as f:
        bruto = f.read()
    try:
        texto = bruto.decode("utf-8")
    except UnicodeDecodeError:
        texto = bruto.decode("cp1252")

    linhas, formato_realtec = achatar(ler_csv(texto))
    if len(linhas) < 2:
        print("O arquivo não tem linhas de dados.")
        return 1

    cab = [str(c or "").strip() for c in linhas[0]]
    dados = [l for l in linhas[1:] if any(str(c or "").strip() for c in l)]
    mapa = mapear(cab)

    print(f"Arquivo: {caminho}")
    print(f"Formato do relatório Realtec reconhecido: {'SIM' if formato_realtec else 'NÃO'}")
    if not formato_realtec:
        print("  ATENÇÃO: sem isso o app usaria o mapa de colunas antigo e leria errado.")
    faltando = [i for i, _, obrig in CAMPOS if obrig and i not in mapa]
    print(f"Colunas obrigatórias reconhecidas sozinhas: {'SIM' if not faltando else 'NÃO — falta ' + ', '.join(faltando)}")
    print(f"Linhas de lançamento: {len(dados)}")
    print()

    bens = carregar_bens()
    lanc, nao_achados, sem_data = [], {}, 0

    for l in dados:
        def col(nome):
            i = mapa.get(nome)
            return l[i] if i is not None and i < len(l) else ""

        bem = achar(bens, col("bem"))
        data = data_iso(col("data"))
        if not bem:
            k = chave(col("bem"))
            if k:
                nao_achados[k] = nao_achados.get(k, 0) + 1
            continue
        if not data:
            sem_data += 1
            continue
        imps = []
        for c in ("implemento1", "implemento2", "implemento3"):
            t = col(c)
            if not chave(t):
                continue
            b = achar(bens, t)
            if b:
                imps.append(b)
            else:
                nao_achados[chave(t)] = nao_achados.get(chave(t), 0) + 1
        lanc.append({"bem": bem, "data": data, "documento": col("documento"),
                     "inicio": numero_br(col("inicio")), "fim": numero_br(col("fim")),
                     "quantidade": numero_br(col("quantidade")), "imps": imps})

    # Leitura da máquina: o FIM do lançamento mais recente (regra 1).
    leitura = {}
    for x in lanc:
        if x["fim"] is None:
            continue
        if not x["bem"]["por_importacao"]:
            continue
        if x["bem"]["unidade"] in ("ACUMULADO", "CALENDARIO"):
            continue
        a = leitura.get(x["bem"]["codigo"])
        if not a or x["data"] > a["data"] or (x["data"] == a["data"] and x["fim"] > a["valor"]):
            leitura[x["bem"]["codigo"]] = {"bem": x["bem"], "data": x["data"], "valor": x["fim"]}

    recuos = [v for v in leitura.values()
              if v["bem"]["leitura_atual"] is not None and v["valor"] < v["bem"]["leitura_atual"]]
    sobem = [v for v in leitura.values() if v not in recuos]
    usos = sum(1 for x in lanc for _ in x["imps"] if x["quantidade"] is not None)

    print(f"  lançamentos aproveitados ....... {len(lanc)}")
    print(f"  máquinas com leitura nova ...... {len(leitura)}")
    print(f"     sobem (entram) .............. {len(sobem)}")
    print(f"     andaram para trás (barradas)  {len(recuos)}")
    print(f"  usos de implemento ............. {usos}")
    print(f"  linhas sem data ................ {sem_data}")
    print(f"  códigos fora do cadastro ....... {len(nao_achados)}")
    print()

    if sobem:
        print("Horímetros que vão subir:")
        for v in sorted(sobem, key=lambda x: x["bem"]["codigo"])[:15]:
            de = v["bem"]["leitura_atual"]
            print(f"   {v['bem']['codigo']:<7} {('—' if de is None else f'{de:,.2f}'):>12} -> {v['valor']:>12,.2f}   {v['data']}")
        if len(sobem) > 15:
            print(f"   ... e mais {len(sobem) - 15}")
        print()

    if recuos:
        print("Leituras do Agro MENORES que as já gravadas no LOP (não entram):")
        for v in sorted(recuos, key=lambda x: x["bem"]["codigo"]):
            print(f"   {v['bem']['codigo']:<7} LOP {v['bem']['leitura_atual']:>12,.2f}   Agro {v['valor']:>12,.2f}")
        print()

    if nao_achados:
        print("Códigos que o cadastro do LOP não conhece:")
        for k, n in sorted(nao_achados.items(), key=lambda x: -x[1])[:20]:
            print(f"   {k:<22} {n} linha(s)")
        print()

    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    sys.exit(main(sys.argv[1]))
