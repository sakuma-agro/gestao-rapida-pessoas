// jornada-escala-tela.js — DP › Gestão de jornada › Escala de descansos (24/12/2026)
//
// Três passos (fazenda, pessoas por dia, equipe) e o app monta a escala. Dá
// para mexer à mão, salvar, imprimir e mandar a imagem no WhatsApp.
// É planejamento: não grava boletim e não muda hora nem pagamento.
// A montagem e a conferência moram em escala-montar.js (puro).

import { estado, novoId } from './store.js';
import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';
import { montar, conferir, precisaDe, diasDe } from './escala-montar.js';
import { mostrar } from './jornada-relatorios.js';
import { abrirZapWeb } from './jornada-boletins.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const br = d => d.split('-').reverse().join('/');
const curta = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const LETRA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const titulo = s => String(s || '').toLocaleLowerCase('pt-BR').replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toLocaleUpperCase('pt-BR')).replace(/ (Da|De|Do|Das|Dos|E)(?= )/g, m => m.toLowerCase())
  .replace(/ (Iii|Ii|Iv)$/, m => m.toUpperCase());
const nomeCurto = f => {
  const p = titulo(f?.nome).split(' ').filter(x => !/^(da|de|do|das|dos|e)$/.test(x));
  return p.length > 1 ? `${p[0]} ${p[p.length - 1]}` : p[0] || '';
};
/** Primeiro e último nome; se dois ativos ficarem iguais, entra o segundo nome. */
const nomeTela = f => {
  const c = nomeCurto(f);
  if (ativos().filter(x => nomeCurto(x) === c).length < 2) return c;
  const p = titulo(f?.nome).split(' ').filter(x => !/^(da|de|do|das|dos|e)$/.test(x));
  return p.length > 2 ? `${p[0]} ${p[1]} ${p[p.length - 1]}` : c;
};
const nomeFaz = f => titulo(f).replace(/^Faz\. ?/, 'Fazenda ').replace('Padap', 'PADAP');

const vazio = () => ({ id: null, fazenda: '', inicio: '', semanas: 4, util: 0, sab: 1, dom: 1, pessoas: [], descansos: null,
  semente: 1, todos: false, hist: null, campo: null, mudou: false });
let e = vazio(), vez = 0, avisar = () => {};

const ativos = () => jd.pessoasDp().filter(f => (f.situacao || 'ATIVO') === 'ATIVO' && String(f.setor || '').toUpperCase() !== 'ADMINISTRATIVO')
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
const fazendas = () => [...new Set(ativos().map(f => f.fazenda).filter(Boolean))].sort();
const minimos = () => ({ 0: e.dom, 1: e.util, 2: e.util, 3: e.util, 4: e.util, 5: e.util, 6: e.sab });
/** Pessoas por dia útil quando só o fim de semana é pedido: a equipe menos quem descansa. */
const utilPossivel = () => Math.max(0, Math.floor((5 * e.pessoas.length - e.sab - e.dom) / 5));

/** Dias de férias e afastamento da pessoa dentro do período. */
function foraDe(fid, dias) {
  const s = new Set();
  const marca = (ini, fim) => dias.forEach(d => { if (d >= ini && d <= (fim || '9999')) s.add(d); });
  jd.dados.feriasGozos.filter(g => g.funcionario_id === fid && g.situacao !== 'cancelado').forEach(g => marca(g.data_ini, g.data_fim));
  jd.dados.afastamentos.filter(a => a.funcionario_id === fid && a.situacao !== 'cancelado').forEach(a => marca(a.data_ini, a.fim_real || a.fim_previsto));
  return s;
}
/** Dias seguidos que a pessoa já vem trabalhando pela escala salva da semana anterior. */
function antesDe(fid) {
  const ant = jd.dados.escalas.find(x => x.ativo !== false && x.id !== e.id && (x.pessoas || []).includes(fid)
    && escala.somar(x.inicio, x.semanas * 7) === e.inicio);
  if (!ant) return 0;
  const off = new Set(ant.descansos?.[fid] || []);
  let n = 0;
  while (n < 6 && !off.has(escala.somar(e.inicio, -1 - n))) n++;
  return n;
}
function equipe() {
  const dias = diasDe(e.inicio, e.semanas);
  return e.pessoas.map(id => {
    const f = estado.funcionarios.find(x => x.id === id);
    return { id, nome: nomeTela(f), sexo: f?.sexo, fora: foraDe(id, dias), antes: antesDe(id),
      fixos: new Set((e.campo?.lista || []).filter(a => a.operador_id === id).map(a => a.data)) };
  });
}
const feriado = d => jd.dados.feriados.find(f => f.ativo !== false && f.data === d && !f.destino_id) || null;

/** Quem trabalhou aos domingos nas últimas 12 semanas — a sugestão de equipe. */
async function historico() {
  const fim = hoje(), ini = escala.somar(fim, -84), porDia = {}, porPessoa = {};
  try {
    (await jd.boletinsDoPeriodo(ini, fim)).filter(b => b.hora_ini && b.situacao !== 'cancelado' && escala.dow(b.data_fato) === 0).forEach(b => {
      (porDia[b.data_fato] ||= new Set()).add(b.funcionario_id);
    });
  } catch { /* sem rede: sem sugestão */ }
  Object.values(porDia).forEach(s => s.forEach(id => { porPessoa[id] = (porPessoa[id] || 0) + 1; }));
  return { porPessoa };
}
function escolherFazenda(faz) {
  e.fazenda = faz; e.descansos = null; e.id = null;
  const daqui = ativos().filter(f => f.fazenda === faz);
  const vem = daqui.filter(f => (e.hist?.porPessoa[f.id] || 0) >= 2);
  e.pessoas = (vem.length >= 2 ? vem : daqui).map(f => f.id);
  e.sab = e.dom = 1; e.util = utilPossivel();
}

/* ---------------- tela ---------------- */

export async function desenharEscala(aviso = () => {}) {
  avisar = aviso;
  const alvo = $('telaJorEscala'), v = ++vez;
  if (!e.inicio) e.inicio = escala.semanaDe(escala.somar(hoje(), 7))[0];
  if (!e.hist) {
    alvo.innerHTML = '<div class="vazio">Carregando…</div>';
    const [h] = await Promise.all([historico(), jd.carregarEscalas().catch(() => { avisar('Sem conexão: mostrando as escalas deste aparelho.'); })]);
    e.hist = h;
    if (v !== vez) return;
  }
  pintar();
}

const passo = (n, t, corpo) => `<section class="es-passo"><h3><span class="es-n">${n}</span>${t}</h3>${corpo}</section>`;
const conta = (k, rot) => `<div class="es-conta"><span>${rot}</span><span class="es-mm"><button type="button" class="btn" data-menos="${k}" aria-label="Diminuir ${rot}">−</button><b>${e[k]}</b><button type="button" class="btn" data-mais="${k}" aria-label="Aumentar ${rot}">+</button></span></div>`;

function pintar() {
  const alvo = $('telaJorEscala');
  const salvas = jd.dados.escalas.filter(x => x.ativo !== false).sort((a, b) => b.inicio.localeCompare(a.inicio) || a.fazenda.localeCompare(b.fazenda));
  const lista = e.todos ? ativos() : ativos().filter(f => f.fazenda === e.fazenda || e.pessoas.includes(f.id));
  const precisa = precisaDe(minimos()), tem = e.pessoas.length;
  const segundas = Array.from({ length: 9 }, (_, i) => escala.somar(escala.semanaDe(hoje())[0], i * 7));
  if (!segundas.includes(e.inicio)) segundas.unshift(e.inicio);
  alvo.innerHTML = `<header class="jor-cabecalho"><div>
      <div class="jor-cabecalho__titulo">Escala de descansos</div>
      <div class="jor-cabecalho__sub">Dois descansos por semana, sem deixar a fazenda sem gente</div></div></header>
    <div class="jor-corpo">
      ${salvas.length ? `<div class="es-salvas"><span>Escalas salvas</span>${salvas.slice(0, 12).map(x => `<button type="button" class="btn mini${x.id === e.id ? ' es-on' : ''}" data-abrir="${x.id}">${esc(nomeFaz(x.fazenda))} · ${curta(x.inicio)} a ${curta(escala.somar(x.inicio, x.semanas * 7 - 1))}</button>`).join('')}
        <button type="button" class="btn mini" id="esNova">+ Nova</button></div>` : ''}
      <div class="es-passos">
      ${passo(1, 'Fazenda e período', `<div class="es-ops">${fazendas().map(f => `<button type="button" class="btn${f === e.fazenda ? ' es-on' : ''}" data-faz="${esc(f)}">${esc(nomeFaz(f))}</button>`).join('')}</div>
        <div class="es-linha"><label>Começa na segunda<select id="esIni">${segundas.map(d => `<option value="${d}"${d === e.inicio ? ' selected' : ''}>${br(d)}</option>`).join('')}</select></label>
        <label>Semanas<select id="esSem">${[1, 2, 3, 4, 5].map(n => `<option${n === e.semanas ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>`)}
      ${passo(2, 'Pessoas trabalhando por dia', conta('util', 'Segunda a sexta') + conta('sab', 'Sábado') + conta('dom', 'Domingo'))}
      ${passo(3, `Equipe <small>${tem} ${tem === 1 ? 'pessoa' : 'pessoas'}</small>`, !e.fazenda ? '<p class="dc-sem">Escolha a fazenda.</p>' : `<div class="es-eq">${lista.map(f => {
        const n = e.hist?.porPessoa[f.id] || 0;
        return `<label><input type="checkbox" data-p="${f.id}"${e.pessoas.includes(f.id) ? ' checked' : ''}><span>${esc(nomeTela(f))}<small>${esc(titulo(f.cargo))}${f.fazenda !== e.fazenda ? ' · ' + esc(nomeFaz(f.fazenda)) : ''}${n ? ` · ${n} ${n === 1 ? 'domingo' : 'domingos'}` : ''}</small></span></label>`; }).join('')}</div>
        <button type="button" class="btn mini" id="esTodos">${e.todos ? 'Só desta fazenda' : 'Trazer gente de outra fazenda'}</button>`)}
      </div>
      ${e.fazenda ? `<div class="es-precisa ${tem < precisa || !e.util ? 'falta' : 'ok'}">${tem < precisa
        ? `<b>Falta gente.</b> Para isso são ${precisa} ${precisa === 1 ? 'pessoa' : 'pessoas'} na equipe, e há ${tem}. Coloque mais ${precisa - tem} ou diminua o mínimo.`
        : !e.util ? `<b>Falta gente.</b> Com ${tem === 1 ? 'uma pessoa só' : `${tem} pessoas`}, algum dia de semana pode ficar sem ninguém. Traga alguém de outra fazenda para cobrir.`
        : `<b>A equipe dá conta.</b> Precisa de ${precisa} e tem ${tem}.`}</div>
      <div class="jor-barra"><button type="button" class="btn principal" id="esMontar"${tem ? '' : ' disabled'}>${e.descansos ? 'Montar outra opção' : 'Montar escala'}</button></div>` : ''}
      <div id="esGrade"></div></div>`;
  ligar(alvo);
  pintarGrade();
}

function pintarGrade() {
  const alvo = $('esGrade');
  if (!alvo) return;
  if (!e.descansos) { alvo.innerHTML = ''; return; }
  const ps = equipe(), dias = diasDe(e.inicio, e.semanas), min = minimos();
  const erros = conferir({ pessoas: ps, minimos: min, inicio: e.inicio, semanas: e.semanas, descansos: e.descansos });
  const sem = Array.from({ length: e.semanas }, (_, w) => dias.slice(w * 7, w * 7 + 7));
  alvo.innerHTML = `<div class="es-res ${erros.length ? 'falta' : 'ok'}">${erros.length
      ? `<b>${erros.length} ${erros.length === 1 ? 'ponto' : 'pontos'} para acertar</b><ul>${erros.slice(0, 8).map(x => `<li>${esc(x.texto)}</li>`).join('')}${erros.length > 8 ? `<li>e mais ${erros.length - 8}</li>` : ''}</ul>`
      : '<b>Escala certa:</b> todos com 2 descansos por semana e nenhum dia sem o mínimo.'}</div>
    ${e.campo && !e.campo.ok ? '<p class="dc-sem jor-nota">Não consegui ler a Programação Campo: confira as atividades marcadas antes de salvar.</p>' : ''}
    <p class="dc-sem jor-nota">Toque num dia para trocar entre trabalho e descanso.</p>
    <div class="es-semanas">${sem.map(s => `<table class="es-tab"><caption>${curta(s[0])} a ${curta(s[6])}</caption><thead><tr><th></th>${s.map(d => { const f = feriado(d);
      return `<th class="${escala.fimDeSemana(d) ? 'fds' : ''}${f ? ' fer' : ''}"${f ? ` title="${esc(f.nome)}"` : ''}>${LETRA[escala.dow(d)]}<br>${d.slice(8)}</th>`; }).join('')}</tr></thead>
      <tbody>${ps.map(p => `<tr><th scope="row">${esc(p.nome)}</th>${s.map(d => {
        if (p.fora.has(d)) return '<td class="fora" title="Férias ou afastamento">fora</td>';
        const o = (e.descansos[p.id] || []).includes(d);
        return `<td><button type="button" class="${o ? 'desc' : ''}${p.fixos.has(d) ? ' ativ' : ''}" data-cel="${p.id}|${d}" aria-pressed="${o}" aria-label="${esc(p.nome)}, ${br(d)}: ${o ? 'descanso' : 'trabalha'}${p.fixos.has(d) ? ', com atividade' : ''}">${o ? 'D' : p.fixos.has(d) ? '•' : ''}</button></td>`; }).join('')}</tr>`).join('')}
      <tr class="tot"><th scope="row">Trabalhando</th>${s.map(d => { const n = ps.filter(p => !p.fora.has(d) && !(e.descansos[p.id] || []).includes(d)).length;
        return `<td class="${n < (min[escala.dow(d)] || 0) ? 'ruim' : ''}">${n}</td>`; }).join('')}</tr></tbody></table>`).join('')}</div>
    <p class="es-leg"><span><i class="desc">D</i>descanso</span><span><i></i>trabalha</span>${ps.some(p => p.fixos.size) ? '<span><i>•</i>atividade na Programação Campo</span>' : ''}${dias.some(feriado) ? '<span><i class="fer"></i>feriado</span>' : ''}</p>
    <div class="jor-barra es-acoes"><button type="button" class="btn principal" id="esSalvar"${e.mudou ? '' : ' disabled'}>${e.mudou ? 'Salvar escala' : 'Escala salva'}</button>
      <button type="button" class="btn" id="esImp">Imprimir</button>
      <button type="button" class="btn btn-zap" id="esZap"><img class="ic-zap" src="img/whatsapp.png" alt="">WhatsApp</button>
      ${e.id ? '<button type="button" class="btn perigo" id="esTirar">Tirar da lista</button>' : ''}</div>`;
  alvo.querySelectorAll('[data-cel]').forEach(b => b.addEventListener('click', () => {
    const [id, d] = b.dataset.cel.split('|'), l = new Set(e.descansos[id] || []);
    l.has(d) ? l.delete(d) : l.add(d);
    e.descansos = { ...e.descansos, [id]: [...l].sort() }; e.mudou = true;
    pintarGrade();
    document.querySelector(`[data-cel="${CSS.escape(id + '|' + d)}"]`)?.focus();
  }));
  $('esSalvar').addEventListener('click', guardar);
  $('esImp').addEventListener('click', () => mostrar(folha(), { barra: true }));
  $('esZap').addEventListener('click', ev => mandar(ev.currentTarget));
  $('esTirar')?.addEventListener('click', async () => {
    if (!confirm('Tirar esta escala da lista?')) return;
    await jd.inativar('escalas', e.id);
    e = { ...vazio(), hist: e.hist }; desenharEscala(avisar);
  });
}

function ligar(alvo) {
  const refaz = () => { e.descansos = null; e.campo = null; e.id = null; e.mudou = false; pintar(); };
  const todos = (s, fn) => alvo.querySelectorAll(s).forEach(b => b.addEventListener('click', () => fn(b)));
  todos('[data-faz]', b => { escolherFazenda(b.dataset.faz); refaz(); });
  todos('[data-menos]', b => { const k = b.dataset.menos; e[k] = Math.max(0, e[k] - 1); refaz(); alvo.querySelector(`[data-menos="${k}"]`)?.focus(); });
  todos('[data-mais]', b => { const k = b.dataset.mais; e[k]++; refaz(); alvo.querySelector(`[data-mais="${k}"]`)?.focus(); });
  todos('[data-abrir]', b => abrir(b.dataset.abrir));
  alvo.querySelectorAll('[data-p]').forEach(c => c.addEventListener('change', () => {
    const era = e.util === utilPossivel();
    e.pessoas = c.checked ? [...e.pessoas, c.dataset.p] : e.pessoas.filter(x => x !== c.dataset.p);
    if (era) e.util = utilPossivel();
    refaz(); alvo.querySelector(`[data-p="${c.dataset.p}"]`)?.focus();
  }));
  $('esNova')?.addEventListener('click', () => { e = { ...vazio(), hist: e.hist }; desenharEscala(avisar); });
  $('esTodos')?.addEventListener('click', () => { e.todos = !e.todos; pintar(); });
  $('esIni').addEventListener('change', ev => { e.inicio = ev.target.value; refaz(); });
  $('esSem').addEventListener('change', ev => { e.semanas = Number(ev.target.value); refaz(); });
  $('esMontar')?.addEventListener('click', async ev => {
    ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Montando…';
    if (!e.campo) e.campo = await jd.atividadesCampo(e.inicio, escala.somar(e.inicio, e.semanas * 7 - 1));
    if (e.descansos) e.semente++;
    await new Promise(r => setTimeout(r, 30));
    e.descansos = montar({ pessoas: equipe(), minimos: minimos(), inicio: e.inicio, semanas: e.semanas, semente: e.semente });
    e.mudou = true; pintar();
    $('esGrade').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

async function abrir(id) {
  const x = jd.dados.escalas.find(y => y.id === id);
  if (!x) return;
  e = { ...vazio(), hist: e.hist, id, fazenda: x.fazenda, inicio: x.inicio, semanas: x.semanas, util: Number(x.minimos[1]) || 0,
    sab: Number(x.minimos[6]) || 0, dom: Number(x.minimos[0]) || 0, pessoas: [...x.pessoas], descansos: { ...x.descansos } };
  e.campo = await jd.atividadesCampo(e.inicio, escala.somar(e.inicio, e.semanas * 7 - 1));
  pintar();
}

async function guardar() {
  // Mesma fazenda, mesma segunda: atualiza a que já existe, sem duplicar.
  const ja = jd.dados.escalas.find(x => x.ativo !== false && x.fazenda === e.fazenda && x.inicio === e.inicio);
  if (ja && ja.id !== e.id && !confirm(`Já existe uma escala de ${nomeFaz(e.fazenda)} começando em ${br(e.inicio)}. Trocar por esta?`)) return;
  const id = ja?.id || e.id || novoId();
  try {
    await jd.salvar('escalas', { id, fazenda: e.fazenda, inicio: e.inicio, semanas: e.semanas, minimos: minimos(), pessoas: e.pessoas,
      descansos: e.descansos, ativo: true, ...(ja ? {} : { criado_por: estado.sessao?.user?.email || null }) });
    e.id = id; e.mudou = false; pintar();
    avisar('Escala salva.', true);
  } catch (x) { avisar('Não consegui salvar: ' + x.message); }
}

/* ---------------- papel e imagem ---------------- */

const periodo = () => `${br(e.inicio)} a ${br(escala.somar(e.inicio, e.semanas * 7 - 1))}`;
const celula = (p, d) => p.fora.has(d) ? 'fora' : (e.descansos[p.id] || []).includes(d) ? 'D' : '';

function folha() {
  const ps = equipe(), dias = diasDe(e.inicio, e.semanas);
  const ini = i => i % 7 === 0 ? ' es-ini' : '';
  return `<article class="rel rel-paisagem es-folha"><header class="rel-cabecalho"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo"><h1>Escala de descansos</h1><p>${esc(nomeFaz(e.fazenda))}</p></div>
      <div class="rel-comp"><span>período</span><strong>${periodo()}</strong></div></header>
    <table class="es-papel"><thead><tr><th class="nome">Funcionário</th>${dias.map((d, i) => `<th class="${escala.dow(d) === 0 ? 'dom' : ''}${ini(i)}">${LETRA[escala.dow(d)]}<br>${d.slice(8)}</th>`).join('')}</tr></thead>
    <tbody>${ps.map(p => `<tr><td class="nome">${esc(p.nome)}</td>${dias.map((d, i) => { const c = celula(p, d); return `<td class="${c === 'D' ? 'desc' : c}${ini(i)}">${c === 'fora' ? '–' : c}</td>`; }).join('')}</tr>`).join('')}</tbody></table>
    <p class="rel-nota"><b>D</b> = descanso. Coluna verde = domingo.${ps.some(p => p.fora.size) ? ' – = férias ou afastamento.' : ''} Mudança na escala é avisada antes.</p>
    <footer class="rel-rodape"><img src="img/lop-marca.png" alt="LOP"><span class="rel-lop">Inteligência para o agronegócio</span></footer></article>`;
}

const carregarImg = src => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/** Imagem em pé, uma semana embaixo da outra, para ler no celular. */
export async function imagem() {
  const ps = equipe(), dias = diasDe(e.inicio, e.semanas);
  const L = 1080, m = 48, xN = 330, cw = (L - 2 * m - xN) / 7, lh = 58, hs = 74 + ps.length * lh + 34;
  const [logo, lop] = await Promise.all([carregarImg('img/sakuma-logo.png'), carregarImg('img/lop-marca.png')]);
  const c = document.createElement('canvas'); c.width = L; c.height = 190 + e.semanas * hs + 100;
  const g = c.getContext('2d'), F = (t, b) => `${b ? 'bold ' : ''}${t}px Arial, Helvetica, sans-serif`;
  g.fillStyle = '#fff'; g.fillRect(0, 0, L, c.height);
  let x = m;
  if (logo) { const h = 84, w = h * logo.naturalWidth / logo.naturalHeight; g.drawImage(logo, m, 36, w, h); x = m + w + 28; }
  g.fillStyle = '#744F28'; g.font = F(38, 1); g.fillText('Escala de descansos', x, 74);
  g.fillStyle = '#51534A'; g.font = F(25); g.fillText(`${nomeFaz(e.fazenda)} · ${periodo()}`, x, 112);
  g.fillStyle = '#84BD00'; g.fillRect(m, 140, L - 2 * m, 5);
  for (let w = 0; w < e.semanas; w++) {
    const y = 172 + w * hs, s = dias.slice(w * 7, w * 7 + 7);
    g.fillStyle = '#744F28'; g.fillRect(m, y, L - 2 * m, 66);
    s.forEach((d, i) => { const cx = m + xN + cw * i;
      if (i === 6) { g.fillStyle = '#84BD00'; g.fillRect(cx, y, cw, 66); }
      g.fillStyle = i === 6 ? '#33352E' : '#fff'; g.textAlign = 'center'; g.font = F(22, 1); g.fillText(['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'][i], cx + cw / 2, y + 27); g.fillText(curta(d), cx + cw / 2, y + 54); });
    ps.forEach((p, k) => { const yy = y + 66 + k * lh;
      g.fillStyle = '#F1F8E2'; g.fillRect(m, yy, L - 2 * m, lh);
      g.fillStyle = '#51534A'; g.textAlign = 'left'; g.font = F(26, 1); g.fillText(p.nome, m + 12, yy + 38, xN - 20);
      s.forEach((d, i) => { const cx = m + xN + cw * i, v = celula(p, d);
        if (v === 'D') { g.fillStyle = '#84BD00'; g.fillRect(cx, yy, cw, lh); }
        g.fillStyle = v === 'D' ? '#33352E' : '#8A8D86'; g.textAlign = 'center'; g.font = F(v === 'D' ? 28 : 20, v === 'D'); g.fillText(v, cx + cw / 2, yy + 39); });
    });
    g.strokeStyle = '#B9BDB0'; g.lineWidth = 1.5; g.beginPath();
    for (let k = 0; k <= ps.length; k++) { g.moveTo(m, y + 66 + k * lh); g.lineTo(L - m, y + 66 + k * lh); }
    [m, ...Array.from({ length: 8 }, (_, i) => m + xN + cw * i)].forEach(a => { g.moveTo(a, y); g.lineTo(a, y + 66 + ps.length * lh); });
    g.stroke();
  }
  const yr = c.height - 40; g.textAlign = 'left'; g.fillStyle = '#51534A'; g.font = F(24); g.fillText('D = descanso', m, yr);
  if (lop) { const h = 46, w = h * lop.naturalWidth / lop.naturalHeight; g.drawImage(lop, L - m - w, yr - 34, w, h); }
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .92));
}

async function mandar(b) {
  const rot = b.innerHTML; b.disabled = true;
  try {
    const arq = new File([await imagem()], `Escala de descansos - ${nomeFaz(e.fazenda)} - ${e.inicio}.jpg`, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [arq] })) await navigator.share({ files: [arq] });
    else {
      const u = URL.createObjectURL(arq), a = document.createElement('a'); a.href = u; a.download = arq.name; a.click();
      setTimeout(() => URL.revokeObjectURL(u), 4000); abrirZapWeb();
      avisar('A imagem foi baixada. No WhatsApp que abriu, anexe o arquivo.', true);
    }
  } catch (x) { if (x?.name !== 'AbortError') avisar('Não consegui preparar a imagem: ' + (x?.message || x)); }
  finally { b.disabled = false; b.innerHTML = rot; }
}

export const limparEscala = () => { e = vazio(); vez++; if ($('telaJorEscala')) $('telaJorEscala').innerHTML = ''; };
