// pacote-etiqueta.js — etiqueta A4 da pasta de boletins (22/12/2026, pedido do Guilherme)
//
// Vai na frente da pasta plástica da Matriz e serve de roteiro para lançar:
// traz TODOS os pacotes recolhidos no mesmo dia, na ordem Matriz → Gilsônio →
// Quebra Cocão (que não tem papel, fica no OneDrive), cada um com o quadradinho.
// Pacote que ainda não existe no Rastro sai com a linha em branco. Início e
// fim do lançamento e as anomalias são escritos à mão. O QR Code abre o pacote
// no Rastro. Abre numa janela própria, sem o CSS do app.
// O pacote da Quebra Cocão tem etiqueta própria (22/12/2026, pedido dele): só o
// pacote dela, para a Laís manter o controle — com o que ela confere antes de
// passar para o Lincoln.

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const semAcento = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ehGils = t => /gils/.test(semAcento(t.pacote.nome));

/** Os pacotes do dia, na ordem de lançar. `t` é o pacote onde se tocou. */
export function pacotesDoDia(tarefas, t) {
  const rec = t.pacote.rec || t.data;
  if (t.pacote.faz === 'qc') return { rec, qc: true, principal: t, linhas: [{ t, nome: 'Quebra Cocão', obs: ['Salvos no OneDrive', t.pacote.nome].filter(Boolean).join(' · '), o: 3 }] };
  const l = tarefas.filter(x => x.ativo !== false && x.pacote && (x.pacote.rec || x.data) === rec);
  const ordem = x => x.pacote.faz === 'qc' ? 3 : ehGils(x) ? 2 : x.pacote.nome ? 1 : 0;
  l.sort((a, b) => ordem(a) - ordem(b) || String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
  const linhas = l.map(x => ({ t: x, nome: x.pacote.faz === 'qc' ? 'Quebra Cocão' : ehGils(x) ? 'Gilsônio' : 'Matriz',
    obs: [x.pacote.faz === 'qc' ? 'Não tem papel: está no OneDrive' : '', !ehGils(x) ? x.pacote.nome : ''].filter(Boolean).join(' · '), o: ordem(x) }));
  const falta = (nome, obs, o) => { if (!linhas.some(x => x.o === o || (o === 0 && x.o === 1))) linhas.push({ t: null, nome, obs, o }); };
  falta('Matriz', 'Ainda não criado no Rastro', 0);
  const semGils = l.some(x => x.pacote.sem_gilsonio);
  falta('Gilsônio', semGils ? 'Não veio boletim neste recolhimento' : 'Ainda não criado no Rastro', 2);
  if (semGils) linhas.filter(x => !x.t && x.o === 2).forEach(x => { x.vazio = true; });
  falta('Quebra Cocão', 'Ainda não criado no Rastro · fica no OneDrive', 3);
  linhas.sort((a, b) => a.o - b.o);
  const principal = t.pacote.faz !== 'qc' && !ehGils(t) ? t : (linhas.find(x => x.t && x.o < 2)?.t || t);
  return { rec, linhas, principal };
}

/* Jornada e Agro separados (30/12/2026, pedido dele): num dia ele marca os boletins e já
   lança no Gestão de jornada; o pacote vai para o Agro na terça, na quinta e na sexta à tarde. Cada pacote tem os
   dois quadradinhos, e cada sistema tem data, horário e rubrica. Na Quebra Cocão quem
   lança a jornada é a Laís. */
/* Anomalias na folha da Matriz (23/12/2026, pedido dele): só a quantidade, com insumos e
   normais. Quem lança separa esses boletins em outro pacote, para o dia seguinte de manhã.
   O operador e o que foi ficam no pacote, dentro do Rastro. */
/* A folha tem 275 mm, e não os 297 do A4, para caber numa página só também quando a
   impressora está em papel Carta (279 mm) — saía o pé numa 2ª folha (28/12/2026). */
const LINHA_VAZIA = '<tr><td></td><td></td><td></td><td></td></tr>';

export function htmlEtiqueta({ rec, linhas, principal, qc }, { numero, qr, base }) {
  const nro = t => numero(t) ? '#' + numero(t) : '';
  const v = x => x === '' ? '<i></i>' : `<b>${x}</b>`;
  const linha = (x, k) => {
    const n = x.t ? Number(x.t.pacote.n) || 0 : x.vazio ? 0 : '', i = x.t ? Number(x.t.pacote.i) || 0 : x.vazio ? 0 : '';
    const feito = qc ? !!x.t?.pacote.conferido_em : x.t?.situacao === 'feito';
    const quad = `<span class="q">${feito ? '✓' : ''}</span>`;
    return `<tr><td class="o">${k + 1}º</td><td class="nm"><b>${esc(x.nome)}</b><small>${esc(x.obs || (x.t === principal ? 'Nesta pasta' : ''))}</small></td>
      <td class="cod">${(x.t && nro(x.t)) || (x.vazio ? '—' : '# <i></i>')}</td><td>${v(n)}</td><td>${v(i)}</td><td>${v(x.t || x.vazio ? n + i : '')}</td>
      ${qc ? '' : `<td>${x.vazio ? '—' : x.o === 3 ? '<small class="la">Laís lança</small>' : quad}</td>`}<td>${x.vazio ? '—' : quad}</td></tr>`;
  };
  const [a, m, d] = rec.split('-'), muitas = linhas.length > 4;
  const quando = t => `<div><b>${t}</b><p>Data: ____ / ____ / ______</p><p>Horário: ____ : ____</p></div>`;
  const sistema = (t, q) => `<div><b>${t}</b><small>${q}</small><p>Data: ___ / ___ / ____ &nbsp;Rubrica: ________</p><p>Início: ____ : ____ &nbsp; Fim: ____ : ____</p><p>Tempo sem pausas: ____ h ____ min</p></div>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiqueta pacote boletim ${d}-${m}-${a}</title><style>
@page{size:A4 portrait;margin:0}*{box-sizing:border-box}
body{margin:0;background:#e9ebe6;font-family:Arial,Helvetica,sans-serif;color:#51534A}
.bar{text-align:center;padding:10px}.bar button{font:bold 16px Arial;padding:10px 22px;border:0;border-radius:8px;background:#84BD00;color:#1B232B;cursor:pointer}
.f{width:210mm;height:275mm;overflow:hidden;break-inside:avoid;margin:0 auto;background:#fff;padding:8mm 12mm 4mm;display:flex;flex-direction:column;gap:${muitas ? 2.2 : 3}mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:1.2mm solid #84BD00;padding-bottom:2mm}
header .lg{height:19mm}header div{text-align:center;font-size:12pt}header div b{display:block;font-size:18pt;color:#744F28}
.qr{width:29mm;text-align:center;font-size:8pt}.qr svg{width:25mm;height:25mm;display:block;margin:0 auto}
.cima{display:grid;grid-template-columns:1fr 1fr 1fr;border:.5mm solid #744F28}.cima div{padding:1.8mm 4mm;border-left:.5mm solid #744F28}.cima div:first-child{border:0}
.cima small{display:block;font-size:10.5pt}.cima b{font-size:32pt;color:#744F28;line-height:1.1;white-space:nowrap}
h2{font-size:13.5pt;color:#744F28;margin:0 0 1.5mm}table{width:100%;border-collapse:collapse}
td,th{border:.35mm solid #51534A;text-align:center;padding:1mm 1.5mm}th{background:#744F28;color:#fff;font-size:10.5pt}
td{height:${muitas ? 10.5 : 14.5}mm;font-size:${muitas ? 14 : 18}pt}tr:nth-child(odd) td{background:#F1F8E0}
.o{width:12mm;font-weight:bold;color:#744F28}.nm{text-align:left;padding-left:3mm;width:${qc ? 64 : 65}mm}.nm small{display:block;font-size:${qc ? 10 : 9.5}pt;margin-top:${muitas ? 0 : .6}mm}
.cod{font-weight:bold;width:${qc ? 32 : 25}mm;white-space:nowrap}td i{display:inline-block;width:11mm;height:7mm;border-bottom:.35mm solid #51534A}.cod i{width:${qc ? 19 : 14}mm}
.q{display:inline-block;width:9.5mm;height:9.5mm;line-height:8.4mm;font-size:17pt;border:.7mm solid #51534A;background:#fff;vertical-align:middle;flex:none}
.p{display:flex;align-items:center;gap:4mm;font-size:13pt;border:.35mm solid #51534A;padding:${muitas ? 1 : 1.5}mm 4mm}.p+.p{border-top:0}
.h{display:grid;grid-template-columns:1fr 1fr;gap:5mm}.h>div{border:.5mm solid #744F28;padding:3mm 4mm;font-size:12.5pt}
.h b{display:block;color:#744F28;font-size:13.5pt;margin-bottom:4.5mm}.h p{margin:0 0 3.5mm;white-space:nowrap}.h p:last-child{margin:0}
.an{flex:1;min-height:0;display:flex;flex-direction:column}.an table{flex:1}.an td{height:auto;background:#fff!important}.an th{height:7mm}
.sis>div{padding:${muitas ? 1.2 : 2}mm 4mm;font-size:12pt}.sis b{margin:0;font-size:14pt}.sis small{display:block;font-size:10pt;margin-bottom:${muitas ? 1.6 : 2.5}mm}.sis p{margin-bottom:${muitas ? 1.8 : 2.6}mm}.la{font-size:9pt;display:block;line-height:1.2}
/* de quais dias são os boletins da pasta (23/12/2026, igual à etiqueta antiga de papel) */
.ds{display:flex;justify-content:space-between;align-items:center;border:.5mm solid #744F28;border-top:0;padding:2mm 4mm;font-size:12.5pt}.ds b{color:#744F28}
.ds span{display:flex;align-items:center;gap:1.6mm;font-weight:bold}.ds i{width:6mm;height:6mm;border:.6mm solid #51534A;background:#fff}
.an.res table{flex:none}.res td{height:${muitas ? 8 : 11}mm;width:33.33%}.res .tt{background:#DCE9B8!important}.res .p{margin-top:2mm}
footer{text-align:center;margin-top:auto}footer img{height:9mm}
@media print{body{background:#fff}.bar{display:none}}
</style></head><body><div class="bar"><button onclick="window.print()">Imprimir</button></div><div class="f">
<header><img class="lg" src="${base}img/sakuma-logo.png" alt="SAKUMA"><div><b>PACOTE DE BOLETINS</b>${qc ? 'Controle da Quebra Cocão' : 'Roteiro de lançamento'}</div>${qr ? `<span class="qr">${qr}Abrir no Rastro</span>` : '<span class="qr"></span>'}</header>
<div><div class="cima"><div><small>Fazenda</small><b${qc ? ' style="font-size:19pt;line-height:1.9"' : ''}>${qc ? 'QUEBRA COCÃO' : 'MATRIZ'}</b></div><div><small>Recolhido em</small><b>${d}/${m}/${a.slice(2)}</b></div><div><small>Pacote no Rastro</small><b>${nro(principal) || '#'}</b></div></div><div class="ds"><b>Dia da semana:</b>${['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'].map(x => `<span><i></i>${x}</span>`).join('')}</div></div>
<section><h2>${qc ? 'Boletins deste pacote' : 'Lançar nesta ordem e marcar cada um ao terminar'}</h2><table><tr><th></th><th>Pacote</th><th>Código</th><th>Normais</th><th>Com insumos</th><th>Total</th>${qc ? '<th>Conferido</th>' : '<th>Jornada</th><th>Agro</th>'}</tr>${linhas.map(linha).join('')}</table></section>
<section><h2>${qc ? 'Antes de passar para o Lincoln' : 'Antes de fechar o pacote'}</h2>${(qc
  ? ['Boletins salvos na pasta do OneDrive', 'Anomalias registradas dentro do pacote, no Rastro', 'Toquei em "Conferido → Lincoln lançar"']
  : ['Ver painel no Gestão de jornada', 'Todos os pacotes acima estão lançados no Agro e concluídos no Rastro']).map(x => `<div class="p"><span class="q"></span>${x}</div>`).join('')}</section>
${qc ? `<div class="h">${quando('CONFERIDO EM') + quando('PASSADO PARA O LINCOLN EM')}</div>`
  : `<section><h2>Lançamento em cada sistema</h2><div class="h sis">${sistema('1º GESTÃO DE JORNADA', 'No dia em que marcou os boletins') + sistema('2º AGRO', 'Terça, quinta ou sexta à tarde')}</div></section>`}
${qc ? `<section class="an"><h2>Anomalias encontradas ao conferir</h2><table><tr><th style="width:32mm">Data</th><th style="width:48mm">Operador</th><th>O que foi</th><th style="width:23mm">Resolvido</th></tr>${LINHA_VAZIA.repeat(6)}</table></section>` : `<section class="an res"><h2>Anomalias encontradas ao lançar (só a quantidade)</h2><table><tr><th>Com insumos</th><th>Normais</th><th>Total</th></tr><tr><td></td><td></td><td class="tt"></td></tr></table>
<div class="p"><span class="q"></span>Separei em outro pacote, para resolver no dia seguinte de manhã</div></section>`}
<footer><img src="${base}img/lop-marca.png" alt="LOP"></footer></div></body></html>`;
}

/** Abre a etiqueta e já chama a impressão. Tem de sair direto do toque (a janela é aberta antes de qualquer espera). */
export async function imprimirEtiqueta(tarefas, t, { numero, svgQr }) {
  const w = window.open('', '_blank');
  if (!w) { alert('O navegador bloqueou a janela da etiqueta. Libere os pop-ups deste site e toque de novo.'); return; }
  const base = new URL('./', location.href.split(/[?#]/)[0]).href;
  const dia = pacotesDoDia(tarefas, t);
  let qr = '';
  try { qr = await svgQr(`${base}?area=cronograma&tarefa=t:${dia.principal.id}`); } catch {}
  w.document.open(); w.document.write(htmlEtiqueta(dia, { numero, qr, base })); w.document.close();
  await Promise.all([...w.document.images].map(i => i.complete ? 0 : new Promise(ok => { i.onload = i.onerror = ok; })));
  w.focus(); w.print();
}
