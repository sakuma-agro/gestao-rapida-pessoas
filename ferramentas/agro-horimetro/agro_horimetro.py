# -*- coding: utf-8 -*-
"""
Horímetro: Agro -> LOP Gestão Rápida
====================================

Lê os lançamentos de operação mecanizada direto do banco do Sistema Agro
(Firebird) e grava um arquivo no MESMO formato do relatório "Operações
Mecanizadas Analítico" que a Realtec exporta — aquele que a tela
Horímetros > Matriz do LOP já sabe ler desde 28/10/2026.

Por que no formato do relatório, e não numa tabela simples:
o app guarda um mapa de colunas de importações antigas
(parametros.mapa_realtec). Num arquivo de tabela simples esse mapa antigo
seria usado e apontaria para as colunas erradas, sem avisar. No formato do
relatório o app ignora o mapa salvo e monta as colunas sozinho. É o mesmo
caminho de código que já foi testado com o arquivo de outubro.

O que este programa NÃO faz, de propósito: ele não grava no Supabase.
A conferência antes de gravar (leitura que andou para trás, código que o
cadastro não conhece) é a proteção do contador acumulado — e a regra 6 do
importador diz que, em contador acumulado, erro não se corrige sozinho.
Então o arquivo sai pronto e a gravação continua sendo um clique com os
olhos de alguém em cima.

Leitura apenas. Nada é escrito no banco do Agro.
"""

import csv
import datetime as dt
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

# O Agendador de Tarefas e o console do Windows nem sempre falam UTF-8.
# Sem isto, "lançamento" sai quebrado no log.
for _fluxo in (sys.stdout, sys.stderr):
    try:
        _fluxo.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# --------------------------------------------------------------- configuração

ISQL = r"C:\Program Files\Firebird\Firebird_4_0\isql.exe"
BANCO = r"C:\Realtec\Agro\Dados\AGRO.FDB"

# A pasta de saída fica sempre ao lado deste arquivo, onde quer que ele esteja.
SAIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "saida")

# Quantos dias para trás buscar quando ninguém disser o período.
# 45 dias cobre lançamento atrasado sem deixar o arquivo gigante.
DIAS_PADRAO = 45

# Com quantos dias sem lançamento no Agro o programa passa a avisar.
# O arquivo só pode trazer o que foi lançado: se o Agro está parado, a
# rotina rodar bonitinho não significa que o horímetro está em dia.
DIAS_AVISO_ATRASO = 3

# Depois de gerar, manda o arquivo para o LOP. É isso que faz aparecer o
# botão "Buscar do Agro" na tela Horímetros > Matriz, de qualquer aparelho.
# O token fica no token.txt, ao lado deste arquivo, e NÃO vai para o git.
# Sem token, ou sem internet, o arquivo é gerado do mesmo jeito.
# A Conferência de horímetros (Custo Base) precisa do mesmo alcance do PDF
# que se usava à mão — o de novembro tinha 5.122 linhas e 54 máquinas. Por
# isso, além do arquivo do dia, sobe um segundo, largo, só para ela.
DIAS_CONFERENCIA = 400

FUNCAO = "https://ysvmfmnwbcxgsrjewwsy.supabase.co/functions/v1/agro-horimetro"
TOKEN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "token.txt")

SEP = "~|~"          # separador interno, não aparece no arquivo final
COLUNAS = 20         # o relatório da Realtec é largo; o app lê as colunas 0,4,9,14,18,19


# --------------------------------------------------------------- banco

def consultar(sql: str) -> list[list[str]]:
    """Roda uma consulta no Agro e devolve as linhas já separadas.

    Usa o isql em modo local (embedded). O servidor do Agro está em
    SuperClassic, então ler assim não atrapalha quem está usando o sistema.
    """
    with tempfile.TemporaryDirectory() as tmp:
        arq_sql = os.path.join(tmp, "consulta.sql")
        arq_out = os.path.join(tmp, "saida.txt")
        with open(arq_sql, "w", encoding="cp1252") as f:
            f.write("SET HEADING OFF;\n")
            f.write("SET BLOBDISPLAY OFF;\n")
            f.write(f"OUTPUT '{arq_out}';\n")
            f.write(sql.strip().rstrip(";") + ";\n")
            f.write("OUTPUT;\n")

        r = subprocess.run(
            [ISQL, "-u", "SYSDBA", "-ch", "WIN1252", "-i", arq_sql, BANCO],
            capture_output=True, text=True, encoding="cp1252", errors="replace",
        )
        erro = (r.stdout or "") + (r.stderr or "")
        if "Statement failed" in erro or "SQLSTATE" in erro:
            raise RuntimeError("o Agro recusou a consulta:\n" + erro.strip())

        if not os.path.exists(arq_out):
            return []
        with open(arq_out, "r", encoding="cp1252", errors="replace") as f:
            bruto = f.read()

    linhas = []
    for linha in bruto.splitlines():
        linha = linha.rstrip()
        if not linha.strip():
            continue
        linhas.append([c.strip() for c in linha.split(SEP)])
    return linhas


def sql_lancamentos(ini: str, fim: str) -> str:
    """Um registro por uso de máquina: bem, data, documento, início, fim, quantidade."""
    return f"""
SELECT
  CAST(ci.CUSTOIMCONTROLE AS VARCHAR(12)) || '{SEP}' ||
  CAST(COALESCE(bm.BEMIDENTIFICACAO, '') AS VARCHAR(20)) || '{SEP}' ||
  CAST(COALESCE(bm.BEMDESCRICAO, '') AS VARCHAR(200)) || '{SEP}' ||
  LPAD(EXTRACT(DAY   FROM g.CUSTOGDATA), 2, '0') || '/' ||
  LPAD(EXTRACT(MONTH FROM g.CUSTOGDATA), 2, '0') || '/' ||
  CAST(EXTRACT(YEAR  FROM g.CUSTOGDATA) AS VARCHAR(4)) || '{SEP}' ||
  CAST(COALESCE(g.CUSTOGDOCUMENTO, '') AS VARCHAR(50)) || '{SEP}' ||
  COALESCE(CAST(ii.CUSTOIIINICIO AS VARCHAR(30)), '') || '{SEP}' ||
  COALESCE(CAST(ii.CUSTOIIFIM    AS VARCHAR(30)), '') || '{SEP}' ||
  COALESCE(CAST(ci.CUSTOIMQTDE   AS VARCHAR(30)), '') || '{SEP}' ||
  COALESCE(CAST(ii.MANUTINDCODIGO AS VARCHAR(4)), '')
FROM CUSTOIMOBILIZADO ci
JOIN CUSTOGRUPO g
  ON g.CUSTOGCODIGO = ci.CUSTOGCODIGO AND g.EMPCODIGO = ci.EMPCODIGO
JOIN BEM bm
  ON bm.BEMCODIGO = ci.BEMCODIGO AND bm.EMPCODIGO = ci.EMPCODIGO
LEFT JOIN CUSTOIMOBILIZADOINDICADOR ii
  ON ii.CUSTOIMCONTROLE = ci.CUSTOIMCONTROLE AND ii.EMPCODIGO = ci.EMPCODIGO
WHERE g.CUSTOGDATA BETWEEN '{ini}' AND '{fim}'
ORDER BY bm.BEMIDENTIFICACAO, g.CUSTOGDATA, ci.CUSTOIMCONTROLE
"""


def sql_implementos(ini: str, fim: str) -> str:
    """Os implementos puxados em cada uso. Um lançamento pode ter mais de um."""
    return f"""
SELECT
  CAST(m.CUSTOIMCONTROLE AS VARCHAR(12)) || '{SEP}' ||
  CAST(COALESCE(bi.BEMIDENTIFICACAO, '') AS VARCHAR(20)) || '{SEP}' ||
  CAST(COALESCE(bi.BEMDESCRICAO, '') AS VARCHAR(200))
FROM CUSTOIMOBILIZADOMAQUINA m
JOIN CUSTOIMOBILIZADO ci
  ON ci.CUSTOIMCONTROLE = m.CUSTOIMCONTROLE AND ci.EMPCODIGO = m.EMPCODIGO
JOIN CUSTOGRUPO g
  ON g.CUSTOGCODIGO = ci.CUSTOGCODIGO AND g.EMPCODIGO = ci.EMPCODIGO
JOIN BEM bi
  ON bi.BEMCODIGO = m.BEMCODIGOIMPLEMENTO AND bi.EMPCODIGO = m.EMPCODIGO
WHERE g.CUSTOGDATA BETWEEN '{ini}' AND '{fim}'
ORDER BY m.CUSTOIMCONTROLE, m.CUSTOIMMCONTADOR
"""


# --------------------------------------------------------------- montagem do arquivo

def linha_vazia() -> list[str]:
    return [""] * COLUNAS


def montar(lancamentos, implementos) -> tuple[list[list[str]], dict]:
    """Monta as linhas no formato do relatório da Realtec.

    Layout que a tela de importação do LOP espera encontrar:
      coluna 0  = "Bem: T.01 - Trator ..." abre o bloco da máquina
      coluna 0  vazia + coluna 4 com a data  = linha do lançamento
        coluna 4  data (dd/mm/aaaa)
        coluna 9  documento
        coluna 14 início
        coluna 18 fim
        coluna 19 quantidade
      coluna 0  = "S.26 - Bico/Riscador"  = implemento daquele lançamento
      coluna 0  = "Total geral"  fecha o bloco
    """
    por_controle = {}
    for c, ident, desc in implementos:
        por_controle.setdefault(c, []).append((ident, desc))

    linhas = []
    resumo = {
        "lancamentos": 0, "maquinas": set(), "implementos": 0,
        "sem_identificacao": set(), "implementos_descartados": 0,
        "lanc_com_4_ou_mais": 0, "datas": [],
    }

    bem_atual = None
    for reg in lancamentos:
        controle, ident, desc, data, documento, inicio, fim, qtde, _ind = reg

        if not ident:
            # Bem sem o código "T.01" preenchido no Agro: o LOP não tem
            # como casar, então fica de fora e entra no aviso do final.
            resumo["sem_identificacao"].add(desc or ("bem " + controle))
            continue

        if ident != bem_atual:
            if bem_atual is not None:
                l = linha_vazia(); l[0] = "Total geral"; linhas.append(l)
            l = linha_vazia()
            l[0] = f"Bem: {desc or ident}"
            linhas.append(l)
            bem_atual = ident

        l = linha_vazia()
        l[4] = data
        l[9] = documento
        l[14] = inicio
        l[18] = fim
        l[19] = qtde
        linhas.append(l)

        resumo["lancamentos"] += 1
        resumo["maquinas"].add(ident)
        if data:
            resumo["datas"].append(data)

        imps = por_controle.get(controle, [])
        if len(imps) > 3:
            # O importador do LOP guarda no máximo 3 implementos por
            # lançamento. Os demais são contados aqui para aparecer no aviso.
            resumo["lanc_com_4_ou_mais"] += 1
            resumo["implementos_descartados"] += len(imps) - 3
        for i_ident, i_desc in imps[:3]:
            if not i_ident:
                continue
            l = linha_vazia()
            l[0] = i_desc or i_ident
            linhas.append(l)
            resumo["implementos"] += 1

    if bem_atual is not None:
        l = linha_vazia(); l[0] = "Total geral"; linhas.append(l)

    return linhas, resumo


def limpar_antigos(pasta, manter_dias=30):
    """Apaga arquivos gerados há mais de 30 dias, para a pasta não crescer sem fim."""
    if not os.path.isdir(pasta):
        return 0
    limite = dt.datetime.now().timestamp() - manter_dias * 86400
    apagados = 0
    for nome in os.listdir(pasta):
        caminho = os.path.join(pasta, nome)
        if not nome.lower().endswith(".csv") or not os.path.isfile(caminho):
            continue
        if os.path.getmtime(caminho) < limite:
            try:
                os.remove(caminho)
                apagados += 1
            except OSError:
                pass
    return apagados


def gravar_csv(linhas, caminho):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    # utf-8-sig: o app tira o BOM sozinho e os acentos chegam certos.
    with open(caminho, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";", quoting=csv.QUOTE_MINIMAL,
                       lineterminator="\r\n")
        w.writerows(linhas)


# --------------------------------------------------------------- mandar

def mandar_para_o_lop(caminho, dados, tipo="dia"):
    """Manda o arquivo para o LOP. Nunca derruba a rotina: se falhar, avisa
    e pronto — o arquivo continua na pasta para importar na mão."""
    if not os.path.exists(TOKEN):
        print("  (sem token.txt: não mandei para o LOP, só gerei o arquivo)")
        return False
    with io.open(TOKEN, encoding="utf-8") as f:
        token = f.read().strip()
    if not token:
        print("  (token.txt vazio: não mandei para o LOP)")
        return False

    with io.open(caminho, encoding="utf-8-sig") as f:
        conteudo = f.read()

    corpo = json.dumps({
        "nome": os.path.basename(caminho),
        "tipo": tipo,
        "conteudo": conteudo,
        "gerado_em": dt.datetime.now().astimezone().isoformat(),
        **dados,
    }, ensure_ascii=False).encode("utf-8")

    pedido = urllib.request.Request(
        FUNCAO, data=corpo, method="POST",
        headers={"Content-Type": "application/json; charset=utf-8",
                 "x-sync-token": token},
    )
    try:
        with urllib.request.urlopen(pedido, timeout=120) as r:
            resposta = json.loads(r.read().decode("utf-8"))
        if resposta.get("ok"):
            print(f"  Mandado para o LOP ({resposta.get('bytes', 0):,} bytes)."
                  .replace(",", "."))
            print("  O botão \"Buscar do Agro\" já mostra este arquivo.")
            return True
        print(f"  AVISO: o LOP recusou o arquivo: {resposta}")
    except urllib.error.HTTPError as e:
        detalhe = e.read().decode("utf-8", "replace")[:200]
        print(f"  AVISO: não consegui mandar para o LOP (HTTP {e.code}): {detalhe}")
    except Exception as e:
        print(f"  AVISO: não consegui mandar para o LOP: {e}")
    print("  O arquivo está na pasta e pode ser importado na mão.")
    return False


MARCA_CONFERENCIA = os.path.join(SAIDA, ".ultima-conferencia")


def conferencia_ja_foi_hoje() -> bool:
    """A rotina roda de 2 em 2 horas, mas o arquivo largo é de uso mensal.

    Gerar 660 KB doze vezes por dia não serve para nada: a Conferência de
    horímetros é fechada uma vez por mês. Então o largo sai uma vez por dia,
    na primeira rodada que der certo; as outras só mandam o arquivo curto,
    que é o que a tela de Manutenções usa.
    """
    try:
        with io.open(MARCA_CONFERENCIA, encoding="utf-8") as f:
            return f.read().strip() == str(dt.date.today())
    except OSError:
        return False


def anotar_conferencia_de_hoje() -> None:
    try:
        os.makedirs(SAIDA, exist_ok=True)
        with io.open(MARCA_CONFERENCIA, "w", encoding="utf-8") as f:
            f.write(str(dt.date.today()))
    except OSError:
        pass  # sem a marca ela sai de novo na próxima rodada; não é problema


def mandar_conferencia():
    """Gera e manda o arquivo largo da Conferência de horímetros.

    Vai num arquivo temporário, não na pasta `saida`: aquela pasta é de onde
    a pessoa escolhe o arquivo para importar à mão, e dois arquivos por dia
    ali só confundiriam. Este aqui só existe para o botão da conferência.

    Nunca derruba a rotina: se falhar, o arquivo do dia já foi.
    """
    hoje = dt.date.today()
    ini = str(hoje - dt.timedelta(days=DIAS_CONFERENCIA))
    fim = str(hoje)
    print()
    print(f"Conferência: lendo o Agro de {ini} a {fim}...")
    try:
        linhas, r = montar(consultar(sql_lancamentos(ini, fim)),
                           consultar(sql_implementos(ini, fim)))
    except Exception as e:
        print(f"  AVISO: não consegui montar o arquivo da conferência: {e}")
        return False

    datas = sorted(
        (d for d in r["datas"] if re.match(r"^\d{2}/\d{2}/\d{4}$", d)),
        key=lambda d: (d[6:], d[3:5], d[:2]))
    print(f"  {r['lancamentos']} lançamentos, {len(r['maquinas'])} máquinas")

    pasta = tempfile.mkdtemp(prefix="agro-conf-")
    caminho = os.path.join(pasta, f"conferencia {hoje}.csv")
    try:
        gravar_csv(linhas, caminho)
        ok = mandar_para_o_lop(caminho, {
            "lancamentos": r["lancamentos"],
            "maquinas": len(r["maquinas"]),
            "primeira_data": datas[0] if datas else None,
            "ultima_data": datas[-1] if datas else None,
            "ultimo_lancamento": None,
            "fora_sem_codigo": len(r["sem_identificacao"]),
        }, tipo="conferencia")
        if ok:
            anotar_conferencia_de_hoje()
        return ok
    finally:
        try:
            os.remove(caminho)
            os.rmdir(pasta)
        except OSError:
            pass


# --------------------------------------------------------------- atraso

def ultimo_lancamento_no_agro():
    """A data do lançamento de operação mecanizada mais recente do Agro.

    Sem limite de período, de propósito: se o Agro estiver parado há mais
    tempo que a janela de busca, o arquivo sai vazio e é justamente aí que
    o aviso mais importa.
    """
    linhas = consultar(
        "SELECT CAST(MAX(g.CUSTOGDATA) AS VARCHAR(12)) FROM CUSTOGRUPO g "
        "JOIN CUSTOIMOBILIZADO ci ON ci.CUSTOGCODIGO = g.CUSTOGCODIGO "
        "AND ci.EMPCODIGO = g.EMPCODIGO"
    )
    for linha in linhas:
        texto = (linha[0] if linha else "").strip()
        if re.match(r"^\d{4}-\d{2}-\d{2}$", texto):
            return dt.date.fromisoformat(texto)
    return None


def aviso_atraso(ultimo, vazio=False):
    """As linhas do aviso, ou lista vazia quando o Agro está em dia."""
    risco = "  " + "=" * 66
    if ultimo is None:
        return [risco,
                "  ATENÇÃO: não achei nenhum lançamento de operação mecanizada",
                "  no Agro. Confira se o banco é o certo.",
                risco]

    dias = (dt.date.today() - ultimo).days
    if dias <= DIAS_AVISO_ATRASO and not vazio:
        return []

    linhas = [risco]
    if dias <= 0:
        linhas.append("  ATENÇÃO: nada foi lançado no Agro no período pedido.")
    else:
        linhas.append(f"  ATENÇÃO: o Agro está {dias} dia(s) sem lançamento.")
    linhas += [
        f"  O lançamento de operação mecanizada mais recente é de {ultimo:%d/%m/%Y}.",
        "",
        "  Este arquivo só traz o que foi lançado. Não existe horímetro de um",
        "  dia que ninguém lançou no Agro — então a rotina rodar não quer dizer",
        "  que o horímetro está em dia.",
        "  Vale conferir com quem faz o lançamento.",
        risco,
    ]
    return linhas


# --------------------------------------------------------------- programa

def periodo(args) -> tuple[str, str]:
    hoje = dt.date.today()
    if len(args) >= 2:
        return args[0], args[1]
    if len(args) == 1 and args[0].isdigit():
        return str(hoje - dt.timedelta(days=int(args[0]))), str(hoje)
    return str(hoje - dt.timedelta(days=DIAS_PADRAO)), str(hoje)


def main(argv):
    simular = "--simular" in argv
    args = [a for a in argv if not a.startswith("--")]
    ini, fim = periodo(args)

    for caminho, oque in ((ISQL, "o isql do Firebird"), (BANCO, "o banco do Agro")):
        if not os.path.exists(caminho):
            print(f"ERRO: não encontrei {oque} em {caminho}")
            return 2

    print(f"Lendo o Agro de {ini} a {fim}...")
    lancamentos = consultar(sql_lancamentos(ini, fim))
    implementos = consultar(sql_implementos(ini, fim))
    print(f"  {len(lancamentos)} usos de máquina, {len(implementos)} de implemento")
    ultimo = ultimo_lancamento_no_agro()

    linhas, r = montar(lancamentos, implementos)

    # Ordena pela data de verdade: "31/08" é texto maior que "25/10".
    datas = sorted(
        (d for d in r["datas"] if re.match(r"^\d{2}/\d{2}/\d{4}$", d)),
        key=lambda d: (d[6:], d[3:5], d[:2]),
    )
    nome = f"horimetros {dt.date.today():%Y-%m-%d}.csv"
    caminho = os.path.join(SAIDA, nome)

    print()
    print(f"  lançamentos no arquivo .... {r['lancamentos']}")
    print(f"  máquinas .................. {len(r['maquinas'])}")
    print(f"  usos de implemento ........ {r['implementos']}")
    print(f"  período ................... {datas[0] if datas else '—'} a {datas[-1] if datas else '—'}")
    if ultimo:
        print(f"  último lançamento no Agro . {ultimo:%d/%m/%Y}")

    atraso = aviso_atraso(ultimo, vazio=not r["lancamentos"])
    if atraso:
        print()
        for linha in atraso:
            print(linha)

    if r["lanc_com_4_ou_mais"]:
        print()
        print(f"  AVISO: {r['lanc_com_4_ou_mais']} lançamento(s) têm mais de 3 implementos.")
        print(f"         {r['implementos_descartados']} uso(s) ficaram de fora — a tela de")
        print(f"         importação do LOP só aceita 3 por lançamento.")
    if r["sem_identificacao"]:
        print()
        print(f"  AVISO: {len(r['sem_identificacao'])} bem(ns) sem o código de identificação")
        print(f"         preenchido no Agro ficaram de fora. Sem o código (T.01, P.25) o")
        print(f"         LOP não tem como saber de que máquina se trata:")
        for d in sorted(r["sem_identificacao"])[:10]:
            print(f"           - {d}")

    if simular:
        print()
        print("Simulação: nenhum arquivo foi gravado.")
        return 0

    if not r["lancamentos"]:
        print()
        print("Nada no período. Arquivo não gerado.")
        return 0

    gravar_csv(linhas, caminho)
    apagados = limpar_antigos(SAIDA)
    print()
    if apagados:
        print(f"({apagados} arquivo(s) com mais de 30 dias foram apagados)")
    print(f"Arquivo pronto: {caminho}")

    mandar_para_o_lop(caminho, {
        "lancamentos": r["lancamentos"],
        "maquinas": len(r["maquinas"]),
        "primeira_data": datas[0] if datas else None,
        "ultima_data": datas[-1] if datas else None,
        "ultimo_lancamento": ultimo.isoformat() if ultimo else None,
        # Bens que o Agro tem sem o código (T.01, P.25) e que por isso não
        # entraram: a conferência do Custo Base avisa em vez de deixar sumir.
        "fora_sem_codigo": len(r["sem_identificacao"]),
    })

    if conferencia_ja_foi_hoje():
        print()
        print("  Conferência: o arquivo largo de hoje já foi; não repete.")
    else:
        mandar_conferencia()
    print("Importe no LOP em: Horímetros > Matriz > Escolher o arquivo.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as e:
        print(f"ERRO: {e}")
        sys.exit(1)
