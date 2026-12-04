// sst-epi-mov.js — SST › EPI's › Entregas, Entradas e Saldo por estoque (13/11/2026).
//
// Pedido do Guilherme: "quero dar saída pelo sistema, controlando entrada e
// saída… usar a mesma ficha de EPI que temos. Se o funcionário pegou EPI hoje,
// gera uma ficha; se pegou amanhã, gera outra."
// Escolhas dele (13/11/2026):
//   · o EPI sai SEMPRE do Estoque (Cadastros › Itens do grupo EPIs, um item por
//     CA e tamanho) e o histórico fica também no Estoque (est_movimentos);
//   · saldo = última contagem + entradas − saídas (js/epi-saldo.js);
//   · o funcionário confirma no papel: cada entrega imprime a ficha de EPI de
//     sempre (js/ficha.js) já preenchida, e depois marca-se "ficha assinada".
// Cada entrega = um lançamento (lancamento_id) com uma linha por EPI;
// origem = 'epi', mer = motivo (M.E.R da ficha), faz = letra da fazenda.
// A próxima troca vem da periodicidade do item (est_itens.troca_qtd/unidade).
import { estado, modeloAtual } from './store.js';
import { acesso } from './acesso.js';
import { montarFicha, linhaVazia } from './ficha.js';
import { mostrar } from './jornada-relatorios.js';
import { estadoCa, caReprovado } from './ca.js';
import { saldosEpi, ehQuebraCocao, semAcento, tipoDoEpi, somarPrazo, casDe, saldoDoCa } from './epi-saldo.js';
import * as nucleo from './nucleo.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = s => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—';
const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : NaN; };
const mostra = n => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('pt-BR');
const chip = (cor, txt) => `<span class="tag ${cor}">${esc(txt)}</span>`;
const quem = () => estado.sessao?.user?.email || '';
const admin = () => !!acesso.admin;

export const TELAS_EPI_MOV = ['epiSaida', 'epiEntrada', 'epiSaldo', 'epiDevol', 'epiUso'];

/* ===================================================================
   DADOS — lidos direto do banco (precisa de internet)
   =================================================================== */
const D = { locais: [], itens: [], movimentos: [], contagens: [], grupos: [], linhas: [], lotes: [], minimos: [], cas: [], lido: 0, erro: '' };
async function tudo(tabela, colunas = '*', filtro) {
  let saida = [];
  for (let de = 0; ; de += 1000) {
    let q = estado.cliente.from(tabela).select(colunas);
    if (filtro) q = filtro(q);
    const r = await q.range(de, de + 999);
    if (r.error) throw r.error;
    saida = saida.concat(r.data || []);
    if (!r.data || r.data.length < 1000) break;
  }
  return saida;
}
/* SEM INTERNET (13/11/2026, pedido dele: a entrega de EPI funcionar offline como o
   Estoque). O que foi lido fica guardado no aparelho (caixa 'sstepi.cache' do
   núcleo); sem sinal a tela abre com essa cópia. Entregas, "Assinada ✓" e
   devoluções vão para a fila 'sstepi' e sobem sozinhas quando o sinal volta
   (o Nº da entrega chega do banco depois do envio). */
const CAIXA_EPI = 'sstepi.cache', CAMADA_EPI = 'sstepi';
const DEF_EPI = {
  tabelaDe: c => c, chaveDe: () => 'id', paraBanco: (c, item) => item,
  cliente: () => estado.cliente,
  podeEnviar: () => !!(estado.cliente && estado.sessao && navigator.onLine),
  aoEnviado: (tabela, salvo) => {
    if (!salvo) return;
    const m = D.movimentos.find(x => x.id === salvo.id);
    if (m) Object.assign(m, salvo); else D.movimentos.push(salvo);
    guardarCopia();
    clearTimeout(DEF_EPI._t); DEF_EPI._t = setTimeout(() => { try { desenhar(); } catch { /* tela fechada */ } }, 300);
  },
};
const guardarCopia = () => { try { const { lido, erro, ...resto } = D; nucleo.gravarCaixa(CAIXA_EPI, resto); } catch { /* cheio */ } };
const enviarEpi = () => nucleo.enviarFila(CAMADA_EPI, DEF_EPI).catch(() => {});
addEventListener('online', () => setTimeout(enviarEpi, 1500));
setTimeout(enviarEpi, 4000);
/** grava o registro (inteiro) pela fila: sobe já se houver sinal */
async function gravarMov(reg, base = null) {
  await nucleo.adicionarNaFila(CAMADA_EPI, { colecao: 'est_movimentos', acao: 'salvar', item: reg, base });
  const m = D.movimentos.find(x => x.id === reg.id);
  if (m) Object.assign(m, reg); else D.movimentos.push({ ...reg });
  guardarCopia();
  if (DEF_EPI.podeEnviar()) await enviarEpi();
}
/** o que ainda está na fila aparece na tela (mesmo depois de ler o banco) */
async function aplicarFila() {
  try {
    for (const p of await nucleo.listarFila(CAMADA_EPI)) {
      const m = D.movimentos.find(x => x.id === p.item.id);
      if (m) Object.assign(m, p.item); else D.movimentos.push({ ...p.item });
    }
  } catch { /* sem fila */ }
}
async function carregar(forcar) {
  if (!forcar && D.lido && Date.now() - D.lido < 60000) return;
  if (!estado.cliente || !navigator.onLine) {
    if (!D.lido) {
      const c = await nucleo.lerCaixa(CAIXA_EPI, null).catch(() => null);
      if (c) { Object.assign(D, c, { lido: Date.now(), erro: '', offline: true }); await aplicarFila(); }
      else D.erro = 'sem internet e sem cópia guardada neste aparelho (abra uma vez com internet)';
    }
    return;
  }
  try {
    const [locais, itens, movimentos, contagens, grupos, linhas, minimos, lotes, cas] = await Promise.all([
      tudo('est_locais', '*', q => q.eq('ativo', true).order('ordem')),
      tudo('est_itens', 'id,nome,unidade,grupo,ca,ca_situacao,ca_validade,ca_conferido_em,troca_qtd,troca_unidade,lavagens_max,estoque_minimo,pedido_reposicao,locais_contagem,codigo,ativo', q => q.eq('grupo', 'EPIs')),
      tudo('est_movimentos', '*', q => q.order('data')),
      tudo('est_contagens'),
      tudo('est_contagem_grupos', '*', q => q.eq('grupo', 'EPIs')),
      tudo('est_contagem_itens', 'id,contagem_id,item_id,quantidade'),
      tudo('est_minimos'),
      tudo('est_contagem_lotes', 'id,contagem_id,item_id,lote,validade,quantidade,ativo'),
      tudo('est_cas'),
    ]);
    const ids = new Set(itens.map(i => i.id));
    Object.assign(D, { locais, itens, contagens, grupos, minimos,
      movimentos: movimentos.filter(m => ids.has(m.item_id)),
      linhas: linhas.filter(l => ids.has(l.item_id)), lotes: lotes.filter(l => ids.has(l.item_id)), cas, lido: Date.now(), erro: '', offline: false });
    await aplicarFila();
    guardarCopia();
  } catch (e) {
    console.error(e);
    // caiu a rede no meio: usa a cópia do aparelho
    const c = !D.lido ? await nucleo.lerCaixa(CAIXA_EPI, null).catch(() => null) : null;
    if (c) { Object.assign(D, c, { lido: Date.now(), erro: '', offline: true }); await aplicarFila(); }
    else D.erro = (e && (e.message || e.details)) || String(e);
  }
}
const ativos = l => l.filter(x => x.ativo !== false);
const itemDe = id => D.itens.find(i => i.id === id) || { nome: '(item apagado)', unidade: '' };
const localDe = id => D.locais.find(l => l.id === id) || { nome: '—' };
/* Estoques de onde a entrega saiu: uma entrega pode pegar EPI de mais de um (30/11/2026). */
const estoquesDa = e => [...new Set(e.linhas.map(l => l.local_id))].map(id => localDe(id).nome).join(' + ');
const funcDe = id => (estado.funcionarios || []).find(f => f.id === id);
const contaNoLocal = (i, localId) => !Array.isArray(i.locais_contagem) || !i.locais_contagem.length || i.locais_contagem.includes(localId);
const saldosDo = localId => saldosEpi(D, localId);
const minimoDe = (item, localId) => {
  const m = D.minimos.find(x => x.item_id === item.id && x.local_id === localId && x.ativo !== false);
  const v = m && m.estoque_minimo !== null && m.estoque_minimo !== '' ? m.estoque_minimo : item.estoque_minimo;
  return v === null || v === undefined || v === '' ? null : Number(v);
};
const nomeSemCa = n => String(n || '').replace(/\s*\(\s*ca[^)]*\)/ig, '').replace(/\s+/g, ' ').trim();
/* Validade por CA (est_cas) no formato do js/ca.js. */
const caObj = ca => { const r = D.cas.find(x => x.id === ca) || {};
  return { ca, ca_situacao: r.situacao, ca_validade: r.validade, ca_conferido_em: r.conferido_em }; };
/* CAs para escolher na entrega/entrada: os do cadastro + algum que tenha saldo,
   com o saldo e a validade. Padrão: válido com saldo e validade mais curta. */
function opcoesCa(item, linhaSaldo) {
  const lista = [...new Set([...casDe(item), ...[...((linhaSaldo && linhaSaldo.porCa) || new Map()).keys()].filter(Boolean)])];
  return lista.map(ca => {
    const e = estadoCa(caObj(ca));
    return { ca, tem: linhaSaldo && linhaSaldo.porCa ? (linhaSaldo.porCa.get(ca) || 0) : 0, est: e, ruim: ['vencido', 'irregular'].includes(e.chave),
      validade: (D.cas.find(x => x.id === ca) || {}).validade || '9999-12-31' };
  });
}
function caPadrao(ops) {
  const bons = ops.filter(o => !o.ruim);
  const comSaldo = bons.filter(o => o.tem > 0).sort((a, b) => String(a.validade).localeCompare(String(b.validade)));
  return (comSaldo[0] || bons[0] || ops[0] || {}).ca || '';
}

/* Estoque padrão do funcionário: a fazenda do cadastro. */
function localDoFunc(f) {
  const fz = semAcento(f && f.fazenda);
  if (!fz) return '';
  const l = D.locais.find(x => fz.includes(semAcento(x.fazenda || x.nome).replace(/^FAZ(ENDA)?\.?\s+/, '')) || semAcento(x.fazenda) === fz);
  return l ? l.id : '';
}
/* Letra da coluna FAZ da ficha, pela legenda do Modelo da ficha ("F - FACA", "L - LOTE 35"…). */
function letraFaz(local) {
  const pares = [];
  for (const linha of (modeloAtual().legenda_faz || [])) for (const parte of String(linha).split('/')) {
    const m = /^\s*([A-Z])\s*-\s*(.+?)\s*$/i.exec(parte);
    if (m) pares.push([m[1].toUpperCase(), semAcento(m[2])]);
  }
  const n = semAcento((local.fazenda || '') + ' ' + local.nome);
  const p = pares.find(([, nome]) => n.includes(nome));
  return p ? p[0] : (semAcento(local.nome).replace(/^FAZ(ENDA)?\.?\s+/, '')[0] || '');
}
/* Fazendas da legenda FAZ (Modelo da ficha): [{ letra:'L', nome:'LOTE 35' }…]. */
const fazendasLegenda = () => {
  const r = [];
  for (const linha of (modeloAtual().legenda_faz || [])) for (const parte of String(linha).split('/')) {
    const m = /^\s*([A-Z])\s*-\s*(.+?)\s*$/i.exec(parte);
    if (m) r.push({ letra: m[1].toUpperCase(), nome: m[2].trim() });
  }
  if (!r.some(z => z.letra === 'G')) r.push({ letra: 'G', nome: 'GERAL' });   // EPI usado em todas (13/11/2026)
  return r;
};
/* Motivos M.E.R da ficha: "1- Substituição por Dano Justificado" → { cod: '1', texto }. */
const motivos = () => (modeloAtual().legenda_mer || []).map(t => {
  const m = /^\s*(\d+)\s*-\s*(.+)$/.exec(t); return m ? { cod: m[1], texto: m[2] } : null;
}).filter(Boolean);

/* Entregas = lançamentos de saída para funcionário (origem 'epi' ou saída de EPI com funcionário). */
function entregas() {
  const g = new Map();
  for (const m of ativos(D.movimentos)) {
    if (m.sentido !== 'saida' || !m.funcionario_id || m.pendente) continue;
    const k = m.lancamento_id || m.id;
    if (!g.has(k)) g.set(k, { id: k, data: String(m.data).slice(0, 10), funcionario_id: m.funcionario_id, funcionario: m.funcionario,
      local_id: m.local_id, linhas: [], assinada: true, por: m.criado_por || m.operador || '', origem: m.origem || '', num: null });
    const e = g.get(k);
    e.linhas.push(m);
    if (m.entrega_num) e.num = m.entrega_num;   // Nº da entrega, dado pelo banco (13/11/2026)
    if (!m.ficha_assinada) e.assinada = false;
  }
  return [...g.values()].sort((a, b) => b.data.localeCompare(a.data) || String(a.funcionario).localeCompare(String(b.funcionario), 'pt-BR'));
}
function entradas() {
  const g = new Map();
  for (const m of ativos(D.movimentos)) {
    if (m.sentido !== 'entrada' || m.origem !== 'epi') continue;
    const k = m.lancamento_id || m.id;
    if (!g.has(k)) g.set(k, { id: k, data: String(m.data).slice(0, 10), local_id: m.local_id, tipo: m.tipo, documento: m.documento,
      fornecedor: m.fornecedor || m.outra_fazenda, linhas: [], por: m.criado_por || '' });
    g.get(k).linhas.push(m);
  }
  return [...g.values()].sort((a, b) => b.data.localeCompare(a.data));
}

/* Próxima troca: última entrega de cada TIPO de EPI (sem CA e tamanho) a cada funcionário. */
function trocas() {
  const ult = new Map();
  for (const m of ativos(D.movimentos)) {
    if (m.sentido !== 'saida' || !m.funcionario_id || m.pendente) continue;
    const it = itemDe(m.item_id);
    if (!it.troca_qtd) continue;
    const k = m.funcionario_id + '|' + tipoDoEpi(it.nome);
    const dia = String(m.data).slice(0, 10);
    const a = ult.get(k);
    if (!a || dia > a.data) ult.set(k, { funcionario_id: m.funcionario_id, funcionario: m.funcionario, item: it, data: dia, tipo: tipoDoEpi(it.nome) });
  }
  const h = hoje();
  return [...ult.values()].map(t => {
    const proxima = somarPrazo(t.data, t.item.troca_qtd, t.item.troca_unidade);
    const dias = Math.round((Date.parse(proxima) - Date.parse(h)) / 86400000);
    const f = funcDe(t.funcionario_id);
    const sit = f && f.situacao && f.situacao !== 'ATIVO' ? { chave: 'fora', cor: 'neutra', rotulo: 'desligado' }
      : dias < 0 ? { chave: 'atrasada', cor: 'perigo', rotulo: `atrasada ${-dias} dia${dias === -1 ? '' : 's'}` }
        : dias <= 15 ? { chave: 'logo', cor: 'alerta', rotulo: dias ? `em ${dias} dia${dias === 1 ? '' : 's'}` : 'hoje' }
          : { chave: 'emdia', cor: 'ativo', rotulo: 'em dia' };
    return { ...t, proxima, dias, sit };
  }).sort((a, b) => a.proxima.localeCompare(b.proxima));
}
/* Devoluções (13/11/2026, pedido dele): "ao eu entregar uma botina para um
   funcionário quero uma aba de devolução aonde vc vai me mostrar dar devolução
   na ficha número tal, e deixar pendente para que eu possa marcar, devolução
   registrada". Toda entrega de TROCA (M.E.R 1 ou 2) pede a devolução do mesmo
   tipo de EPI entregue antes ao funcionário: a coluna DEVOLUÇÃO daquela ficha
   (Nº da entrega) precisa ser preenchida. Pendente = est_movimentos.devolucao
   vazio; "Devolução registrada" grava a data nele. */
function devolucoes() {
  const linhas = ativos(D.movimentos).filter(m => m.sentido === 'saida' && m.funcionario_id && !m.pendente)
    .map(m => ({ m, tipo: tipoDoEpi(itemDe(m.item_id).nome), dia: String(m.data).slice(0, 10) }))
    .sort((a, b) => a.dia.localeCompare(b.dia) || (Number(a.m.entrega_num) || 0) - (Number(b.m.entrega_num) || 0));
  const ents = new Map(entregas().map(e => [e.id, e]));
  const num = m => numEntrega(ents.get(m.lancamento_id || m.id));
  const r = [];
  for (let i = 0; i < linhas.length; i++) {
    const n = linhas[i];
    if (!['1', '2'].includes(String(n.m.mer || ''))) continue;
    // a entrega anterior do mesmo tipo para o mesmo funcionário (sem ser do mesmo lançamento)
    let velho = null;
    for (let j = i - 1; j >= 0; j--) {
      const v = linhas[j];
      if (v.m.funcionario_id === n.m.funcionario_id && v.tipo === n.tipo && (v.m.lancamento_id || v.m.id) !== (n.m.lancamento_id || n.m.id)) { velho = v; break; }
    }
    if (!velho || r.some(x => x.velho.id === velho.m.id)) continue;
    r.push({ velho: velho.m, novo: n.m, numVelho: num(velho.m), numNovo: num(n.m), pendente: !velho.m.devolucao });
  }
  return r.sort((a, b) => String(b.novo.data).localeCompare(String(a.novo.data)));
}
const textoTroca = it => it && it.troca_qtd ? `a cada ${it.troca_qtd} ${Number(it.troca_qtd) === 1 ? ({ dias: 'dia', semanas: 'semana', meses: 'mês' })[it.troca_unidade || 'meses'] : (it.troca_unidade || 'meses')}` : 'conforme desgaste';

/* ===================================================================
   FICHA (a mesma do SST › Fichas) — uma por entrega
   =================================================================== */
function fichaHtml(e) {
  const f = funcDe(e.funcionario_id) || { id: e.funcionario_id, nome: e.funcionario || '' };
  const m = modeloAtual();
  const local = localDe(e.local_id);
  const faz = letraFaz(local);
  const dt = new Date(e.data + 'T12:00:00');
  const linhas = e.linhas.map(l => {
    const it = itemDe(l.item_id);
    return { ...linhaVazia(), faz: l.faz || faz, data: br(e.data), qtd: mostra(l.quantidade), ca: l.ca || casDe(it)[0] || '',
      descricao: nomeSemCa(it.nome).toUpperCase(), mer: l.mer || '', devolucao: l.devolucao ? br(l.devolucao) : '' };
  });
  /* Dois tamanhos padrão (13/11/2026, pedidos dele: "no A4 está ficando muito
     grande" e "deixar padrão, meia folha ou inteira, para não ter desperdício"):
     até 6 EPIs → MEIA FOLHA, sempre igual (6 linhas, 2 por A4, linha de corte);
     7 ou mais → FOLHA INTEIRA (modelo de 20 linhas, ou mais se a entrega pedir). */
  const meia = linhas.length <= LINHAS_MEIA_MAX;
  const n = meia ? Math.max(linhas.length, LINHAS_MEIA) : Math.max(linhas.length, Number(m.linhas_padrao) || 20);
  while (linhas.length < n) linhas.push(linhaVazia());
  const html = montarFicha(f, m, { mes: dt.getMonth(), ano: dt.getFullYear(), linhas, chave: 'epm|' + e.id, entrega: true, numero: numEntrega(e) });
  if (!meia) return { meia: false, html };
  // altura da ficha da entrega com 6 linhas: 99,8 mm fixos + 7,4 mm × 6 ≈ 144,2 mm → zoom fixo para caber em 142 mm
  const zoom = (142 / (99.8 + 7.4 * LINHAS_MEIA)).toFixed(3);
  return { meia: true, html: html.replace('<div class="folha fe">', `<div class="folha fe meia" style="zoom:${zoom}">`) };
}
const LINHAS_MEIA = 6, LINHAS_MEIA_MAX = 6;
/* Nº da entrega (13/11/2026, pedido dele): sequência do banco por lançamento
   (tabela epi_entrega_numeros, gatilho epi_numerar_entrega). */
const numEntrega = e => e && e.num ? String(e.num).padStart(4, '0') : '';
const SEL = new Set();   // entregas marcadas para imprimir
function imprimirFichas(lista) {
  if (!lista.length) { alert('Nenhuma entrega para imprimir.'); return; }
  const fs = lista.map(fichaHtml);
  const meias = fs.filter(x => x.meia), inteiras = fs.filter(x => !x.meia);
  /* Metade da folha em branco (13/11/2026, pedido dele: "na impressão das fichas
     quero aproveitar a outra metade da folha em branco quando tiver somente 6
     itens"): com número ímpar de meias fichas, oferece outra ficha de até 6 EPIs
     para sair na metade vazia — primeiro as sem assinatura, depois as mais novas. */
  const ja = new Set(lista.map(e => e.id));
  const cands = meias.length % 2 ? entregas().filter(e => !ja.has(e.id) && e.linhas.length <= LINHAS_MEIA_MAX)
    .sort((a, b) => (a.assinada === b.assinada ? 0 : a.assinada ? 1 : -1) || b.data.localeCompare(a.data)).slice(0, 40) : [];
  const metade = cands.length ? `<div class="cartao naoimprimir epm-metade">
    <b>A outra metade da folha vai sair em branco.</b> Aproveite com outra ficha:
    <span class="barra" style="margin:6px 0 0"><select id="epmMetadeSel">${cands.map(e => `<option value="${esc(e.id)}">${esc(e.funcionario)} · ${br(e.data)}${e.num ? ' · nº ' + numEntrega(e) : ''}${e.assinada ? '' : ' · sem assinatura'}</option>`).join('')}</select>
    <button class="btn principal mini" type="button" id="epmMetadeOk">Pôr na outra metade</button></span></div>` : '';
  mostrar(`${metade}<div class="previa" style="margin-top:0">
    ${meias.length ? `<div class="meias">${meias.map(x => `<div class="meia-slot">${x.html}</div>`).join('')}</div>` : ''}
    ${inteiras.map(x => x.html).join('')}</div>`, { barra: true });
  document.getElementById('epmMetadeOk')?.addEventListener('click', () => {
    const e = cands.find(x => x.id === document.getElementById('epmMetadeSel').value);
    if (e) imprimirFichas([...lista, e]);
  });
}

/* ===================================================================
   TELAS
   =================================================================== */
const F = { busca: '', mes: hoje().slice(0, 7), sit: '', local: '', soMin: false, histBusca: '', verTrocas: '' };
let telaAtual = '';

export async function abrirEpiMov(nome) {
  telaAtual = nome;
  const tela = $('tela' + nome[0].toUpperCase() + nome.slice(1));
  if (!tela) return;
  if (!D.lido) tela.innerHTML = '<div class="cartao"><p class="dica">Abrindo o estoque de EPIs…</p></div>';
  await carregar(false);
  desenhar();
}
function desenhar() {
  const nome = telaAtual;
  const tela = $('tela' + nome[0].toUpperCase() + nome.slice(1));
  if (!tela || tela.hidden) return;
  if (D.erro && !D.itens.length) {
    tela.innerHTML = `<div class="cartao"><p class="aviso erro">Não consegui ler o estoque de EPIs (${esc(D.erro)}). Confira a internet e abra de novo.</p></div>`;
    return;
  }
  if (nome === 'epiSaida') telaSaida(tela);
  else if (nome === 'epiEntrada') telaEntrada(tela);
  else if (nome === 'epiSaldo') telaSaldo(tela);
  else if (nome === 'epiDevol') telaDevol(tela);
  else if (nome === 'epiUso') telaUso(tela);
}

/* ---------------- ENTREGAS POR FAZENDA ----------------
   13/11/2026: veio do Estoque para cá (pedido dele: "saída de EPI com a ficha
   pode ser em SST"). Pedido original: "mostrar o local que foi entregue os
   EPIs, por exemplo Guilherme, quero ver o que foi entregue para usar na
   FACA - F" — filtra as entregas pela coluna FAZ da ficha (m.faz). */
const U = { faz: '', func: '', de: '', ate: '' };
function telaUso(tela) {
  if (!U.de) U.de = hoje().slice(0, 8) + '01';
  if (!U.ate) U.ate = hoje();
  const fz = fazendasLegenda();
  const fazNome = l => { const z = fz.find(x => x.letra === String(l || '').toUpperCase()); return z ? `${z.letra} · ${z.nome}` : (l || '—'); };
  const fb = semAcento(U.func);
  const ent = ativos(D.movimentos).filter(m => m.sentido === 'saida' && m.funcionario_id && !m.pendente
    && (!U.faz || String(m.faz || '').toUpperCase() === U.faz)
    && String(m.data).slice(0, 10) >= U.de && String(m.data).slice(0, 10) <= U.ate
    && (!fb || semAcento(m.funcionario).includes(fb)))
    .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(a.funcionario).localeCompare(String(b.funcionario), 'pt-BR'));
  const porEpi = new Map();
  for (const m of ent) {
    if (!porEpi.has(m.item_id)) porEpi.set(m.item_id, { it: itemDe(m.item_id), qtd: 0, cas: new Set(), funcs: new Set() });
    const r = porEpi.get(m.item_id); r.qtd += Number(m.quantidade) || 0; if (m.ca) r.cas.add(m.ca); r.funcs.add(m.funcionario);
  }
  const resumo = [...porEpi.values()].sort((a, b) => a.it.nome.localeCompare(b.it.nome, 'pt-BR'));
  const funcs = new Set(ent.map(m => m.funcionario));
  const caChip = ca => { if (!ca) return ''; const e = estadoCa(caObj(ca)); return e.rotulo && e.chave !== 'emdia' ? ' ' + chip(e.cor, e.rotulo) : ''; };
  tela.innerHTML = `<div class="cartao">
    <div class="barra entre" style="margin:0 0 6px"><h2 style="margin:0">Entregas por fazenda</h2>
      <span class="barra" style="margin:0"><button class="btn mini naoimprimir" type="button" id="usAtualizar">↻ Atualizar</button>
      <button class="btn mini naoimprimir" type="button" id="usImprimir">🖨 Imprimir</button></span></div>
    <p class="dica" style="margin:0 0 8px">EPIs entregues pela fazenda onde vão ser usados (coluna FAZ da ficha).</p>
    <div class="barra naoimprimir">${[{ letra: '', nome: 'Todas' }, ...fz].map(z => `<button type="button" class="epm-chip${U.faz === z.letra ? ' on' : ''}" data-faz="${esc(z.letra)}">${esc(z.letra ? z.letra + ' · ' + z.nome : 'Todas')}</button>`).join('')}</div>
    <div class="barra naoimprimir">
      <label class="campo" style="flex:1;min-width:180px">Funcionário <input type="search" id="usFunc" value="${esc(U.func)}" placeholder="nome do funcionário"></label>
      <label class="campo">De <input type="date" id="usDe" value="${esc(U.de)}" max="${hoje()}"></label>
      <label class="campo">Até <input type="date" id="usAte" value="${esc(U.ate)}" max="${hoje()}"></label>
    </div>
    <p class="dica"><b>${ent.length}</b> ${ent.length === 1 ? 'entrega' : 'entregas'} · <b>${funcs.size}</b> ${funcs.size === 1 ? 'funcionário' : 'funcionários'} · ${br(U.de)} a ${br(U.ate)}${U.faz ? ' · ' + esc(fazNome(U.faz)) : ''}</p>
    <h3 style="margin:12px 0 6px">Total por EPI</h3>
    <div class="tc-rolo"><table class="dc-planilha"><thead><tr><th>EPI</th><th>CA</th><th style="text-align:center">Qtd</th><th style="text-align:center">Funcionários</th></tr></thead><tbody>
    ${resumo.map(r => `<tr><td>${esc(nomeSemCa(r.it.nome))}</td><td>${[...r.cas].map(c => 'CA ' + esc(c) + caChip(c)).join('<br>') || '—'}</td>
      <td style="text-align:center"><b>${esc(mostra(r.qtd))}</b></td><td style="text-align:center">${r.funcs.size}</td></tr>`).join('')
      || '<tr><td colspan="4" class="dc-sem">Nenhuma entrega neste filtro.</td></tr>'}</tbody></table></div>
    <h3 style="margin:16px 0 6px">Entregas</h3>
    <div class="tc-rolo"><table class="dc-planilha"><thead><tr><th>Data</th><th>Nº</th><th>Funcionário</th><th>EPI</th><th>CA</th><th style="text-align:center">Qtd</th><th>Motivo</th><th>Fazenda de uso</th></tr></thead><tbody>
    ${ent.map(m => `<tr><td>${br(m.data)}</td><td>${m.entrega_num ? esc(String(m.entrega_num).padStart(4, '0')) : '—'}</td><td>${esc(m.funcionario)}</td><td>${esc(nomeSemCa(itemDe(m.item_id).nome))}</td>
      <td>${m.ca ? 'CA ' + esc(m.ca) + caChip(m.ca) : '—'}</td><td style="text-align:center">${esc(mostra(m.quantidade))}</td>
      <td>${esc(MER_CURTO[m.mer] || m.mer || '—')}</td><td>${esc(fazNome(m.faz))}</td></tr>`).join('')
      || '<tr><td colspan="8" class="dc-sem">Nenhuma entrega neste filtro.</td></tr>'}</tbody></table></div></div>`;
  tela.querySelectorAll('[data-faz]').forEach(b => b.onclick = () => { U.faz = b.dataset.faz; desenhar(); });
  $('usDe').onchange = ev => { U.de = ev.target.value || hoje().slice(0, 8) + '01'; desenhar(); };
  $('usAte').onchange = ev => { U.ate = ev.target.value || hoje(); desenhar(); };
  $('usImprimir').onclick = () => window.print();
  $('usAtualizar').onclick = async () => { await carregar(true); desenhar(); };
  $('usFunc').addEventListener('input', ev => { U.func = ev.target.value; const p = ev.target.selectionStart; desenhar(); const el = $('usFunc'); el.focus(); el.setSelectionRange(p, p); });
}

/* ---------------- DEVOLUÇÕES ---------------- */
function telaDevol(tela) {
  const todas = devolucoes();
  const pend = todas.filter(d => d.pendente), feitas = todas.filter(d => !d.pendente);
  const ver = F.devVer === 'feitas' ? feitas : pend;
  const q = semAcento(F.busca);
  const vis = ver.filter(d => !q || semAcento(d.velho.funcionario + ' ' + itemDe(d.velho.item_id).nome).includes(q));
  tela.innerHTML = `<div class="cartao naoimprimir">
    <div class="barra entre" style="margin:0 0 6px"><h2 style="margin:0">Devoluções de EPI</h2>
      <button class="btn mini" type="button" id="dvAtualizar" title="Ler de novo do banco">↻ Atualizar</button></div>
    <p class="dica" style="margin:0 0 10px">Quando o funcionário recebe um EPI de <b>troca</b> (M.E.R 1 ou 2), o anterior do mesmo tipo volta.
      Preencha a coluna <b>DEVOLUÇÃO</b> na ficha indicada e toque em <b>Devolução registrada</b>.</p>
    <div class="barra">
      <button type="button" class="epm-chip${F.devVer !== 'feitas' ? ' on' : ''} alerta" data-dv="pend">Pendentes ${pend.length}</button>
      <button type="button" class="epm-chip${F.devVer === 'feitas' ? ' on' : ''}" data-dv="feitas">Registradas ${feitas.length}</button>
      <label class="campo" style="flex:1;min-width:180px;margin:0"><input type="search" id="dvBusca" value="${esc(F.busca)}" placeholder="Procurar funcionário ou EPI"></label>
    </div>
    <div class="lista">${vis.length ? vis.map(d => {
      const it = itemDe(d.velho.item_id), itN = itemDe(d.novo.item_id);
      return `<div class="item dv-item"><span></span><div>
        <div class="nome">${esc(d.velho.funcionario)} · ${d.pendente ? 'dar devolução na' : 'devolução registrada na'} <b>ficha nº ${esc(d.numVelho || '—')}</b></div>
        <div class="sub"><b>${esc(nomeSemCa(it.nome))}</b>${d.velho.ca ? ' (CA ' + esc(d.velho.ca) + ')' : ''} · ${esc(mostra(d.velho.quantidade))} ${esc(it.unidade || '')} entregue em ${br(d.velho.data)}
          · trocado por ${esc(nomeSemCa(itN.nome))} na entrega nº ${esc(d.numNovo || '—')} de ${br(d.novo.data)}
          ${d.pendente ? '' : ` · <b>devolvido em ${br(d.velho.devolucao)}</b>`}</div></div>
        <div class="acoes">${d.pendente
          ? `<label class="campo" style="margin:0">Data da devolução <input type="date" data-dvdata="${esc(d.velho.id)}" value="${esc(String(d.novo.data).slice(0, 10))}" max="${hoje()}"></label>
             <button class="btn principal" type="button" data-dvok="${esc(d.velho.id)}">✓ Devolução registrada</button>`
          : `<button class="btn mini" type="button" data-dvdesfaz="${esc(d.velho.id)}">Desfazer</button>`}</div></div>`;
    }).join('') : `<div class="vazio">${F.devVer === 'feitas' ? 'Nenhuma devolução registrada.' : 'Nenhuma devolução pendente.'}</div>`}</div></div>`;
  tela.querySelectorAll('[data-dv]').forEach(b => b.onclick = () => { F.devVer = b.dataset.dv; desenhar(); });
  $('dvAtualizar').onclick = async () => { await carregar(true); desenhar(); };
  $('dvBusca').addEventListener('input', ev => { F.busca = ev.target.value; const p = ev.target.selectionStart; desenhar(); const el = $('dvBusca'); el.focus(); el.setSelectionRange(p, p); });
  const linha = id => D.movimentos.find(m => m.id === id);
  tela.querySelectorAll('[data-dvok]').forEach(b => b.onclick = async () => {
    const dt = tela.querySelector(`[data-dvdata="${CSS.escape(b.dataset.dvok)}"]`).value || hoje();
    b.disabled = true;
    if (await marcarLinhas([linha(b.dataset.dvok)], { devolucao: dt })) desenhar(); else b.disabled = false;
  });
  tela.querySelectorAll('[data-dvdesfaz]').forEach(b => b.onclick = async () => {
    if (!confirm('Voltar esta devolução para pendente?')) return;
    if (await marcarLinhas([linha(b.dataset.dvdesfaz)], { devolucao: null })) desenhar();
  });
}

/* ---------------- ENTREGAS (saída para o funcionário) ----------------
   Lean (13/11/2026, pedido dele "deixe o painel mais lean"): a entrega se faz
   na própria tela, sem janela — funcionário, data, EPI, quantidade, salvar.
   Estoque e motivo vêm sozinhos (dá para trocar). Pendências viram 2 avisos
   curtos; a lista do mês fica embaixo, só com Ficha e Assinada. */
/* Editar a entrega (18/11/2026, pedido dele: "colocar botão de editar ficha,
   depois que foi assinada é proibido!"). Enquanto a ficha não foi assinada dá
   para corrigir funcionário, data e EPIs: o lançamento é o mesmo (o Nº da
   entrega não muda, porque o banco numera por lancamento_id), as linhas velhas
   saem (voltam para o saldo) e entram as novas. Assinada, o botão some. */
/* Estoque por item (30/11/2026, pedido dele: "ao dar saída para o funcionário
   quero selecionar por estoque cada item"). FORM.local é o estoque padrão da
   entrega (o campo de cima, junto do funcionário); cada EPI pode ter o seu em
   l.local, e vazio quer dizer "segue o padrão". */
const FORM = { func: '', data: '', local: '', editando: '', num: null, linhas: [{ item: '', qtd: '1', mer: '', local: '' }] };
const limparForm = () => Object.assign(FORM, { func: '', data: '', local: '', editando: '', num: null, linhas: [{ item: '', qtd: '1', mer: '', local: '' }] });

function guia(id, passos) {
  try { if (localStorage.getItem('gr.guia.' + id) === 'x') return ''; } catch (e) { /* sem armazenamento */ }
  return `<div class="guia" data-guia="${id}">${passos.map((t, i) => `<span class="guia-p"><i>${i + 1}</i><span>${t}</span></span>`).join('')}
    <button type="button" class="guia-x" title="Entendi, esconder" aria-label="Esconder o passo a passo">✕</button></div>`;
}

function telaSaida(tela) {
  const todas = entregas();
  const tr = trocas().filter(t => t.sit.chave !== 'fora');
  const pendAss = todas.filter(e => !e.assinada);
  const atras = tr.filter(t => t.sit.chave === 'atrasada');
  const devPend = devolucoes().filter(d => d.pendente).length;
  const q = semAcento(F.busca);
  const vis = todas.filter(e => (F.sit === 'pend' ? !e.assinada : (!F.mes || e.data.startsWith(F.mes)))
    && (!q || semAcento(e.funcionario + ' ' + e.linhas.map(l => itemDe(l.item_id).nome).join(' ')).includes(q)));
  const listaTrocas = F.verTrocas ? atras : [];

  tela.innerHTML = `<div class="epm-com-painel"><div class="cartao naoimprimir epm-lean">
    <div class="barra entre" style="margin:0 0 8px">
      <h2 style="margin:0">Entrega de EPI ${!navigator.onLine || D.offline ? '<span class="tag alerta" title="A entrega fica guardada no aparelho e sobe sozinha quando o sinal voltar">sem internet · salva no aparelho</span>' : ''}
        ${nucleo.pendentes(CAMADA_EPI) ? `<span class="tag neutra">${nucleo.pendentes(CAMADA_EPI)} para enviar</span>` : ''}</h2>
      <button class="btn mini" type="button" id="epmAtualizar" title="Ler de novo do banco">↻ Atualizar</button>
    </div>
    ${guia('epi-entrega', ['Escolha o <b>funcionário</b>', 'Escolha o <b>EPI</b> e a <b>quantidade</b>', '<b>Salvar</b> e imprimir a ficha', 'Ele assinou? Toque em <b>Assinada ✓</b>'])}
    ${FORM.editando ? `<div class="aviso info">✎ Editando a entrega ${FORM.num ? 'nº ' + esc(String(FORM.num).padStart(4, '0')) + ' ' : ''}— ao salvar, o que estava lançado é substituído, os EPIs antigos voltam para o saldo e a ficha sai de novo para assinar.
      <button class="btn mini" type="button" id="epmCancelarEd" style="margin-left:8px">Cancelar edição</button></div>` : ''}
    <form id="epmForm" class="epm-form epm-claro" autocomplete="off">
      <!-- campos mais evidentes (13/11/2026, pedido dele: "é aquele mesmo que já tem,
           só quero melhorar ele, deixar ele mais evidente cada campo") -->
      <div class="epm-bloco">
        <div class="epm-passo"><i>1</i> Quem vai receber</div>
        <div class="epm-topo">
          <div class="campo epm-func"><span>Funcionário</span><div class="epm-pick" id="epmPick"></div></div>
          <label class="campo epm-data">Data da entrega <input type="date" id="epmData" value="${esc(FORM.data || hoje())}" max="${hoje()}"></label>
        </div>
        <p class="epm-info" id="epmInfo"></p>
      </div>
      <div class="epm-bloco">
        <div class="epm-passo"><i>2</i> O que vai levar</div>
        <div id="epmLinhas" class="epm-itens"></div>
        <button class="btn epm-mais" type="button" id="epmMais">+ Outro EPI</button>
      </div>
      <div class="barra entre epm-pe">
        <div class="epm-passo" style="margin:0"><i>3</i> Confira e salve</div>
        <span class="barra" style="margin:0">
          <button class="btn" type="button" id="epmLimpar">Limpar</button>
          <button class="btn principal" type="submit" id="epmSalvar">${FORM.editando ? 'Salvar alterações e imprimir' : 'Salvar e imprimir ficha'}</button>
        </span>
      </div>
      <p class="aviso erro" id="epmAviso" hidden></p>
    </form>

    ${pendAss.length || atras.length || devPend ? `<div class="epm-pend">
      ${devPend ? `<button type="button" class="epm-chip alerta" id="epmVerDevol">↩ ${devPend} devoluç${devPend > 1 ? 'ões' : 'ão'} para registrar na ficha</button>` : ''}
      ${pendAss.length ? `<button type="button" class="epm-chip alerta${F.sit === 'pend' ? ' on' : ''}" id="epmVerPend">✍ ${pendAss.length} ficha${pendAss.length > 1 ? 's' : ''} sem assinatura</button>` : ''}
      ${atras.length ? `<button type="button" class="epm-chip perigo${F.verTrocas ? ' on' : ''}" id="epmVerTrocas">⟳ ${atras.length} troca${atras.length > 1 ? 's' : ''} atrasada${atras.length > 1 ? 's' : ''}</button>` : ''}
    </div>` : ''}
    ${listaTrocas.length ? `<div class="tc-rolo epm-trocas"><table class="dc-planilha"><tbody>
      ${listaTrocas.map((t, i) => `<tr><td><b>${esc(t.funcionario)}</b></td><td>${esc(nomeSemCa(t.item.nome))}</td>
        <td class="dc-sem">recebeu ${br(t.data)} · troca ${esc(textoTroca(t.item))}</td><td>${chip(t.sit.cor, t.sit.rotulo)}</td>
        <td><button class="btn mini principal" type="button" data-epm-trocar="${i}">Entregar</button></td></tr>`).join('')}
    </tbody></table></div>` : ''}

    <div class="barra entre epm-listacab">
      <h3 style="margin:0">${F.sit === 'pend' ? 'Fichas sem assinatura' : 'Entregas'}</h3>
      <span class="barra" style="margin:0">
        <input type="search" id="epmBusca" value="${esc(F.busca)}" placeholder="Buscar">
        ${F.sit === 'pend' ? '' : `<input type="month" id="epmMes" value="${esc(F.mes)}">`}
        <button class="btn mini" type="button" id="epmHoje" title="Marcar as entregas de hoje">Marcar as de hoje</button>
        <button class="btn mini principal" type="button" id="epmImpLista" ${vis.length ? '' : 'disabled'} title="${SEL.size ? 'Imprimir só as fichas marcadas' : 'Imprimir todas as fichas da lista'}">🖨 Imprimir ${SEL.size ? SEL.size + ' marcada' + (SEL.size > 1 ? 's' : '') : 'todas (' + vis.length + ')'}</button>
      </span>
    </div>
    <div class="epm-lista">
    ${vis.length ? vis.map(e => `<div class="epm-ent${SEL.has(e.id) ? ' marcada' : ''}">
      <input type="checkbox" class="epm-marca" data-epm-sel="${esc(e.id)}"${SEL.has(e.id) ? ' checked' : ''} title="Marcar para imprimir">
      <div class="epm-ent-txt"><b>${esc(e.funcionario)}</b> <span class="dc-sem">${e.num ? `Nº ${numEntrega(e)} · ` : ''}${br(e.data)} · ${esc(estoquesDa(e))}</span><br>
        <span class="epm-ent-itens">${e.linhas.map(l => `${esc(mostra(l.quantidade))} ${esc(nomeSemCa(itemDe(l.item_id).nome))}${l.ca ? ` <span class="dc-sem">CA ${esc(l.ca)}</span>` : ''}`).join(' · ')}</span></div>
      <div class="epm-ent-acoes">
        ${e.assinada ? '' : `<button class="btn mini" type="button" data-epm-editar="${esc(e.id)}" title="Corrigir o funcionário, a data ou os EPIs">✎ Editar</button>`}
        <button class="btn mini" type="button" data-epm-ficha="${esc(e.id)}">🖨 Ficha</button>
        ${e.assinada ? `<button class="btn mini epm-ok" type="button" data-epm-assinar="${esc(e.id)}" title="Desmarcar — ficha assinada não pode ser editada">✓ Assinada</button>`
          : `<button class="btn mini principal" type="button" data-epm-assinar="${esc(e.id)}">Assinada ✓</button>`}
        ${admin() ? `<button class="btn mini epm-x" type="button" data-epm-cancelar="${esc(e.id)}" title="Cancelar a entrega">✕</button>` : ''}
      </div></div>`).join('') : `<p class="dc-sem" style="margin:8px 0">${F.sit === 'pend' ? 'Todas as fichas estão assinadas.' : 'Nenhuma entrega neste mês.'}</p>`}
    </div>
  </div>
  <aside class="cartao naoimprimir epm-semret" id="epmSemRet"></aside></div>`;

  desenharSemRet();
  ligarForm();
  $('epmAtualizar').onclick = async () => { await carregar(true); desenhar(); };
  $('epmVerPend')?.addEventListener('click', () => { F.sit = F.sit === 'pend' ? '' : 'pend'; desenhar(); });
  $('epmVerDevol')?.addEventListener('click', () => { if (window.irTelaSst) window.irTelaSst('epiDevol'); });
  $('epmVerTrocas')?.addEventListener('click', () => { F.verTrocas = F.verTrocas ? '' : 'atrasada'; desenhar(); });
  tela.querySelectorAll('[data-epm-trocar]').forEach(b => b.addEventListener('click', () => {
    const t = listaTrocas[+b.dataset.epmTrocar], f = funcDe(t.funcionario_id);
    Object.assign(FORM, { func: f ? f.id : '', local: '', linhas: [{ item: t.item.nome, qtd: '1', mer: '1', local: '' }] });
    F.verTrocas = ''; desenhar(); $('epmForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  $('epmBusca').addEventListener('input', ev => { F.busca = ev.target.value; const p = ev.target.selectionStart; desenhar(); const i = $('epmBusca'); i.focus(); i.setSelectionRange(p, p); });
  $('epmMes')?.addEventListener('change', ev => { F.mes = ev.target.value; desenhar(); });
  /* Marcar fichas para imprimir juntas (13/11/2026, pedido dele: "selecionar 2
     fichas feitas no dia, e sair meia folha em cada") — saem 2 por A4. */
  $('epmImpLista').addEventListener('click', () => {
    const marcadas = todas.filter(e => SEL.has(e.id));
    imprimirFichas([...(marcadas.length ? marcadas : vis)].reverse());
  });
  tela.querySelectorAll('[data-epm-sel]').forEach(cx => cx.addEventListener('change', () => {
    if (cx.checked) SEL.add(cx.dataset.epmSel); else SEL.delete(cx.dataset.epmSel); desenhar();
  }));
  $('epmHoje').addEventListener('click', () => {
    const h = hoje(), deHoje = todas.filter(e => e.data === h);
    if (!deHoje.length) { alert('Nenhuma entrega hoje.'); return; }
    const tudo = deHoje.every(e => SEL.has(e.id));
    deHoje.forEach(e => tudo ? SEL.delete(e.id) : SEL.add(e.id)); desenhar();
  });
  $('epmCancelarEd')?.addEventListener('click', () => { limparForm(); desenhar(); });
  tela.querySelectorAll('[data-epm-editar]').forEach(b => b.addEventListener('click', () => {
    const e = todas.find(x => x.id === b.dataset.epmEditar);
    if (!e) return;
    if (e.assinada) { alert('Esta ficha já foi assinada — não dá para editar.'); return; }
    abrirEdicao(e);
  }));
  tela.querySelectorAll('[data-epm-ficha]').forEach(b => b.addEventListener('click', () => imprimirFichas([todas.find(e => e.id === b.dataset.epmFicha)])));
  tela.querySelectorAll('[data-epm-assinar]').forEach(b => b.addEventListener('click', async () => {
    const e = todas.find(x => x.id === b.dataset.epmAssinar);
    b.disabled = true;
    await marcarLinhas(e.linhas, { ficha_assinada: !e.assinada });
    desenhar();
  }));
  tela.querySelectorAll('[data-epm-cancelar]').forEach(b => b.addEventListener('click', async () => {
    const e = todas.find(x => x.id === b.dataset.epmCancelar);
    if (!confirm(`Cancelar a entrega de ${br(e.data)} para ${e.funcionario}? Os EPIs voltam para o saldo do estoque.`)) return;
    await marcarLinhas(e.linhas, { ativo: false });
    desenhar();
  }));
}

/* SEM RETIRADA (04/12/2026, pedido dele: "eu tô no mês de dezembro, do dia 1 ao
   dia 20 — qual funcionário que não pegou nenhum EPI, não teve nenhuma entrega
   para ele?"). Painel ao lado das Entregas: escolhe o período e lista os
   funcionários ATIVOS sem nenhuma entrega nele, com a data da última entrega.
   Quem foi admitido depois do fim do período não entra; quem foi admitido no
   meio entra com a etiqueta. Tocar no nome põe o funcionário na entrega.
   Só lê — não mexe na ficha nem nas entregas. */
const P = { de: '', ate: '', faz: '' };
function semRetirada() {
  const ultima = new Map(), noPeriodo = new Set();
  for (const e of entregas()) {
    if (e.data >= P.de && e.data <= P.ate) noPeriodo.add(e.funcionario_id);
    if (e.data <= P.ate && (!ultima.has(e.funcionario_id) || e.data > ultima.get(e.funcionario_id))) ultima.set(e.funcionario_id, e.data);
  }
  const ativosF = (estado.funcionarios || []).filter(f => (f.situacao || 'ATIVO') === 'ATIVO'
    && (!f.admissao || String(f.admissao).slice(0, 10) <= P.ate)
    && (!P.faz || semAcento(f.fazenda) === P.faz));
  const lista = ativosF.filter(f => !noPeriodo.has(f.id)).map(f => ({ f, ultima: ultima.get(f.id) || '',
    admitido: f.admissao && String(f.admissao).slice(0, 10) > P.de ? String(f.admissao).slice(0, 10) : '' }))
    .sort((a, b) => (a.ultima || '0').localeCompare(b.ultima || '0') || a.f.nome.localeCompare(b.f.nome, 'pt-BR'));
  return { lista, total: ativosF.length };
}
function desenharSemRet() {
  const box = $('epmSemRet');
  if (!box) return;
  if (!P.de) P.de = hoje().slice(0, 8) + '01';
  if (!P.ate) P.ate = hoje();
  const fazendas = [...new Set((estado.funcionarios || []).filter(f => (f.situacao || 'ATIVO') === 'ATIVO' && f.fazenda)
    .map(f => semAcento(f.fazenda)))].sort();
  const { lista, total } = semRetirada();
  const dias = d => Math.round((new Date(P.ate + 'T12:00') - new Date(d + 'T12:00')) / 864e5);
  const atalho = (rot, de, ate) => `<button type="button" class="epm-chip${P.de === de && P.ate === ate ? ' on' : ''}" data-sr-de="${de}" data-sr-ate="${ate}">${rot}</button>`;
  const h = hoje(), menos = n => { const d = new Date(h + 'T12:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  box.innerHTML = `<h3 style="margin:0 0 4px">Sem retirada de EPI</h3>
    <p class="dica" style="margin:0 0 8px">Funcionários ativos sem nenhuma entrega no período.</p>
    <div class="epm-sr-datas">
      <label class="campo">De <input type="date" id="srDe" value="${esc(P.de)}"></label>
      <label class="campo">Até <input type="date" id="srAte" value="${esc(P.ate)}"></label>
    </div>
    <div class="barra" style="margin:6px 0">
      ${atalho('Este mês', h.slice(0, 8) + '01', h)}${atalho('Últimos 30 dias', menos(30), h)}${atalho('90 dias', menos(90), h)}
    </div>
    ${fazendas.length > 1 ? `<label class="campo" style="margin:0 0 8px">Fazenda do cadastro <select id="srFaz">
      <option value="">Todas</option>${fazendas.map(z => `<option value="${esc(z)}"${P.faz === z ? ' selected' : ''}>${esc(z)}</option>`).join('')}</select></label>` : ''}
    <div class="epm-sr-conta"><b>${lista.length}</b> de ${total} funcionário${total === 1 ? '' : 's'} ativo${total === 1 ? '' : 's'} não ${lista.length === 1 ? 'pegou' : 'pegaram'} nenhum EPI de ${br(P.de)} a ${br(P.ate)}</div>
    ${P.de > P.ate ? '<p class="aviso erro">A data "De" está depois da data "Até".</p>' : ''}
    <div class="tc-rolo"><table class="dc-planilha epm-sr-tab"><thead><tr><th>Funcionário</th><th>Última entrega</th></tr></thead><tbody>
    ${lista.map(r => `<tr><td><button type="button" class="epm-sr-nome" data-sr-func="${esc(r.f.id)}" title="Fazer uma entrega para ${esc(r.f.nome)}">${esc(r.f.nome)}</button>
        ${r.admitido ? `<br><span class="dc-sem">admitido em ${br(r.admitido)}</span>` : ''}</td>
      <td>${r.ultima ? `${br(r.ultima)}<br><span class="dc-sem">há ${dias(r.ultima)} dia${dias(r.ultima) === 1 ? '' : 's'}</span>` : '<span class="tag alerta">nunca retirou</span>'}</td></tr>`).join('')
      || '<tr><td colspan="2" class="dc-sem">Todos pegaram EPI neste período.</td></tr>'}</tbody></table></div>
    <p class="dica" style="margin:6px 0 0">Toque no nome para fazer a entrega. As entregas contam a partir de 13/11/2026 (início no sistema).</p>`;
  $('srDe').onchange = ev => { P.de = ev.target.value || h.slice(0, 8) + '01'; desenharSemRet(); };
  $('srAte').onchange = ev => { P.ate = ev.target.value || h; desenharSemRet(); };
  $('srFaz')?.addEventListener('change', ev => { P.faz = ev.target.value; desenharSemRet(); });
  box.querySelectorAll('[data-sr-de]').forEach(b => b.onclick = () => { P.de = b.dataset.srDe; P.ate = b.dataset.srAte; desenharSemRet(); });
  box.querySelectorAll('[data-sr-func]').forEach(b => b.onclick = () => {
    if (FORM.editando) { alert('Termine ou cancele a edição antes de começar outra entrega.'); return; }
    FORM.func = b.dataset.srFunc; desenhar();
    $('epmForm')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* Leva a entrega para o formulário de cima. As unidades soltas (o mesmo EPI
   lançado um por um) voltam juntas numa linha só, para conferir mais fácil. */
function abrirEdicao(e) {
  const g = new Map();
  for (const l of e.linhas) {
    const k = [l.local_id, l.item_id, l.ca || '', l.mer || '', l.faz || ''].join('|');
    const x = g.get(k) || { item: itemDe(l.item_id).nome, qtd: 0, mer: l.mer || '4', faz: l.faz || '', ca: l.ca || '',
      local: l.local_id || '', merManual: true, fazManual: true, localManual: true };
    x.qtd += Number(l.quantidade) || 0;
    g.set(k, x);
  }
  Object.assign(FORM, { func: e.funcionario_id, data: e.data, local: e.local_id, editando: e.id, num: e.num,
    linhas: [...g.values()].map(x => ({ ...x, qtd: String(x.qtd) })) });   // input type=number nao aceita virgula
  F.sit = ''; F.mes = e.data.slice(0, 7);
  desenhar();
  $('epmForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function marcarLinhas(linhas, mudanca) {
  // pela fila do núcleo: funciona sem internet (13/11/2026)
  for (const l of linhas) {
    const m = D.movimentos.find(x => x.id === l.id) || l;
    const reg = { ...m, ...mudanca };
    delete reg._base;
    Object.assign(l, mudanca);
    await gravarMov(reg, m.atualizado_em || null);
  }
  return true;
}

function dialogo(html) {
  let d = $('dlgEpiMov');
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgEpiMov'; d.className = 'epm-dlg'; document.body.appendChild(d); }
  d.innerHTML = html;
  d.showModal();
  d.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', () => d.close()));
  return d;
}

/* Lista de EPIs do estoque com o saldo, para o campo de escolha. */
function opcoesItens(localId, sal) {
  return ativos(D.itens).filter(i => contaNoLocal(i, localId))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map(i => `<option value="${esc(i.nome)}" label="saldo ${esc(mostra((sal.get(i.id) || {}).saldo || 0))} ${esc(i.unidade || '')}">`).join('');
}
const itemPeloNome = (txt, localId) => {
  const t = semAcento(txt);
  return ativos(D.itens).find(i => semAcento(i.nome) === t && (!localId || contaNoLocal(i, localId)))
    || ativos(D.itens).find(i => semAcento(i.nome) === t);
};

const rotFunc = f => `${f.nome}${f.cadastro ? ' · nº ' + f.cadastro : ''}`;
const MER_CURTO = { 1: 'Troca (dano justificado)', 2: 'Troca (dano/perda dele)', 3: 'Devolução/mudança', 4: 'Primeira entrega' };

/* O formulário da entrega, na própria tela. O estado mora em FORM, então
   redesenhar a tela (assinar uma ficha, buscar) não perde o que foi digitado. */
function ligarForm() {
  const funcs = (estado.funcionarios || []).filter(f => f.situacao === 'ATIVO').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const mot = motivos();
  // FORM.func guarda o id do funcionário escolhido (13/11/2026: seletor próprio, não a lista do navegador)
  const funcSel = () => FORM.func ? funcs.find(f => f.id === FORM.func) || null : null;
  const localAtual = () => FORM.local || (D.locais[0] || {}).id || '';
  /* estoque desta linha: o dela, ou o padrão de cima (30/11/2026) */
  const localLinha = l => l.local || localAtual();
  /* saldo de cada estoque, contado uma vez por desenho da tela */
  const CACHE_SAL = new Map();
  const salDe = loc => { if (!CACHE_SAL.has(loc)) CACHE_SAL.set(loc, saldosDo(loc)); return CACHE_SAL.get(loc); };
  const salL = l => salDe(localLinha(l));
  const jaRecebeu = (fid, item) => ativos(D.movimentos).some(m => m.sentido === 'saida' && m.funcionario_id === fid && tipoDoEpi(itemDe(m.item_id).nome) === tipoDoEpi(item.nome));

  const info = () => {
    const f = funcSel();
    const locSel = `<select id="epmLocal" title="Estoque padrão da entrega — dá para trocar em cada EPI">${D.locais.map(l => `<option value="${esc(l.id)}"${l.id === localAtual() ? ' selected' : ''}>${esc(l.nome)}</option>`).join('')}</select>`;
    if (!f) { $('epmInfo').innerHTML = `Sai do estoque ${locSel} <span class="dc-sem">(dá para trocar em cada EPI)</span>`; ligarLocal(); return; }
    const tr = trocas().filter(t => t.funcionario_id === f.id);
    const atr = tr.filter(t => t.sit.chave === 'atrasada' || t.sit.chave === 'logo');
    $('epmInfo').innerHTML = `${f.tam_calcado ? 'calçado <b>' + esc(f.tam_calcado) + '</b> · ' : ''}${f.tam_camisa ? 'roupa <b>' + esc(f.tam_camisa) + '</b> · ' : ''}sai do estoque ${locSel} <span class="dc-sem">(dá para trocar em cada EPI)</span>
      ${atr.length ? `<br><span class="epm-avisinho">⟳ trocar: ${atr.map(t => esc(nomeSemCa(t.item.nome)) + ' (' + esc(t.sit.rotulo) + ')').join(', ')}</span>` : ''}
      ${!tr.length ? '<br><span class="dc-sem">Primeira entrega registrada para ele.</span>' : ''}`;
    ligarLocal();
  };
  const ligarLocal = () => $('epmLocal').addEventListener('change', ev => { FORM.local = ev.target.value; trocarLocal(); });
  const infoItem = l => {
    const loc = localLinha(l);
    const it = l.item ? itemPeloNome(l.item, loc) : null;
    if (!it) return l.item ? '<span class="es-num-falta">não está no cadastro de EPIs</span>' : '';
    const ls = salL(l).get(it.id), s = (ls || {}).saldo || 0, semCa = ls ? (ls.porCa.get('') || 0) : 0;
    return `<span class="${s <= 0 ? 'es-num-falta' : ''}">tem ${esc(mostra(s))} ${esc(it.unidade || '')} no estoque ${esc(localDe(loc).nome)}</span>${semCa && casDe(it).length > 1 ? ` · ${esc(mostra(semCa))} contado${semCa === 1 ? '' : 's'} sem separar o CA` : ''}`;
  };
  /* CA da linha: só os CAs daquele EPI, com saldo e validade; já vem o padrão. */
  const caSel = (l, i) => {
    const it = l.item ? itemPeloNome(l.item, localLinha(l)) : null;
    if (!it) return `<select data-l="${i}" data-c="ca" disabled><option>—</option></select>`;
    const ops = opcoesCa(it, salL(l).get(it.id));
    if (!ops.length) return `<select data-l="${i}" data-c="ca" disabled><option value="">sem CA no cadastro</option></select>`;
    if (!l.ca || !ops.some(o => o.ca === l.ca)) l.ca = caPadrao(ops);
    const ord = [...ops].sort((a, b) => (a.ruim - b.ruim) || (b.tem > 0) - (a.tem > 0) || String(a.validade).localeCompare(String(b.validade)));
    return `<select data-l="${i}" data-c="ca" class="${ops.find(o => o.ca === l.ca)?.ruim ? 'epm-ca-ruim' : ''}">${ord.map(o =>
      `<option value="${esc(o.ca)}"${o.ca === l.ca ? ' selected' : ''}>CA ${esc(o.ca)} · tem ${esc(mostra(o.tem))}${o.ruim ? ' · ' + esc(o.est.rotulo) : o.est.chave === 'vencendo' ? ' · ' + esc(o.est.rotulo) : ''}</option>`).join('')}</select>`;
  };
  const merSel = (l, i) => `<select data-l="${i}" data-c="mer" class="epm-mer" title="Motivo (M.E.R) — sai na ficha">${mot.map(m =>
    `<option value="${esc(m.cod)}"${l.mer === m.cod ? ' selected' : ''}>${esc(m.cod)} · ${esc(MER_CURTO[m.cod] || m.texto)}</option>`).join('')}</select>`;
  /* Fazenda onde o EPI vai ser usado (coluna FAZ da ficha): vem a do
     funcionário; dá para trocar em cada EPI. */
  const fazPadrao = () => { const f = funcSel(); const l = (f && localDoFunc(f)) || localAtual(); return letraFaz(localDe(l)); };
  const fazSel = (l, i) => { if (!l.faz) l.faz = fazPadrao();
    return `<select data-l="${i}" data-c="faz" title="Fazenda onde o EPI vai ser usado (FAZ na ficha)">${fazendasLegenda().map(z =>
      `<option value="${esc(z.letra)}"${l.faz === z.letra ? ' selected' : ''}>${esc(z.letra)} · ${esc(z.nome)}</option>`).join('')}</select>`; };
  /* Estoque de onde este EPI sai (30/11/2026): vem o padrão de cima, dá para
     trocar em cada linha. A lista de EPIs, o saldo e os CAs seguem este campo. */
  const estSel = (l, i) => `<select data-l="${i}" data-c="local" title="Estoque de onde este EPI sai">${D.locais.map(x =>
    `<option value="${esc(x.id)}"${x.id === localLinha(l) ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select>`;
  const desenharLinhas = () => {
    $('epmLinhas').innerHTML = FORM.linhas.map((l, i) => `<div class="epm-linha${l.item ? ' cheia' : ''}">
      ${FORM.linhas.length > 1 ? `<span class="epm-num">${i + 1}</span>` : ''}
      <label class="campo epm-epi">EPI<input type="text" list="epmItens${i}" data-l="${i}" data-c="item" value="${esc(l.item)}" placeholder="digite o EPI">
        <small data-info="${i}">${infoItem(l)}</small></label>
      <datalist id="epmItens${i}">${opcoesItens(localLinha(l), salL(l))}</datalist>
      <label class="campo epm-est">Estoque<span data-estsel="${i}">${estSel(l, i)}</span></label>
      <label class="campo epm-ca">CA<span data-casel="${i}">${caSel(l, i)}</span></label>
      <label class="campo epm-qtd">Qtd<input type="number" min="1" step="1" inputmode="numeric" data-l="${i}" data-c="qtd" value="${esc(l.qtd)}"></label>
      <label class="campo epm-faz">Fazenda de uso${fazSel(l, i)}</label>
      <label class="campo epm-mot">Motivo${merSel(l, i)}</label>
      ${FORM.linhas.length > 1 ? `<button class="btn mini epm-x" type="button" data-tirar="${i}" title="Tirar este EPI">✕</button>` : '<span class="epm-x"></span>'}
    </div>`).join('');
    FORM.linhas.forEach((_, i) => ligarCa(i));
    $('epmLinhas').querySelectorAll('[data-l]:not([data-c="ca"])').forEach(inp => {
      const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => { FORM.linhas[+inp.dataset.l][inp.dataset.c] = inp.value; });
      if (inp.dataset.c === 'item') inp.addEventListener('change', () => {
        const i = +inp.dataset.l, l = FORM.linhas[i], f = funcSel(), it = itemPeloNome(inp.value, localLinha(l));
        inp.closest('.epm-linha')?.classList.toggle('cheia', !!inp.value.trim());
        if (it && !l.merManual) { l.mer = f && jaRecebeu(f.id, it) ? '1' : '4'; const sm = $('epmLinhas').querySelector(`select[data-c="mer"][data-l="${i}"]`); if (sm) sm.value = l.mer; }
        $('epmLinhas').querySelector(`[data-info="${i}"]`).innerHTML = infoItem(l);
        l.ca = '';
        $('epmLinhas').querySelector(`[data-casel="${i}"]`).innerHTML = caSel(l, i);
        ligarCa(i);
      });
      if (inp.dataset.c === 'mer') inp.addEventListener('change', () => { FORM.linhas[+inp.dataset.l].merManual = true; });
      /* trocou o estoque desta linha: refaz a lista de EPIs, o saldo e os CAs dela */
      if (inp.dataset.c === 'local') inp.addEventListener('change', () => {
        const i = +inp.dataset.l, l = FORM.linhas[i];
        l.localManual = true;
        const dl = document.getElementById('epmItens' + i);
        if (dl) dl.innerHTML = opcoesItens(localLinha(l), salL(l));
        $('epmLinhas').querySelector(`[data-info="${i}"]`).innerHTML = infoItem(l);
        l.ca = '';
        $('epmLinhas').querySelector(`[data-casel="${i}"]`).innerHTML = caSel(l, i);
        ligarCa(i);
      });
      if (inp.dataset.c === 'faz') inp.addEventListener('change', () => { FORM.linhas[+inp.dataset.l].fazManual = true; });
    });
    $('epmLinhas').querySelectorAll('[data-tirar]').forEach(b => b.addEventListener('click', () => { FORM.linhas.splice(+b.dataset.tirar, 1); desenharLinhas(); }));
  };
  // o select do CA é refeito quando o EPI muda; liga de novo
  const ligarCa = i => {
    const sel = $('epmLinhas').querySelector(`select[data-c="ca"][data-l="${i}"]`);
    if (sel) sel.addEventListener('change', () => { FORM.linhas[i].ca = sel.value; sel.className = /vencido|irregular|suspenso|cancelado/i.test(sel.selectedOptions[0]?.text || '') ? 'epm-ca-ruim' : ''; });
  };
  /* trocou o estoque padrão de cima: as linhas que ninguém mexeu acompanham */
  const trocarLocal = () => {
    for (const l of FORM.linhas) if (!l.localManual) l.local = '';
    desenharLinhas();
  };

  /* ---- Seletor do funcionário (pedido dele: "melhore essa seleção") ----
     Busca por qualquer parte do nome, apelido, nº do cadastro, função ou
     fazenda, em qualquer ordem e sem acento. Lista com nome, nº, função e
     fazenda; setas + Enter no teclado. Vazio mostra quem recebeu EPI por
     último. Escolhido, vira um cartão com "Trocar". */
  const iniciais = n => String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('');
  const chave = f => semAcento([f.nome, f.apelido, f.cadastro, f.cargo, f.fazenda].filter(Boolean).join(' '));
  const recentes = () => {
    const vistos = new Set(), r = [];
    for (const e of entregas()) if (!vistos.has(e.funcionario_id)) { vistos.add(e.funcionario_id); const f = funcs.find(x => x.id === e.funcionario_id); if (f) r.push(f); if (r.length >= 6) break; }
    return r;
  };
  const buscarFuncs = q => {
    const t = semAcento(q).split(/\s+/).filter(Boolean);
    if (!t.length) return null;
    return funcs.filter(f => { const k = chave(f); return t.every(p => k.includes(p)); })
      .sort((a, b) => (semAcento(b.nome).startsWith(t[0]) - semAcento(a.nome).startsWith(t[0])) || a.nome.localeCompare(b.nome, 'pt-BR'))
      .slice(0, 40);
  };
  const linhaFunc = (f, i, ativo) => `<li role="option" data-fid="${esc(f.id)}" class="${i === ativo ? 'on' : ''}">
      <span class="epm-av">${esc(iniciais(f.nome))}</span>
      <span class="epm-ft"><b>${esc(f.nome)}</b>${f.apelido ? ` <i>(${esc(f.apelido)})</i>` : ''}
        <small>${f.cadastro ? 'nº ' + esc(f.cadastro) + ' · ' : ''}${esc(f.cargo || 'sem função')}${f.fazenda ? ' · ' + esc(f.fazenda) : ''}</small></span></li>`;
  let ativo = 0, achados = [];
  const desenharPick = (foco) => {
    const f = funcSel();
    if (f) {
      $('epmPick').innerHTML = `<div class="epm-escolhido"><span class="epm-av">${esc(iniciais(f.nome))}</span>
        <span class="epm-ft"><b>${esc(f.nome)}</b><small>${f.cadastro ? 'nº ' + esc(f.cadastro) + ' · ' : ''}${esc(f.cargo || '')}${f.fazenda ? ' · ' + esc(f.fazenda) : ''}</small></span>
        <button class="btn mini" type="button" id="epmTrocarFunc">Trocar</button></div>`;
      $('epmTrocarFunc').onclick = () => { FORM.func = ''; desenharPick(true); info(); };
      return;
    }
    $('epmPick').innerHTML = `<input type="search" id="epmFunc" placeholder="Digite nome, nº ou função" autocomplete="off" role="combobox" aria-expanded="false">
      <ul class="epm-lista-func" id="epmFuncLista" role="listbox" hidden></ul>`;
    const inp = $('epmFunc'), ul = $('epmFuncLista');
    const abrir = () => {
      const r = buscarFuncs(inp.value);
      achados = r || recentes();
      if (ativo >= achados.length) ativo = 0;
      ul.innerHTML = (r ? '' : `<li class="epm-cab">${achados.length ? 'Entregas recentes — ou digite para buscar' : 'Digite para buscar'}</li>`)
        + (achados.length ? achados.map((x, i) => linhaFunc(x, i, ativo)).join('') : (r ? '<li class="epm-cab">Ninguém encontrado</li>' : ''));
      ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
      ul.querySelectorAll('[data-fid]').forEach(li => li.addEventListener('mousedown', ev => { ev.preventDefault(); escolher(li.dataset.fid); }));
      ul.querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
    };
    inp.addEventListener('input', () => { ativo = 0; abrir(); });
    inp.addEventListener('focus', abrir);
    inp.addEventListener('blur', () => setTimeout(() => { if (ul.isConnected) { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); } }, 120));
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); ativo = Math.min(ativo + 1, achados.length - 1); abrir(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); ativo = Math.max(ativo - 1, 0); abrir(); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (achados[ativo]) escolher(achados[ativo].id); }
      else if (ev.key === 'Escape') { ul.hidden = true; }
    });
    if (foco) inp.focus();
  };
  const escolher = id => {
    FORM.func = id;
    desenharPick();
    const f = funcSel();
    const l = f ? localDoFunc(f) : '';
    if (l && l !== localAtual()) { FORM.local = l; info(); trocarLocal(); } else info();
    for (const [i, ln] of FORM.linhas.entries()) {   // motivo automático conforme o histórico dele; fazenda dele
      if (!ln.fazManual) { ln.faz = fazPadrao(); const z = $('epmLinhas').querySelector(`select[data-c="faz"][data-l="${i}"]`); if (z) z.value = ln.faz; }
      const it = ln.item && itemPeloNome(ln.item, localLinha(ln));
      if (f && it && !ln.merManual) { ln.mer = jaRecebeu(f.id, it) ? '1' : '4'; const s = $('epmLinhas').querySelector(`select[data-c="mer"][data-l="${i}"]`); if (s) s.value = ln.mer; }
    }
    // já leva para o EPI
    const vazio = $('epmLinhas').querySelector('[data-c="item"]');
    if (vazio && !vazio.value) vazio.focus();
  };
  desenharPick();
  $('epmData').addEventListener('change', ev => { FORM.data = ev.target.value; });
  $('epmMais').addEventListener('click', () => { const ult = FORM.linhas[FORM.linhas.length - 1] || {};
    FORM.linhas.push({ item: '', qtd: '1', mer: '4', faz: ult.faz || '', fazManual: !!ult.fazManual, local: ult.local || '', localManual: !!ult.localManual }); desenharLinhas(); $('epmLinhas').querySelector(`[data-l="${FORM.linhas.length - 1}"][data-c="item"]`).focus(); });
  $('epmLimpar').addEventListener('click', () => { limparForm(); desenhar(); });
  if (!FORM.local) { const f = funcSel(); FORM.local = (f && localDoFunc(f)) || ''; }
  info(); trocarLocal();
  for (const l of FORM.linhas) if (!l.mer) l.mer = '4';

  $('epmForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const aviso = t => { $('epmAviso').textContent = t; $('epmAviso').hidden = !t; };
    aviso('');
    const f = funcSel();
    if (!f) { aviso('Escolha o funcionário.'); $('epmFunc')?.focus(); return; }
    /* Assinada é proibido mexer: confere de novo na hora de salvar, caso alguém
       tenha marcado a assinatura enquanto a edição estava aberta. */
    const edit = FORM.editando ? entregas().find(x => x.id === FORM.editando) : null;
    if (FORM.editando && (!edit || edit.assinada)) {
      aviso(edit ? 'Esta ficha já foi assinada — não dá para editar.' : 'Esta entrega não existe mais.');
      return;
    }
    const data = $('epmData').value || hoje();
    const boas = [];
    for (const l of FORM.linhas) {
      if (!String(l.item).trim()) continue;
      const loc = localLinha(l);                  // cada EPI sai do seu estoque (30/11/2026)
      const it = itemPeloNome(l.item, loc);
      const q = num(l.qtd);
      if (!it) { aviso(`"${l.item}" não está no cadastro de EPIs do Estoque.`); return; }
      if (!(q > 0)) { aviso(`Quantidade inválida em ${nomeSemCa(it.nome)}.`); return; }
      const ca = l.ca || casDe(it)[0] || '';
      if (casDe(it).length > 1 && !ca) { aviso(`Escolha o CA de ${nomeSemCa(it.nome)}.`); return; }
      boas.push({ it, q, mer: l.mer || '4', ca, faz: l.faz || fazPadrao(), loc });
    }
    if (!boas.length) { aviso('Escolha pelo menos um EPI.'); return; }
    // o que já estava nesta entrega volta para o saldo quando ela é refeita
    const nela = new Map();
    if (edit) for (const l of edit.linhas) { const k = l.local_id + '|' + l.item_id + '|' + (l.ca || ''); nela.set(k, (nela.get(k) || 0) + (Number(l.quantidade) || 0)); }
    const faltam = boas.filter(b => saldoDoCa(salDe(b.loc).get(b.it.id), b.ca) + (nela.get(b.loc + '|' + b.it.id + '|' + (b.ca || '')) || 0) < b.q);
    const vencidos = boas.filter(b => b.ca && caReprovado(caObj(b.ca)));
    const avisos = [];
    // um aviso por estoque: cada EPI pode sair de um lugar diferente (30/11/2026)
    for (const id of new Set(faltam.map(b => b.loc))) avisos.push(`O estoque ${localDe(id).nome} não tem o suficiente de: ${faltam.filter(b => b.loc === id).map(b => `${nomeSemCa(b.it.nome)}${b.ca ? ' (CA ' + b.ca + ')' : ''}`).join(', ')}.`);
    if (vencidos.length) avisos.push(`CA vencido ou irregular: ${vencidos.map(b => `${nomeSemCa(b.it.nome)} (CA ${b.ca})`).join(', ')}.`);
    if (avisos.length && !confirm(avisos.join('\n\n') + '\n\nSalvar a entrega mesmo assim?')) return;
    $('epmSalvar').disabled = true;
    // mesmo lancamento_id na edição: o gatilho do banco devolve o mesmo Nº
    const lanc = FORM.editando || crypto.randomUUID();
    if (edit) await marcarLinhas(edit.linhas, { ativo: false });
    /* Um por um (18/11/2026, pedido do Vinicius): 2 ou mais do mesmo EPI viram
       uma linha por unidade — na ficha cada um tem a sua assinatura e a sua
       devolução. Quantidade quebrada (ex.: 1,5) fica numa linha só. */
    const unidades = boas.flatMap(b => Number.isInteger(b.q) && b.q > 1
      ? Array.from({ length: b.q }, () => ({ ...b, q: 1 })) : [b]);
    const rows = unidades.map(b => ({ id: crypto.randomUUID(), local_id: b.loc, data, sentido: 'saida', tipo: 'uso', item_id: b.it.id,
      quantidade: b.q, documento: 'Ficha de EPI', funcionario_id: f.id, funcionario: f.nome, operador: quem(), criado_por: quem(),
      lancamento_id: lanc, ativo: true, origem: 'epi', mer: b.mer || null, faz: b.faz || letraFaz(localDe(b.loc)), ficha_assinada: false, ca: b.ca || null }));
    // pela fila do núcleo: sem internet a entrega fica no aparelho e sobe depois (13/11/2026)
    for (const row of rows) await gravarMov(row, null);
    limparForm();
    F.sit = ''; F.mes = data.slice(0, 7);
    desenhar();
    const e = entregas().find(x => x.id === lanc);
    if (e) imprimirFichas([e]);
  });
}

/* ---------------- ENTRADAS ---------------- */
const TIPOS_ENT = { compra: 'Compra', transferencia: 'Transferência', devolucao: 'Devolução de funcionário', ajuste: 'Acerto' };
function telaEntrada(tela) {
  const todas = entradas().filter(e => !F.mes || e.data.startsWith(F.mes));
  tela.innerHTML = `<div class="cartao naoimprimir">
    <div class="barra entre" style="margin:0">
      <div><h2 style="margin:0">Entradas de EPI</h2>
        <p class="dica" style="margin:2px 0 0">EPI que chegou no estoque (compra, transferência entre fazendas, devolução). Soma no saldo depois da última contagem.</p></div>
      <span class="barra"><button class="btn" type="button" id="epeAtualizar" title="Ler de novo do banco">↻</button>
        <button class="btn principal" type="button" id="epeNova">+ Nova entrada</button></span>
    </div>
    <div class="grade larga" style="margin-top:12px"><label class="campo">Mês <input type="month" id="epeMes" value="${esc(F.mes)}"></label></div>
    <div class="tc-rolo"><table class="dc-planilha"><thead><tr><th>Data</th><th>Estoque</th><th>Tipo</th><th>NF / doc.</th><th>Origem</th><th>EPIs</th><th style="width:1%"></th></tr></thead><tbody>
    ${todas.length ? todas.map(e => `<tr><td>${br(e.data)}</td><td>${esc(localDe(e.local_id).nome)}</td><td>${esc(TIPOS_ENT[e.tipo] || e.tipo || '—')}</td>
      <td>${esc(e.documento || '—')}</td><td>${esc(e.fornecedor || '—')}</td>
      <td>${e.linhas.map(l => `${esc(mostra(l.quantidade))} ${esc(itemDe(l.item_id).unidade || '')} · ${esc(nomeSemCa(itemDe(l.item_id).nome))}${l.ca ? ` <span class="dc-sem">CA ${esc(l.ca)}</span>` : ''}`).join('<br>')}</td>
      <td>${admin() ? `<button class="btn mini perigo" type="button" data-epe-cancelar="${esc(e.id)}">Cancelar</button>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="7" class="dc-sem">Nenhuma entrada neste mês.</td></tr>'}
    </tbody></table></div>
    <p class="dica" style="margin:8px 0 0">As entradas da Faz. Quebra Cocão também podem ser lançadas em Estoque › Estoque Quebra Cocão — as duas telas usam o mesmo saldo.</p>
  </div>`;
  $('epeNova').onclick = dialogoEntrada;
  $('epeAtualizar').onclick = async () => { await carregar(true); desenhar(); };
  $('epeMes').addEventListener('change', ev => { F.mes = ev.target.value; desenhar(); });
  tela.querySelectorAll('[data-epe-cancelar]').forEach(b => b.addEventListener('click', async () => {
    const e = todas.find(x => x.id === b.dataset.epeCancelar);
    if (!confirm(`Cancelar a entrada de ${br(e.data)} em ${localDe(e.local_id).nome}?`)) return;
    await marcarLinhas(e.linhas, { ativo: false }); desenhar();
  }));
}

function dialogoEntrada() {
  const linhas = [{ item: '', qtd: '', valor: '' }];
  const d = dialogo(`<form method="dialog" id="epeForm" autocomplete="off">
    <h3>Nova entrada de EPI</h3>
    <div class="grade">
      <label class="campo">Estoque <select id="epeLocal">${D.locais.map(l => `<option value="${esc(l.id)}">${esc(l.nome)}</option>`).join('')}</select></label>
      <label class="campo">Data <input type="date" id="epeData" value="${hoje()}" max="${hoje()}" required></label>
      <label class="campo">Tipo <select id="epeTipo">${Object.entries(TIPOS_ENT).filter(([k]) => k !== 'ajuste').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="campo">NF / documento <input type="text" id="epeDoc" placeholder="nº da nota"></label>
      <label class="campo plena">Origem <input type="text" id="epeOrigem" placeholder="fornecedor, fazenda de origem ou funcionário"></label>
    </div>
    <table class="dc-planilha epm-linhas"><thead><tr><th>EPI</th><th style="width:150px">CA</th><th style="width:80px">Qtd</th><th style="width:100px">R$ unitário</th><th style="width:1%"></th></tr></thead><tbody id="epeLinhas"></tbody></table>
    <datalist id="epeItens"></datalist>
    <div class="barra" style="margin:6px 0"><button class="btn mini" type="button" id="epeMais">+ EPI</button></div>
    <p class="dica" id="epeAviso" style="margin:6px 0 0"></p>
    <div class="barra" style="justify-content:flex-end;margin-top:12px">
      <button class="btn" type="button" data-fechar>Cancelar</button>
      <button class="btn principal" type="submit" id="epeSalvar">Salvar entrada</button>
    </div></form>`);
  /* CA que está entrando: os CAs do cadastro do EPI (o padrão é o primeiro válido) */
  const caEnt = (l, i) => {
    const it = l.item ? itemPeloNome(l.item, $('epeLocal').value) : null;
    if (!it) return `<select disabled style="width:100%"><option>—</option></select>`;
    const ops = opcoesCa(it, null);
    if (!ops.length) return '<span class="dc-sem">sem CA</span>';
    if (!l.ca || !ops.some(o => o.ca === l.ca)) l.ca = (ops.find(o => !o.ruim) || ops[0]).ca;
    return `<select data-l="${i}" data-c="ca" style="width:100%">${ops.map(o => `<option value="${esc(o.ca)}"${o.ca === l.ca ? ' selected' : ''}>${esc(o.ca)}${o.ruim ? ' · ' + esc(o.est.rotulo) : ''}</option>`).join('')}</select>`;
  };
  const desenharL = () => {
    $('epeLinhas').innerHTML = linhas.map((l, i) => `<tr>
      <td><input type="text" list="epeItens" data-l="${i}" data-c="item" value="${esc(l.item)}" placeholder="escolha o EPI" style="width:100%"></td>
      <td data-ecasel="${i}">${caEnt(l, i)}</td>
      <td><input type="text" inputmode="decimal" data-l="${i}" data-c="qtd" value="${esc(l.qtd)}" style="width:100%"></td>
      <td><input type="text" inputmode="decimal" data-l="${i}" data-c="valor" value="${esc(l.valor)}" placeholder="opcional" style="width:100%"></td>
      <td>${linhas.length > 1 ? `<button class="btn mini" type="button" data-tirar="${i}">✕</button>` : ''}</td></tr>`).join('');
    $('epeLinhas').querySelectorAll('[data-l]').forEach(inp => inp.addEventListener('change', () => {
      const i = +inp.dataset.l;
      linhas[i][inp.dataset.c] = inp.value;
      if (inp.dataset.c === 'item') { linhas[i].ca = ''; const td = $('epeLinhas').querySelector(`[data-ecasel="${i}"]`); td.innerHTML = caEnt(linhas[i], i);
        td.querySelector('select')?.addEventListener('change', ev => { linhas[i].ca = ev.target.value; }); }
    }));
    $('epeLinhas').querySelectorAll('[data-tirar]').forEach(b => b.addEventListener('click', () => { linhas.splice(+b.dataset.tirar, 1); desenharL(); }));
  };
  const trocar = () => { $('epeItens').innerHTML = opcoesItens($('epeLocal').value, saldosDo($('epeLocal').value)); };
  $('epeLocal').addEventListener('change', trocar);
  $('epeMais').addEventListener('click', () => { linhas.push({ item: '', qtd: '', valor: '' }); desenharL(); });
  trocar(); desenharL();
  $('epeForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const localId = $('epeLocal').value, tipo = $('epeTipo').value;
    const boas = [];
    for (const l of linhas) {
      if (!l.item.trim()) continue;
      const it = itemPeloNome(l.item, localId), q = num(l.qtd), v = l.valor ? num(l.valor) : null;
      if (!it) { $('epeAviso').textContent = `"${l.item}" não está no cadastro de EPIs do Estoque.`; return; }
      if (!(q > 0)) { $('epeAviso').textContent = `Quantidade inválida em ${it.nome}.`; return; }
      if (v !== null && !(v >= 0)) { $('epeAviso').textContent = `Valor inválido em ${it.nome}.`; return; }
      boas.push({ it, q, v, ca: l.ca || casDe(it)[0] || null });
    }
    if (!boas.length) { $('epeAviso').textContent = 'Escolha pelo menos um EPI.'; return; }
    $('epeSalvar').disabled = true;
    const lanc = crypto.randomUUID(), origem = $('epeOrigem').value.trim() || null;
    const rows = boas.map(b => ({ id: crypto.randomUUID(), local_id: localId, data: $('epeData').value, sentido: 'entrada',
      tipo: tipo === 'devolucao' ? 'transferencia' : tipo, item_id: b.it.id, quantidade: b.q, valor_unitario: b.v, ca: b.ca,
      documento: $('epeDoc').value.trim() || (tipo === 'devolucao' ? 'Devolução' : null),
      fornecedor: tipo === 'compra' ? origem : null, outra_fazenda: tipo !== 'compra' ? origem : null,
      operador: quem(), criado_por: quem(), lancamento_id: lanc, ativo: true, origem: 'epi',
      obs: tipo === 'devolucao' ? 'Devolução de EPI pelo funcionário' : null }));
    const r = await estado.cliente.from('est_movimentos').insert(rows).select();
    if (r.error) { $('epeAviso').textContent = 'Não consegui gravar: ' + r.error.message; $('epeSalvar').disabled = false; return; }
    D.movimentos.push(...(r.data || rows));
    d.close(); desenhar();
  });
}

/* ---------------- SALDO POR ESTOQUE + HISTÓRICO ---------------- */
function telaSaldo(tela) {
  if (!F.local || !D.locais.some(l => l.id === F.local)) F.local = (D.locais[0] || {}).id || '';
  const local = localDe(F.local);
  const sal = saldosDo(F.local);
  const q = semAcento(F.busca);
  const linhas = ativos(D.itens).filter(i => contaNoLocal(i, F.local) || sal.has(i.id))
    .map(i => ({ i, s: sal.get(i.id) || { base: 0, baseData: '', entradas: 0, saidas: 0, saldo: 0, porCa: new Map() }, min: minimoDe(i, F.local) }))
    .filter(x => (!q || semAcento(x.i.nome + ' ' + (x.i.ca || '')).includes(q)) && (!F.soMin || (x.min !== null && x.s.saldo <= x.min)))
    .sort((a, b) => a.i.nome.localeCompare(b.i.nome, 'pt-BR'));
  const baseData = [...sal.values()].map(v => v.baseData).find(Boolean) || '';
  const abaixo = ativos(D.itens).filter(i => { const m = minimoDe(i, F.local); return m !== null && ((sal.get(i.id) || {}).saldo || 0) <= m; }).length;
  const qc = ehQuebraCocao(local);
  const hb = semAcento(F.histBusca);
  const hist = ativos(D.movimentos).filter(m => m.local_id === F.local && !m.pendente && (!F.mes || String(m.data).startsWith(F.mes)))
    .filter(m => !hb || semAcento(itemDe(m.item_id).nome + ' ' + (m.funcionario || '') + ' ' + (m.documento || '')).includes(hb))
    .sort((a, b) => String(b.data).localeCompare(String(a.data)));

  tela.innerHTML = `<div class="cartao naoimprimir">
    <div class="barra entre" style="margin:0">
      <div><h2 style="margin:0">Saldo de EPI por estoque</h2>
        <p class="dica" style="margin:2px 0 0">${qc ? 'A Faz. Quebra Cocão vive de entradas e saídas: saldo = soma dos lançamentos.'
          : `Saldo = ${baseData ? `contagem de EPIs de <b>${br(baseData)}</b>` : '<b>sem contagem fechada de EPIs</b> (parte do zero)'} + entradas − saídas lançadas depois dela.`}</p></div>
      <span class="barra"><button class="btn" type="button" id="epsAtualizar" title="Ler de novo do banco">↻</button>
        <button class="btn" type="button" id="epsImprimir">Imprimir saldo</button></span>
    </div>
    <div class="grade larga" style="margin-top:12px">
      <label class="campo">Estoque <select id="epsLocal">${D.locais.map(l => `<option value="${esc(l.id)}"${l.id === F.local ? ' selected' : ''}>${esc(l.nome)}</option>`).join('')}</select></label>
      <label class="campo">Buscar <input type="text" id="epsBusca" value="${esc(F.busca)}" placeholder="EPI ou CA"></label>
      <label class="es-check" style="align-self:end"><input type="checkbox" id="epsMin"${F.soMin ? ' checked' : ''}> só no mínimo ou abaixo (${abaixo})</label>
    </div>
    <div class="tc-rolo" id="epsTabela"><table class="dc-planilha"><thead><tr>
      <th>EPI</th><th>CA</th>${qc ? '' : '<th class="ce">Contagem</th>'}<th class="ce">+ Entradas</th><th class="ce">− Saídas</th><th class="ce">Saldo</th><th class="ce">Mínimo</th>
    </tr></thead><tbody>
    ${linhas.length ? linhas.map(({ i, s, min }) => {
      const baixo = min !== null && s.saldo <= min;
      const ops = opcoesCa(i, s), semCa = s.porCa ? (s.porCa.get('') || 0) : 0;
      const cas = ops.map(o => `CA ${esc(o.ca)}${ops.length > 1 ? `: <b>${esc(mostra(o.tem))}</b>` : ''}${o.est.rotulo && o.est.chave !== 'emdia' ? ' ' + chip(o.est.cor, o.est.rotulo) : ''}`).join('<br>')
        + (semCa && ops.length > 1 ? `<br><span class="dc-sem">sem separar o CA: ${esc(mostra(semCa))}</span>` : '');
      return `<tr${baixo ? ' class="epm-baixo"' : ''}><td>${esc(nomeSemCa(i.nome))} <small class="dc-sem">${esc(i.unidade || '')}</small></td>
        <td>${cas || '—'}</td>
        ${qc ? '' : `<td class="ce">${esc(mostra(s.base))}</td>`}<td class="ce">${s.entradas ? esc(mostra(s.entradas)) : '—'}</td>
        <td class="ce">${s.saidas ? esc(mostra(s.saidas)) : '—'}</td><td class="ce"><b${s.saldo < 0 ? ' class="es-num-falta"' : ''}>${esc(mostra(s.saldo))}</b></td>
        <td class="ce">${min === null ? '—' : esc(mostra(min))}${baixo ? ' ' + chip('alerta', 'repor') : ''}</td></tr>`;
    }).join('') : '<tr><td colspan="7" class="dc-sem">Nenhum EPI neste filtro.</td></tr>'}
    </tbody></table></div>

    <h3 style="margin:18px 0 6px">Histórico de entradas e saídas · ${esc(local.nome)}</h3>
    <div class="grade larga">
      <label class="campo">Mês <input type="month" id="epsMes" value="${esc(F.mes)}"></label>
      <label class="campo">Buscar <input type="text" id="epsHist" value="${esc(F.histBusca)}" placeholder="EPI, funcionário ou documento"></label>
    </div>
    <div class="tc-rolo"><table class="dc-planilha"><thead><tr><th>Data</th><th>Mov.</th><th>EPI</th><th class="ce">Qtd</th><th>Funcionário / origem</th><th>Documento</th><th>Lançado por</th></tr></thead><tbody>
    ${hist.length ? hist.map(m => `<tr><td>${br(m.data)}</td>
      <td>${m.sentido === 'entrada' ? chip('ativo', 'entrada') : chip('neutra', 'saída')}${m.tipo === 'ajuste' ? ' <small class="dc-sem">ajuste</small>' : ''}</td>
      <td>${esc(nomeSemCa(itemDe(m.item_id).nome))}</td><td class="ce">${esc(mostra(m.quantidade))}</td>
      <td>${esc(m.funcionario || m.fornecedor || m.outra_fazenda || m.plantio || '—')}</td><td>${esc(m.documento || '—')}</td>
      <td class="dc-sem">${esc(m.criado_por || m.operador || '—')}</td></tr>`).join('')
      : '<tr><td colspan="7" class="dc-sem">Nada lançado neste mês.</td></tr>'}
    </tbody></table></div>
  </div>`;
  $('epsAtualizar').onclick = async () => { await carregar(true); desenhar(); };
  $('epsLocal').addEventListener('change', ev => { F.local = ev.target.value; desenhar(); });
  $('epsMin').addEventListener('change', ev => { F.soMin = ev.target.checked; desenhar(); });
  $('epsBusca').addEventListener('input', ev => { F.busca = ev.target.value; const p = ev.target.selectionStart; desenhar(); const i = $('epsBusca'); i.focus(); i.setSelectionRange(p, p); });
  $('epsHist').addEventListener('input', ev => { F.histBusca = ev.target.value; const p = ev.target.selectionStart; desenhar(); const i = $('epsHist'); i.focus(); i.setSelectionRange(p, p); });
  $('epsMes').addEventListener('change', ev => { F.mes = ev.target.value; desenhar(); });
  $('epsImprimir').addEventListener('click', () => mostrar(docSaldo(local, linhas, baseData, qc), { barra: true }));
}

function docSaldo(local, linhas, baseData, qc) {
  return `<article class="rel">
    <header class="rel-cabecalho">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo"><h1>Saldo de EPI · ${esc(local.nome)}</h1>
        <p>${qc ? 'Entradas − saídas lançadas' : baseData ? `Contagem de ${br(baseData)} + entradas − saídas` : 'Sem contagem fechada: entradas − saídas'}</p></div>
      <div class="rel-comp"><span>emitido em</span><strong>${br(hoje())}</strong><span></span></div>
    </header>
    <table class="rel-tabela"><thead><tr><th>EPI</th><th>CA</th>${qc ? '' : '<th style="text-align:center">Contagem</th>'}<th style="text-align:center">Entradas</th>
      <th style="text-align:center">Saídas</th><th style="text-align:center">Saldo</th><th style="text-align:center">Mínimo</th></tr></thead><tbody>
    ${linhas.map(({ i, s, min }) => `<tr><td>${esc(nomeSemCa(i.nome))}</td><td>${esc(i.ca || '—')}</td>${qc ? '' : `<td style="text-align:center">${esc(mostra(s.base))}</td>`}
      <td style="text-align:center">${esc(mostra(s.entradas))}</td><td style="text-align:center">${esc(mostra(s.saidas))}</td>
      <td style="text-align:center"><b>${esc(mostra(s.saldo))}</b></td>
      <td style="text-align:center">${min === null ? '—' : (s.saldo <= min ? `<span class="rel-pend">${esc(mostra(min))}</span>` : esc(mostra(min)))}</td></tr>`).join('')}
    </tbody></table>
    <footer class="rel-rodape"><img src="img/lop-marca.png" alt="LOP"><span class="rel-lop">Inteligência para o agronegócio</span></footer>
  </article>`;
}

/* Para o painel de lavagem: entregas de vestimenta a um funcionário. */
export async function entregasDeEpi(forcar) { await carregar(forcar); return { D, itemDe, entregas: entregas() }; }
export function redesenharEpiMov() { if (TELAS_EPI_MOV.includes(telaAtual)) desenhar(); }
