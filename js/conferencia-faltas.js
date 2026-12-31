// conferencia-faltas.js — folha semanal "Conferência de faltas" (30/12/2026, pedido do Guilherme)
//
// O Lincoln tinha dificuldade para confirmar com o gerente de campo se o dia
// sem boletim foi falta. Depois de marcar os boletins, ele imprime esta folha:
// só quem ficou sem boletim na semana (não entregou, sem marcação ou já marcado
// como falta). O gerente marca um X no que aconteceu e assina; o Lincoln lança
// o que voltou marcado. Uma folha por destino do DP (Matriz, Quebra Cocão).
// Embaixo do nome vão as horas extras do mês já lançadas, até o último dia lançado, para
// decidir ali se a falta é descontada das horas. A folha só registra a decisão.
// Funções puras: quem busca os dados é o jornada-boletins.js.

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SEM = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const mais = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = s => new Date(s + 'T00:00:00Z').getUTCDay();
const br = s => s.split('-').reverse().join('/');
const curto = s => br(s).slice(0, 5);

/** Segunda-feira da semana do dia. */
export const segundaDe = d => mais(d, -((dow(d) + 6) % 7));
/** Os 7 dias da semana que começa em `ini`. */
export const diasDaSemana = ini => Array.from({ length: 7 }, (_, i) => mais(ini, i));
/** Semana que abre primeiro: olhando hoje, de segunda a quarta é a anterior (a que acabou de ser recolhida). */
export const semanaSugerida = (dia, hoje) => mais(segundaDe(dia), dia === hoje && [1, 2, 3].includes(dow(dia)) ? -7 : 0);

/**
 * Quem ficou sem boletim, por destino.
 * pessoas: [{ id, nome, fazenda, destino, admissao }]; sit(id, d) → situação ou null;
 * lancado(id, d) → já tem lançamento na jornada; cobra(id, d) → o dia pede boletim.
 */
export function montar(pessoas, ini, hoje, { sit, lancado, cobra }) {
  const grupos = new Map();
  for (const p of pessoas) {
    const dias = diasDaSemana(ini).filter(d => d < hoje && (!p.admissao || d >= p.admissao) && !lancado(p.id, d)).map(d => {
      const s = sit(p.id, d);
      const nota = s === 'faltou' ? 'marcado como falta' : s === 'nao_entregou' ? '' : !s && cobra(p.id, d) ? 'dia sem marcação' : null;
      return nota === null ? null : { d, nota };
    }).filter(Boolean);
    if (!dias.length) continue;
    if (!grupos.has(p.destino)) grupos.set(p.destino, []);
    grupos.get(p.destino).push({ ...p, dias });
  }
  return [...grupos].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
    .map(([destino, l]) => ({ destino, pessoas: l.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), dias: l.reduce((s, x) => s + x.dias.length, 0) }));
}

const horas = m => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`;
/** extra: { min, ate } — horas do mês e o último dia lançado; null = sem lançamento ou sem rede. */
const linhaExtra = e => e ? `<small class="he">Horas extras até ${curto(e.ate)}: <b>${horas(e.min)}</b></small>` : '<small class="he">Horas extras: sem dados do mês</small>';
const COLS = ['Falta sem justificar', 'Falta justificada', 'Descontar das horas', 'Atestado', 'Descanso', 'Trabalhou, falta o boletim'];

export function htmlConferencia(grupos, ini, { base = '', filtro = '' } = {}) {
  const fim = mais(ini, 6);
  const folha = g => `<section class="f"><table><colgroup><col style="width:66mm"><col style="width:36mm">${COLS.map(() => '<col style="width:20mm">').join('')}<col></colgroup><thead>
    <tr class="topo"><td colspan="9"><div class="cab"><img src="${base}img/sakuma-logo.png" alt="SAKUMA"><div class="tt"><b>CONFERÊNCIA DE FALTAS</b>${esc(g.destino)}</div>
      <div class="sm">semana de<b>${curto(ini)} a ${br(fim)}</b></div></div>
      <p class="ins">Estes dias ficaram <b>sem boletim</b>. Gerente de campo: marque um <b>X</b> no que aconteceu em cada dia. Se a falta for descontada das horas extras, marque também <b>Descontar das horas</b>. Assine no fim e devolva ao escritório.</p></td></tr>
    <tr><th class="n">Funcionário</th><th class="d">Dia</th>${COLS.map(c => `<th class="x">${c}</th>`).join('')}<th>Motivo ou observação</th></tr></thead>
    ${g.pessoas.map((p, k) => `<tbody class="${k % 2 ? '' : 'z'}">${p.dias.map((x, i) => `<tr>${i ? '' : `<td class="n" rowspan="${p.dias.length}"><b>${esc(p.nome)}</b><small>${esc(p.fazenda || '')}</small>${linhaExtra(p.extra)}</td>`}
      <td class="d"><b>${curto(x.d)}</b> ${SEM[dow(x.d)]}${x.nota ? `<small>${x.nota}</small>` : ''}</td>${COLS.map(() => '<td class="x"><i></i></td>').join('')}<td></td></tr>`).join('')}</tbody>`).join('')}
    </table>
    <div class="pe"><p class="tot">${g.dias} ${g.dias === 1 ? 'dia' : 'dias'} para conferir, de ${g.pessoas.length} ${g.pessoas.length === 1 ? 'pessoa' : 'pessoas'}</p>
      <div class="as"><span>Gerente de campo (assinatura)</span><span>Data da conferência</span><span>Lançado na jornada por / data</span></div>
      <img src="${base}img/lop-marca.png" alt="LOP"></div></section>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Conferência de faltas ${curto(ini).replace('/', '-')} a ${br(fim).replace(/\//g, '-')}</title><style>
@page{size:A4 landscape;margin:9mm 10mm}*{box-sizing:border-box}
body{margin:0;background:#e9ebe6;font-family:Arial,Helvetica,sans-serif;color:#51534A;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap;padding:10px}.bar button{font:bold 16px Arial;padding:10px 18px;border:1px solid #51534A;border-radius:8px;background:#fff;color:#51534A;cursor:pointer}
.bar #cfImp{background:#84BD00;border-color:#84BD00;color:#1B232B}.bar button:disabled{opacity:.45;cursor:default}
.f{width:277mm;margin:0 auto 8mm;background:#fff}.f+.f{break-before:page}
table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:.3mm solid #51534A;padding:1mm 2mm;font-size:11pt}
.topo td{border:0;padding:0 0 2.5mm}.cab{display:flex;justify-content:space-between;align-items:center;border-bottom:1mm solid #84BD00;padding-bottom:2mm}
.cab img{height:16mm}.tt{text-align:center;font-size:13pt}.tt b{display:block;font-size:18pt;color:#744F28}.sm{text-align:right;font-size:10pt}.sm b{display:block;font-size:14pt;color:#744F28}
.ins{margin:2.5mm 0 0;font-size:12pt}th{background:#744F28;color:#fff;font-size:9pt;padding:1mm;text-align:center}
.n,.d{text-align:left}.d{white-space:nowrap}.x{text-align:center}
tbody td{height:10.5mm}.z td{background:#F1F8E0}td small{display:block;font-size:8.5pt}td .he{font-size:10pt;margin-top:.6mm;color:#744F28}td i{display:inline-block;width:6.5mm;height:6.5mm;border:.5mm solid #51534A;background:#fff;vertical-align:middle}
tr,tbody,.pe{break-inside:avoid}.pe{padding-top:3mm}.tot{margin:0;font-weight:bold;background:#DCE9B8;padding:2mm;font-size:11pt}
.as{display:grid;grid-template-columns:1.4fr .8fr 1.2fr;gap:10mm;margin-top:14mm}.as span{border-top:.35mm solid #51534A;text-align:center;font-size:10pt;padding-top:1mm}
.pe img{height:8mm;display:block;margin:4mm auto 0}.vz{width:277mm;max-width:100%;margin:0 auto;background:#fff;padding:20mm;text-align:center;font-size:15pt}
@media print{body{background:#fff}.bar{display:none}.f{margin:0}}
</style></head><body><div class="bar"><button id="cfAnt">◀ Semana anterior</button><b>${curto(ini)} a ${br(fim)}${filtro ? ' · ' + esc(filtro) : ''}</b><button id="cfProx">Semana seguinte ▶</button><button id="cfImp" ${grupos.length ? '' : 'disabled'}>Imprimir</button></div>
${grupos.map(folha).join('') || '<div class="vz">Ninguém ficou sem boletim nesta semana. Nada para conferir.</div>'}</body></html>`;
}
