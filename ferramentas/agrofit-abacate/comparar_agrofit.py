#!/usr/bin/env python3
"""
AGROFIT Abacate - comparacao mensal
===================================
Compara o relatorio do mes com o do mes anterior e gera um PDF no padrao
SAKUMA listando os produtos que ENTRARAM, os que SAIRAM e os que MUDARAM.

Uso:
    python comparar_agrofit.py [--pasta PASTA] [--novo A.pdf --antigo B.pdf]
                               [--saida S.pdf] [--sktrello CAMINHO]

Sem argumentos, procura na pasta AGROFIT da Certificacao Campo os dois
relatorios mais recentes pelo nome (agrofit-<mes>-<ano>.pdf) e escreve
agrofit-analise-<mes>-<ano>.pdf ao lado deles.

Codigos de saida:
    0  analise gerada
    4  nao ha mes anterior para comparar (primeiro mes) - nada a fazer
    5  erro de leitura de PDF / dependencia ausente
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from datetime import date, datetime

# ---------------------------------------------------------------- constantes

MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun',
         'jul', 'ago', 'set', 'out', 'nov', 'dez']
MESES_EXT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
             'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

# O nome que esta rotina gera.
RE_CANONICO = re.compile(r'^agrofit-(' + '|'.join(MESES) + r')-(\d{2})\.pdf$', re.I)

# A pasta mudou de lugar na reorganização de 30/10/2026. Hoje os relatórios
# ficam em 3 - ANEXOS, numa subpasta por ano.
PASTA_RAIZ = os.path.join(
    'C:' + os.sep, 'NUVEM', 'OneDrive', '1 - ADM - PRINCIPAL',
    '6 - Certificações', '3 - ANEXOS', 'AN 109 - AGROFIT (campo)')

PASTA_PADRAO = os.path.join(PASTA_RAIZ, date.today().strftime('%Y'))


def referencia_do_nome(nome, caminho=None):
    """(mes, ano) de um relatório, nos dois jeitos de nomear que convivem
    na pasta: o desta rotina (agrofit-dez-26.pdf) e o que as pessoas usam
    quando baixam à mão (18 - Agrofit - Dezembro 2026.pdf, Agrofit - Dez..pdf).

    Devolve None quando não há mês no nome. Isto olha só o nome: se o arquivo
    é de fato um relatório, quem decide é achar_relatorios, abrindo.
    """
    if not nome.lower().endswith('.pdf'):
        return None
    baixo = nome[:-4].lower()

    mes = None
    for i, extenso in enumerate(MESES_EXT):
        if extenso in baixo:
            mes = MESES[i]
            break
    if mes is None:
        m = re.search(r'(?<![a-zç])(' + '|'.join(MESES) + r')(?![a-zç])', baixo)
        if m:
            mes = m.group(1)
    if mes is None:
        return None

    base = nome[:-4]
    achou = re.search(r'20(\d{2})', base)
    if achou:
        return (mes, achou.group(1))
    achou = re.search(r'-(\d{2})$', base)
    if achou:
        return (mes, achou.group(1))
    # Nomes como "Agrofit - Dez..pdf" não dizem o ano: vale o do arquivo.
    if caminho and os.path.exists(caminho):
        return (mes, datetime.fromtimestamp(os.path.getmtime(caminho)).strftime('%y'))
    return None

# Limites das colunas em pontos, conforme o cabecalho do relatorio do MAPA.
COLS = [
    ('reg', 0, 71),
    ('marca', 71, 205),
    ('ingrediente', 205, 360),
    ('conc', 360, 415),
    ('classe', 415, 535),
    ('tox', 535, 562),
    ('amb', 562, 600),
    ('registrante', 600, 10_000),
]
FIM_CABECALHO = ('MAPA', 'I.A.', 'Amb.', 'Tóx.')
INICIO_RODAPE = ('Antes', 'Fonte:', 'Página')

# Numero de registro no MAPA, de 1 a 7 digitos. O piso de 4 digitos que havia
# aqui descartava produtos de registro curto: 908 (Funguran Verde) e 798
# (Redshield 750). A linha deles nao abria um produto novo, entrava como
# continuacao do produto anterior - some o produto e contamina marca, classe e
# registrante de quem esta acima. Era essa a origem da suposta "divergencia do
# portal" (MAPA declara 173, o parser listava 171): nao era o portal, eram
# estes dois produtos sendo engolidos.
RE_REG = re.compile(r'^\d{1,7}$')

CAMPOS_COMPARADOS = [
    ('marca', 'Marca comercial'),
    ('registrante', 'Registrante'),
    ('classe', 'Classe'),
    ('tox', 'Classe toxicológica'),
    ('amb', 'Classe ambiental'),
    ('ingredientes_txt', 'Ingrediente ativo'),
]


# ------------------------------------------------------------ leitura do PDF

def _coluna(x0):
    for nome, ini, fim in COLS:
        if ini <= x0 < fim:
            return nome
    return None


def _linhas(pagina, tol=2.5):
    linhas = []
    for p in sorted(pagina.extract_words(), key=lambda w: (w['top'], w['x0'])):
        if linhas and abs(p['top'] - linhas[-1][0]) <= tol:
            linhas[-1][1].append(p)
        else:
            linhas.append([p['top'], [p]])
    # Reordena cada linha da esquerda para a direita antes de devolver.
    # O agrupamento acima percorre as palavras por (top, x0), mas o Oracle
    # Reports do MAPA imprime a mesma linha com decimos de ponto de diferenca
    # no topo de cada palavra - e essa diferenca muda de um mes para o outro.
    # Sem reordenar por x0, uma palavra com topo 0,2pt menor era lida antes das
    # que estao a esquerda dela, e o texto da celula saia embaralhado de forma
    # diferente a cada mes. Foi o que fez o registro 4605 (Argenfrut RV) sair
    # como "oleo mineral (hidrocarbonetos 845,75 alifaticos)" em ago/26 e
    # "845,75 oleo mineral (hidrocarbonetos alifaticos)" em set/26, virando
    # alteracao fantasma de ingrediente ativo sem nada ter mudado no MAPA.
    for linha in linhas:
        linha[1].sort(key=lambda w: w['x0'])
    return linhas


def _limites(pagina):
    """Delimita o corpo da tabela na pagina: abaixo do cabecalho, acima do rodape.

    Filtra por posicao, nao por conteudo: nomes de registrantes como
    "Gowan Produtos Agricolas" repetem palavras do cabecalho, e um filtro
    textual descartaria produtos reais.
    """
    topo, base = 0.0, float(pagina.height)
    for w in pagina.extract_words():
        if w['text'] in FIM_CABECALHO and w['x0'] < 600:
            topo = max(topo, w['bottom'])
        if w['text'] in INICIO_RODAPE and w['top'] > pagina.height * 0.6:
            base = min(base, w['top'])
    return topo, base


def _qtd_declarada(pagina):
    """Le o 'Qtd. Produtos' impresso pelo MAPA no canto superior direito."""
    palavras = pagina.extract_words()
    rotulo = [w for w in palavras if w['text'] == 'Produtos' and w['x0'] > 650]
    if not rotulo:
        return None
    y = rotulo[0]['bottom']
    cand = [w for w in palavras
            if w['x0'] > 650 and y < w['top'] < y + 60 and w['text'].isdigit()]
    return int(cand[0]['text']) if cand else None


def extrair(caminho):
    """Devolve (lista de produtos, qtd declarada pelo MAPA)."""
    import pdfplumber

    produtos, atual = [], None
    with pdfplumber.open(caminho) as pdf:
        declarado = _qtd_declarada(pdf.pages[0])
        for pagina in pdf.pages:
            topo, base = _limites(pagina)
            for y, linha in _linhas(pagina):
                if not (topo < y < base):
                    continue
                cel = {}
                for p in linha:
                    c = _coluna(p['x0'])
                    if c:
                        cel.setdefault(c, []).append(p['text'])
                cel = {k: ' '.join(v).strip() for k, v in cel.items()}

                reg = cel.get('reg', '')
                if RE_REG.match(reg):
                    atual = {'reg': reg.zfill(6),
                             'marca': cel.get('marca', ''),
                             'ingredientes': [], 'conc': [],
                             'classe': cel.get('classe', ''),
                             'tox': cel.get('tox', ''),
                             'amb': cel.get('amb', ''),
                             'registrante': cel.get('registrante', '')}
                    produtos.append(atual)
                elif atual is None:
                    continue
                else:
                    for campo in ('marca', 'registrante', 'classe'):
                        if cel.get(campo):
                            atual[campo] += ' ' + cel[campo]

                if cel.get('ingrediente'):
                    atual['ingredientes'].append(cel['ingrediente'])
                if cel.get('conc'):
                    atual['conc'].append(cel['conc'])

    for p in produtos:
        for campo in ('marca', 'registrante', 'classe'):
            p[campo] = re.sub(r'\s+', ' ', p[campo]).strip()
        p['marca'] = p['marca'].rstrip(';').strip()
        # Reune ingrediente quebrado em duas linhas:
        # "oleo mineral (hidrocarbonetos" + "alifaticos)"
        juntos, buf = [], ''
        for ing in p['ingredientes']:
            buf = (buf + ' ' + ing).strip() if buf else ing
            if buf.count('(') <= buf.count(')'):
                juntos.append(re.sub(r'\s+', ' ', buf))
                buf = ''
        if buf:
            juntos.append(re.sub(r'\s+', ' ', buf))
        p['ingredientes'] = juntos
        p['conc'] = [re.sub(r'\s+', ' ', c) for c in p['conc']]
        # Concentracao que caiu dentro do nome do ingrediente. A fronteira
        # entre as colunas "I.A." e "Concentracao" esta em x=360, e alguns
        # valores sao impressos logo a esquerda dela (845,75 sai em x0=358,2):
        # o numero fica no texto do ingrediente e a coluna de concentracao
        # guarda so a unidade. Nenhum ingrediente deste relatorio tem digito no
        # nome, entao devolver o numero para a concentracao e inequivoco.
        for n, c in enumerate(p['conc']):
            if re.search(r'\d', c) or n >= len(p['ingredientes']):
                continue
            m = re.search(r'\d[\d.,]*', p['ingredientes'][n])
            if m:
                p['conc'][n] = f'{m.group()} {c}'.strip()
                p['ingredientes'][n] = re.sub(
                    r'\s+', ' ',
                    p['ingredientes'][n].replace(m.group(), '', 1)).strip()
        p['ingredientes_txt'] = '; '.join(
            f'{i} {c}'.strip() for i, c in
            zip(p['ingredientes'], p['conc'] + [''] * len(p['ingredientes'])))

    return produtos, declarado


# --------------------------------------------------------------- comparacao

def _norm(t):
    """Normaliza para comparar: sem acento, sem caixa, espacos colapsados.

    Evita alarme falso quando o MAPA regrava o mesmo dado com outra grafia
    (ex.: "Sao Paulo/SP" e "São Paulo /SP" sao a mesma coisa).
    """
    t = unicodedata.normalize('NFKD', t or '')
    t = ''.join(c for c in t if not unicodedata.combining(c))
    t = re.sub(r'[\s;.,/-]+', ' ', t.lower()).strip()
    return t


def comparar(antigos, novos):
    ia = {p['reg']: p for p in antigos}
    inov = {p['reg']: p for p in novos}

    entradas = [inov[r] for r in inov if r not in ia]
    saidas = [ia[r] for r in ia if r not in inov]

    alteracoes = []
    for r in sorted(set(ia) & set(inov)):
        mudou = []
        for campo, rotulo in CAMPOS_COMPARADOS:
            va, vn = ia[r].get(campo, ''), inov[r].get(campo, '')
            if _norm(va) != _norm(vn):
                mudou.append({'campo': rotulo, 'antes': va, 'depois': vn})
        if mudou:
            alteracoes.append({'produto': inov[r], 'mudancas': mudou})

    ordem = lambda p: _norm(p['marca'])
    return {'entradas': sorted(entradas, key=ordem),
            'saidas': sorted(saidas, key=ordem),
            'alteracoes': sorted(alteracoes, key=lambda a: ordem(a['produto']))}


# ------------------------------------------------------- montagem do relatorio

def _corta(t, n):
    t = t or '—'
    return t if len(t) <= n else t[:n - 1].rstrip() + '…'


def _ref_extenso(mes, ano):
    return f'{MESES_EXT[MESES.index(mes)]}/20{ano}'


def montar_spec(dif, ref_novo, ref_antigo, tot_novo, tot_antigo,
                decl_novo, arq_novo, arq_antigo):
    mes_n, ano_n = ref_novo
    ent, sai, alt = dif['entradas'], dif['saidas'], dif['alteracoes']
    saldo = tot_novo - tot_antigo

    def tom_saldo():
        return 'neutro' if saldo == 0 else ('ok' if saldo > 0 else 'alerta')

    secoes = [
        {'tipo': 'kpis', 'itens': [
            {'valor': str(tot_novo), 'rotulo': 'PRODUTOS\nREGISTRADOS',
             'tom': 'neutro'},
            {'valor': f'+{len(ent)}' if ent else '0', 'rotulo': 'ENTRARAM\nNO MÊS',
             'tom': 'ok' if ent else 'neutro'},
            {'valor': f'-{len(sai)}' if sai else '0', 'rotulo': 'SAÍRAM\nNO MÊS',
             'tom': 'alerta' if sai else 'neutro'},
            {'valor': str(len(alt)), 'rotulo': 'TIVERAM\nALTERAÇÃO',
             'tom': 'alerta' if alt else 'neutro'},
        ]},
    ]

    # ------------------------------------------------ leitura do mes
    p = []
    if not ent and not sai and not alt:
        p.append(f'Nenhuma mudança entre {_ref_extenso(*ref_antigo)} e '
                 f'{_ref_extenso(*ref_novo)}. A lista de produtos formulados '
                 f'registrados para a cultura Abacate segue com '
                 f'<b>{tot_novo} produtos</b>, idêntica à do mês anterior.')
    else:
        p.append(
            f'A lista de produtos formulados registrados para a cultura Abacate '
            f'passou de <b>{tot_antigo}</b> em {_ref_extenso(*ref_antigo)} para '
            f'<b>{tot_novo}</b> em {_ref_extenso(*ref_novo)} '
            f'({"sem variação no total" if saldo == 0 else f"saldo de {saldo:+d}"}).')
        detalhe = []
        if ent:
            detalhe.append(f'<b>{len(ent)}</b> ' + ('produto entrou' if len(ent) == 1
                                                    else 'produtos entraram'))
        if sai:
            detalhe.append(f'<b>{len(sai)}</b> ' + ('saiu' if len(sai) == 1
                                                    else 'saíram'))
        if alt:
            detalhe.append(f'<b>{len(alt)}</b> ' + ('teve algum dado alterado'
                                                    if len(alt) == 1
                                                    else 'tiveram algum dado alterado'))
        p.append('No comparativo registro a registro, ' + ', '.join(detalhe) +
                 '. As tabelas abaixo trazem cada caso, identificado pelo '
                 'número de registro no MAPA.')
    if sai:
        p.append('<b>Atenção às saídas:</b> produto que deixa de constar no '
                 'AGROFIT para a cultura não pode ser aplicado no abacate. '
                 'Confira estoque e receituário antes da próxima aplicação.')
    secoes.append({'tipo': 'texto', 'titulo': 'Leitura do mês', 'nivel': 1,
                   'paragrafos': p})

    # ------------------------------------------------ entradas
    secoes.append({
        'tipo': 'tabela',
        'titulo': f'Entraram ({len(ent)})',
        'colunas': ['Reg. MAPA', 'Marca comercial', 'Ingrediente ativo',
                    'Classe', 'Tox/Amb', 'Registrante'],
        'proporcoes': [1, 2.3, 3.0, 1.4, 1.05, 2.5],
        'linhas': [[x['reg'], _corta(x['marca'], 45),
                    _corta(x['ingredientes_txt'], 62), _corta(x['classe'], 24),
                    f"{x['tox']}/{x['amb']}", _corta(x['registrante'], 45)]
                   for x in ent],
        'vazio': 'Nenhum produto novo neste mês.',
        'nota': 'Produtos que passaram a constar no relatório do MAPA neste mês.'})

    # ------------------------------------------------ saidas
    secoes.append({
        'tipo': 'tabela',
        'titulo': f'Saíram ({len(sai)})',
        'colunas': ['Reg. MAPA', 'Marca comercial', 'Ingrediente ativo',
                    'Classe', 'Tox/Amb', 'Registrante'],
        'proporcoes': [1, 2.3, 3.0, 1.4, 1.05, 2.5],
        'linhas': [[x['reg'], _corta(x['marca'], 45),
                    _corta(x['ingredientes_txt'], 62), _corta(x['classe'], 24),
                    f"{x['tox']}/{x['amb']}", _corta(x['registrante'], 45)]
                   for x in sai],
        'vazio': 'Nenhum produto deixou a lista neste mês.',
        'nota': 'Deixaram de constar no relatório. Não devem ser aplicados na '
                'cultura até que voltem a ser listados.'})

    # ------------------------------------------------ alteracoes
    linhas_alt = []
    for a in alt:
        prod = a['produto']
        for i, m in enumerate(a['mudancas']):
            linhas_alt.append([
                prod['reg'] if i == 0 else '',
                _corta(prod['marca'], 40) if i == 0 else '',
                m['campo'], _corta(m['antes'], 48), _corta(m['depois'], 48)])
    secoes.append({
        'tipo': 'tabela',
        'titulo': f'Alterações em produtos que já constavam ({len(alt)})',
        'colunas': ['Reg. MAPA', 'Marca comercial', 'Campo', 'Antes', 'Depois'],
        'proporcoes': [1, 2.2, 1.6, 3, 3],
        'linhas': linhas_alt,
        'vazio': 'Nenhuma alteração de cadastro neste mês.',
        'nota': 'Comparação campo a campo entre os dois relatórios, ignorando '
                'diferenças apenas de acentuação, caixa ou pontuação.'})

    # ------------------------------------------------ destaque
    if sai:
        destaque = (
            f'{len(sai)} produto(s) saíram da lista do AGROFIT para abacate neste '
            f'mês. Enquanto não voltarem a constar, a aplicação em abacate fica '
            f'sem amparo no registro do MAPA — o que a auditoria de certificação '
            f'trata como não conformidade. Verifique estoque, receituário e '
            f'planejamento de pulverização para esses itens antes da próxima '
            f'aplicação.')
    elif ent:
        destaque = (
            f'{len(ent)} produto(s) novo(s) passaram a ter registro para abacate. '
            f'Vale avaliar se algum deles resolve alguma lacuna de manejo atual, '
            f'sobretudo em alvos onde hoje há poucas alternativas de rotação de '
            f'modo de ação.')
    else:
        destaque = (
            'Nenhuma entrada ou saída neste mês. O arquivo do mês foi gerado e '
            'guardado assim mesmo: para a certificação, o que vale é conseguir '
            'demonstrar que a lista foi verificada em cada período, não apenas '
            'quando muda.')
    secoes.append({'tipo': 'destaque',
                   'titulo': 'O que não pode passar batido', 'texto': destaque})

    # ------------------------------------------------ procedencia
    proc = [f'Fonte: AGROFIT/MAPA, Relatório Consolidado de Produtos Formulados, '
            f'Indicação de Uso = Culturas, Cultura = Abacate, Tipo = Consolidado.',
            f'Arquivos comparados: <b>{arq_antigo}</b> e <b>{arq_novo}</b>, '
            f'baixados automaticamente pela rotina mensal.']
    if decl_novo is not None and decl_novo != tot_novo:
        proc.append(
            f'O cabeçalho do relatório do MAPA informa "Qtd. Produtos = '
            f'{decl_novo}", enquanto o corpo do documento traz {tot_novo} '
            f'linhas de registro. A divergência é do próprio portal; esta '
            f'análise usa as linhas efetivamente listadas.')
    proc.append('A comparação é feita pelo número de registro no MAPA. Um produto '
                'que muda de nome comercial aparece como alteração, não como '
                'saída seguida de entrada.')
    secoes.append({'tipo': 'texto', 'titulo': 'Procedência e limites do dado',
                   'paragrafos': proc})

    return {
        'titulo': f'AGROFIT · Abacate — {MESES_EXT[MESES.index(mes_n)].capitalize()}/20{ano_n}',
        'subtitulo': f'Comparativo com {_ref_extenso(*ref_antigo)} · '
                     f'Certificação Campo',
        # Sem assinatura: este relatorio e gerado automaticamente pela rotina
        # mensal, nao e assinado por ninguem. O rodape leva so a identificacao
        # do documento.
        'assinatura': '',
        'cargo': '',
        'rodape': 'SAKUMA Agronegócios · Certificação Campo · AGROFIT · '
                  'gerado automaticamente',
        'secoes': secoes,
    }


# ------------------------------------------------------------------ execucao

def _ordem(ref):
    mes, ano = ref
    return int(ano) * 12 + MESES.index(mes)


def _pastas(pasta):
    """A pasta pedida e, se ela for um ano, a do ano anterior.

    Em janeiro o mês anterior é dezembro, que está na pasta do ano passado.
    """
    lista = [pasta]
    nome = os.path.basename(os.path.normpath(pasta))
    if re.fullmatch(r'\d{4}', nome):
        antes = os.path.join(os.path.dirname(os.path.normpath(pasta)),
                             str(int(nome) - 1))
        if os.path.isdir(antes):
            lista.append(antes)
    return lista


def _candidatos(pasta):
    """[(ref, [caminhos]), ...] do mês mais novo para o mais antigo.

    Dentro do mês, primeiro o nome que esta rotina gera, depois o arquivo
    mais recente.
    """
    por_mes = {}
    for uma in _pastas(pasta):
        for nome in os.listdir(uma):
            caminho = os.path.join(uma, nome)
            ref = referencia_do_nome(nome, caminho)
            if not ref:
                continue
            try:
                quando = os.path.getmtime(caminho)
            except OSError:
                quando = 0
            por_mes.setdefault(ref, []).append(
                (0 if RE_CANONICO.match(nome) else 1, -quando, nome, caminho))
    saida = []
    for ref in sorted(por_mes, key=_ordem, reverse=True):
        por_mes[ref].sort()
        saida.append((ref, [c for _, _, _, c in por_mes[ref]]))
    return saida


def achar_relatorios(pasta, minimo=20):
    """Devolve [(caminho, (mes, ano)), ...] do mais antigo ao mais novo, com
    os dois meses mais recentes que dá para abrir como relatório do MAPA.

    Na pasta convivem os relatórios e as análises que esta rotina gera, e o
    nome não distingue um do outro — a análise de setembro foi salva como
    "Agrofit - Set..pdf". A diferença está no conteúdo: o relatório traz
    centenas de produtos, a análise traz zero. Por isso cada candidato é
    aberto antes de ser aceito, e só se desce para o seguinte quando o
    primeiro não serve.
    """
    escolhidos = []
    for ref, caminhos in _candidatos(pasta):
        for caminho in caminhos:
            try:
                produtos, _ = extrair(caminho)
            except Exception:
                continue
            if len(produtos) >= minimo:
                escolhidos.append((caminho, ref))
                break
        if len(escolhidos) == 2:
            break
    escolhidos.reverse()
    return escolhidos


def achar_sktrello(explicito=None):
    """Localiza o gerador de PDF no padrao SAKUMA.

    A pasta 'sakuma' que acompanha esta skill vem primeiro de proposito: e uma
    copia do gerador da skill sktrello com um unico ajuste - rodape sem linha de
    responsavel, porque este relatorio e automatico e ninguem o assina. Se a
    ordem fosse invertida, uma instalacao do sktrello traria a assinatura de
    volta sem aviso.
    """
    aqui = os.path.dirname(os.path.abspath(__file__))
    cand = []
    if explicito:
        cand.append(explicito)
    base = os.path.expanduser('~')
    cand += [
        os.path.join(aqui, 'sakuma'),
        os.path.join(base, '.claude', 'skills', 'sktrello'),
        os.path.join(base, '.claude', 'skills', 'synced', 'sktrello'),
    ]
    for c in cand:
        script = os.path.join(c, 'scripts', 'gerar_relatorio.py')
        if os.path.isfile(script):
            return os.path.abspath(c)
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--pasta', default=PASTA_PADRAO)
    ap.add_argument('--novo')
    ap.add_argument('--antigo')
    ap.add_argument('--saida')
    ap.add_argument('--sktrello', help='pasta da skill sktrello (para o visual)')
    ap.add_argument('--spec', help='grava o spec.json usado (diagnostico)')
    args = ap.parse_args()

    if args.novo and args.antigo:
        pares = [(args.antigo, _ref_do_nome(args.antigo)),
                 (args.novo, _ref_do_nome(args.novo))]
    else:
        if not os.path.isdir(args.pasta):
            print(f'Pasta nao encontrada: {args.pasta}', file=sys.stderr)
            return 5
        pares = achar_relatorios(args.pasta)
        if len(pares) < 2:
            print(f'Apenas {len(pares)} relatorio(s) na pasta - sem mes anterior '
                  f'para comparar. Nada a fazer.', file=sys.stderr)
            return 4
        pares = pares[-2:]

    (arq_antigo, ref_antigo), (arq_novo, ref_novo) = pares

    try:
        antigos, _ = extrair(arq_antigo)
        novos, decl_novo = extrair(arq_novo)
    except ImportError:
        print('Dependencia ausente: pdfplumber. Instale com '
              '"pip install pdfplumber reportlab".', file=sys.stderr)
        return 5
    except Exception as e:
        print(f'Falha ao ler os PDFs: {e}', file=sys.stderr)
        return 5

    if not novos:
        print(f'Nenhum produto extraido de {arq_novo} - o PDF pode estar '
              f'corrompido ou o layout do MAPA mudou.', file=sys.stderr)
        return 5

    dif = comparar(antigos, novos)
    spec = montar_spec(dif, ref_novo, ref_antigo, len(novos), len(antigos),
                       decl_novo, os.path.basename(arq_novo),
                       os.path.basename(arq_antigo))

    saida = args.saida or os.path.join(
        os.path.dirname(os.path.abspath(arq_novo)),
        f'agrofit-analise-{ref_novo[0]}-{ref_novo[1]}.pdf')

    sk = achar_sktrello(args.sktrello)
    if not sk:
        print('Skill sktrello nao encontrada - sem ela nao da para gerar o PDF '
              'no padrao SAKUMA. Passe --sktrello CAMINHO.', file=sys.stderr)
        return 5

    caminho_spec = args.spec or os.path.join(tempfile.gettempdir(),
                                             'agrofit-spec.json')
    with open(caminho_spec, 'w', encoding='utf-8') as f:
        json.dump(spec, f, ensure_ascii=False, indent=1)

    logo = os.path.join(sk, 'assets', 'SAKUMA_logo.png')
    cmd = [sys.executable, os.path.join(sk, 'scripts', 'gerar_relatorio.py'),
           caminho_spec, saida]
    if os.path.isfile(logo):
        cmd.append(logo)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f'Falha ao gerar o PDF: {r.stderr.strip() or r.stdout.strip()}',
              file=sys.stderr)
        return 5

    print(f'OK: {saida}')
    print(f'  base      : {os.path.basename(arq_antigo)} -> '
          f'{os.path.basename(arq_novo)}')
    print(f'  produtos  : {len(antigos)} -> {len(novos)}')
    print(f'  entraram  : {len(dif["entradas"])}')
    print(f'  sairam    : {len(dif["saidas"])}')
    print(f'  alterados : {len(dif["alteracoes"])}')
    return 0


def _ref_do_nome(caminho):
    ref = referencia_do_nome(os.path.basename(caminho), caminho)
    if ref:
        return ref
    hoje = date.today()
    return (MESES[hoje.month - 1], hoje.strftime('%y'))


if __name__ == '__main__':
    sys.exit(main())
