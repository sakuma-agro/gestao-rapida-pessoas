// jornada-relatorios.js — J5 · os relatórios da competência
//
// REL-DP      Relatório Horas Extras — formato do protótipo 12.7 (25/09/2026):
//             por empregador, com insalubridade, periculosidade, faltas e
//             a parcela do empréstimo na mesma linha
// REL-FAL     Relatório de Faltas — só as informadas ao DP, com as datas
// REL-FAL-TOT Relatório Faltas Totais — todas, compensadas marcadas (uso interno)
// REL-ATE     Relatório de Atestados — períodos e dias, sem motivo
// REL-MES     Horas extras por mês — conferência: uma coluna por mês do fato
//             (o boletim atrasado aparece no mês em que aconteceu), 28/09/2026
// REL-CONF    Marcado × Conferido — o que o funcionário marcou × o que ficou
//             depois da conferência (uso interno), 28/09/2026
// REL-QUAL    Qualidade dos boletins — nota Ruim/Bom/Ótimo, individual ou do
//             destino, por período (uso interno), 28/09/2026
// REL-DP-DET  Detalhado DP — abertura por percentual, intervalo e déficit
// REL-EXT     Extrato individual — dia a dia, com a memória de cálculo
//
// Identidade dos documentos: padrão SAKUMA (verde #84BD00, marrom #744F28,
// cinza #51534A, Arial, sem preto), marca no alto de toda página e a
// assinatura da LOP uma vez só, no fim. Regra do capítulo 9.
//
// Bloqueio técnico: o relatório é sempre de UM destino de DP. Não existe
// caminho neste arquivo que junte destinos diferentes.

import { estado } from './store.js';
import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';
import { acharExcecoes, REGRAS, LIMITE_DIA } from './jornada-excecoes.js';
import { consolidar, descansosDe, formatarHoras, mesCurto } from './jornada-fechamento.js';
import { minParaHHMM } from './jornada-motor.js';
import { valorParaFolha, secaoRelatorioDP } from './jornada-emprestimos.js';

const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const MESES = ['janeiro','fevereiro','março','abril','maio','junho',
               'julho','agosto','setembro','outubro','novembro','dezembro'];

const rotuloComp = c => {
  const [a, m] = c.split('-').map(Number);
  return `${MESES[m - 1]} de ${a}`;
};
const dataBR = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
const cpfBR = c => {
  const d = String(c || '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}` : (c || '');
};

/* ------------------------------------------------------------------
   Moldura do documento — igual em todos os relatórios
   ------------------------------------------------------------------ */

function documento({ titulo, subtitulo, destino, competencia, versao, corpo, assinaturas }) {
  const tarja = versao > 1
    ? `<div class="rel-tarja">VERSÃO ${versao} — substitui a versão anterior desta competência</div>`
    : '';

  return `
  <article class="rel">
    <header class="rel-cabecalho">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo">
        <h1>${esc(titulo)}</h1>
        <p>${esc(subtitulo)}</p>
      </div>
      <div class="rel-comp">
        <span>competência</span>
        <strong>${esc(rotuloComp(competencia))}</strong>
        <span>${esc(destino?.nome || '')}</span>
      </div>
    </header>
    ${tarja}
    ${corpo}
    ${assinaturas ? blocoAssinaturas(assinaturas) : ''}
    <footer class="rel-rodape">
      <img src="img/lop-marca.png" alt="LOP">
      <span class="rel-lop">Inteligência para o agronegócio</span>
    </footer>
  </article>`;
}

const blocoAssinaturas = nomes => `
  <div class="rel-assinaturas">
    ${nomes.map(n => `<div class="rel-assina"><span></span><small>${esc(n)}</small></div>`).join('')}
  </div>`;

/* ------------------------------------------------------------------
   Moldura do protótipo 12.7 (25/09/2026) — Relatório Horas Extras,
   Faltas, Faltas Totais e Atestados. É o formato que o escritório lê
   "de sempre": título no centro, mês por extenso, destino e versão à
   direita, um bloco por empregador + fazenda.
   ------------------------------------------------------------------ */

const MAIUSC = s => String(s || '').toLocaleUpperCase('pt-BR');
const mesRef = c => { const [a, m] = c.split('-').map(Number); return `REFERENTE AO MÊS DE ${MAIUSC(MESES[m - 1])} ${a}`; };
const compCurta = c => { const [a, m] = c.split('-').map(Number); return `${MESES[m - 1]}/${a}`; };

function documentoDP({ titulo, competencia, destino, versao, corpo, assinaturas, interno, classe = '', pagina = '', parte = null }) {
  const tarjaInterna = interno
    ? '<div class="rel-tarja rel-tarja--interna">USO INTERNO — não enviar ao escritório</div>' : '';
  const tarjaVersao = versao > 1
    ? `<div class="rel-tarja">VERSÃO ${versao} — substitui a versão anterior desta competência</div>` : '';
  return `
  <article class="rel rel-dp ${classe}">
    <header class="rel-cabecalho rel-cab-dp">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo">
        <h1>${esc(titulo)}</h1>
        <p>${esc(parte ? `PERÍODO DE ${MAIUSC(parte.rotulo)}` : mesRef(competencia))}</p>${parte ? `
        <p class="rel-parte">${esc(parte.nota)}</p>` : ''}
      </div>
      <div class="rel-comp">${esc(destino?.nome || '')}<br>${interno ? 'uso interno' : `versão ${versao || 1}`}${pagina ? `<br>${esc(pagina)}` : ''}</div>
    </header>
    ${tarjaInterna}${tarjaVersao}
    ${corpo}
    ${assinaturas ? blocoAssinaturas(assinaturas) : ''}
    <footer class="rel-rodape rel-rodape-dp">
      <span class="rel-pe">${esc(titulo.charAt(0) + titulo.slice(1).toLocaleLowerCase('pt-BR'))} · ${esc(parte ? parte.rotulo : compCurta(competencia))} · ${esc(destino?.nome || '')} · ${interno ? 'uso interno' : `versão ${versao || 1}`}</span>
      <img src="img/lop-marca.png" alt="LOP">
      <span class="rel-lop">Inteligência para o agronegócio</span>
    </footer>
  </article>`;
}

/** Linhas do consolidado agrupadas por unidade (empregador + fazenda), em ordem alfabética. */
function porEmpregador(c, filtro = () => true) {
  return c.unidades.map(u => {
    const linhas = c.linhas.filter(l => l.unidade?.id === u.id && filtro(l))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const emp = jd.empregadorDe(u)?.nome || '';
    const faz = jd.fazendaDe(u)?.nome || '';
    const rotulo = 'EMPREGADOR: ' + MAIUSC([emp, faz].filter(Boolean).join(' — ') || jd.nomeUnidade(u));
    return { u, rotulo, linhas };
  }).filter(g => g.linhas.length)
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
}
const blocoEmp = t => `<p class="rel-emp">${esc(t)}</p>`;
const assinaturasDP = ['Gerente de Campo', 'Gerente Administrativo', 'Analista Administrativo'];
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/* ------------------------------------------------------------------
   REL-DP — Relatório Horas Extras (protótipo 12.7, decisão de 25/09/2026)
   Colunas: Funcionário · Horas extras · Insalubridade · Periculosidade 30%
   · Faltas justif. · Faltas não justif. · Atestado (dias, desde 03/11/2026)
   · Saldo devedor (parcela do mês).
   03/11/2026: falta abatida (compensada com horas extras ou com horas
   guardadas) não sai no relatório do DP — nem justificada nem não justificada.
   ------------------------------------------------------------------ */

/* 27/10/2026: o Relatório Horas Extras mostra cada funcionário só a partir
   da data do registro (admissão). Os dias anteriores saem no relatório
   "Horas extras antes do registro" (relatorioAntesRegistro), mesmo formato,
   uso interno. Os dois saem desta função, com o recorte do consolidar. */
const diaAntes = iso => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

export function relatorioAntesRegistro(competencia, destinoId) {
  return relatorioDP(competencia, destinoId, { antes: true });
}

/* Dezembro/2026 sai em dois relatórios (23/12/2026, pedido dele): 01 a 15 e
   16 a 31. Sem `periodo`, vêm os dois, um depois do outro. Adicionais e saldo
   devedor são do mês: só no segundo, para não pagar nem descontar em dobro. */
/* `complementar` (23/12/2026): mesmo relatório, com as horas abertas em folha
   mensal (dentro da regra) e folha complementar (excedente), sempre as duas no
   mesmo documento: o DP recebe o mês completo. Sem subtotal nem total (pedido dele). A folha complementar é oficial, informada no eSocial. */
export function relatorioDP(competencia, destinoId, { antes = false, periodo = null, complementar = false } = {}) {
  const partes = antes ? null : escala.periodosDe(competencia);
  if (partes && !periodo) return partes.map((p, i) => {
    const html = relatorioDP(competencia, destinoId, { periodo: p.k, complementar });
    return i ? html.replace('class="rel rel-dp rel-paisagem', 'class="rel rel-dp folha2 rel-paisagem') : html;
  }).join('');
  const c = consolidar(competencia, destinoId, { recorte: antes ? 'antes' : 'registrado', periodo });
  const primeira = c.parte?.k === 'a';
  const TITULO = antes ? 'RELATÓRIO HORAS EXTRAS ANTES DO REGISTRO' : complementar ? 'RELATÓRIO HORAS EXTRAS — FOLHA MENSAL E COMPLEMENTAR' : 'RELATÓRIO HORAS EXTRAS';
  const inicioComp = competencia.slice(0, 7) + '-01';
  // Período de cada pessoa: antes → 1º dia do mês até a véspera do registro;
  // registrado no mês → do registro ao fim do mês.
  const periodoDe = l => antes
    ? `${dataBR(inicioComp)} a ${dataBR(diaAntes(l.admissao))}`
    : l.registroNoMes ? `registro em ${dataBR(l.admissao)} — lançamentos a partir dessa data` : '';
  const fmt = c.destino?.formato_horas || 'decimal';
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const h = m => m ? formatarHoras(m, fmt) : '';

  /* 28/09/2026: uma folha por CAEPF (raiz de 9 dígitos), em paisagem. No DP 1
     o Lote 35 (001.141591) sai numa folha — Massato e Fabio — e Faca, Morro
     Branco e Três Riachos (004.143000) na outra. Unidade sem CAEPF: folha própria. */
  const raiz = u => String(u?.caepf || '').replace(/\D/g, '').slice(0, 9) || 'sem';
  const paginas = [];
  for (const g of porEmpregador(c)) {
    const k = raiz(g.u);
    let p = paginas.find(x => x.k === k);
    if (!p) paginas.push(p = { k, grupos: [], caepf: g.u?.caepf || '' });
    p.grupos.push(g);
  }
  paginas.sort((a, b) => (a.k === 'sem') - (b.k === 'sem') || a.k.localeCompare(b.k));

  // I e P com caixinha e o nome por extenso, pequeno, no cabeçalho (23/12/2026, pedido dele). De 01 a 15/12
  // os adicionais não se aplicam (são do mês, saem no segundo): traço, não caixa vazia.
  const caixa = sim => primeira ? '—' : `<span class="rel-caixa">${sim ? '✓' : ''}</span>`;
  const tabela = g => `
      ${blocoEmp(g.rotulo)}
      <table class="rel-tabela rel-tabela-dp rel-he${complementar ? ' rel-compl' : ''}">
        ${complementar ? `<colgroup><col style="width:19%">${[9.5, 5.5, 5.5, 9.5, 5.5, 5.5, 7.5, 7.5, 6.5, 6.5, 6, 6].map(w => `<col style="width:${w}%">`).join('')}</colgroup>
          <thead><tr><th rowspan="2">Funcionário</th><th class="rel-c" colspan="3">Folha mensal<br><span style="font-weight:400">até 10 h por dia</span></th>
          <th class="rel-c rel-exc" colspan="3">Folha complementar<br><span style="font-weight:400">acima de 10 h no dia e 7º dia</span></th><th class="rel-c" colspan="2">A pagar</th>${['Faltas justif.', 'Faltas não just.', 'Atest. (dias)', 'Saldo devedor'].map(t => `<th class="rel-c" rowspan="2">${t}</th>`).join('')}</tr>
          <tr>${['Descanso trabalhado<br><span style="font-weight:400">dias de 8h30 a 100%</span>', '50%', '100%', 'Descanso trabalhado<br><span style="font-weight:400">dias de 8h30 a 100%</span>', '50%', '100%'].map((t, i) => `<th class="rel-c${i > 2 ? ' rel-exc' : ''}">${t}</th>`).join('')}<th class="rel-c rel-ip">I<small>Insalubridade</small></th><th class="rel-c rel-ip">P<small>Periculosidade</small></th></tr></thead>` : `<thead><tr>
          <th>Funcionário</th>${antes ? '<th class="rel-c" title="Dias com lançamento de segunda a sábado, fora feriado, falta e atestado">Diárias</th>' : ''}<th class="rel-c">Horas extras 50%</th><th class="rel-c">Horas extras 100%<br><span style="font-weight:400">descanso e feriado</span></th><th class="rel-c">Total de horas</th>
          <th class="rel-c rel-justo">Insalubridade</th><th class="rel-c rel-justo">Periculosidade 30%</th>
          <th class="rel-c">Faltas justif.</th><th class="rel-c">Faltas não justif.</th><th class="rel-c" title="Dias com boletim do tipo Atestado no período">Atestado (dias)</th>
          ${antes ? '' : '<th class="rel-c">Saldo devedor</th>'}
        </tr></thead>`}
        <tbody>${g.linhas.map(l => {
          const parcela = antes || primeira ? 0 : valorParaFolha(l.vinculo.funcionario_id, competencia);
          const per = periodoDe(l);
          return `<tr>
          <td>${esc(l.nome)}${per ? `<br><span class="rel-mini rel-obs">${esc(per)}</span>` : ''}</td>
          ${antes ? `<td class="rel-c"><b>${l.diarias || ''}</b></td>` : ''}${complementar
            ? (s => [s.dias || '', h(s.d50), h(s.d100), s.diasX || '', h(s.x50), h(s.x100)].map((v, i) => `<td class="rel-c${i > 2 ? ' rel-exc' : ''}">${v}</td>`).join(''))(separarExcedente(l, competencia, c.parte))
            : `<td class="rel-c">${h(l.minPagar50)}</td><td class="rel-c">${h(l.minPagar100)}</td><td class="rel-c"><b>${h(l.minExtraPagar)}</b></td>`}
          <td class="rel-c">${complementar ? caixa(l.insalubridadePagar) : l.insalubridadePagar && !primeira ? 'PAGAR' : ''}</td>
          <td class="rel-c">${complementar ? caixa(l.periculosidade) : l.periculosidade && !primeira ? 'PAGAR' : ''}</td>
          <td class="rel-c">${Math.max(0, l.faltasJ.length - l.faltasJComp.length) || ''}${l.faltasJDesc.length ? `<br><span class="rel-mini">${l.faltasJDesc.length} a descontar</span>` : ''}</td>
          <td class="rel-c">${l.faltasInformadas || ''}</td>
          <td class="rel-c">${l.diasAtestado || ''}</td>
          ${antes ? '' : `<td class="rel-c">${parcela > 0.004 ? brl(parcela) : ''}</td>`}
        </tr>`; }).join('')}</tbody>
      </table>`;

  /* 03/11/2026: a nota "* Inclui horas do mês anterior" (e o * e a obs. na
     linha) saiu deste relatório a pedido dele. As horas continuam somadas no
     total; a abertura fica no relatório próprio relatorioMesAnterior. */
  const nota = () => '';

  const notaParte = primeira ? '<p class="rel-nota">Insalubridade, periculosidade e saldo devedor são do mês inteiro e estão no relatório de 16 a 31/12.</p>' : '';
  const notaAntes = antes ? `<p class="rel-nota">Só os dias trabalhados antes da data do registro (admissão). A partir do registro, as horas estão no Relatório Horas Extras. Diárias: dias com lançamento de segunda a sábado — domingo e feriado entram inteiros nas horas extras; falta e atestado não contam.</p>` : '';

  if (!paginas.length) return documentoDP({
    titulo: TITULO, competencia, destino: c.destino, classe: 'rel-paisagem', interno: antes, parte: c.parte,
    versao: comp?.versao || 1, assinaturas: null,
    corpo: `<p class="rel-vazio">${antes ? 'Nenhum lançamento antes da data do registro neste mês.' : 'Nenhum funcionário com vínculo neste destino.'}</p>`,
  });

  return paginas.map((p, i) => documentoDP({
    titulo: TITULO, competencia, destino: c.destino, interno: antes, parte: c.parte,
    classe: 'rel-paisagem' + (i ? ' folha2' : ''),
    pagina: `${p.k === 'sem' ? 'sem CAEPF' : `CAEPF ${p.k.slice(0, 3)}.${p.k.slice(3)}`}${paginas.length > 1 ? ` · folha ${i + 1} de ${paginas.length}` : ''}`,
    versao: comp?.versao || 1,
    corpo: p.grupos.map(tabela).join('') + nota(p.grupos.flatMap(g => g.linhas)) + notaAntes + notaParte,
    assinaturas: assinaturasDP,
  })).join('');
}

/* ------------------------------------------------------------------
   REL-DESC — Relatório de Descansos (23/12/2026). Vai ao DP junto com o
   Relatório Horas Extras: descansos trabalhados (a 100%) e trocados.
   ------------------------------------------------------------------ */
export function relatorioDescansos(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const fmt = c.destino?.formato_horas || 'decimal';
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const h = m => m ? formatarHoras(m, fmt) : '—';
  const { trabalhados, trocados } = descansosDe(c);
  const nd = d => escala.NOMES[escala.dow(d)];
  const cel = v => `<td class="rel-c">${esc(v)}</td>`;
  const corpo = porEmpregador(c).map(g => {
    const a = trabalhados.filter(x => x.unidadeId === g.u.id), b = trocados.filter(x => x.unidadeId === g.u.id);
    if (!a.length && !b.length) return '';
    return blocoEmp(g.rotulo) + (a.length ? `<p class="rel-nota"><b>Descansos trabalhados, pagos a 100%</b></p>
      <table class="rel-tabela rel-tabela-dp"><thead><tr><th>Funcionário</th>${['Data', 'Dia', 'Horário', 'Trabalhou', 'Horas 100%', 'Motivo'].map(t => `<th class="rel-c">${t}</th>`).join('')}</tr></thead>
      <tbody>${a.map(x => `<tr><td>${esc(x.nome)}</td>${cel(dataBR(x.data))}${cel(nd(x.data))}${cel(x.horarios.join(' e '))}${cel(h(x.trabalhou))}
        <td class="rel-c"><b>${h(x.pagar)}</b>${x.trabalhou >= x.minDia * x.corte ? '<br><span class="rel-mini">dia dobrado</span>' : ''}</td>${cel(x.texto)}</tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">Total</td><td class="rel-c">${h(a.reduce((s, x) => s + x.pagar, 0))}</td><td></td></tr></tfoot></table>` : '')
      + (b.length ? `<p class="rel-nota"><b>Descansos trocados, sem pagamento a 100%</b></p>
      <table class="rel-tabela rel-tabela-dp"><thead><tr><th>Funcionário</th>${['Trabalhou em', 'Dia', 'Descansou em', 'Dia', 'Extra 50%'].map(t => `<th class="rel-c">${t}</th>`).join('')}</tr></thead>
      <tbody>${b.map(x => `<tr><td>${esc(x.nome)}</td>${cel(dataBR(x.data))}${cel(nd(x.data))}${cel(dataBR(x.com))}${cel(nd(x.com))}${cel(h(x.extra))}</tr>`).join('')}</tbody></table>` : '');
  }).join('');
  return documentoDP({
    titulo: 'RELATÓRIO DE DESCANSOS', competencia, destino: c.destino, versao: comp?.versao || 1, classe: 'rel-paisagem', assinaturas: null,
    corpo: corpo ? corpo + '<p class="rel-nota">As horas a 100% já estão no Relatório Horas Extras. Descanso trabalhado: menos de 50% do dia, pagas as horas; de 50% para cima, o dia inteiro (8h30) dobrado, mais o que passar de 8 h trabalhadas. Feriados não entram aqui.</p>'
      : '<p class="rel-vazio">Nenhum descanso trabalhado ou trocado nesta competência.</p>',
  });
}

/* ------------------------------------------------------------------
   REL-EXC — Exceções da escala (23/12/2026, pedido dele): onde a escala
   estourou, para melhorar a escala. Uso interno. Não mexe em pagamento: as
   horas continuam inteiras no Relatório Horas Extras.
   ------------------------------------------------------------------ */
/* Separa o mês em "até 10 h por dia" e "excedente" (23/12/2026, regra dele):
   • descanso trabalhado sem troca: conta como 1 DIA (8h30 a 100%, o dia dobrado),
     não como hora extra; o que passar de 8 h trabalhadas, até 10 h, é extra 100%;
   • trabalhou sábado E domingo sem troca: o domingo (7º dia) vai inteiro ao excedente;
   • menos de 50% do dia no descanso: só as horas, a 100%;
   • acima de 10 h no dia, qualquer dia: excedente.
   d50 + d100 + dias × 8h30 + x50 + x100 + diasX × 8h30 é sempre o total do Relatório Horas Extras. */
function separarExcedente(l, competencia, parte = null) {
  const porDia = new Map();
  for (const b of jd.dados.boletins) {
    if (b.funcionario_id !== l.vinculo.funcionario_id || b.competencia !== competencia || b.situacao === 'cancelado') continue;
    if (l.admissao && b.data_fato < l.admissao) continue;
    if (parte && (b.data_fato < escala.INICIO ? 'a' : 'b') !== parte.k) continue;
    const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id);
    if (!a) continue;
    const d = porDia.get(b.data_fato) || { trab: 0, e50: 0, e100: 0, estado: null };
    d.trab += a.min_trabalhados || 0; d.e50 += a.min_extra_50 || 0; d.e100 += a.min_extra_100 || 0;
    d.estado = a.parametros?._descanso?.estado || d.estado; d.setimo = d.setimo || !!a.parametros?._descanso?.setimo;
    porDia.set(b.data_fato, d);
  }
  const u = l.unidade, mun = jd.fazendaDe(u)?.municipio;
  let x50 = 0, x100 = 0, dias = 0, diasX = 0;
  for (const [data, d] of porDia) {
    const passou = Math.max(0, d.trab - LIMITE_DIA);
    const feriado = !!jd.feriadoEm(data, mun, u?.destino_id);
    const inteiro = !feriado && d.estado === 'trabalhado' && d.trab >= escala.MIN_DIA * escala.CORTE;
    // 7º dia: o segundo descanso trabalhado da mesma semana (não sobrou nenhum).
    const setimo = !feriado && d.estado === 'trabalhado' && (d.setimo
      || (escala.semanaDe(data).some(x => x < data && porDia.get(x)?.estado === 'trabalhado')
        && escala.semanaDe(data).slice(5).every(x => porDia.has(x))));
    x50 += Math.min(d.e50, passou);
    if (setimo) { if (inteiro) diasX++; x100 += Math.max(0, d.e100 - (inteiro ? escala.MIN_DIA : 0)); }
    else { if (inteiro) dias++; x100 += Math.min(d.e100, Math.max(0, passou - d.e50)); }
  }
  // Nunca passa do que o mês paga (déficit e horas guardadas já descontados).
  const D = escala.MIN_DIA;
  x50 = Math.min(x50, l.minPagar50);
  diasX = Math.min(diasX, Math.floor(l.minPagar100 / D));
  x100 = Math.min(x100, l.minPagar100 - diasX * D);
  const resto = l.minPagar100 - diasX * D - x100;
  dias = Math.min(dias, Math.floor(resto / D));
  return { x50, x100, dias, diasX, d50: l.minPagar50 - x50, d100: resto - dias * D,
    dentro: l.minPagar50 - x50 + resto, fora: x50 + x100 + diasX * D, total: l.minExtraPagar };
}
/* ------------------------------------------------------------------
   PONTO 1 e PONTO 2 (30/12/2026, regra dele) — substitui a "Folha mensal e
   complementar" no Fechamento. Vale do dia 16/12/2026 em diante.
   • Ponto 1: segunda a sexta. Extras a 50% até 30 h no mês, feriado de dia de
     semana a 100%, faltas, atestado, insalubridade, periculosidade e saldo devedor.
   • Ponto 2 (folha complementar): o que passar de 30 h a 50% e todo descanso
     trabalhado (sábado, domingo ou o marcado) — em dias, mais o que passar de 8 h
     a 100%. Menos de 50% do dia: só as horas, a 100%. Feriado no fim de semana também.
   Sábado trocado com um descanso da semana é dia normal: fica no Ponto 1.
   Os dois saem sempre no MESMO documento: o DP recebe o mês completo.
   Ponto 1 + Ponto 2 = Relatório Horas Extras.
   ------------------------------------------------------------------ */
export function separarPontos(l, competencia, parte = null) {
  const D = escala.MIN_DIA;
  const mun = jd.fazendaDe(l.unidade)?.municipio;
  const porDia = new Map();
  for (const b of jd.dados.boletins) {
    if (b.funcionario_id !== l.vinculo.funcionario_id || b.competencia !== competencia || b.situacao === 'cancelado') continue;
    if (l.admissao && b.data_fato < l.admissao) continue;
    if (parte && (b.data_fato < escala.INICIO ? 'a' : 'b') !== parte.k) continue;
    const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id);
    if (!a) continue;
    const d = porDia.get(b.data_fato) || { trab: 0, e100: 0, estado: null };
    d.trab += a.min_trabalhados || 0; d.e100 += a.min_extra_100 || 0;
    d.estado = a.parametros?._descanso?.estado || d.estado;
    porDia.set(b.data_fato, d);
  }
  let dias = 0, h100 = 0;
  for (const [data, d] of porDia) {
    const feriado = !!jd.feriadoEm(data, mun, l.unidade?.destino_id);
    if (!(d.estado === 'trabalhado' || (escala.vale(data) && escala.fimDeSemana(data)))) continue;
    const inteiro = !feriado && d.estado === 'trabalhado' && d.trab >= D * escala.CORTE && d.e100 >= D;
    if (inteiro) dias++;
    h100 += d.e100 - (inteiro ? D : 0);
  }
  // Nunca passa do que o mês paga (déficit e horas guardadas já descontados).
  dias = Math.min(dias, Math.floor(l.minPagar100 / D));
  h100 = Math.min(h100, l.minPagar100 - dias * D);
  const p1_50 = Math.min(l.minPagar50, escala.TETO_PONTO1);
  return { p1_50, p1_100: l.minPagar100 - dias * D - h100, dias, p2_50: l.minPagar50 - p1_50, p2_100: h100 };
}

export function relatorioPontos(competencia, destinoId) {
  const partes = escala.periodosDe(competencia);
  const c = consolidar(competencia, destinoId, { periodo: partes ? 'b' : null });
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const h = m => m ? formatarHoras(m, c.destino?.formato_horas || 'decimal') : '';
  const base = { competencia, destino: c.destino, versao: comp?.versao || 1, classe: 'rel-paisagem' };
  if (!partes && !escala.vale(competencia)) return documentoDP({ ...base, titulo: 'PONTO 1 E PONTO 2', assinaturas: null,
    corpo: '<p class="rel-vazio">O Ponto 1 e o Ponto 2 valem a partir de 16/12/2026. Para este mês, use o Relatório Horas Extras.</p>' });

  const parte = nota => ({ rotulo: c.parte?.rotulo || compCurta(competencia), nota });
  const caixa = sim => `<span class="rel-caixa">${sim ? '✓' : ''}</span>`;
  const sub = (t, s) => `${t}<br><span style="font-weight:400">${s}</span>`;
  const cab = (cols, larg) => `<colgroup>${larg.map(w => `<col style="width:${w}%">`).join('')}</colgroup><thead><tr><th>Funcionário</th>${cols.map(t => `<th class="rel-c">${t}</th>`).join('')}</tr></thead>`;
  const cel = v => `<td class="rel-c">${v}</td>`;
  const raiz = u => String(u?.caepf || '').replace(/\D/g, '').slice(0, 9) || 'sem';
  // Uma folha por CAEPF, como no Relatório Horas Extras.
  const folhas = grupos => {
    const m = new Map();
    for (const g of grupos) m.set(raiz(g.u), [...(m.get(raiz(g.u)) || []), g]);
    return [...m].sort((a, b) => (a[0] === 'sem') - (b[0] === 'sem') || a[0].localeCompare(b[0]));
  };
  const sep = new Map(c.linhas.map(l => [l, separarPontos(l, competencia, c.parte)]));

  const t1 = g => `${blocoEmp(g.rotulo)}<table class="rel-tabela rel-tabela-dp rel-he rel-compl">${cab([
    sub('Horas extras 50%', 'até 30 h no mês'), sub('Horas extras 100%', 'feriado'), 'Insalubridade', 'Periculosidade 30%', 'Faltas justif.', 'Faltas não justif.', 'Atestado (dias)', 'Saldo devedor',
  ], [27, 10, 10, 10, 10, 8, 8, 8, 9])}<tbody>${g.linhas.map(l => {
    const s = sep.get(l), parcela = valorParaFolha(l.vinculo.funcionario_id, competencia);
    return `<tr><td>${esc(l.nome)}${l.registroNoMes && (!c.parte || l.admissao > c.parte.ini) ? `<br><span class="rel-mini rel-obs">registro em ${dataBR(l.admissao)} — lançamentos a partir dessa data</span>` : ''}</td>
      ${cel(h(s.p1_50))}${cel(h(s.p1_100))}${cel(caixa(l.insalubridadePagar))}${cel(caixa(l.periculosidade))}
      ${cel((Math.max(0, l.faltasJ.length - l.faltasJComp.length) || '') + (l.faltasJDesc.length ? `<br><span class="rel-mini">${l.faltasJDesc.length} a descontar</span>` : ''))}
      ${cel(l.faltasInformadas || '')}${cel(l.diasAtestado || '')}${cel(parcela > 0.004 ? brl(parcela) : '')}</tr>`;
  }).join('')}</tbody></table>`;

  const t2 = g => `${blocoEmp(g.rotulo)}<table class="rel-tabela rel-tabela-dp rel-he rel-compl">${cab([
    sub('Descanso trabalhado', 'dias'), sub('Horas extras 50%', 'acima de 30 h no mês'), sub('Horas extras 100%', 'no dia de descanso'),
  ], [40, 20, 20, 20])}<tbody>${g.linhas.map(l => {
    const s = sep.get(l);
    return `<tr><td>${esc(l.nome)}</td>${cel(s.dias || '')}${cel(h(s.p2_50))}${cel(h(s.p2_100))}</tr>`;
  }).join('')}</tbody></table>`;

  const f1 = folhas(porEmpregador(c));
  const f2 = folhas(porEmpregador(c, l => { const s = sep.get(l); return s.dias || s.p2_50 || s.p2_100; }));
  const total = f1.length + Math.max(1, f2.length);
  let n = 0;
  const pagina = k => `${k ? (k === 'sem' ? 'sem CAEPF' : `CAEPF ${k.slice(0, 3)}.${k.slice(3)}`) + ' · ' : ''}folha ${++n} de ${total}`;
  const doc = (x, k, corpo) => { const p = pagina(k); return documentoDP({ ...base, ...x, pagina: p, corpo, assinaturas: assinaturasDP, classe: base.classe + (n > 1 ? ' folha2' : '') + (x.cinza ? ' rel-cinza' : '') }); };
  const P1 = { titulo: 'PONTO 1 — SEGUNDA A SEXTA', parte: parte('folha mensal · continua no Ponto 2') };
  const P2 = { titulo: 'PONTO 2 — EXCEDENTE E DESCANSO TRABALHADO', parte: parte('folha complementar · 1 dia de descanso = 8h30 a 100%'), cinza: true };
  return f1.map(([k, gs]) => doc(P1, k, gs.map(t1).join(''))).join('')
    + (f2.length ? f2.map(([k, gs]) => doc(P2, k, gs.map(t2).join(''))).join('')
      : doc(P2, '', '<p class="rel-vazio">Nada no Ponto 2 neste período.</p>'));
}
const NOTA_TOTAL = 'Relatório 1 + Relatório 2 = total de horas extras do mês, igual ao Relatório Horas Extras.';

/* Relatório 1 — horas dentro da regra. */
export function relatorioDentroDaRegra(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const h = m => m ? formatarHoras(m, c.destino?.formato_horas || 'decimal') : '—';
  const corpo = porEmpregador(c).map(g => `${blocoEmp(g.rotulo)}<table class="rel-tabela rel-tabela-dp rel-he"><thead><tr><th>Funcionário</th>
      <th class="rel-c">Descanso trabalhado<br><span style="font-weight:400">dias de 8h30</span></th><th class="rel-c">Horas extras 50%<br><span style="font-weight:400">dentro da regra</span></th><th class="rel-c">Horas extras 100%<br><span style="font-weight:400">dentro da regra</span></th>
      <th class="rel-c">Subtotal</th><th class="rel-c">Excedente<br><span style="font-weight:400">ver relatório 2</span></th><th class="rel-c">Total do mês<br><span style="font-weight:400">1 + 2</span></th></tr></thead>
    <tbody>${g.linhas.map(l => { const s = separarExcedente(l, competencia); return `<tr><td>${esc(l.nome)}</td><td class="rel-c">${s.dias || '—'}</td><td class="rel-c">${h(s.d50)}</td><td class="rel-c">${h(s.d100)}</td>
      <td class="rel-c"><b>${h(s.dentro)}</b></td><td class="rel-c">${h(s.fora)}</td><td class="rel-c"><b>${h(s.total)}</b></td></tr>`; }).join('')}</tbody></table>`).join('');
  return documentoDP({
    titulo: 'RELATÓRIO 1 — HORAS DENTRO DA REGRA', competencia, destino: c.destino, classe: 'rel-paisagem', interno: true, assinaturas: null,
    corpo: (corpo || '<p class="rel-vazio">Nenhum funcionário neste destino.</p>') + `<p class="rel-nota">Até 10 h por dia. O descanso trabalhado entra como dia e está no subtotal; a falta do descanso na semana aparece no relatório 2. ${NOTA_TOTAL}</p>`,
  });
}

/* Relatório 2 — excedente e exceções. */
export async function relatorioExcecoes(competencia, destinoId) {
  const ini = competencia.slice(0, 7) + '-01';
  const fim = new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7), 0)).toISOString().slice(0, 10);
  // Quatro semanas antes: a semana e a sequência de dias podem atravessar o mês.
  const de = escala.somar(escala.semanaDe(ini)[0], -28), ate = escala.semanaDe(fim)[6];
  await jd.carregarEntregas(de, ate).catch(() => {});
  const fora = new Set(['FALTA', 'FALTAJ', 'ATESTADO']);
  const boletins = (await jd.boletinsComTipo(de, ate)).filter(b => b.situacao !== 'cancelado'
    && !fora.has(jd.dados.tipos.find(t => t.id === b.tipo_id)?.codigo));
  const c = consolidar(competencia, destinoId, { recorte: 'todos' });
  const pessoas = c.linhas.map(l => ({ id: l.vinculo.funcionario_id, nome: l.nome, unidadeId: l.unidade?.id, admissao: l.admissao }));
  const marcas = Object.fromEntries(jd.dados.bolEntregas.map(x => [x.funcionario_id + '|' + x.data, x.situacao]));
  const hoje = new Date();
  const ontem = escala.somar(`${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`, -1);
  const lista = acharExcecoes({ pessoas, boletins, marcas, ini, fim, ate: ontem });

  const resumo = `<p class="rel-resumo-exc">${Object.entries(REGRAS).map(([k, r]) => `${esc(r)}: <b>${lista.filter(x => x.regra === k).length}</b>`).join(' · ')}</p>`;
  const reg = consolidar(competencia, destinoId);
  const h = m => m ? formatarHoras(m, c.destino?.formato_horas || 'decimal') : '—';
  const exc = new Map(reg.linhas.map(l => [l.vinculo.funcionario_id, separarExcedente(l, competencia)]));
  const horasExc = porEmpregador(reg, l => { const s = exc.get(l.vinculo.funcionario_id); return s.fora > 0; }).map(g => `${blocoEmp(g.rotulo)}
    <table class="rel-tabela rel-tabela-dp rel-he"><thead><tr><th>Funcionário</th><th class="rel-c">7º dia trabalhado<br><span style="font-weight:400">dias de 8h30</span></th><th class="rel-c">Excedente 50%<br><span style="font-weight:400">acima de 10 h no dia</span></th>
      <th class="rel-c">Excedente 100%<br><span style="font-weight:400">descanso, 7º dia e feriado</span></th><th class="rel-c">Total excedente</th><th class="rel-c">Dentro da regra<br><span style="font-weight:400">ver relatório 1</span></th><th class="rel-c">Total do mês<br><span style="font-weight:400">1 + 2</span></th></tr></thead>
    <tbody>${g.linhas.map(l => { const s = exc.get(l.vinculo.funcionario_id); return `<tr><td>${esc(l.nome)}</td><td class="rel-c">${s.diasX || '—'}</td><td class="rel-c">${h(s.x50)}</td><td class="rel-c">${h(s.x100)}</td>
      <td class="rel-c"><b>${h(s.fora)}</b></td><td class="rel-c">${h(s.dentro)}</td><td class="rel-c"><b>${h(s.total)}</b></td></tr>`; }).join('')}</tbody></table>`).join('');
  const corpo = porEmpregador(c, l => lista.some(x => x.id === l.vinculo.funcionario_id)).map(g => {
    const linhas = lista.filter(x => x.unidadeId === g.u.id);
    return `${blocoEmp(g.rotulo)}<table class="rel-tabela rel-tabela-dp"><thead><tr><th>Funcionário</th><th>Regra que estourou</th>
      <th class="rel-c">Quando</th><th>Quanto passou</th><th>O que ajustar na escala</th></tr></thead><tbody>${linhas.map((x, i) => {
        const n = linhas.filter(y => y.id === x.id).length;
        return `<tr>${linhas[i - 1]?.id === x.id ? '' : `<td rowspan="${n}">${esc(x.nome)}</td>`}<td>${esc(REGRAS[x.regra])}</td>
        <td class="rel-c">${esc(x.quando)}</td><td><b>${esc(x.passou)}</b></td><td>${esc(x.ajuste)}</td></tr>`; }).join('')}</tbody></table>`;
  }).join('');
  return documentoDP({
    titulo: 'RELATÓRIO 2 — EXCEDENTE DA ESCALA', competencia, destino: c.destino, classe: 'rel-paisagem rel-cinza', interno: true, assinaturas: null,
    corpo: corpo || horasExc ? resumo + horasExc + (corpo ? '<h2 class="rel-unidade">O que melhorar na escala</h2>' + corpo : '') + `<p class="rel-nota">${NOTA_TOTAL}
      Só entram semanas já terminadas. Descanso em dia de semana conta quando está marcado em Boletins diários.</p>`
      : '<p class="rel-vazio">Nenhuma exceção na escala deste mês.</p>',
  });
}

/* ------------------------------------------------------------------
   REL-ANT — Horas do mês anterior (03/11/2026). Só os boletins de
   competência anterior lançados depois do fechamento daquele mês e pagos
   nesta competência. Antes era a nota "* Inclui horas do mês anterior" no
   Relatório Horas Extras; agora é um relatório à parte.
   ------------------------------------------------------------------ */

export function relatorioMesAnterior(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const fmt = c.destino?.formato_horas || 'decimal';
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const h = m => m ? formatarHoras(m, fmt) : '—';
  const temHoras = l => l.atrasados.some(x => x.extra);
  const grupos = porEmpregador(c, temHoras);
  let total = 0;

  const corpo = grupos.map(g => {
    const linhas = g.linhas.flatMap(l => l.atrasados.filter(x => x.extra)
      .sort((a, b) => a.data.localeCompare(b.data)).map((x, i, arr) => ({ l, x, primeira: i === 0, n: arr.length })));
    const soma = linhas.reduce((s, r) => s + r.x.extra, 0);
    total += soma;
    return `
      ${blocoEmp(g.rotulo)}
      <table class="rel-tabela rel-tabela-dp">
        <thead><tr>
          <th>Funcionário</th><th class="rel-c">Data do boletim</th><th class="rel-c">Mês do fato</th>
          <th class="rel-num">Horas extras</th><th class="rel-num">Total do funcionário</th>
        </tr></thead>
        <tbody>${linhas.map(({ l, x, primeira, n }) => `<tr>
          ${primeira ? `<td rowspan="${n}">${esc(l.nome)}</td>` : ''}
          <td class="rel-c">${dataBR(x.data)}</td>
          <td class="rel-c">${esc(compCurta(x.origem))}</td>
          <td class="rel-num">${h(x.extra)}</td>
          ${primeira ? `<td class="rel-num" rowspan="${n}"><b>${h(l.atrasados.reduce((s, y) => s + y.extra, 0))}</b></td>` : ''}
        </tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="4">Total</td><td class="rel-num">${h(soma)}</td></tr></tfoot>
      </table>`;
  }).join('');

  return documentoDP({
    titulo: 'RELATÓRIO HORAS DO MÊS ANTERIOR', competencia, destino: c.destino,
    versao: comp?.versao || 1,
    corpo: corpo
      ? corpo + `<p class="rel-nota">Boletins de mês anterior lançados depois do fechamento daquele mês e pagos em ${esc(compCurta(competencia))}. Essas horas já estão somadas no Relatório Horas Extras${grupos.length > 1 ? ` — total geral: ${h(total)}` : ''}.</p>`
      : `<p class="rel-vazio">Nenhuma hora de mês anterior paga nesta competência.</p>`,
    assinaturas: null,
  });
}

/* ------------------------------------------------------------------
   REL-MES — Horas extras por mês (28/09/2026). Conferência do boletim
   atrasado: uma coluna por mês do fato, o total é o que o Relatório
   Horas Extras manda pagar nesta competência.
   ------------------------------------------------------------------ */

export function relatorioPorMes(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const fmt = c.destino?.formato_horas || 'decimal';
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const h = m => m ? formatarHoras(m, fmt) : '—';

  const meses = [...new Set(c.linhas.flatMap(l => Object.keys(l.porMes)))].sort();
  if (!meses.includes(competencia)) meses.push(competencia);
  const grupos = porEmpregador(c);
  const soma = (ls, k) => ls.reduce((s, l) => s + (l.porMes[k] || 0), 0);

  const corpo = grupos.map(g => `
      ${blocoEmp(g.rotulo)}
      <table class="rel-tabela rel-tabela-dp">
        <thead><tr><th>Funcionário</th>
          ${meses.map(m => `<th class="rel-num">${esc(mesCurto(m))}${m < competencia ? '<br><span style="font-weight:400">anterior</span>' : ''}</th>`).join('')}
          <th class="rel-num">Total a pagar</th></tr></thead>
        <tbody>${g.linhas.map(l => `<tr><td>${esc(l.nome)}</td>
          ${meses.map(m => `<td class="rel-num">${h(l.porMes[m])}</td>`).join('')}
          <td class="rel-num"><b>${h(l.minExtraPagar)}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td>
          ${meses.map(m => `<td class="rel-num">${h(soma(g.linhas, m))}</td>`).join('')}
          <td class="rel-num">${h(g.linhas.reduce((s, l) => s + l.minExtraPagar, 0))}</td></tr></tfoot>
      </table>`).join('') || '<p class="rel-vazio">Nenhum funcionário com vínculo neste destino.</p>';

  const detalhe = c.linhas.flatMap(l => l.atrasados.map(x => ({ l, x })));
  const nota = detalhe.length
    ? `<div class="rel-resumo"><b>Boletins de competência anterior pagos neste mês:</b>
        ${detalhe.sort((a, b) => a.x.data.localeCompare(b.x.data)).map(({ l, x }) =>
          `${esc(l.nome)} — ${dataBR(x.data)}${x.falta ? ' (falta, informada ao DP)' : `, ${h(x.extra)}`}`).join(' · ')}.</div>`
    : `<p class="rel-nota">Nenhum boletim de competência anterior neste mês: todas as horas são de ${esc(compCurta(competencia))}.</p>`;

  return documentoDP({
    titulo: 'RELATÓRIO HORAS EXTRAS POR MÊS', competencia, destino: c.destino,
    versao: comp?.versao || 1,
    corpo: corpo + nota + `<p class="rel-nota">Cada coluna é o mês em que o trabalho aconteceu. O total a pagar é o mesmo do Relatório Horas Extras.</p>`,
    assinaturas: null,
  });
}

/* ------------------------------------------------------------------
   Faltas (vai ao DP) e FALTAS TOTAIS (uso interno) — 25/09/2026
   Faltas: só as informadas ao DP. Faltas Totais: todas, com a
   compensada marcada. Fonte: Gestão de jornada.
   ------------------------------------------------------------------ */

export function relatorioFaltas(competencia, destinoId, { totais = false } = {}) {
  const c = consolidar(competencia, destinoId);
  const comp = jd.competenciaDoDestino(competencia, destinoId);

  const nj = l => l.faltasNJ.filter(f => totais || !f.absorvida);
  /* 03/11/2026: no relatório do DP a falta justificada abatida (compensada
     com extras ou horas guardadas) também sai — só fica no Faltas totais. */
  const fj = l => totais ? l.faltasJ : l.faltasJ.filter(d => !l.faltasJComp.includes(d));
  const temFalta = l => fj(l).length + nj(l).length + l.atestadoDatas.length > 0;   // 14/10/2026: atestado entra também
  const datas = l => nj(l).map(f => dataBR(f.data) + (f.absorvida ? ' <span class="rel-mini">(compensada)</span>'
    : f.atrasada ? ' <span class="rel-mini">(mês anterior)</span>' : ''));

  const grupos = porEmpregador(c, temFalta);
  let qJ = 0, qNJ = 0, qComp = 0, qAt = 0;
  const corpo = grupos.map(g => `
      ${blocoEmp(g.rotulo)}
      <table class="rel-tabela rel-tabela-dp">
        <thead><tr>
          <th>Funcionário</th><th class="rel-c">Faltas justificadas</th>
          <th class="rel-c">Faltas não justificadas</th><th class="rel-num">Total de faltas</th>
          <th class="rel-c">Atestado</th><th class="rel-num">Dias de atestado</th>
        </tr></thead>
        <tbody>${g.linhas.map(l => {
          const n = nj(l);
          qJ += fj(l).length; qNJ += n.length; qComp += n.filter(f => f.absorvida).length; qAt += l.atestadoDatas.length;
          return `<tr>
          <td>${esc(l.nome)}</td>
          <td class="rel-c">${fj(l).map(d => dataBR(d) + (l.faltasJDesc.includes(d) ? ' <span class="rel-mini">(descontar)</span>'
            : totais && l.faltasJComp.includes(d) ? ' <span class="rel-mini">(compensada)</span>' : '')).join(', ') || '—'}</td>
          <td class="rel-c">${datas(l).join(', ') || '—'}</td>
          <td class="rel-num"><b>${fj(l).length + n.length || '—'}</b></td>
          <td class="rel-c">${periodos(l.atestadoDatas).map(p => p.ini === p.fim ? dataBR(p.ini) : `${dataBR(p.ini)} a ${dataBR(p.fim)}`).join('<br>') || '—'}</td>
          <td class="rel-num">${l.atestadoDatas.length ? `<b>${l.atestadoDatas.length}</b>` : '—'}</td>
        </tr>`; }).join('')}</tbody>
      </table>`).join('')
    || `<p class="rel-vazio">Nenhuma falta ${totais ? 'lançada' : 'informada ao DP'} nem atestado nesta competência.</p>`;

  const resumo = totais
    ? `<div class="rel-resumo"><b>Resumo:</b> ${qJ + qNJ} falta(s) no mês — ${qJ} justificada(s) e ${qNJ} não justificada(s).
       ${escala.faltaAbate(competencia) ? `Das não justificadas, ${qComp} foram compensadas por horas extras e ${qNJ - qComp} foram informadas ao DP.` : 'As não justificadas vão ao DP: falta não abate das horas.'}${qAt ? ` Atestado: ${qAt} dia(s).` : ''}</div>`
    : `<p class="rel-nota">Constam só as faltas informadas ao DP. ${escala.faltaAbate(competencia) ? 'A falta abatida das horas extras ou das horas guardadas não aparece aqui. ' : ''}Atestado não desconta: só informa os dias.</p>`;

  return documentoDP({
    titulo: totais ? 'RELATÓRIO FALTAS TOTAIS' : 'RELATÓRIO DE FALTAS',
    competencia, destino: c.destino, versao: comp?.versao || 1, interno: totais, classe: 'rel-paisagem',
    corpo: corpo + resumo, assinaturas: totais ? null : assinaturasDP,
  });
}

/* ------------------------------------------------------------------
   Atestados — 25/09/2026. Dias seguidos viram um período. Sem motivo
   e sem CID: o documento só informa os dias.
   ------------------------------------------------------------------ */

function periodos(datas) {
  const dia = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const r = [];
  for (const d of [...new Set(datas)].sort()) {
    const u = r[r.length - 1];
    if (u && dia(d) - dia(u.fim) === 86400000) u.fim = d;
    else r.push({ ini: d, fim: d });
  }
  return r;
}

/* ------------------------------------------------------------------
   REL-CONF — Marcado × Conferido (28/09/2026), uso interno
   O que o funcionário marcou (informado na caixa "marcou diferente" do
   Lançar/Editar) contra o que ficou valendo.
   ------------------------------------------------------------------ */
const ORIGEM_REL = { gerente: 'Gerente de campo', digitacao: 'Erro de digitação', outro: 'Outro' };
const faixa = (ini, fim, intv) => ini || fim
  ? `${String(ini || '').slice(0, 5)}–${String(fim || '').slice(0, 5)}${intv ? `<br><small>interv. ${intv} min</small>` : ''}` : '—';

/* Por funcionário e por período (28/09/2026, pedido dele): um funcionário,
   ou todos do destino; boletins e apurações vêm do banco para o período. */
export function relatorioConferencia({ boletins, apuracoes, de, ate, funcionarioId, destinoId }) {
  const destino = jd.dados.destinos.find(d => d.id === destinoId) || null;
  const pessoa = funcionarioId ? jd.pessoasDp().find(f => f.id === funcionarioId) : null;
  const fmt = destino?.formato_horas || 'decimal';
  const h = m => m ? formatarHoras(m, fmt) : '—';
  const hs = m => !m ? '—' : (m < 0 ? '−' : '+') + formatarHoras(Math.abs(m), fmt);
  const nomeDe = id => jd.pessoasDp().find(f => f.id === id)?.nome || '—';

  const linhas = boletins.filter(b => b.marcado && (pessoa ? b.funcionario_id === pessoa.id
      : jd.dados.unidades.find(u => u.id === b.unidade_id)?.destino_id === destinoId))
    .map(b => {
      const m = b.marcado;
      const a = apuracoes.find(x => x.boletim_id === b.id) || {};
      const excluido = b.situacao === 'cancelado';
      const heM = (m.min_extra_50 || 0) + (m.min_extra_100 || 0);
      const heC = excluido ? 0 : (a.min_extra_50 || 0) + (a.min_extra_100 || 0);
      return { b, m, excluido, nome: nomeDe(b.funcionario_id), heM, heC, dif: heC - heM,
               defM: m.min_deficit || 0, defC: excluido ? 0 : (a.min_deficit || 0) };
    })
    .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR') || String(x.b.data_fato).localeCompare(String(y.b.data_fato)));

  const soma = k => linhas.reduce((s, l) => s + l[k], 0);
  const tabela = linhas.length ? `
      <table class="rel-tabela rel-tabela-dp rel-he">
        <thead><tr>${pessoa ? '' : '<th>Funcionário</th>'}<th class="rel-c">Dia</th>
          <th class="rel-c">Marcado</th><th class="rel-c">Extras marcadas</th>
          <th class="rel-c">Conferido</th><th class="rel-c">Extras conferidas</th>
          <th class="rel-c">Diferença</th><th class="rel-c">Por quê</th><th>Motivo</th></tr></thead>
        <tbody>${linhas.map(l => `<tr>
          ${pessoa ? '' : `<td>${esc(l.nome)}</td>`}
          <td class="rel-c">${dataBR(l.b.data_fato)}</td>
          <td class="rel-c">${faixa(l.m.hora_ini, l.m.hora_fim, l.m.intervalo_min)}</td>
          <td class="rel-c">${h(l.heM)}${l.defM ? `<br><small>déficit ${h(l.defM)}</small>` : ''}</td>
          <td class="rel-c">${l.excluido ? '<b>Excluído</b>' : faixa(l.b.hora_ini, l.b.hora_fim, l.b.intervalo_min)}</td>
          <td class="rel-c">${h(l.heC)}${l.defC ? `<br><small>déficit ${h(l.defC)}</small>` : ''}</td>
          <td class="rel-c"><b>${hs(l.dif)}</b></td>
          <td class="rel-c">${esc(ORIGEM_REL[l.b.origem_alteracao] || '—')}</td>
          <td>${esc(l.b.motivo_alteracao || '')}</td>
        </tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="${pessoa ? 2 : 3}">Total (${linhas.length} lançamento${linhas.length > 1 ? 's' : ''})</td>
          <td class="rel-c">${h(soma('heM'))}</td><td></td>
          <td class="rel-c">${h(soma('heC'))}</td>
          <td class="rel-c">${hs(soma('dif'))}</td><td colspan="2"></td></tr></tfoot>
      </table>` : '<p class="rel-vazio">Nenhum lançamento com marcado diferente do conferido no período.</p>';

  // Resumo por funcionário: quantas vezes o marcado não bateu com o conferido pelo gerente.
  const porPessoa = {};
  linhas.filter(l => l.b.origem_alteracao === 'gerente').forEach(l => {
    const p = porPessoa[l.nome] ||= { n: 0, dif: 0 };
    p.n++; p.dif += l.dif;
  });
  const resumo = !pessoa && Object.keys(porPessoa).length ? `
      <p class="rel-emp">CONFERIDOS COM O GERENTE DE CAMPO — POR FUNCIONÁRIO</p>
      <table class="rel-tabela rel-tabela-dp rel-he">
        <thead><tr><th>Funcionário</th><th class="rel-c">Lançamentos divergentes</th><th class="rel-c">Diferença em extras</th></tr></thead>
        <tbody>${Object.entries(porPessoa).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0], 'pt-BR'))
          .map(([n, p]) => `<tr><td>${esc(n)}</td><td class="rel-c">${p.n}</td><td class="rel-c"><b>${hs(p.dif)}</b></td></tr>`).join('')}</tbody>
      </table>` : '';

  const nota = `<p class="rel-nota">Marcado = o que o funcionário marcou no boletim, informado em Lançar jornada ou Editar ("O funcionário marcou diferente do correto"). Conferido = o que ficou valendo e foi para a folha.</p>`;
  const quem = pessoa
    ? `<div class="rel-qpessoa"><b>${esc(pessoa.nome)}</b>${pessoa.cadastro ? ` · cadastro nº ${esc(pessoa.cadastro)}` : ''} · período ${esc(rotPeriodo(de, ate))}</div>`
    : `<div class="rel-qpessoa">Todos do destino · período ${esc(rotPeriodo(de, ate))}</div>`;
  return documentoDP({
    titulo: 'MARCADO × CONFERIDO', competencia: ate + '-01', destino: pessoa ? null : destino, interno: true,
    corpo: quem + tabela + resumo + nota,
    assinaturas: ['Gerente de Campo', 'Gerente Administrativo'],
    classe: 'rel-paisagem',
  }).replace(/REFERENTE AO MÊS DE [^<]*/, 'PERÍODO: ' + MAIUSC(rotPeriodo(de, ate)));
}

/* ------------------------------------------------------------------
   REL-FND — Faltas não descontadas (03/11/2026, pedido dele). Todos os
   funcionários do destino, mesmo sem falta, com as faltas que NÃO foram
   abatidas das horas (extras ou guardadas): falta e falta justificada.
   A abatida já foi descontada das horas e não entra.
   ------------------------------------------------------------------ */

export function relatorioFaltasNaoDescontadas(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const partes = l => {
    const t = (l.faltasTodas || []).filter(f => !f.absorvida);
    return { nj: t.filter(f => !f.justificada), j: t.filter(f => f.justificada) };
  };
  const datasNJ = arr => arr.map(f => dataBR(f.data) + (f.atrasada ? ' <span class="rel-mini">(mês anterior)</span>' : '')).join(', ');
  const datasJ = arr => arr.map(f => dataBR(f.data) + (f.desconta ? ' <span class="rel-mini">(descontar)</span>' : '')).join(', ');
  let qNJ = 0, qJ = 0;
  // 03/11/2026: só quem tem falta não abatida no mês.
  const corpo = porEmpregador(c, l => { const p = partes(l); return p.nj.length + p.j.length > 0; }).map(g => `
      ${blocoEmp(g.rotulo)}
      <table class="rel-tabela rel-tabela-dp rel-he">
        <thead><tr>
          <th>Funcionário</th><th class="rel-c">Faltas</th>
          <th class="rel-c">Faltas justificadas</th><th class="rel-c">Total</th>
        </tr></thead>
        <tbody>${g.linhas.map(l => {
          const p = partes(l);
          qNJ += p.nj.length; qJ += p.j.length;
          return `<tr>
          <td>${esc(l.nome)}</td>
          <td class="rel-c">${datasNJ(p.nj)}</td>
          <td class="rel-c">${datasJ(p.j)}</td>
          <td class="rel-c"><b>${p.nj.length + p.j.length || ''}</b></td>
        </tr>`; }).join('')}</tbody>
      </table>`).join('')
    || `<p class="rel-vazio">Nenhuma falta não descontada nesta competência.</p>`;

  // 03/11/2026: sem resumo e sem nota no rodapé, a pedido dele.
  const resumo = '';

  return documentoDP({
    titulo: 'RELATÓRIO FALTAS NÃO DESCONTADAS', competencia, destino: c.destino,
    versao: comp?.versao || 1, classe: 'rel-paisagem', corpo: corpo + resumo, assinaturas: assinaturasDP,
  });
}

/* ------------------------------------------------------------------
   REL-QUAL — Qualidade dos boletins (28/09/2026), uso interno
   Nota que quem lança dá ao boletim de papel: Ruim (1), Bom (2), Ótimo (3).
   Individual: indicadores, mês a mês e os boletins Ruim. Todos: um por
   funcionário do destino, do pior para o melhor.
   ------------------------------------------------------------------ */
const NOTA = { ruim: 1, bom: 2, otimo: 3 };
const NIVEL_TXT = { ruim: 'Ruim', bom: 'Bom', otimo: 'Ótimo' };
const pct = (n, t) => t ? Math.round(n * 100 / t) + '%' : '—';
const media = l => l.length ? l.reduce((s, b) => s + NOTA[b.qualidade], 0) / l.length : null;
const mediaTxt = m => m == null ? '—' : m.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const conceito = m => m == null ? 'sem avaliação' : m >= 2.5 ? 'Ótimo' : m >= 1.75 ? 'Bom' : 'Ruim';
const conceitoTag = m => m == null ? '<span class="rel-mini">—</span>'
  : `<span class="rel-qconc rel-qconc--${m >= 2.5 ? 'otimo' : m >= 1.75 ? 'bom' : 'ruim'}">${conceito(m)}</span>`;
const mesesEntre = (de, ate) => {
  const out = []; let [a, m] = de.split('-').map(Number);
  const [a2, m2] = ate.split('-').map(Number);
  while (a < a2 || (a === a2 && m <= m2)) { out.push(`${a}-${String(m).padStart(2, '0')}`); if (++m > 12) { m = 1; a++; } }
  return out;
};
const rotMes = ym => { const [a, m] = ym.split('-').map(Number); return `${MESES[m - 1].slice(0, 3)}/${String(a).slice(2)}`; };
const rotPeriodo = (de, ate) => de === ate ? rotMes(de) : `${rotMes(de)} a ${rotMes(ate)}`;

function contar(lista) {
  const validos = lista.filter(b => b.situacao !== 'cancelado');
  const aval = validos.filter(b => NOTA[b.qualidade]);
  const n = k => aval.filter(b => b.qualidade === k).length;
  return { total: validos.length, aval: aval.length, otimo: n('otimo'), bom: n('bom'), ruim: n('ruim'),
           media: media(aval), marcou: validos.filter(b => b.marcado).length, validos };
}

/* Barra empilhada: cor + número escrito (não depende só da cor no papel). */
function barra(c) {
  if (!c.aval) return '<span class="rel-mini">sem avaliação</span>';
  const w = k => (c[k] * 100 / c.aval).toFixed(1);
  return `<div class="rel-qbarra">${['otimo', 'bom', 'ruim'].filter(k => c[k])
    .map(k => `<span class="rel-q--${k}" style="width:${w(k)}%">${c[k]}</span>`).join('')}</div>`;
}

export function relatorioQualidade({ boletins, de, ate, funcionarioId, destinoId }) {
  const destino = jd.dados.destinos.find(d => d.id === destinoId) || null;
  const pessoa = funcionarioId ? jd.pessoasDp().find(f => f.id === funcionarioId) : null;
  const legenda = `<p class="rel-nota">Nota do boletim dada em Lançar jornada: Ruim = 1, Bom = 2, Ótimo = 3.
    Nota média ≥ 2,5 = Ótimo · ≥ 1,75 = Bom · abaixo = Ruim. "Marcou diferente" = lançamentos em que o funcionário marcou um horário diferente do correto.</p>`;

  let corpo;
  if (pessoa) {
    const minhas = boletins.filter(b => b.funcionario_id === pessoa.id);
    const c = contar(minhas);
    const meses = mesesEntre(de, ate);
    const porMes = meses.map(m => ({ m, c: contar(minhas.filter(b => String(b.data_fato).slice(0, 7) === m)) }));
    const ruins = c.validos.filter(b => b.qualidade === 'ruim');
    const u = jd.unidadeDe(jd.vinculoDe(pessoa.id));
    corpo = `
      <div class="rel-qpessoa"><b>${esc(pessoa.nome)}</b>${pessoa.cadastro ? ` · cadastro nº ${esc(pessoa.cadastro)}` : ''}
        ${u ? ` · ${esc(jd.nomeUnidade(u))}` : ''} · período ${esc(rotPeriodo(de, ate))}</div>
      <div class="rel-qkpis">
        <div><span>Nota média</span><strong>${mediaTxt(c.media)}</strong><small>${conceitoTag(c.media)}</small></div>
        <div><span>Boletins avaliados</span><strong>${c.aval}</strong><small>de ${c.total} lançados</small></div>
        <div class="rel-q--otimo-t"><span>Ótimo</span><strong>${c.otimo}</strong><small>${pct(c.otimo, c.aval)}</small></div>
        <div class="rel-q--bom-t"><span>Bom</span><strong>${c.bom}</strong><small>${pct(c.bom, c.aval)}</small></div>
        <div class="rel-q--ruim-t"><span>Ruim</span><strong>${c.ruim}</strong><small>${pct(c.ruim, c.aval)}</small></div>
        <div><span>Marcou diferente</span><strong>${c.marcou}</strong><small>${pct(c.marcou, c.total)} dos lançados</small></div>
      </div>
      <p class="rel-emp">MÊS A MÊS</p>
      <table class="rel-tabela rel-tabela-dp rel-he">
        <thead><tr><th>Mês</th><th class="rel-c">Lançados</th><th class="rel-c">Avaliados</th>
          <th class="rel-c">Ótimo</th><th class="rel-c">Bom</th><th class="rel-c">Ruim</th>
          <th class="rel-c">Nota média</th><th class="rel-c">Marcou diferente</th><th style="width:28%">Distribuição</th></tr></thead>
        <tbody>${porMes.map(({ m, c: x }) => `<tr><td>${esc(rotMes(m))}</td>
          <td class="rel-c">${x.total || '—'}</td><td class="rel-c">${x.aval || '—'}</td>
          <td class="rel-c">${x.otimo || '—'}</td><td class="rel-c">${x.bom || '—'}</td><td class="rel-c">${x.ruim || '—'}</td>
          <td class="rel-c"><b>${mediaTxt(x.media)}</b></td><td class="rel-c">${x.marcou || '—'}</td>
          <td>${barra(x)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Período</td><td class="rel-c">${c.total}</td><td class="rel-c">${c.aval}</td>
          <td class="rel-c">${c.otimo}</td><td class="rel-c">${c.bom}</td><td class="rel-c">${c.ruim}</td>
          <td class="rel-c">${mediaTxt(c.media)}</td><td class="rel-c">${c.marcou}</td><td>${barra(c)}</td></tr></tfoot>
      </table>
      <p class="rel-emp">BOLETINS AVALIADOS COMO RUIM</p>
      ${ruins.length ? `<table class="rel-tabela rel-tabela-dp rel-he">
        <thead><tr><th class="rel-c" style="width:12%">Dia</th><th class="rel-c" style="width:14%">Nº do boletim</th><th class="rel-c" style="width:14%">Horário</th><th style="width:60%">Observação</th></tr></thead>
        <tbody>${ruins.map(b => `<tr><td class="rel-c">${dataBR(b.data_fato)}</td><td class="rel-c">${esc(b.numero || '—')}</td>
          <td class="rel-c">${b.hora_ini ? `${String(b.hora_ini).slice(0, 5)}–${String(b.hora_fim || '').slice(0, 5)}` : '—'}</td>
          <td>${esc([b.observacao, b.motivo_alteracao].filter(Boolean).join(' · ') || '—')}</td></tr>`).join('')}</tbody></table>`
        : '<p class="rel-vazio">Nenhum boletim Ruim no período.</p>'}`;
  } else {
    const doDestino = boletins.filter(b => jd.dados.unidades.find(u => u.id === b.unidade_id)?.destino_id === destinoId);
    const ids = [...new Set(doDestino.map(b => b.funcionario_id))];
    const linhas = ids.map(id => ({ nome: jd.pessoasDp().find(f => f.id === id)?.nome || '—',
      c: contar(doDestino.filter(b => b.funcionario_id === id)) }))
      .filter(l => l.c.total)
      .sort((x, y) => (x.c.media ?? 9) - (y.c.media ?? 9) || y.c.ruim - x.c.ruim || x.nome.localeCompare(y.nome, 'pt-BR'));
    const g = contar(doDestino);
    corpo = `
      <div class="rel-qpessoa">Todos do destino · período ${esc(rotPeriodo(de, ate))} · do pior para o melhor</div>
      <div class="rel-qkpis">
        <div><span>Nota média</span><strong>${mediaTxt(g.media)}</strong><small>${conceitoTag(g.media)}</small></div>
        <div><span>Boletins avaliados</span><strong>${g.aval}</strong><small>de ${g.total} lançados</small></div>
        <div class="rel-q--otimo-t"><span>Ótimo</span><strong>${g.otimo}</strong><small>${pct(g.otimo, g.aval)}</small></div>
        <div class="rel-q--bom-t"><span>Bom</span><strong>${g.bom}</strong><small>${pct(g.bom, g.aval)}</small></div>
        <div class="rel-q--ruim-t"><span>Ruim</span><strong>${g.ruim}</strong><small>${pct(g.ruim, g.aval)}</small></div>
        <div><span>Marcou diferente</span><strong>${g.marcou}</strong><small>${pct(g.marcou, g.total)} dos lançados</small></div>
      </div>
      ${linhas.length ? `<table class="rel-tabela rel-tabela-dp rel-he">
        <thead><tr><th>Funcionário</th><th class="rel-c">Lançados</th><th class="rel-c">Avaliados</th>
          <th class="rel-c">Ótimo</th><th class="rel-c">Bom</th><th class="rel-c">Ruim</th>
          <th class="rel-c">Nota média</th><th class="rel-c">Conceito</th><th class="rel-c">Marcou diferente</th><th style="width:22%">Distribuição</th></tr></thead>
        <tbody>${linhas.map(({ nome, c }) => `<tr><td>${esc(nome)}</td>
          <td class="rel-c">${c.total}</td><td class="rel-c">${c.aval || '—'}</td>
          <td class="rel-c">${c.otimo || '—'}</td><td class="rel-c">${c.bom || '—'}</td><td class="rel-c">${c.ruim || '—'}</td>
          <td class="rel-c"><b>${mediaTxt(c.media)}</b></td><td class="rel-c">${conceitoTag(c.media)}</td>
          <td class="rel-c">${c.marcou || '—'}</td><td>${barra(c)}</td></tr>`).join('')}</tbody>
      </table>` : '<p class="rel-vazio">Nenhum boletim lançado neste destino no período.</p>'}`;
  }

  return documentoDP({
    titulo: 'QUALIDADE DOS BOLETINS', competencia: ate + '-01', destino: pessoa ? null : destino,
    interno: true, corpo: corpo + legenda, classe: 'rel-paisagem',
  }).replace(/REFERENTE AO MÊS DE [^<]*/, 'PERÍODO: ' + MAIUSC(rotPeriodo(de, ate)));
}

export function relatorioAtestados(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const grupos = porEmpregador(c, l => l.atestadoDatas.length > 0);
  let total = 0;
  const corpo = grupos.map(g => `
      ${blocoEmp(g.rotulo)}
      <table class="rel-tabela rel-tabela-dp">
        <thead><tr><th>Funcionário</th><th class="rel-c">Período do atestado</th><th class="rel-num">Dias</th></tr></thead>
        <tbody>${g.linhas.map(l => {
          total += l.atestadoDatas.length;
          return `<tr>
          <td>${esc(l.nome)}</td>
          <td class="rel-c">${periodos(l.atestadoDatas).map(p => p.ini === p.fim ? dataBR(p.ini) : `${dataBR(p.ini)} a ${dataBR(p.fim)}`).join('<br>')}</td>
          <td class="rel-num"><b>${l.atestadoDatas.length}</b></td>
        </tr>`; }).join('')}</tbody>
      </table>`).join('') || '<p class="rel-vazio">Nenhum atestado nesta competência.</p>';

  const nota = `<p class="rel-nota">${total ? `${total} dia(s) de atestado no destino. ` : ''}Atestado não desconta horas: o relatório só informa os dias.</p>`;
  return documentoDP({
    titulo: 'RELATÓRIO DE ATESTADOS', competencia, destino: c.destino,
    versao: comp?.versao || 1, corpo: corpo + nota, assinaturas: assinaturasDP,
  });
}

/* ------------------------------------------------------------------
   REL-DP-DET — o mesmo mês, aberto
   ------------------------------------------------------------------ */

export function relatorioDetalhado(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const fmt = c.destino?.formato_horas || 'decimal';
  const comp = jd.competenciaDoDestino(competencia, destinoId);
  const h = m => formatarHoras(m, fmt);

  const corpo = `
    <table class="rel-tabela">
      <thead><tr>
        <th class="rel-num">Matr.</th><th>Funcionário</th><th>Unidade</th>
        <th class="rel-num">50%</th><th class="rel-num">100%</th>
        ${c.totais.atrasados ? '<th class="rel-num">Comp. ant.</th>' : ''}
        <th class="rel-num">Interv. não feito*</th><th class="rel-num">Déficit</th>
        <th class="rel-num">Noturnas</th><th class="rel-num">Faltas</th>
      </tr></thead>
      <tbody>${c.linhas.map(l => `<tr>
        <td class="rel-num">${esc(l.matricula)}</td>
        <td>${esc(l.nome)}</td>
        <td class="rel-mini">${esc(l.unidadeNome)}</td>
        <td class="rel-num">${h(l.minExtra50)}</td>
        <td class="rel-num">${h(l.minExtra100)}</td>
        ${c.totais.atrasados ? `<td class="rel-num">${l.minExtraAnterior ? h(l.minExtraAnterior) : '—'}</td>` : ''}
        <td class="rel-num">${l.minIntervaloSuprimido ? minParaHHMM(l.minIntervaloSuprimido) : '—'}</td>
        <td class="rel-num">${l.minDeficitAvulso ? h(l.minDeficitAvulso) : '—'}</td>
        <td class="rel-num">${l.minNoturnas ? minParaHHMM(l.minNoturnas) : '—'}</td>
        <td class="rel-num">${l.faltasInformadas || '—'}</td>
      </tr>`).join('')}</tbody>
      <tfoot><tr>
        <td colspan="3">Total — ${c.totais.pessoas} pessoa(s)</td>
        <td class="rel-num">${h(c.totais.extra50)}</td>
        <td class="rel-num">${h(c.totais.extra100)}</td>
        ${c.totais.atrasados ? `<td class="rel-num">${h(c.totais.extraAnterior)}</td>` : ''}
        <td class="rel-num">${minParaHHMM(c.totais.intervaloSuprimido)}</td>
        <td class="rel-num">${h(c.totais.deficit)}</td>
        <td class="rel-num">${minParaHHMM(c.totais.noturnas)}</td>
        <td class="rel-num">${c.totais.faltasInformadas}</td>
      </tr></tfoot>
    </table>
    ${secaoRelatorioDP(competencia, destinoId)}
    <div class="rel-resumo">
      <b>Como ler esta abertura.</b>
      O <b>intervalo não feito</b> (suprimido) já está somado às horas extras do dia, no
      percentual do dia; a coluna própria é só para conferência. As <b>noturnas</b> são registradas para conferência; o adicional
      noturno está desligado por parâmetro. ${escala.faltaAbate(competencia) ? 'Faltas já consideram a compensação por horas extras: só é informada a falta que as extras do próprio mês não cobriram.' : 'Falta não abate das horas extras: a não justificada vai ao DP.'}
      ${c.totais.atrasados ? `<br><b>Comp. ant.</b> são horas de um mês já enviado, lançadas depois e pagas neste; não entram nos 50% e 100% do mês nem abatem falta dele.` : ''}
      ${c.totais.faltasAbsorvidas ? `<br>Neste mês, ${c.totais.faltasAbsorvidas} falta(s) foram absorvidas por horas extras e não vão ao DP.` : ''}
    </div>`;

  return documento({
    titulo: 'Relatório Detalhado — DP',
    subtitulo: 'Abertura por percentual, intervalo suprimido, déficit e horas noturnas',
    destino: c.destino, competencia, versao: comp?.versao || 1, corpo,
    assinaturas: ['Gerente Administrativo', 'Analista Administrativo'],
  });
}

/* ------------------------------------------------------------------
   REL-EXT — extrato individual, com a memória de cálculo
   ------------------------------------------------------------------ */

export function extratoIndividual(competencia, funcionarioId) {
  const f = jd.pessoasDp().find(x => x.id === funcionarioId);
  const v = jd.vinculoDe(funcionarioId);
  const unidade = jd.unidadeDe(v);
  const destino = jd.destinoDe(unidade);
  const fmt = destino?.formato_horas || 'decimal';
  const h = m => formatarHoras(m, fmt);

  const boletins = jd.dados.boletins
    .filter(b => b.funcionario_id === funcionarioId && b.competencia === competencia && b.situacao !== 'cancelado')
    .sort((a, b) => a.data_fato.localeCompare(b.data_fato));

  const corpo = `
    <div class="rel-ficha">
      <div><span>Funcionário</span><b>${esc(f?.nome || '—')}</b></div>
      <div><span>CPF</span><b>${esc(cpfBR(f?.cpf))}</b></div>
      <div><span>Matrícula</span><b>${esc(v?.matricula || f?.cadastro || '—')}</b></div>
      <div><span>Unidade</span><b>${esc(unidade ? jd.nomeUnidade(unidade) : '—')}</b></div>
      <div><span>Função</span><b>${esc(jd.dados.funcoes.find(x => x.id === v?.funcao_id)?.nome || '—')}</b></div>
      <div><span>Admissão</span><b>${dataBR(v?.admissao)}</b></div>
    </div>

    <table class="rel-tabela">
      <thead><tr>
        <th>Data</th><th class="rel-num">Nº</th><th>Horário</th>
        <th class="rel-num">Previsto</th><th class="rel-num">Trabalhado</th>
        <th class="rel-num">50%</th><th class="rel-num">100%</th><th class="rel-num">Déficit</th>
      </tr></thead>
      <tbody>${boletins.map(b => {
        const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id) || {};
        return `<tr>
          <td>${dataBR(b.data_fato)}${jd.deCompetenciaAnterior(b) ? ' <span class="rel-mini">(mês anterior)</span>' : ''}</td>
          <td class="rel-num">${esc(b.numero || '—')}</td>
          <td>${b.hora_ini ? `${String(b.hora_ini).slice(0,5)}–${String(b.hora_fim || '').slice(0,5)}` : (b.he_especial_min > 0 ? 'Só HE especial' : '—')}</td>
          <td class="rel-num">${minParaHHMM(a.min_previstos || 0)}</td>
          <td class="rel-num">${minParaHHMM(a.min_trabalhados || 0)}</td>
          <td class="rel-num">${h(a.min_extra_50 || 0)}</td>
          <td class="rel-num">${h(a.min_extra_100 || 0)}</td>
          <td class="rel-num">${a.min_deficit ? h(a.min_deficit) : '—'}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="8" class="rel-vazio">Nenhum lançamento nesta competência.</td></tr>'}</tbody>
    </table>

    <h2 class="rel-unidade">Memória de cálculo</h2>
    ${boletins.map(b => {
      const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id);
      return a?.memoria ? `<pre class="rel-memoria">${esc(a.memoria)}</pre>` : '';
    }).join('') || '<p class="rel-nota">Sem memória de cálculo gravada.</p>'}`;

  return documento({
    titulo: 'Extrato Individual de Jornada',
    subtitulo: 'Dia a dia da competência, com a memória de cálculo de cada lançamento',
    destino, competencia, versao: 1, corpo,
    assinaturas: ['Funcionário', 'Analista Administrativo'],
  });
}

/* ------------------------------------------------------------------
   Impressão — prévia na tela primeiro, salvar é escolha do usuário
   ------------------------------------------------------------------ */

/* `barra: true` põe no alto da prévia os botões Imprimir e Fechar (só na tela —
   o CSS esconde no papel). Serve a telas que não têm barra própria, como o
   Fechamento (28/09/2026). */
export function mostrar(html, { barra = false } = {}) {
  const alvo = document.getElementById('jorImpressao');
  if (!alvo) return;
  alvo.innerHTML = (barra ? `<div class="rel-barra-tela">
      <button class="btn principal" type="button" data-rel-imprimir>Imprimir / salvar em PDF</button>
      <button class="btn mini" type="button" data-rel-fechar>Fechar prévia</button></div>` : '') + html;
  alvo.querySelector('[data-rel-imprimir]')?.addEventListener('click', () => imprimir());
  alvo.querySelector('[data-rel-fechar]')?.addEventListener('click', () => { alvo.hidden = true; alvo.innerHTML = ''; });
  alvo.hidden = false;
  alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function imprimir() {
  document.body.classList.add('jor-imprimindo');
  const soltar = () => {
    document.body.classList.remove('jor-imprimindo');
    removeEventListener('afterprint', soltar);
  };
  addEventListener('afterprint', soltar);
  print();
  setTimeout(soltar, 3000);   // navegador que não dispara afterprint
}

/* ------------------------------------------------------------------
   Dados para a folha — o arquivo que o escritório importa
   Uma linha por funcionário. Separador ";" e BOM, que é o que o Excel
   em português abre com as colunas já separadas.
   ------------------------------------------------------------------ */

export function planilhaDP(competencia, destinoId) {
  const c = consolidar(competencia, destinoId);
  const fmt = c.destino?.formato_horas || 'decimal';
  const h = m => formatarHoras(m, fmt);

  const partes = escala.periodosDe(competencia);
  const porParte = (partes || []).map(p => new Map(consolidar(competencia, destinoId, { periodo: p.k }).linhas.map(l => [l.vinculo.funcionario_id, l])));
  const colunas = ['Codigo da empresa', 'Matricula', 'CPF', 'Nome', 'Unidade', 'CAEPF',
                   'Horas extras', 'Horas extras 50%', 'Horas extras 100% (descanso e feriado)', 'Horas extras de competencia anterior (ja somadas)', 'Deficit', 'Intervalo nao feito (min, ja somado as extras)',
                   ...(partes || []).flatMap(p => [`Horas extras 50% de ${p.rotulo}`, `Horas extras 100% de ${p.rotulo}`]),
                   'Faltas (dias)', 'Faltas justificadas a descontar (dias)', 'Atestado (dias)', 'Emprestimo a descontar'];

  const linhas = c.linhas.map(l => [
    l.codigoEmpresa, l.matricula, cpfBR(l.cpf), l.nome, l.unidadeNome, l.caepf,
    h(l.minExtraPagar), h(l.minPagar50), h(l.minPagar100), h(l.minExtraAnterior || 0), h(l.minDeficitAvulso), l.minIntervaloSuprimido,
    ...porParte.flatMap(m => { const x = m.get(l.vinculo.funcionario_id); return [h(x?.minPagar50 || 0), h(x?.minPagar100 || 0)]; }),
    l.faltasInformadas, l.faltasJDesc.length, l.diasAtestado,
    // Parcela do empréstimo: a lançada no envio, ou a prevista enquanto aberta.
    valorParaFolha(l.vinculo.funcionario_id, competencia).toFixed(2).replace('.', ','),
  ]);

  const limpar = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const csv = [colunas, ...linhas].map(l => l.map(limpar).join(';')).join('\r\n');

  return {
    nome: `Jornada_${(c.destino?.nome || 'DP').replace(/\W+/g, '')}_${competencia.slice(0, 7)}.csv`,
    conteudo: '﻿' + csv,
  };
}

export function baixar({ nome, conteudo }) {
  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ------------------------------------------------------------------
   Arquivo do envio (29/09/2026) — no momento em que a competência vai ao
   DP, os relatórios saem congelados em jor_fechamentos. O Histórico de
   fechamentos abre exatamente o que foi enviado, versão a versão, mesmo que
   depois alguém mude cadastro, percentual ou reabra o mês.
   ------------------------------------------------------------------ */

export const RELATORIOS_ARQUIVADOS = [
  ['dp',        'Relatório Horas Extras',          (c, d) => relatorioDP(c, d)],
  ['antesReg',  'Horas extras antes do registro (uso interno)', (c, d) => relatorioAntesRegistro(c, d)],
  ['mesAnt',    'Horas do mês anterior',           (c, d) => relatorioMesAnterior(c, d)],
  ['porMes',    'Horas extras por mês',            (c, d) => relatorioPorMes(c, d)],
  ['faltas',    'Relatório de Faltas',             (c, d) => relatorioFaltas(c, d)],
  ['faltasTot', 'Faltas Totais (uso interno)',     (c, d) => relatorioFaltas(c, d, { totais: true })],
  ['faltasND',  'Faltas não descontadas',          (c, d) => relatorioFaltasNaoDescontadas(c, d)],
  ['atestados', 'Relatório de Atestados',          (c, d) => relatorioAtestados(c, d)],
  ['descansos', 'Relatório de Descansos',          (c, d) => relatorioDescansos(c, d)],
  ['detalhado', 'Detalhado DP',                    (c, d) => relatorioDetalhado(c, d)],
];

export async function pacoteEnvio(competencia, destinoId) {
  const relatorios = {};
  for (const [k, nome, gerar] of RELATORIOS_ARQUIVADOS) {
    try { relatorios[k] = { nome, html: await gerar(competencia, destinoId) }; }
    catch (e) { relatorios[k] = { nome, html: `<p class="rel-vazio">Não foi possível gerar: ${esc(e.message)}</p>` }; }
  }
  const csv = planilhaDP(competencia, destinoId);
  return { relatorios, csv_nome: csv.nome, csv: csv.conteudo };
}
