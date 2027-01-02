// verificacao-semanal.js — folha "Verificação semanal com o gerente de campo" (02/01/2027)
//
// Processo pedido pelo Guilherme, a partir de janeiro/2027: depois de lançar a
// semana na jornada, o escritório imprime esta folha com o que está lançado; o
// gerente marca Certo ou Corrigir, escreve o certo na linha pontilhada do dia,
// assina e devolve. Confere horário (50% e 100%), descanso trabalhado,
// insalubridade (de quem não é fixa) e dia sem lançamento.
// Nada aqui grava: a correção é feita em Lançar jornada, no dia, com "Marcou
// diferente do correto".

import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mais = escala.somar;
const br = s => s.split('-').reverse().join('/');
const curto = s => br(s).slice(0, 5);
const hm = s => String(s || '').slice(0, 5);
const dec = m => m ? (m / 60).toFixed(2).replace('.', ',') : '—';
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const MAX_DIAS = 35;

/** Sempre a semana anterior completa (segunda a domingo). */
export const semanaAnterior = hoje => mais(escala.semanaDe(hoje)[0], -7);

/** Período escolhido (De/Até) partido por semana, de segunda a domingo: [[dias], …]. */
export function semanasDo(ini, fim) {
  const out = [];
  for (let d = ini; d <= fim; d = mais(d, 1)) {
    if (!out.length || escala.dow(d) === 1) out.push([]);
    out[out.length - 1].push(d);
  }
  return out;
}

/* ---------------- conta (pura) ---------------- */

/**
 * Um dia da pessoa. l = lançamentos do dia [{ codigo, ini, fim, insal, e50, e100, trab, estado }].
 * Devolve { tipo, horarios, vezes, dia, estado, insal, e50, e100 }.
 * tipo: trabalhou · falta · atestado · ferias · afastado · descanso · nao (sem trabalho
 * no fim de semana ou feriado) · lancar (boletim entregue, sem lançamento) · sem · fora.
 */
export function resumoDia({ data, hoje, admissao, l, marca, feriado }) {
  const r = { tipo: 'sem', horarios: [], vezes: 1, dia: 0, estado: null, insal: false, e50: 0, e100: 0 };
  if ((admissao && data < admissao) || data >= hoje) return { ...r, tipo: 'fora' };
  const com = l.filter(x => x.ini && x.codigo !== 'ATESTADO');
  for (const x of l) { r.e50 += x.e50 || 0; r.e100 += x.e100 || 0; }
  if (com.length) {
    const hs = com.map(x => `${hm(x.ini)} a ${hm(x.fim)}`).sort();
    r.tipo = 'trabalhou'; r.horarios = [...new Set(hs)];
    r.vezes = Math.max(...r.horarios.map(h => hs.filter(y => y === h).length));
    r.insal = com.some(x => x.insal);
    r.estado = com.find(x => x.estado)?.estado || null;
    const trab = com.reduce((s, x) => s + (x.trab || 0), 0);
    if (r.estado === 'trabalhado' && !feriado && trab >= escala.MIN_DIA * escala.CORTE && r.e100 >= escala.MIN_DIA) r.dia = 1;
    return r;
  }
  const tem = c => l.some(x => x.codigo === c);
  if (tem('FALTA') || tem('FALTAJ') || marca === 'faltou') r.tipo = 'falta';
  else if (tem('ATESTADO') || marca === 'atestado') r.tipo = 'atestado';
  else if (marca === 'ferias' || marca === 'afastado') r.tipo = marca;
  else if (marca === 'folga') r.tipo = 'descanso';
  else if (marca === 'entregou' || marca === 'correcao') r.tipo = 'lancar';
  else if (l.length) r.tipo = 'outro';
  else if (escala.fimDeSemana(data) || feriado) r.tipo = 'nao';
  return r;
}

/* ---------------- leitura ---------------- */

async function levantar(dias, hoje) {
  const ini = dias[0], fim = dias[dias.length - 1];
  const [bols, marcas] = await Promise.all([jd.boletinsComTipo(ini, fim), jd.marcasDoPeriodo(ini, fim)]);
  const vivos = bols.filter(b => b.situacao !== 'cancelado');
  const aps = new Map((await jd.apuracoesDe(vivos.map(b => b.id))).map(a => [a.boletim_id, a]));
  const codigo = new Map(jd.dados.tipos.map(t => [t.id, t.codigo]));
  const marca = new Map(marcas.map(m => [m.funcionario_id + '|' + m.data, m.situacao]));
  const grupos = new Map();
  for (const f of jd.pessoasDp()) {
    const v = jd.vinculoDe(f.id);
    if (!v || (f.situacao || 'ATIVO') !== 'ATIVO' || jd.setorDe(v)?.regime === 'excecao') continue;
    const adm = (f.admissao || '').slice(0, 10);
    if (adm && adm > fim) continue;
    const u = jd.unidadeDe(v), d = jd.destinoDe(u), mun = jd.fazendaDe(u)?.municipio;
    const ds = dias.map(x => resumoDia({ data: x, hoje, admissao: adm, marca: marca.get(f.id + '|' + x),
      feriado: !!jd.feriadoEm(x, mun, u?.destino_id),
      l: vivos.filter(b => b.funcionario_id === f.id && b.data_fato === x).map(b => { const a = aps.get(b.id) || {};
        return { codigo: codigo.get(b.tipo_id), ini: b.hora_ini, fim: b.hora_fim, insal: b.insalubridade_dia,
          e50: a.min_extra_50, e100: a.min_extra_100, trab: a.min_trabalhados, estado: a.parametros?._descanso?.estado }; }) }));
    if (!grupos.has(d?.id)) grupos.set(d?.id, { id: d?.id, nome: [rotulo(d), d?.nome].filter(Boolean).join(' · ') || 'Sem destino', pessoas: [], vazios: [] });
    const g = grupos.get(d?.id);
    if (ds.every(x => ['sem', 'nao', 'fora'].includes(x.tipo))) { g.vazios.push(f.nome); continue; }
    const t = k => ds.reduce((s, x) => s + x[k], 0), dia = t('dia'), nIns = ds.filter(x => x.insal).length;
    g.pessoas.push({ nome: f.nome, dias: ds, dia, e50: t('e50'), e100: t('e100') - dia * escala.MIN_DIA,
      insal: v.insalubridade === 'permanente' ? 'fixa' : jd.recebePericulosidade(f.id, fim) ? 'não leva' : nIns ? `${nIns} dia${nIns > 1 ? 's' : ''}` : '—' });
  }
  const ord = (a, b) => a.localeCompare(b, 'pt-BR');
  for (const g of grupos.values()) { g.pessoas.sort((a, b) => ord(a.nome, b.nome)); g.vazios.sort(ord); }
  return [...grupos.values()].filter(g => g.pessoas.length).sort((a, b) => ord(a.nome, b.nome));
}

/* ---------------- folha ---------------- */

const TXT = { falta: '<b>FALTOU</b>', atestado: '<b>Atestado</b>', ferias: '<b>Férias</b>', afastado: '<b>Afastado</b>', descanso: '<b>Descanso</b>',
  nao: '<em>não trabalhou</em>', lancar: '<b class="sq">falta lançar</b><small>boletim entregue</small>', outro: '<em>outro lançamento</em>', fora: '',
  sem: '<b class="sq">sem lançamento</b><small class="op"><i></i>falta <i></i>folga <i></i>trab.</small>' };
function celula(x, d) {
  const k = (t, c = '') => `<span class="k ${c}">${t}</span>`;
  const txt = x.tipo !== 'trabalhou' ? TXT[x.tipo] : x.horarios.map(h => `<b>${h}</b>`).join('<br>') + '<br>'
    + (x.estado === 'trabalhado' ? k(x.dia ? '1 dia' : 'só horas') : x.estado === 'trocado' ? k('trocado') : '')
    + (x.insal ? k('INS', 'ins') : '') + (x.vezes > 1 ? k(`lançado ${x.vezes}x`) : '');
  return `<td class="d${escala.fimDeSemana(d) ? ' fds' : ''}">${txt}${x.tipo === 'fora' ? '' : '<u></u>'}</td>`;
}

/** blocos = [{ dias, grupos }], um por semana do período. */
export function htmlFolha(blocos, ini, fim, { base = '', escolhido = '', hoje = '', erro = '' } = {}) {
  const dps = [...new Map(blocos.flatMap(b => b.grupos).map(g => [g.id, g])).values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  // Todas as semanas de um DP juntas, para entregar ao gerente dele.
  const ver = dps.filter(g => !escolhido || g.id === escolhido).flatMap(x => blocos.flatMap(b => b.grupos.filter(g => g.id === x.id).map(g => ({ ...g, ds: b.dias }))));
  const faltam = ver.reduce((s, g) => s + g.pessoas.reduce((t, p) => t + p.dias.filter(x => x.tipo === 'sem' || x.tipo === 'lancar').length, 0), 0);
  const folha = g => `<section class="f"><table><colgroup><col style="width:42mm">${g.ds.map(() => `<col style="width:${161 / g.ds.length}mm">`).join('')}<col style="width:14mm"><col style="width:12mm"><col style="width:12mm"><col style="width:13mm"><col style="width:11mm"><col style="width:12mm"></colgroup><thead>
    <tr class="topo"><td colspan="${g.ds.length + 7}"><div class="cab"><img src="${base}img/sakuma-logo.png" alt="SAKUMA"><div class="tt"><b>VERIFICAÇÃO SEMANAL COM O GERENTE DE CAMPO</b>${esc(g.nome)} · o que está lançado na jornada</div>
      <div class="sm">${g.ds.length === 1 ? 'dia' : g.ds.length === 7 ? 'semana de' : 'período de'}<b>${g.ds.length === 1 ? br(g.ds[0]) : `${curto(g.ds[0])} a ${br(g.ds[g.ds.length - 1])}`}</b></div></div>
      <p class="ins0"><b>Como preencher:</b> confira cada linha. Está igual ao que aconteceu: marque <b>Certo</b>. Está diferente: marque <b>Corrigir</b>, risque o horário errado e escreva o certo na linha pontilhada do dia.
      <b>INS</b> = dia com insalubridade: risque se não teve, escreva INS no dia que faltou. Folgou num dia para compensar o sábado ou domingo: escreva FOLGOU nesse dia.
      <b>1 dia</b> = descanso trabalhado pago como dia; <b>só horas</b> = menos de 60% do dia.</p></td></tr>
    <tr><th>Funcionário</th>${g.ds.map(d => `<th>${SEM[escala.dow(d)]}<br>${curto(d)}</th>`).join('')}<th>Descanso<br>trabalhado</th><th>Horas<br>100%</th><th>Horas<br>50%</th><th>Insalu-<br>bridade</th><th>Certo</th><th>Corrigir</th></tr></thead><tbody>
    ${g.pessoas.map(p => `<tr><td class="n">${esc(p.nome)}</td>${p.dias.map((x, i) => celula(x, g.ds[i])).join('')}<td class="t">${p.dia ? `${p.dia} dia${p.dia > 1 ? 's' : ''}` : '—'}</td><td class="t">${dec(p.e100)}</td><td class="t">${dec(p.e50)}</td><td class="t">${p.insal}</td><td class="t"><i class="q"></i></td><td class="t"><i class="q"></i></td></tr>`).join('')}
    </tbody></table><div class="pe">${g.vazios.length ? `<p class="vaz">Sem nenhum registro nestes dias: ${g.vazios.map(esc).join(', ')}.</p>` : ''}
      <div class="as"><span>Observações</span><span>Gerente de campo (assinatura)</span><span>Data</span><span>Corrigido na jornada por / data</span></div>
      <img src="${base}img/lop-marca.png" alt="LOP"></div></section>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Verificação semanal ${curto(ini).replace('/', '-')} a ${br(fim).replace(/\//g, '-')}</title><style>
@page{size:A4 landscape;margin:8mm}*{box-sizing:border-box}
body{margin:0;background:#e9ebe6;font-family:Arial,Helvetica,sans-serif;color:#51534A;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap;padding:10px}.bar label{font-size:15px;display:inline-flex;align-items:center;gap:6px}.bar input{font:15px Arial;padding:9px;border:1px solid #51534A;border-radius:8px;color:#51534A}.bar button,.bar select{font:bold 15px Arial;padding:10px 16px;border:1px solid #51534A;border-radius:8px;background:#fff;color:#51534A;cursor:pointer}
.bar #vsImp{background:#84BD00;border-color:#84BD00;color:#1B232B}.bar button:disabled{opacity:.45;cursor:default}
.al{max-width:281mm;margin:0 auto 10px;background:#FFF6E9;border:1px solid #744F28;color:#744F28;border-radius:8px;padding:10px 14px;font-size:15px}
.f{width:281mm;margin:0 auto 8mm;background:#fff}.f+.f{break-before:page}table{width:281mm;border-collapse:collapse;table-layout:fixed}
.topo td{border:0;padding:0 0 2mm;height:auto}.cab{display:flex;justify-content:space-between;align-items:center;border-bottom:1mm solid #84BD00;padding-bottom:1.5mm}.cab img{height:13mm}
.tt{text-align:center;font-size:10pt}.tt b{display:block;font-size:14pt;color:#744F28}.sm{text-align:right;font-size:9pt}.sm b{display:block;font-size:12pt;color:#744F28}
.ins0{margin:1.5mm 0 0;font-size:8.5pt;line-height:1.3;text-align:left}th{background:#E4F2C4;border:.3mm solid #51534A;font-size:7pt;padding:1mm .2mm;text-align:center}
td{border:.25mm solid #51534A;height:11.3mm;padding:.7mm .6mm 3.5mm;vertical-align:top;font-size:7.5pt}td.n,td.t{vertical-align:middle;font-weight:bold;font-size:8pt;padding:.7mm}td.t{text-align:center}
td.d{text-align:center;position:relative;white-space:nowrap;line-height:1.25}td.d b{font-size:8pt}td.d b.sq{font-size:7.2pt}.fds{background:#EFF1EA}td u{position:absolute;left:1mm;right:1mm;bottom:1mm;border-bottom:.25mm dotted #51534A}
.k{display:inline-block;font-size:6.5pt;border:.2mm solid #51534A;border-radius:.8mm;padding:0 .6mm;margin:0 .2mm}.k.ins{font-weight:bold;background:#51534A;color:#fff}em{font-style:normal}small{display:block;font-size:6.3pt}
td.d small.op{font-size:5.7pt;letter-spacing:-.1px}.op i{display:inline-block;width:1.9mm;height:1.9mm;border:.2mm solid #51534A;margin-right:.5mm}.q{display:inline-block;width:4.5mm;height:4.5mm;border:.4mm solid #51534A;background:#fff}
tr,.pe{break-inside:avoid}.pe{padding-top:2mm}.vaz{margin:0;font-size:8.5pt}.as{display:grid;grid-template-columns:1.6fr 1.4fr .6fr 1.2fr;gap:8mm;margin-top:9mm}.as span{border-top:.35mm solid #51534A;text-align:center;font-size:8.5pt;padding-top:1mm}
.pe img{height:5mm;display:block;margin:1mm auto 0}.vz{max-width:281mm;margin:0 auto;background:#fff;padding:20mm;text-align:center;font-size:15pt}
@media print{body{background:#fff}.bar,.al{display:none}.f{margin:0}}
</style></head><body><div class="bar"><button id="vsAnt">◀ Semana anterior</button><label>De <input type="date" id="vsDe" value="${ini}" max="${hoje}"></label><label>Até <input type="date" id="vsAte" value="${fim}" max="${hoje}"></label><button id="vsVer">Mostrar</button><button id="vsProx" ${mais(escala.semanaDe(ini)[0], 7) >= hoje ? 'disabled' : ''}>Semana seguinte ▶</button>
${dps.length > 1 ? `<select id="vsDp" aria-label="DP"><option value="">Todos os DP</option>${dps.map(g => `<option value="${g.id}" ${g.id === escolhido ? 'selected' : ''}>${esc(g.nome)}</option>`).join('')}</select>` : ''}
<button id="vsImp" ${ver.length ? '' : 'disabled'}>Imprimir</button></div>
${erro ? `<div class="al">${esc(erro)}</div>` : faltam ? `<div class="al"><b>${faltam} dia(s) de trabalho ainda sem lançamento neste período.</b> Se os boletins já chegaram, lance na jornada antes de imprimir.</div>` : ''}
${ver.map(folha).join('') || (erro ? '' : '<div class="vz">Nenhum lançamento neste período.</div>')}</body></html>`;
}

/* ---------------- janela ---------------- */

const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let rotulo = () => '';     // Matriz ou Quebra Cocão, vem de jornada.js
export const usarRotulo = fn => { rotulo = fn; };
let escolhido = null;      // null = ainda não escolheu: abre no primeiro DP

export async function abrirVerificacao(avisar, ini = semanaAnterior(hojeLocal()), fim = mais(ini, 6), w = window.open('', '_blank')) {
  if (!w) { avisar('O navegador bloqueou a janela da folha. Libere os pop-ups deste site e toque de novo.'); return; }
  const hoje = hojeLocal();
  let blocos = [], erro = '';
  try { blocos = await Promise.all(semanasDo(ini, fim).map(async dias => ({ dias, grupos: await levantar(dias, hoje) }))); }
  catch { erro = 'Não consegui buscar os lançamentos. Confira a internet e abra a folha de novo.'; }
  if (w.closed) return;
  const ids = [...new Map(blocos.flatMap(b => b.grupos).map(g => [g.id, g.nome]))].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(x => x[0]);
  const desenhar = () => {
    const sel = escolhido === null ? ids[0] || '' : ids.includes(escolhido) ? escolhido : '';
    w.document.open();
    w.document.write(htmlFolha(blocos, ini, fim, { base: new URL('./', location.href.split(/[?#]/)[0]).href, escolhido: sel, hoje, erro }));
    w.document.close();
    const b = id => w.document.getElementById(id);
    const semana = n => { const s = mais(escala.semanaDe(ini)[0], n); abrirVerificacao(avisar, s, mais(s, 6), w); };
    b('vsAnt').onclick = () => semana(-7);
    b('vsProx').onclick = () => semana(7);
    b('vsImp').onclick = () => w.print();
    if (b('vsDp')) b('vsDp').onchange = ev => { escolhido = ev.target.value; desenhar(); };
    let mexeu = 'vsDe';
    b('vsDe').onchange = b('vsAte').onchange = ev => { mexeu = ev.target.id; };
    b('vsVer').onclick = () => {
      let de = b('vsDe').value, ate = b('vsAte').value;
      if (de.length !== 10 || ate.length !== 10 || de < '2020') return;
      // Mexeu num e passou do outro: o outro acompanha.
      if (de > ate) { if (mexeu === 'vsDe') ate = mais(de, 6); else de = ate; }
      if (mais(de, MAX_DIAS - 1) < ate) { if (mexeu === 'vsDe') ate = mais(de, MAX_DIAS - 1); else de = mais(ate, 1 - MAX_DIAS); }
      abrirVerificacao(avisar, de, ate, w);
    };
  };
  desenhar();
}
