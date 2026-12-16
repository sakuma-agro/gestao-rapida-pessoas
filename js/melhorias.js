// melhorias.js — Melhorias e anomalias do LOP (16/12/2026).
//
// Pedido do Guilherme: em vez de mandar print no grupo do WhatsApp, quem usa o
// LOP envia de qualquer tela a melhoria ou a anomalia — print + descrição — pelo
// botão 💡 do topo. Regra dele (16/12/2026): o Claude SÓ lê e mexe nos
// pedidos registrados depois de perguntar a ele — nada automático. Quando ele
// autoriza, o Claude confere no app e no banco e escreve a análise; o admin
// decide em LOP - Principal › Melhorias e anomalias. Nada é publicado sem o ok dele.
//
// Tabela app_melhorias (supabase/melhorias.sql). Print no Drive:
// lop/melhoria/<id>/… (função arquivos). Quem enviou vê os próprios pedidos e
// a resposta em "Meus pedidos".

import { estado } from './store.js';
import { acesso } from './acesso.js';
import { campoAnexos, listarArquivos, abrirArquivo, urlDoArquivo } from './arquivos.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dataHora = iso => { if (!iso) return ''; const d = new Date(iso);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' +
    d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
const num = id => '#' + String(id).padStart(4, '0');

export const SITUACOES = {
  recebida:   { rot: 'Recebida', cls: 'ml-s-cinza' },
  em_analise: { rot: 'Em análise', cls: 'ml-s-cinza' },
  aguardando: { rot: 'Aguardando você', cls: 'ml-s-alerta' },
  aprovada:   { rot: 'Aprovada · vai ser publicada', cls: 'ml-s-verde' },
  ajuste:     { rot: 'Ajuste pedido', cls: 'ml-s-alerta' },
  publicada:  { rot: 'Publicada', cls: 'ml-s-verde' },
  resolvida:  { rot: 'Resolvida', cls: 'ml-s-verde' },
  recusada:   { rot: 'Recusada', cls: 'ml-s-cinza' },
};
const ABERTAS = ['recebida', 'em_analise', 'aguardando', 'aprovada', 'ajuste'];
const ICONE = { melhoria: '💡', anomalia: '⚠️' };
const rotSit = r => (SITUACOES[r.situacao] || SITUACOES.recebida).rot + (r.situacao === 'publicada' && r.versao ? ' · ' + r.versao : '');

/* ---------------- onde a pessoa está ---------------- */
const visivel = el => !!el && el.offsetParent !== null && !el.closest('.topo, dialog');
function tituloEm(doc) {
  try {
    const cands = doc.querySelectorAll('.jor-cabecalho__titulo, .tela h2, main h2, .tela h1, main h1, h2');
    for (const el of cands) if (visivel(el) && el.textContent.trim()) return el.textContent.trim().replace(/\s+/g, ' ').slice(0, 80);
  } catch { /* moldura de outro endereço */ }
  return '';
}
function ondeAgora() {
  const partes = [];
  const bArea = $('bArea');
  partes.push(bArea && !bArea.hidden ? ($('areaNome')?.textContent || '').trim() : 'Início');
  let t = '';
  for (const fr of document.querySelectorAll('iframe')) {
    if (fr.offsetParent === null) continue;
    try { t = tituloEm(fr.contentDocument); } catch { t = ''; }
    if (t) break;
  }
  if (!t) t = tituloEm(document);
  if (t && t !== partes[0]) partes.push(t);
  return partes.filter(Boolean).join(' › ');
}

/* ---------------- botão do topo e diálogo ---------------- */
let anexos = null, tipoEscolhido = 'melhoria';

function montarDialogo() {
  const d = document.createElement('dialog');
  d.id = 'dlgMelhoria';
  d.className = 'ml-dlg';
  d.innerHTML = `<form method="dialog" id="mlForm">
    <h3>Melhorias e anomalias do LOP</h3>
    <div class="ml-abas" role="tablist">
      <button type="button" class="ml-aba ativa" data-aba="enviar">Enviar</button>
      <button type="button" class="ml-aba" data-aba="meus">Meus pedidos</button>
    </div>
    <div id="mlEnviar">
      <p class="dica">Tire o print da tela, descreva e envie. Vai direto para análise e a resposta aparece em "Meus pedidos".</p>
      <label class="ml-rot">Onde</label>
      <input type="text" id="mlOnde" maxlength="160" placeholder="Área › tela">
      <label class="ml-rot">O que é</label>
      <div class="ml-tipos">
        <button type="button" class="ml-tipo ativo" data-tipo="melhoria">💡 Melhoria</button>
        <button type="button" class="ml-tipo" data-tipo="anomalia">⚠️ Anomalia</button>
      </div>
      <label class="ml-rot" for="mlDesc">Descreva a melhoria ou anomalia</label>
      <textarea id="mlDesc" rows="4" maxlength="2000" placeholder="O que acontece e o que deveria acontecer"></textarea>
      <div id="mlPrint"></div>
      <p class="aviso erro" id="mlAviso" hidden></p>
      <div class="barra entre">
        <button class="btn" data-fechar-ml>Cancelar</button>
        <button type="button" class="btn principal" id="mlEnviarBtn">Enviar</button>
      </div>
    </div>
    <div id="mlMeus" hidden>
      <div id="mlMeusLista"><p class="dica">Carregando…</p></div>
      <div class="barra"><button class="btn" data-fechar-ml>Fechar</button></div>
    </div>
  </form>`;
  document.body.appendChild(d);
  anexos = campoAnexos($('mlPrint'), { area: 'lop', tipo: 'melhoria', rotulo: 'Print da tela (obrigatório)', dica: 'foto ou print', foto: true });

  d.querySelectorAll('[data-fechar-ml]').forEach(b => b.addEventListener('click', ev => { ev.preventDefault(); d.close(); }));
  d.querySelectorAll('.ml-tipo').forEach(b => b.addEventListener('click', () => {
    tipoEscolhido = b.dataset.tipo;
    d.querySelectorAll('.ml-tipo').forEach(x => x.classList.toggle('ativo', x === b));
  }));
  d.querySelectorAll('.ml-aba').forEach(b => b.addEventListener('click', () => mostrarAba(b.dataset.aba)));
  $('mlEnviarBtn').addEventListener('click', enviar);
  $('mlMeusLista').addEventListener('click', cliqueLista);
  return d;
}

function mostrarAba(aba) {
  document.querySelectorAll('#dlgMelhoria .ml-aba').forEach(x => x.classList.toggle('ativa', x.dataset.aba === aba));
  $('mlEnviar').hidden = aba !== 'enviar';
  $('mlMeus').hidden = aba !== 'meus';
  if (aba === 'meus') carregarMeus();
}

function aviso(t) { const a = $('mlAviso'); a.textContent = t || ''; a.hidden = !t; }

async function abrirDialogo() {
  const d = $('dlgMelhoria') || montarDialogo();
  $('mlOnde').value = ondeAgora();
  $('mlDesc').value = '';
  tipoEscolhido = 'melhoria';
  d.querySelectorAll('.ml-tipo').forEach(x => x.classList.toggle('ativo', x.dataset.tipo === 'melhoria'));
  aviso('');
  mostrarAba('enviar');
  await anexos.abrir(null);
  d.showModal();
}

async function enviar() {
  const desc = $('mlDesc').value.trim();
  if (!desc) { aviso('Descreva a melhoria ou a anomalia.'); $('mlDesc').focus(); return; }
  if (!anexos.mudou) { aviso('Coloque o print da tela.'); return; }
  if (!navigator.onLine) { aviso('Sem internet agora. Tente de novo quando o sinal voltar.'); return; }
  const b = $('mlEnviarBtn');
  b.disabled = true; b.textContent = 'Enviando…'; aviso('');
  try {
    const { data, error } = await estado.cliente.from('app_melhorias').insert({
      tipo: tipoEscolhido, onde: $('mlOnde').value.trim() || null, descricao: desc,
      criado_por: acesso.email, criado_nome: acesso.nome || acesso.email.split('@')[0],
    }).select('id').single();
    if (error) throw error;
    await anexos.salvar(data.id);
    $('dlgMelhoria').close();
    toast(`Enviado (${num(data.id)}). Obrigado! A resposta aparece em "Meus pedidos".`);
  } catch (e) {
    aviso('Não foi possível enviar: ' + (e.message || e));
  } finally { b.disabled = false; b.textContent = 'Enviar'; }
}

function toast(t) {
  let el = $('mlToast');
  if (!el) { el = document.createElement('div'); el.id = 'mlToast'; el.className = 'ml-toast'; document.body.appendChild(el); }
  el.textContent = t; el.classList.add('ver');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('ver'), 4500);
}

/* ---------------- listas ---------------- */
async function buscar(soMeus) {
  let q = estado.cliente.from('app_melhorias').select('*').order('criado_em', { ascending: false }).limit(200);
  if (soMeus) q = q.eq('criado_por', acesso.email);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

function cartao(r, admin) {
  const s = SITUACOES[r.situacao] || SITUACOES.recebida;
  const acoes = [];
  if (admin && r.situacao === 'aguardando') {
    if (r.previa) acoes.push(['aprovada', 'Aprovar e publicar', 'principal'], ['ajuste', 'Pedir ajuste', ''], ['recusada', 'Recusar', '']);
    else acoes.push(['resolvida', 'Ok, entendido', 'principal'], ['ajuste', 'Responder', ''], ['recusada', 'Recusar', '']);
  } else if (admin && ['recebida', 'em_analise', 'ajuste'].includes(r.situacao)) {
    acoes.push(['recusada', 'Recusar', '']);
  }
  return `<article class="ml-item" data-id="${r.id}">
    <div class="ml-cab"><span>${num(r.id)} · ${esc(r.criado_nome || r.criado_por)} · ${dataHora(r.criado_em)}</span>
      <span class="ml-sit ${s.cls}">${esc(rotSit(r))}</span></div>
    <div class="ml-tx">${ICONE[r.tipo] || ''} ${r.onde ? `<b>${esc(r.onde)}</b> — ` : ''}${esc(r.descricao)}</div>
    ${r.analise ? `<div class="ml-analise"><b>Análise do Claude:</b> ${esc(r.analise)}${r.previa ? ` <a href="${esc(r.previa)}" target="_blank" rel="noopener">Ver prévia da tela</a>` : ''}</div>` : ''}
    ${r.resposta ? `<div class="ml-resposta"><b>Resposta:</b> ${esc(r.resposta)}</div>` : ''}
    <div class="ml-acoes"><button type="button" class="btn mini" data-print="${r.id}">📎 Ver print</button>
      <button type="button" class="btn mini ml-zap" data-zap="${r.id}"><img src="img/whatsapp.png" alt="">Compartilhar</button>
      ${acoes.map(([sit, rot, cls]) => `<button type="button" class="btn mini ${cls}" data-sit="${sit}" data-id="${r.id}">${rot}</button>`).join('')}</div>
  </article>`;
}

async function verPrint(id) {
  try {
    const l = await listarArquivos('lop', 'melhoria', String(id));
    if (!l.length) { toast('O print ainda está subindo ou não foi encontrado.'); return; }
    abrirArquivo(l[0].chave);
  } catch (e) { toast('Não foi possível abrir o print: ' + (e.message || e)); }
}

async function carregarMeus() {
  const el = $('mlMeusLista');
  try {
    const l = await buscar(true);
    ultimos = l;
    el.innerHTML = l.length ? l.map(r => cartao(r, false)).join('') : '<p class="dica">Você ainda não enviou nenhum pedido.</p>';
  } catch (e) { el.innerHTML = `<p class="aviso erro">Não foi possível carregar: ${esc(e.message || e)}</p>`; }
}

function cliqueLista(ev) {
  const b = ev.target.closest('button[data-print]');
  if (b) verPrint(b.dataset.print);
  const z = ev.target.closest('button[data-zap]');
  if (z) compartilhar(Number(z.dataset.zap), z);
}

/* Compartilhar no WhatsApp (16/12/2026, pedido dele): o print vai como imagem
   e o texto do pedido na legenda. Sem suporte a enviar arquivo (computador),
   abre o WhatsApp Web só com o texto. */
let ultimos = [];
function textoZap(r) {
  return [`${ICONE[r.tipo] || ''} *${r.tipo === 'anomalia' ? 'Anomalia' : 'Melhoria'} ${num(r.id)} — LOP*`,
    r.onde ? `📍 ${r.onde}` : '', `📝 ${r.descricao}`,
    `👤 ${r.criado_nome || r.criado_por} · ${dataHora(r.criado_em)}`, `📌 ${rotSit(r)}`,
    r.analise ? `\n💬 Análise: ${r.analise}` : '', r.resposta ? `↩️ Resposta: ${r.resposta}` : '']
    .filter(Boolean).join('\n');
}
async function compartilhar(id, botao) {
  const r = ultimos.find(x => x.id === id);
  if (!r) return;
  const texto = textoZap(r);
  if (botao) botao.disabled = true;
  try {
    let arquivo = null;
    try {
      const l = await listarArquivos('lop', 'melhoria', String(id));
      if (l.length) {
        const blob = await (await fetch(await urlDoArquivo(l[0].chave))).blob();
        arquivo = new File([blob], `${r.tipo}-${String(id).padStart(4, '0')}.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`, { type: blob.type || 'image/jpeg' });
      }
    } catch { /* sem o print: vai só o texto */ }
    if (arquivo && navigator.canShare?.({ files: [arquivo] })) {
      await navigator.share({ files: [arquivo], text: texto });
    } else if (navigator.share && !arquivo) {
      await navigator.share({ text: texto });
    } else {
      window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
      if (arquivo) toast('No computador o WhatsApp Web recebe só o texto. Use "Ver print" para anexar a imagem.');
    }
  } catch (e) { if (e?.name !== 'AbortError') toast('Não foi possível compartilhar: ' + (e.message || e)); }
  finally { if (botao) botao.disabled = false; }
}

/* ---------------- painel do admin (LOP - Principal) ---------------- */
let filtro = 'abertas';
export async function desenharPainelMelhorias(el) {
  if (!el) return;
  el.innerHTML = '<p class="dica">Carregando…</p>';
  let l;
  try { l = await buscar(false); }
  catch (e) { el.innerHTML = `<p class="aviso erro">Não foi possível carregar: ${esc(e.message || e)}</p>`; return; }
  ultimos = l;
  const conta = f => l.filter(f).length;
  const vis = filtro === 'abertas' ? l.filter(r => ABERTAS.includes(r.situacao))
    : filtro === 'aguardando' ? l.filter(r => r.situacao === 'aguardando') : l;
  el.innerHTML = `<div class="cartao ml-painel">
    <h2 class="ml-tit">Melhorias e anomalias</h2>
    <p class="dica">Enviadas pelo botão 💡 do topo. O Claude só analisa quando você autorizar; aqui você decide. Nada é publicado sem o seu ok.</p>
    <div class="ml-kpis">
      <button type="button" class="ml-kpi ${filtro === 'abertas' ? 'ativo' : ''}" data-filtro="abertas"><b>${conta(r => ['recebida', 'em_analise'].includes(r.situacao))}</b><small>Recebidas</small></button>
      <button type="button" class="ml-kpi ml-kpi-alerta ${filtro === 'aguardando' ? 'ativo' : ''}" data-filtro="aguardando"><b>${conta(r => r.situacao === 'aguardando')}</b><small>Aguardando você</small></button>
      <button type="button" class="ml-kpi ${filtro === 'todas' ? 'ativo' : ''}" data-filtro="todas"><b>${conta(r => ['publicada', 'resolvida'].includes(r.situacao))}</b><small>Feitas · ver todas</small></button>
    </div>
    <div class="ml-lista">${vis.length ? vis.map(r => cartao(r, true)).join('') : '<p class="dica">Nada aqui. 👏</p>'}</div>
  </div>`;
  el.querySelectorAll('[data-filtro]').forEach(b => b.addEventListener('click', () => { filtro = b.dataset.filtro; desenharPainelMelhorias(el); }));
  el.querySelectorAll('button[data-print]').forEach(b => b.addEventListener('click', () => verPrint(b.dataset.print)));
  el.querySelectorAll('button[data-zap]').forEach(b => b.addEventListener('click', () => compartilhar(Number(b.dataset.zap), b)));
  el.querySelectorAll('button[data-sit]').forEach(b => b.addEventListener('click', () => decidir(el, Number(b.dataset.id), b.dataset.sit)));
}

async function decidir(el, id, sit) {
  let resposta;
  if (sit === 'ajuste') {
    resposta = prompt('O que você quer ajustar ou responder?');
    if (resposta == null || !resposta.trim()) return;
  }
  if (sit === 'recusada') {
    resposta = prompt('Motivo da recusa (opcional):') ?? null;
    if (resposta === null) return;
  }
  const mud = { situacao: sit, decidido_por: acesso.email, decidido_em: new Date().toISOString(), atualizado_em: new Date().toISOString() };
  if (resposta && resposta.trim()) mud.resposta = resposta.trim();
  const { error } = await estado.cliente.from('app_melhorias').update(mud).eq('id', id);
  if (error) { toast('Não foi possível gravar: ' + error.message); return; }
  toast(sit === 'aprovada' ? 'Aprovada. Peça ao Claude para publicar.' : 'Gravado.');
  desenharPainelMelhorias(el);
}

/* ---------------- liga o botão do topo ---------------- */
export function ligarMelhorias() {
  if ($('btnMelhoria')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'btnMelhoria';
  b.className = 'btn mini topo-ic ml-topo';
  b.title = 'Melhorias e anomalias do LOP: envie print + descrição';
  b.setAttribute('aria-label', 'Enviar melhoria ou anomalia');
  b.innerHTML = '<span aria-hidden="true">💡</span><span class="ml-topo-txt">Melhoria</span>';
  const ref = $('btnPrincipal') || $('usuMenu');
  ref?.parentNode.insertBefore(b, ref);
  b.addEventListener('click', abrirDialogo);
}
