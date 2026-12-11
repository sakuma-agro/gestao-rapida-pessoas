#!/usr/bin/env python3
"""
SAKUMA · Construtor de Relatórios
=================================
Gera um PDF no padrão visual da marca a partir de uma especificação JSON.
Serve para qualquer relatório: operacional, financeiro, de equipe, de safra,
de manutenção, de estoque.

Uso:
    python3 gerar_relatorio.py spec.json saida.pdf [logo.png]

Tipos de seção aceitos em "secoes":

  kpis      {"tipo":"kpis","itens":[{"valor":"18","rotulo":"Pendentes",
                                     "tom":"alerta|neutro|ok"}]}
  texto     {"tipo":"texto","titulo":"...","nivel":1,"paragrafos":["..."]}
  tabela    {"tipo":"tabela","titulo":"...","colunas":[...],
             "linhas":[[...]],"proporcoes":[3,1,1],"nota":"...",
             "vazio":"texto quando não há linhas"}
  barras    {"tipo":"barras","titulo":"...","dados":[["Rótulo",12]],"nota":"..."}
  rosca     {"tipo":"rosca","titulo":"...","fatias":[["Concluído",12,"#84BD00"],
             ["Pendente",8,"#744F28"]],"centro_valor":"60%",
             "centro_rotulo":"CONCLUÍDO","nota":"..."}
  lista     {"tipo":"lista","titulo":"...","itens":["..."],"numerada":true}
  destaque  {"tipo":"destaque","titulo":"...","texto":"..."}
  quebra    {"tipo":"quebra","titulo":"...","subtitulo":"..."}

Em qualquer texto pode usar <b>negrito</b> e <i>itálico</i>.
"""
import json, sys, os, datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table,
                               TableStyle, Flowable, PageBreak, KeepTogether)

# ------------------------------------------------ identidade visual SAKUMA
VERDE = colors.HexColor('#84BD00')      # Pantone 376C
VERDE_ESC = colors.HexColor('#5E8700')
MARROM = colors.HexColor('#744F28')     # Pantone 463C
CINZA = colors.HexColor('#51534A')      # Pantone 418C
CINZA_CL = colors.HexColor('#8A8C84')
FUNDO = colors.HexColor('#F4F5F0')
LINHA = colors.HexColor('#D8DAD2')
BRANCO = colors.white
CREME = colors.HexColor('#FAF7F3')
F, FB = 'Helvetica', 'Helvetica-Bold'   # métrica equivalente a Arial

TOM = {'alerta': MARROM, 'ok': VERDE_ESC, 'neutro': CINZA}
_ss = getSampleStyleSheet()


def st(n, **kw):
    b = dict(fontName=F, fontSize=9, leading=12.5, textColor=CINZA)
    b.update(kw)
    return ParagraphStyle(n, parent=_ss['Normal'], **b)


H1 = st('h1', fontName=FB, fontSize=14, leading=17, textColor=MARROM,
        spaceBefore=13, spaceAfter=5)
H2 = st('h2', fontName=FB, fontSize=11, leading=14, textColor=VERDE_ESC,
        spaceBefore=10, spaceAfter=4)
P = st('p', spaceAfter=5)
PQ = st('pq', fontSize=7.8, textColor=CINZA_CL, spaceBefore=2)
CEL = st('cel', fontSize=8.2, leading=10.6)
CELB = st('celb', fontName=FB, fontSize=8.2, leading=10.6, textColor=BRANCO)
DTIT = st('dtit', fontName=FB, fontSize=10.5, leading=13, textColor=MARROM)
DTXT = st('dtxt', fontSize=9.6, leading=14.5)
ASS = st('ass', fontSize=9, leading=13)

LOGO = None
LOGO_AR = 2.32
RODAPE_TXT = 'SAKUMA Agronegócios'


class Cabecalho(Flowable):
    """Marca em fundo neutro (versão positiva) + régua verde + título."""
    def __init__(self, largura, titulo, sub):
        Flowable.__init__(self)
        self.l, self.h, self.t, self.s = largura, 30*mm, titulo, sub

    def wrap(self, *a):
        return (self.l, self.h)

    def draw(self):
        c = self.canv
        if LOGO:
            lh = 15*mm
            c.drawImage(LOGO, 0, self.h - lh - 1*mm, width=lh*LOGO_AR, height=lh)
        c.setFillColor(VERDE)
        c.rect(0, 8.5*mm, self.l, 1.2*mm, fill=1, stroke=0)
        c.setFillColor(MARROM)
        c.setFont(FB, 15)
        c.drawString(0, 3*mm, self.t)
        if self.s:
            c.setFillColor(CINZA_CL)
            c.setFont(F, 8.2)
            c.drawRightString(self.l, 3.6*mm, self.s)


class Barras(Flowable):
    def __init__(self, largura, dados, cor=MARROM, hb=7.4*mm):
        Flowable.__init__(self)
        self.l, self.dados, self.cor, self.hb = largura, dados, cor, hb
        self.h = len(dados)*(hb + 3.1*mm) + 2*mm

    def wrap(self, *a):
        return (self.l, self.h)

    def draw(self):
        c = self.canv
        vals = [float(v) for _, v in self.dados]
        mx = max(vals + [1])
        rw, pista = 46*mm, self.l - 60*mm
        y = self.h - self.hb - 1*mm
        for (rot, v), fv in zip(self.dados, vals):
            c.setFillColor(CINZA); c.setFont(F, 7.8)
            c.drawString(0, y + self.hb/2 - 2.4, str(rot)[:34])
            c.setFillColor(FUNDO); c.rect(rw, y, pista, self.hb, fill=1, stroke=0)
            w = pista*fv/mx
            c.setFillColor(self.cor)
            c.rect(rw, y, max(w, 0.8*mm), self.hb, fill=1, stroke=0)
            c.setFillColor(MARROM); c.setFont(FB, 8.4)
            texto = str(int(fv)) if float(fv).is_integer() else str(v)
            c.drawString(rw + max(w, 0.8*mm) + 2.2*mm, y + self.hb/2 - 2.6, texto)
            y -= (self.hb + 3.1*mm)


class Rosca(Flowable):
    """Gráfico de rosca: proporção feito x pendente, com legenda ao lado."""
    def __init__(self, largura, fatias, centro_valor=None, centro_rotulo=None):
        Flowable.__init__(self)
        self.l = largura
        self.h = 44*mm
        self.fatias = fatias          # [(rotulo, valor, cor_hex|None)]
        self.cv = centro_valor
        self.cr = centro_rotulo

    def wrap(self, *a):
        return (self.l, self.h)

    def draw(self):
        from reportlab.graphics.shapes import Drawing
        c = self.canv
        paleta = [VERDE, MARROM, CINZA_CL, VERDE_ESC, colors.HexColor('#C8A882')]
        total = sum(float(v) for _, v, *_ in self.fatias) or 1
        raio, esp = 17*mm, 8.5*mm
        cx, cy = 20*mm, self.h/2
        ang = 90.0
        for i, fat in enumerate(self.fatias):
            rot, val = fat[0], float(fat[1])
            cor = colors.HexColor(fat[2]) if len(fat) > 2 and fat[2] else paleta[i % len(paleta)]
            ext = -360.0*val/total
            if abs(ext) > 0.01:
                c.setFillColor(cor)
                pth = c.beginPath()
                pth.moveTo(cx, cy)
                pth.arcTo(cx-raio, cy-raio, cx+raio, cy+raio, ang, ext)
                pth.close()
                c.drawPath(pth, fill=1, stroke=0)
            ang += ext
        # furo central
        c.setFillColor(BRANCO)
        c.circle(cx, cy, raio-esp, fill=1, stroke=0)
        if self.cv:
            c.setFillColor(MARROM)
            c.setFont(FB, 13)
            c.drawCentredString(cx, cy + 0.4*mm, str(self.cv))
            if self.cr:
                c.setFillColor(CINZA_CL)
                c.setFont(F, 5.6)
                c.drawCentredString(cx, cy - 3.6*mm, str(self.cr))
        # legenda
        lx = 46*mm
        ly = cy + (len(self.fatias)-1)*3.6*mm
        for i, fat in enumerate(self.fatias):
            rot, val = fat[0], float(fat[1])
            cor = colors.HexColor(fat[2]) if len(fat) > 2 and fat[2] else paleta[i % len(paleta)]
            c.setFillColor(cor)
            c.rect(lx, ly-1.2*mm, 3.4*mm, 3.4*mm, fill=1, stroke=0)
            c.setFillColor(CINZA)
            c.setFont(F, 8.4)
            pct = 100.0*val/total
            txt = f'{rot} — {int(val)} ({pct:.0f}%)'
            c.drawString(lx + 5.4*mm, ly - 0.6*mm, txt)
            ly -= 7.2*mm


RESPONSAVEL = 'Guilherme Lopes'
FUNCAO = 'Gerente Administrativo'


def _rodape(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(LINHA); canvas.setLineWidth(0.5)
    canvas.line(14*mm, 14*mm, A4[0]-14*mm, 14*mm)
    canvas.setFillColor(VERDE)
    canvas.rect(14*mm, 13.4*mm, 26*mm, 1.1*mm, fill=1, stroke=0)
    # Copia da skill sktrello com um ajuste: quando 'assinatura' vem vazia no
    # spec, o rodape sai sem a linha de responsavel (usado no relatorio
    # automatico do AGROFIT, que nao e assinado por ninguem).
    if RESPONSAVEL:
        canvas.setFont(FB, 7.2); canvas.setFillColor(CINZA)
        canvas.drawString(14*mm, 10*mm, RESPONSAVEL)
        if FUNCAO:
            canvas.setFont(F, 7); canvas.setFillColor(CINZA_CL)
            canvas.drawString(14*mm + canvas.stringWidth(RESPONSAVEL, FB, 7.2) + 2.4*mm,
                              10*mm, f'· {FUNCAO}')
    canvas.setFont(F, 7); canvas.setFillColor(CINZA_CL)
    canvas.drawString(14*mm, 6.6*mm, RODAPE_TXT)
    canvas.drawRightString(A4[0]-14*mm, 6.6*mm, str(doc.page))
    canvas.restoreState()


def _tam_kpi(v):
    """Reduz a fonte do KPI para caber em uma linha."""
    n = len(v)
    return 23 if n <= 6 else 18 if n <= 8 else 14.5 if n <= 11 else 12


def bloco_kpis(itens, W):
    linha, n = [], max(len(itens), 1)
    for it in itens:
        cor = TOM.get(it.get('tom', 'neutro'), CINZA)
        linha.append(Table(
            [[Paragraph(str(it['valor']),
                        st('k', fontName=FB, fontSize=_tam_kpi(str(it['valor'])),
                           leading=_tam_kpi(str(it['valor']))*1.12,
                           alignment=1, textColor=cor))],
             [Paragraph(str(it['rotulo']).replace('\n', '<br/>'),
                        st('kl', fontSize=7.2, leading=8.8, alignment=1))]],
            colWidths=[W/n - 3*mm],
            style=TableStyle([('TOPPADDING', (0, 0), (-1, -1), 3),
                              ('BOTTOMPADDING', (0, 0), (-1, 0), 0),
                              ('BOTTOMPADDING', (0, 1), (-1, 1), 6)])))
    t = Table([linha], colWidths=[W/n]*n)
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), FUNDO),
                           ('BOX', (0, 0), (-1, -1), 0.6, LINHA),
                           ('INNERGRID', (0, 0), (-1, -1), 0.6, LINHA),
                           ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
    return t


def bloco_tabela(sec, W):
    cols, linhas = sec['colunas'], sec.get('linhas', [])
    if not linhas:
        return Paragraph(sec.get('vazio', 'Sem registros neste bloco.'),
                         st('ok', fontSize=8.6, textColor=VERDE_ESC))
    prop = sec.get('proporcoes') or ([3] + [1]*(len(cols)-1))
    tot = float(sum(prop))
    dados = [[Paragraph(str(c), CELB) for c in cols]]
    for ln in linhas:
        dados.append([Paragraph('' if x is None else str(x), CEL) for x in ln])
    t = Table(dados, colWidths=[W*p/tot for p in prop], repeatRows=1)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), VERDE),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [BRANCO, FUNDO]),
        ('LINEBELOW', (0, 0), (-1, -1), 0.4, LINHA),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 5)]))
    return t


def bloco_destaque(titulo, texto, W):
    inner = Table([[Paragraph(titulo, DTIT)], [Paragraph(texto, DTXT)]],
                  colWidths=[W - 12*mm],
                  style=TableStyle([('TOPPADDING', (0, 0), (-1, -1), 2),
                                    ('BOTTOMPADDING', (0, 0), (-1, 0), 4),
                                    ('LEFTPADDING', (0, 0), (-1, -1), 0),
                                    ('RIGHTPADDING', (0, 0), (-1, -1), 0)]))
    t = Table([[inner]], colWidths=[W])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), CREME),
        ('LINEBEFORE', (0, 0), (0, -1), 2.6, MARROM),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#E4DCD2')),
        ('TOPPADDING', (0, 0), (-1, -1), 7),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 7),
        ('LEFTPADDING', (0, 0), (-1, -1), 7),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5)]))
    return t


def bloco_assinatura(spec, W):
    nome = spec.get('assinatura', 'Guilherme Lopes')
    cargo = spec.get('cargo', 'Gerente Administrativo · SAKUMA Agronegócios')
    data = spec.get('data_assinatura') or datetime.date.today().strftime('%d/%m/%Y')
    local = spec.get('local', '')
    corpo = Table([
        [Paragraph(f'{local}, {data}' if local else data,
                   st('d', fontSize=8.4, textColor=CINZA_CL))],
        [Spacer(1, 11*mm)],
        [Paragraph('_' * 34, st('l', fontSize=9, textColor=LINHA))],
        [Paragraph(f'<b>{nome}</b>', ASS)],
        [Paragraph(cargo, st('c', fontSize=8.2, textColor=CINZA_CL))],
    ], colWidths=[76*mm], style=TableStyle([
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
        ('TOPPADDING', (0, 0), (-1, -1), 0),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 1)]))
    t = Table([[corpo]], colWidths=[W])
    t.setStyle(TableStyle([('LEFTPADDING', (0, 0), (-1, -1), 0),
                           ('LINEABOVE', (0, 0), (-1, 0), 0.8, VERDE),
                           ('TOPPADDING', (0, 0), (-1, -1), 6)]))
    return KeepTogether(t)


def construir(spec, saida, logo=None):
    global LOGO, LOGO_AR, RODAPE_TXT, RESPONSAVEL, FUNCAO
    if logo and os.path.exists(logo):
        try:
            from PIL import Image as PILImage
            im = PILImage.open(logo)
            LOGO, LOGO_AR = logo, im.width / im.height
        except Exception:
            LOGO = logo
    RODAPE_TXT = spec.get('rodape', 'SAKUMA Agronegócios')
    globals()['RESPONSAVEL'] = spec.get('assinatura', 'Guilherme Lopes')
    if 'assinatura' in spec: globals()['RESPONSAVEL'] = spec['assinatura']
    globals()['FUNCAO'] = spec['cargo'] if 'cargo' in spec else 'Gerente Administrativo'

    W = A4[0] - 28*mm
    s = [Cabecalho(W, spec['titulo'], spec.get('subtitulo', '')), Spacer(1, 6*mm)]

    for sec in spec.get('secoes', []):
        t = sec.get('tipo')
        if t == 'quebra':
            s.append(PageBreak())
            if sec.get('cabecalho', True):
                s.append(Cabecalho(W, sec.get('titulo', spec['titulo']),
                                   sec.get('subtitulo', '')))
                s.append(Spacer(1, 6*mm))
            continue
        if sec.get('titulo') and t in ('texto', 'tabela', 'barras', 'lista',
                                       'rosca'):
            s.append(Paragraph(sec['titulo'],
                               H1 if sec.get('nivel', 2) == 1 else H2))
        if t == 'kpis':
            s.append(bloco_kpis(sec['itens'], W))
        elif t == 'texto':
            for par in sec.get('paragrafos', []):
                s.append(Paragraph(par, P))
        elif t == 'lista':
            for i, item in enumerate(sec.get('itens', []), 1):
                s.append(Paragraph((f'{i}. ' if sec.get('numerada') else '• ')
                                   + item, P))
        elif t == 'tabela':
            s.append(bloco_tabela(sec, W))
            if sec.get('nota'):
                s.append(Paragraph(sec['nota'], PQ))
        elif t == 'rosca':
            s.append(Rosca(W, sec['fatias'], sec.get('centro_valor'),
                           sec.get('centro_rotulo')))
            if sec.get('nota'):
                s.append(Paragraph(sec['nota'], PQ))
        elif t == 'barras':
            s.append(Barras(W, sec['dados']))
            if sec.get('nota'):
                s.append(Paragraph(sec['nota'], PQ))
        elif t == 'destaque':
            s.append(Spacer(1, 3*mm))
            s.append(KeepTogether(bloco_destaque(sec['titulo'], sec['texto'], W)))
        s.append(Spacer(1, 2*mm))

    if spec.get('assinar', False):
        s.append(Spacer(1, 8*mm))
        s.append(bloco_assinatura(spec, W))

    SimpleDocTemplate(saida, pagesize=A4, leftMargin=14*mm, rightMargin=14*mm,
                      topMargin=12*mm, bottomMargin=18*mm, title=spec['titulo'],
                      author=spec.get('assinatura', 'Guilherme Lopes')).build(
        s, onFirstPage=_rodape, onLaterPages=_rodape)
    return saida


if __name__ == '__main__':
    spec = json.load(open(sys.argv[1], encoding='utf-8'))
    saida = sys.argv[2] if len(sys.argv) > 2 else 'relatorio.pdf'
    logo = sys.argv[3] if len(sys.argv) > 3 else None
    print(construir(spec, saida, logo))
