// etiquetas-anomalia.js — Cadastros › Etiquetas › Anomalias dos boletins (23/12/2026)
//
// Pedido do Guilherme: três folhas A4 fixas, uma cor para cada pasta transparente,
// para o Lincoln saber onde guardar cada boletim com anomalia. Nada para preencher.
// Também saem do botão "Etiquetas de anomalias" na aba Boletins do Rastro.
// Abre numa janela própria, sem o CSS do app.

const $ = id => document.getElementById(id);
export const TELAS_ANOMALIA = ['etqAnomalias'];

const riscos = (r1, r2, angs) => angs.map(a => {
  const s = Math.sin(a * Math.PI / 180), c = Math.cos(a * Math.PI / 180);
  return `<path d="M${(50 + r1 * s).toFixed(1)} ${(50 - r1 * c).toFixed(1)}L${(50 + r2 * s).toFixed(1)} ${(50 - r2 * c).toFixed(1)}"/>`;
}).join('');
const RELOGIO = `<circle cx="50" cy="50" r="40"/>${riscos(31, 35, [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330])}<path d="M50 27V50L66 60"/>`;
const GALAO = '<path d="M38 24V12H58V24M34 24H60L78 40V82Q78 90 70 90H30Q22 90 22 82V36Q22 24 34 24Z"/><path d="M50 44C58 55 62 60 62 67A12 12 0 0 1 38 67C38 60 42 55 50 44Z" fill="currentColor"/>';
const PAINEL = `<path d="M20 78A40 40 0 1 1 80 78Z"/>${riscos(28, 33, [-90, -60, -30, 0, 30, 60, 90])}<path d="M50 52L67 37"/><circle cx="50" cy="52" r="4.5" fill="currentColor"/><rect x="36" y="63" width="28" height="9" rx="1.5" stroke-width="3.5"/>`;

const PASTAS = [
  { n: 1, nome: ['HORAS', 'TRABALHADAS'], pt: 62, cor: '#1B5E9E', claro: '#E6EFF8', icone: RELOGIO, itens: [] },
  { n: 2, nome: ['DEFENSIVOS'], pt: 75, cor: '#4A7A00', claro: '#EDF5DC', icone: GALAO, itens: ['Recomendações', 'Quantidades', 'Aplicações'] },
  { n: 3, nome: ['HORÍMETRO', 'E MÁQUINA'], pt: 71, cor: '#C2500A', claro: '#FCEDE2', icone: PAINEL, itens: ['Local', 'Outros'] },
];
const svg = i => `<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i}</svg>`;

export function htmlAnomalias(base, quais = [1, 2, 3]) {
  const folha = e => `<div class="f" style="--c:${e.cor};--k:${e.claro}"><header><img src="${base}img/sakuma-logo.png" alt="SAKUMA"><div><b>Anomalias dos boletins</b><span>Pasta ${e.n} de ${PASTAS.length}</span></div></header>
<div class="t${e.itens.length ? '' : ' so'}"><span class="n">${e.n}</span><div class="ic">${svg(e.icone)}</div><h1 style="font-size:${e.pt}pt">${e.nome.join('<br>')}</h1></div>
${e.itens.length ? `<div class="l">${e.itens.map(x => `<p>${x}</p>`).join('')}</div>` : ''}<footer><img src="${base}img/lop-marca.png" alt="LOP"></footer></div>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas de anomalias dos boletins</title><style>
@page{size:A4 portrait;margin:0}*{box-sizing:border-box;margin:0}body{background:#e9ebe6;font-family:Arial,Helvetica,sans-serif;color:#51534A}
.bar{text-align:center;padding:10px;font-size:14px}.bar button{font:bold 16px Arial;padding:10px 22px;border:0;border-radius:8px;background:#84BD00;color:#1B232B;cursor:pointer;margin-right:10px}
.f{width:210mm;height:296mm;overflow:hidden;margin:0 auto 6mm;background:#fff;padding:11mm 11mm 8mm;display:flex;flex-direction:column;gap:6mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;justify-content:space-between;align-items:center}header img{height:22mm}header div{text-align:right}header b{display:block;font-size:20pt;color:var(--c)}header span{font-size:14pt}
.t{position:relative;height:158mm;background:var(--c);color:#fff;border-radius:7mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9mm}
.n{position:absolute;left:9mm;top:6mm;font-size:84pt;font-weight:bold;line-height:1}
.ic{width:66mm;height:66mm;border-radius:50%;background:#fff;color:var(--c);display:flex;align-items:center;justify-content:center}.ic svg{width:47mm;height:47mm}
.so{height:auto;flex:1;gap:16mm}.so .ic{width:92mm;height:92mm}.so svg{width:66mm;height:66mm}
h1{line-height:1.08;text-align:center;white-space:nowrap}
.l{flex:1;display:flex;flex-direction:column;gap:3.5mm}.l p{flex:1;display:flex;align-items:center;justify-content:center;background:var(--k);border-left:4mm solid var(--c);border-radius:3mm;font-size:32pt;font-weight:bold}
footer{text-align:center}footer img{height:10mm;display:block;margin:auto}
@media print{body{background:#fff}.bar{display:none}.f{margin:0 auto;break-after:page}.f:last-child{break-after:auto}}
</style></head><body><div class="bar"><button onclick="window.print()">Imprimir</button>Impressora colorida · A4 · tamanho real</div>${PASTAS.filter(e => quais.includes(e.n)).map(folha).join('')}</body></html>`;
}

/** Abre as etiquetas e já chama a impressão. Tem de sair direto do toque. */
export async function imprimirAnomalias(quais) {
  const w = window.open('', '_blank');
  if (!w) { alert('O navegador bloqueou a janela da etiqueta. Libere os pop-ups deste site e toque de novo.'); return; }
  w.document.open(); w.document.write(htmlAnomalias(new URL('./', location.href.split(/[?#]/)[0]).href, quais)); w.document.close();
  await Promise.all([...w.document.images].map(i => i.complete ? 0 : new Promise(ok => { i.onload = i.onerror = ok; })));
  w.focus(); w.print();
}

/* ---------------- a tela ---------------- */
export function abrirAnomalias() {
  const alvo = $('telaEtqAnomalias');
  if (!alvo) return;
  alvo.innerHTML = `
    <header class="jor-cabecalho"><div>
      <div class="jor-cabecalho__titulo">Etiquetas de anomalias dos boletins</div>
      <div class="jor-cabecalho__sub">Folha A4 para as três pastas transparentes, uma cor para cada assunto</div></div></header>
    <div class="jor-corpo">
      <div class="jor-barra et-barra"><button class="btn principal" type="button" data-ea="0">🖨 Imprimir as 3</button></div>
      <div style="display:flex;flex-wrap:wrap;gap:16px;margin:14px 0">
        ${PASTAS.map(e => `<div style="width:210px;border:1px solid #d5d8cf;border-radius:12px;overflow:hidden;background:#fff;display:flex;flex-direction:column">
          <div style="background:${e.cor};color:#fff;padding:12px;text-align:center;height:176px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;position:relative">
            <b style="position:absolute;left:12px;top:6px;font-size:28px">${e.n}</b>
            <span style="width:76px;height:76px;border-radius:50%;background:#fff;color:${e.cor};padding:12px;display:block">${svg(e.icone)}</span>
            <b style="font-size:19px;line-height:1.15">${e.nome.join('<br>')}</b></div>
          <div style="flex:1;padding:10px;text-align:center;font-size:14px;color:#51534A;min-height:44px">${e.itens.join(' · ')}</div>
          <button class="btn" type="button" data-ea="${e.n}" style="margin:0 10px 10px">🖨 Imprimir só esta</button></div>`).join('')}
      </div>
      <p class="dc-sem jor-nota">Na impressão: impressora colorida, A4, <b>100% / tamanho real</b>, margens <b>Nenhuma</b>.</p>
    </div>`;
  alvo.querySelectorAll('[data-ea]').forEach(b => b.addEventListener('click', () => imprimirAnomalias(Number(b.dataset.ea) ? [Number(b.dataset.ea)] : undefined)));
}
