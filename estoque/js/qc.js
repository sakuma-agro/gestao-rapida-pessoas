// qc.js — Estoque Faz. Quebra Cocão (15/10/2026).
//
// Pedido do Guilherme: um estoque com entradas e saídas, sem ligação com as
// contagens nem com o acerto. Saldo de cada item = entradas − saídas.
//   Entradas: compra ou transferência (e "saldo inicial", para a implantação).
//   Saídas: uso ou transferência — nº do documento, plantio, operador e, na
//   transferência, a fazenda de destino.
//   Estoque: a posição por categoria (grupo do item), com o extrato de cada um.
import {
  $, esc, pronto, todos, aviso, meuNome, locais, itensOrdenados, GRUPOS, UNIDADES,
  lerNumero, mostrarNumero, dataBR, hojeISO, temMinimo as temMinimoGeral, precisaRepor as precisaReporGeral, souAdmin, comMinimoDo, podeLocal, meusLocais, contaNoLocal,
  locaisDoUsuario,
} from './dados.js';
import { saldosEpi, casDe } from '../../js/epi-saldo.js';
import { caReprovado } from '../../js/ca.js';
import { lerPlanilhaQc, unidadeDe } from './qc-importar.js';
import { gravar as gravarDireto } from './dados.js';

let corrente = Promise.resolve();
const gravar = (t, r) => {
  const p = corrente.then(() => gravarDireto(t, r));
  corrente = p.catch(() => {});
  return p;
};

const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
const vazio = v => v === null || v === undefined || v === '';
const TIPOS_ENTRADA = { compra: 'Compra', devolucao: 'Devolução', transferencia: 'Transferência', ajuste: 'Ajuste (balanço)', saldo_inicial: 'Saldo inicial' };
const TIPOS_SAIDA = { uso: 'Uso', perda: 'Perda / descarte', transferencia: 'Transferência', ajuste: 'Ajuste (balanço)' };
/* Menu em telas separadas (13/11/2026, pedido dele: "Gestão de Estoque (Entrada
   - Saída - Transferências - Ajustes)"): cada tela mostra só os seus tipos. */
const MODOS = {
  entrada: { corpo: 'qcEntradaCorpo', titulo: 'Entrada', lista: 'Entradas', tipos: { compra: 'Compra', devolucao: 'Devolução', saldo_inicial: 'Saldo inicial' } },
  saida:   { corpo: 'qcSaidaCorpo', titulo: 'Saída', lista: 'Saídas', tipos: { uso: 'Uso', perda: 'Perda / descarte' } },
  transf:  { corpo: 'qcTransfCorpo', titulo: 'Transferência', lista: 'Transferências', tipos: { transferencia: 'Transferência' } },
  ajuste:  { corpo: 'qcAjusteCorpo', titulo: 'Ajuste de estoque', lista: 'Ajustes', tipos: { ajuste: 'Ajuste' } },
};
let modoAtual = 'entrada';
const sentidoDoModo = m => m === 'entrada' ? 'entrada' : 'saida';
const doModo = (m, modo) => modo === 'transf' ? m.tipo === 'transferencia' : modo === 'ajuste' ? m.tipo === 'ajuste'
  : m.sentido === sentidoDoModo(modo) && m.tipo !== 'transferencia' && m.tipo !== 'ajuste';
const rotuloTipo = m => m.tipo === 'ajuste' ? (m.sentido === 'entrada' ? 'Ajuste · sobra' : 'Ajuste · falta')
  : m.tipo === 'transferencia' ? (m.sentido === 'saida' ? 'Transferência enviada' : 'Transferência recebida')
  : ((m.sentido === 'entrada' ? TIPOS_ENTRADA : TIPOS_SAIDA)[m.tipo] || m.tipo);

let telaAberta = null;
let busca = '';
let grupoVisao = '';
let esconderZerados = true;
let mesLista = hojeISO().slice(0, 7);

/* GESTÃO DE ESTOQUE ÚNICA (13/11/2026, pedidos dele: "vamos juntar esse
   estoque? fazer somente uma gestão", "fertilizantes e defensivo, somente a
   quebra cocão vai usar aí, o restante todas as fazendas vão usar" e "sobre a
   contagem, quero ter um total de tudo depois"). Este módulo, que era só da
   Quebra Cocão, agora serve qualquer estoque escolhido no alto da tela:
     · Quebra Cocão: saldo = entradas − saídas (como sempre), todos os tipos;
     · outras fazendas: saldo = última contagem de cada tipo + entradas −
       saídas lançadas depois dela (../../js/epi-saldo.js), todos os tipos liberados;
     · "Todos os estoques" (só na tela Estoque): a soma de todos. */
const ehQcLocal = l => !!l && semAcento(l.nome).includes('QUEBRA COCAO');
/* 13/11/2026 (16h27), ele: "pode deixar liberado tudo para todas, só foi uma
   observação: somente Quebra Cocão irá usar por enquanto defensivo, fertilizante
   e sementes" — nenhum tipo fica preso à Quebra Cocão. */
const SO_QC = [];
const CHAVE_LOCAL_G = 'estoque.gestao.local';
let localSel = '';
try { localSel = localStorage.getItem(CHAVE_LOCAL_G) || ''; } catch { /* sem localStorage */ }
const TODOS = '*';
/** O estoque escolhido (padrão: Quebra Cocão, se a pessoa tiver; senão o primeiro dela). */
const localQc = () => { const ls = locaisDoUsuario();
  return ls.find(x => x.id === localSel) || ls.find(ehQcLocal) || ls[0] || null; };
const verTodos = () => localSel === TODOS && telaAberta === 'qcVisao' && locaisDoUsuario().length > 1;
/* Saída de EPI só pelo SST (13/11/2026, pedido dele: "quero que feche a saída de
   EPI no estoque, que seja somente pelo SST, deixe um botão lá para abrir a
   entrega do SST") — a entrega gera a ficha. Entrada, transferência e ajuste de
   EPI continuam aqui. */
const grupoPermitido = g => (ehQcLocal(localQc()) || !SO_QC.includes(g)) && !(modoAtual === 'saida' && g === 'EPIs');
function seletorLocal(comTodos) {
  const ls = locaisDoUsuario(), atual = comTodos && verTodos() ? TODOS : (localQc() || {}).id;
  if (ls.length < 2) return '';
  return `<label class="campo gs-local">Estoque <select id="gsLocal">${comTodos ? `<option value="${TODOS}"${atual === TODOS ? ' selected' : ''}>Todos os estoques (total)</option>` : ''}
    ${ls.map(l => `<option value="${esc(l.id)}"${l.id === atual ? ' selected' : ''}>${esc(l.nome)}</option>`).join('')}</select></label>`;
}
const nomeLocal = () => verTodos() ? 'Todos os estoques' : ((localQc() || {}).nome || '');
/** Produto novo criado aqui só aparece na contagem do estoque escolhido. */
const soQc = () => { const l = localQc(); return l ? [l.id] : null; };
const movimentosTodos = (lcId) => {
  const lc = lcId ? { id: lcId } : localQc();
  return lc ? [...new Map(todos('est_movimentos').filter(m => m.local_id === lc.id).map(m => [m.id, m])).values()]
    .filter(m => m.ativo !== false) : [];
};
/* Saída pendente (pedido dele, 23/10/2026): pediram 7 L e o estoque tem 4 —
   saem os 4 e os 3 ficam como pendência (pendente = true, mesmo lançamento,
   documento, plantio e operador). Pendência NÃO mexe no saldo nem no custo;
   vira saída de verdade no botão Efetivar da tela Pendências. */
const movimentos = () => movimentosTodos().filter(m => !m.pendente);
const pendencias = () => movimentosTodos().filter(m => m.pendente && m.sentido === 'saida');
const pendenteDe = () => { const p = new Map(); for (const m of pendencias()) p.set(m.item_id, (p.get(m.item_id) || 0) + (Number(m.quantidade) || 0)); return p; };
/* Mínimo da Quebra Cocão, quando ela tem o seu (22/10/2026). */
const precisaRepor = (item, qtd) => precisaReporGeral(comMinimoDo(item, (localQc() || {}).id), qtd);
const temMinimo = item => temMinimoGeral(comMinimoDo(item, (localQc() || {}).id));
const itemDe = id => todos('est_itens').find(i => i.id === id) || { nome: '(item apagado)', unidade: '', grupo: 'Outros' };

/** Saldo de cada item (Map item_id → número) no estoque escolhido (ou em todos). */
const dadosSaldo = () => ({ locais: todos('est_locais'), contagens: todos('est_contagens'), grupos: todos('est_contagem_grupos'),
  linhas: todos('est_contagem_itens'), lotes: todos('est_contagem_lotes'), movimentos: todos('est_movimentos'), itens: todos('est_itens') });
function saldosDoLocal(l) {
  if (!l) return new Map();
  if (ehQcLocal(l)) return saldosMov(l.id);
  const d = dadosSaldo(), m = new Map();
  for (const g of new Set(todos('est_itens').map(i => i.grupo).filter(Boolean)))
    for (const [k, v] of saldosEpi(d, l.id, { grupo: g })) if (v.saldo || v.base || v.entradas || v.saidas) m.set(k, v.saldo);
  return m;
}
function saldos() {
  if (!verTodos()) return saldosDoLocal(localQc());
  const m = new Map();
  for (const l of locaisDoUsuario()) for (const [k, v] of saldosDoLocal(l)) m.set(k, Math.round(((m.get(k) || 0) + v) * 1000) / 1000);
  return m;
}
function saldosMov(lcId) {
  const m = new Map();
  for (const mv of movimentosTodos(lcId).filter(x => !x.pendente)) {
    const q = Number(mv.quantidade) || 0;
    m.set(mv.item_id, (m.get(mv.item_id) || 0) + (mv.sentido === 'entrada' ? q : -q));
  }
  // conta de vírgula (0,1 + 0,2…) deixava "-0" e falso negativo: arredonda em milésimos
  for (const [k, v] of m) m.set(k, Math.round(v * 1000) / 1000 || 0);
  return m;
}
/* ---- valor (21/10/2026, pedido dele) ----
   Na entrada, cada produto leva o valor por unidade (R$/kg, R$/L, R$/un).
   Na saída o valor sai sozinho pelo CUSTO MÉDIO: o app percorre os lançamentos
   do item em ordem de data (entradas antes das saídas no mesmo dia); cada
   entrada com valor entra no custo médio, cada saída sai pelo custo médio do
   momento. Entrada sem valor (planilha antiga, ajuste) entra pelo custo médio
   que já existia. `ate` (AAAA-MM-DD) para o custo numa data. */
const brl = v => vazio(v) || !isFinite(v) ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlU = v => vazio(v) || !isFinite(v) ? '—' : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
function custos(ate) {
  const itens = new Map(), mov = new Map();
  if (verTodos()) return { itens, mov };
  const lista = movimentos().filter(m => !ate || String(m.data).slice(0, 10) <= ate).sort((a, b) =>
    String(a.data).localeCompare(String(b.data))
    || (a.sentido === b.sentido ? 0 : a.sentido === 'entrada' ? -1 : 1)
    || String(a.atualizado_em || '').localeCompare(String(b.atualizado_em || '')));
  for (const m of lista) {
    let st = itens.get(m.item_id);
    if (!st) itens.set(m.item_id, st = { qtd: 0, qv: 0, valor: 0, medio: null });
    const q = Number(m.quantidade) || 0;
    if (m.sentido === 'entrada') {
      const vu = !vazio(m.valor_unitario) ? Number(m.valor_unitario) : st.medio;
      if (vu !== null) { st.valor += q * vu; st.qv += q; }
      st.qtd += q;
      if (st.qv > 1e-9) st.medio = st.valor / st.qv;
      mov.set(m.id, { vu, total: vu === null ? null : q * vu, digitado: !vazio(m.valor_unitario) });
    } else {
      const vu = st.medio;
      if (vu !== null) { st.valor -= q * vu; st.qv -= q; }
      st.qtd -= q;
      if (st.qv <= 1e-9) { st.qv = 0; st.valor = 0; }
      mov.set(m.id, { vu, total: vu === null ? null : q * vu });
    }
  }
  for (const st of itens.values()) st.emEstoque = st.medio === null ? null : Math.max(0, st.qtd) * st.medio;
  return { itens, mov };
}
const unicos = campo => [...new Set(movimentos().map(m => m[campo]).filter(v => !vazio(v)))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'));

function semLocal(alvo) {
  alvo.innerHTML = `<div class="cartao"><h2>Gestão de estoque</h2>
    <div class="vazio">Você não tem nenhum estoque liberado (Usuários - Acessos).</div></div>`;
}

/* Linha do item, enxuta (18/11/2026, pedido dele: "quero que apareça CA, seja
   mais lean"): unidade · C.A · mínimo · custo médio. O "toque para ver o
   extrato" e o "sem valor", que se repetiam em toda linha, saíram — a dica de
   tocar ficou uma vez só, no alto da tela. */
const rotuloCa = i => { const c = casDe(i); return c.length ? 'C.A ' + c.join(', ') : ''; };
/* est_cas guarda a validade de cada CA; vencido ou irregular vira tag. */
const caVencido = i => casDe(i).some(ca => { const r = todos('est_cas').find(x => x.id === ca) || {};
  return caReprovado({ ca, ca_situacao: r.situacao, ca_validade: r.validade, ca_conferido_em: r.conferido_em }); });
const subItem = (i, cu) => [
  i.unidade || '',
  rotuloCa(i),
  temMinimo(i) ? 'mín. ' + mostrarNumero(comMinimoDo(i, (localQc() || {}).id).estoque_minimo) : '',
  (cu.itens.get(i.id) || {}).medio != null ? 'méd. ' + brl(cu.itens.get(i.id).medio) : '',
].filter(Boolean).map(esc).join(' · ');

/* ===================================================================
   Visão do estoque — por categoria
   =================================================================== */
function desenharVisao() {
  const alvo = $('qcVisaoCorpo');
  if (!pronto()) { alvo.innerHTML = '<div class="cartao"><div class="vazio">Abrindo…</div></div>'; return; }
  if (!localQc()) return semLocal(alvo);
  $('qcFolha').innerHTML = '';
  const sd = saldos();
  const cu = custos();
  const itens = itensOrdenados().filter(i => sd.has(i.id));
  const b = semAcento(busca);
  const grupos = [...new Set(itens.map(i => i.grupo || 'Outros'))];
  const vistos = itens.filter(i => (!grupoVisao || (i.grupo || 'Outros') === grupoVisao) && (!b || semAcento(i.nome).includes(b))
    && (!esconderZerados || Math.abs(sd.get(i.id)) > 0.0005));
  const zerados = itens.filter(i => Math.abs(sd.get(i.id)) <= 0.0005).length;
  const negativos = itens.filter(i => sd.get(i.id) < -0.0001).length;
  const repor = itens.filter(i => precisaRepor(i, sd.get(i.id))).length;
  const pend = pendenteDe();
  const nPend = pendencias().length;
  let grupo = null;
  alvo.innerHTML = `
  <div class="cartao">
    <div class="barra entre"><h2 style="margin:0">Estoque · ${esc(nomeLocal())}</h2>${seletorLocal(true)}</div>
    <p class="dica">${verTodos() ? 'Total de todos os estoques: soma do saldo de cada um.'
      : ehQcLocal(localQc()) ? 'Saldo de cada item = entradas − saídas lançadas aqui.'
      : 'Saldo = última contagem de cada tipo + entradas − saídas lançadas depois dela.'} Toque num item para ver o extrato.</p>
    <div class="es-cards">
      <div class="es-card es-ok"><span>Itens com movimento</span><strong>${itens.length}</strong><small>${grupos.length} categoria(s)</small></div>
      <div class="es-card es-transf"><span>Valor em estoque</span><strong class="qc-rs">${esc(brl(vistosValor(itens, cu)))}</strong><small>pelo custo médio${semValor(itens, cu, sd) ? ` · ${semValor(itens, cu, sd)} sem valor` : ''}</small></div>
      <div class="es-card es-falta"><span>Saldo negativo</span><strong>${negativos}</strong><small>saiu mais do que entrou</small></div>
      <div class="es-card es-sobra"><span>No estoque mínimo</span><strong>${repor}</strong><small>pelo cadastro do item</small></div>
      <div class="es-card es-falta qc-card-pend" role="button" tabindex="0" id="qcVerPend"><span>Saídas pendentes</span><strong>${nPend}</strong><small>${nPend ? 'esperando estoque · toque para ver' : 'nenhuma'}</small></div>
    </div>
    <div class="ct-chips" style="margin-top:12px">
      <button type="button" class="ct-chip" data-qc-g="" aria-pressed="${!grupoVisao}">Todas</button>
      ${grupos.map(g => `<button type="button" class="ct-chip" data-qc-g="${esc(g)}" aria-pressed="${grupoVisao === g}">${esc(g)}
        <small>${itens.filter(i => (i.grupo || 'Outros') === g).length}</small></button>`).join('')}
    </div>
    <div class="barra">
      <label class="campo" style="flex:1;min-width:200px">Procurar item
        <input type="text" id="qcBusca" placeholder="Digite parte do nome..." value="${esc(busca)}"></label>
      <label class="es-check"><input type="checkbox" id="qcZerados"${esconderZerados ? ' checked' : ''}> esconder os zerados (${zerados})</label>
      <button class="btn principal" type="button" id="qcRelatorio"${itens.length ? '' : ' disabled'}>Emitir relatório</button>
      <button class="btn" type="button" id="qcImprimir"${vistos.length ? '' : ' disabled'}>Imprimir posição</button>
      ${souAdmin() && ehQcLocal(localQc()) && !verTodos() ? `<label class="btn" for="qcImpArq">Importar planilhas antigas</label>
      <input type="file" id="qcImpArq" accept=".xlsx,.xlsm" multiple hidden>` : ''}
    </div>
    <div class="lista">${vistos.map(i => {
      const v = sd.get(i.id);
      const cab = (i.grupo || 'Outros') !== grupo ? `<h3 class="es-secao">${esc(grupo = i.grupo || 'Outros')}</h3>` : '';
      return cab + `<div class="item qc-item" data-extrato="${esc(i.id)}"><span></span>
        <div><div class="nome">${esc(i.nome)}${v < -0.0001 ? ' <span class="tag perigo">negativo</span>'
          : precisaRepor(i, v) ? ' <span class="tag alerta">no mínimo</span>' : ''}${pend.get(i.id) ? ` <span class="tag alerta">${esc(mostrarNumero(pend.get(i.id)))} pendente</span>` : ''}${caVencido(i) ? ' <span class="tag perigo">CA vencido</span>' : ''}</div>
          <div class="sub">${subItem(i, cu)}</div></div>
        <div class="acoes" style="text-align:right"><strong class="qc-saldo${v < -0.0001 ? ' neg' : ''}">${esc(mostrarNumero(Math.round(v * 1000) / 1000))}</strong>
          ${(cu.itens.get(i.id) || {}).emEstoque != null && v > 0.0005 ? `<div class="sub">${esc(brl(cu.itens.get(i.id).emEstoque))}</div>` : ''}</div>
      </div>`;
    }).join('') || `<div class="vazio">${movimentos().length ? 'Nada com esse filtro.' : 'Nenhuma entrada ainda. Comece por <strong>Entradas</strong> (use "Saldo inicial" para o que já está no estoque hoje).'}</div>`}</div>
  </div>`;
  alvo.querySelectorAll('[data-qc-g]').forEach(b => b.addEventListener('click', () => { grupoVisao = b.dataset.qcG; desenharVisao(); }));
  $('qcBusca').addEventListener('input', e => {
    busca = e.target.value; const pos = e.target.selectionStart;
    desenharVisao(); const el = $('qcBusca'); el.focus(); el.setSelectionRange(pos, pos);
  });
  alvo.querySelectorAll('[data-extrato]').forEach(el => el.addEventListener('click', () => extrato(el.dataset.extrato)));
  const irPend = () => window.abrirTelaEstoque && window.abrirTelaEstoque('qcPendencias');
  $('qcVerPend').addEventListener('click', irPend);
  $('qcVerPend').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); irPend(); } });
  $('qcImprimir')?.addEventListener('click', () => { montarPosicao(vistos, sd, cu); setTimeout(() => window.print(), 50); });
  $('qcRelatorio')?.addEventListener('click', abrirRelatorio);
  $('qcZerados').addEventListener('change', e => { esconderZerados = e.target.checked; desenharVisao(); });
  $('qcImpArq')?.addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) prepararImportacao(fs); });
}

const vistosValor = (itens, cu) => itens.reduce((t, i) => t + ((cu.itens.get(i.id) || {}).emEstoque || 0), 0);
const semValor = (itens, cu, sd) => itens.filter(i => sd.get(i.id) > 0.0005 && (cu.itens.get(i.id) || {}).medio == null).length;

/** Extrato do item: cada entrada e saída, com o saldo correndo. */
function extrato(itemId) {
  const i = itemDe(itemId);
  const mvs = movimentos().filter(m => m.item_id === itemId)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.atualizado_em).localeCompare(String(b.atualizado_em)));
  let saldo = 0;
  const cu = custos();
  const st = cu.itens.get(itemId);
  const linhas = mvs.map(m => {
    const q = Number(m.quantidade) || 0;
    saldo += m.sentido === 'entrada' ? q : -q;
    return { m, q, saldo };
  }).reverse();
  window.abrirModal(`Extrato · ${i.nome}`, `
    <p class="dica">Saldo atual: <strong>${esc(mostrarNumero(Math.round(saldo * 1000) / 1000))} ${esc(i.unidade || '')}</strong>${st && st.medio != null
      ? ` · custo médio <strong>${esc(brlU(st.medio))}</strong> · em estoque <strong>${esc(brl(st.emEstoque))}</strong>` : ' · sem valor lançado'}</p>
    <div class="lista">${linhas.map(({ m, q, saldo: s }) => `<div class="item"><span></span>
      <div><div class="nome">${dataBR(m.data)} · ${m.sentido === 'entrada' ? 'Entrada' : 'Saída'} — ${esc((m.sentido === 'entrada' ? TIPOS_ENTRADA : TIPOS_SAIDA)[m.tipo] || m.tipo)}</div>
        <div class="sub">${detalhe(m)}</div></div>
      <div class="acoes" style="text-align:right"><strong class="${m.sentido === 'entrada' ? 'qc-ent' : 'qc-sai'}">${m.sentido === 'entrada' ? '+' : '−'}${esc(mostrarNumero(q))}</strong>
        <div class="sub">saldo ${esc(mostrarNumero(Math.round(s * 1000) / 1000))}</div>
        ${(cu.mov.get(m.id) || {}).vu != null ? `<div class="sub">${esc(brlU(cu.mov.get(m.id).vu))}${m.sentido === 'saida' || !cu.mov.get(m.id).digitado ? ' (médio)' : ''} · ${esc(brl(cu.mov.get(m.id).total))}</div>` : ''}</div>
    </div>`).join('') || '<div class="vazio">Sem lançamentos.</div>'}</div>`);
}

const detalhe = m => [
  m.documento ? 'doc. ' + esc(m.documento) : '',
  m.plantio ? esc(m.plantio) : '',
  m.equipamento ? 'máquina ' + esc(m.equipamento) : '',
  m.funcionario ? 'para ' + esc(m.funcionario) : '',
  m.operador ? esc(m.operador) : '',
  m.outra_fazenda ? (m.sentido === 'entrada' ? 'de ' : 'para ') + esc(m.outra_fazenda) : '',
  m.fornecedor ? esc(m.fornecedor) : '',
  m.obs ? esc(m.obs) : '',
].filter(Boolean).join(' · ') || '—';

function montarPosicao(itens, sd, cu) {
  const grupos = [];
  for (const i of itens) {
    let g = grupos[grupos.length - 1];
    if (!g || g.nome !== (i.grupo || 'Outros')) grupos.push(g = { nome: i.grupo || 'Outros', linhas: [], valor: 0 });
    const st = cu.itens.get(i.id) || {};
    g.valor += st.emEstoque || 0;
    g.linhas.push([i.nome + (rotuloCa(i) ? ' (' + rotuloCa(i) + ')' : ''), i.unidade || '', mostrarNumero(Math.round(sd.get(i.id) * 1000) / 1000), brlU(st.medio), brl(st.emEstoque)]);
  }
  const total = grupos.reduce((t, g) => t + g.valor, 0);
  $('qcFolha').innerHTML = `<div class="folha rel">
    <div class="rel-topo"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-tit"><h1>Posição do Estoque — ${esc(nomeLocal())}</h1>
        <p>${itens.length} itens${grupoVisao ? ' · ' + esc(grupoVisao) : ''} · valor em estoque ${esc(brl(total))} · emitido em ${esc(new Date().toLocaleDateString('pt-BR'))}</p></div></div>
    ${grupos.map(g => `<h3 class="rel-secao">${esc(g.nome)}</h3>
      <table class="rel-tab"><thead><tr><th>Item</th><th class="ce">Unidade</th><th class="ce">Saldo</th><th class="ce">Custo médio</th><th class="ce">Valor</th></tr></thead>
      <tbody>${g.linhas.map(l => `<tr><td>${esc(l[0])}</td><td class="ce">${esc(l[1])}</td><td class="ce">${esc(l[2])}</td><td class="ce">${esc(l[3])}</td><td class="ce">${esc(l[4])}</td></tr>`).join('')}
      <tr class="rel-total"><td colspan="4">Total ${esc(g.nome)}</td><td class="ce">${esc(brl(g.valor))}</td></tr></tbody></table>`).join('')}
    <div class="rel-pe"><div class="rel-assina"><span></span><small>Responsável pelo estoque</small></div>
      <img class="rel-lop" src="img/lop-marca.png" alt="LOP"></div>
  </div>`;
}

/* ===================================================================
   Emitir relatório (21/10/2026, pedido dele) — três modelos, com período
   e categoria, para imprimir/PDF ou baixar em planilha (CSV):
     resumo   — por produto: estoque inicial, entradas, saídas e final no
                período (o mesmo desenho da aba ESTOQUE das planilhas antigas)
     consumo  — saídas de uso por direcionador (plantio/destino) e produto
     posicao  — saldo de cada produto numa data escolhida (18/11/2026, pedido
                dele: "quero ter um relatório aonde filtro as datas e vejo como
                estava o total da época filtrada") — padrão: hoje
   =================================================================== */
let relOpc = null;
const r3 = v => Math.round((Number(v) || 0) * 1000) / 1000;

function dadosRelatorio(o) {
  const mvs = movimentos();
  const doGrupo = i => !(o.grupos || []).length || o.grupos.includes(i.grupo || 'Outros');   // 09/12/2026: várias categorias juntas
  const cuTodos = custos();
  const valorDe = m => { const c = cuTodos.mov.get(m.id); return c && c.total !== null ? c.total : 0; };
  if (o.tipo === 'consumo') {
    const mapa = new Map();
    for (const m of mvs) {
      if (m.sentido !== 'saida' || m.tipo !== 'uso' || m.data < o.de || m.data > o.ate) continue;
      const i = itemDe(m.item_id); if (!doGrupo(i)) continue;
      const d = (m.plantio || '(sem direcionador)').trim();
      if (!mapa.has(d)) mapa.set(d, new Map());
      const g = mapa.get(d);
      const x = g.get(m.item_id) || { q: 0, v: 0 };
      x.q += Number(m.quantidade) || 0; x.v += valorDe(m);
      g.set(m.item_id, x);
    }
    return [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
      .map(([dir, its]) => {
        const linhas = [...its.entries()].map(([id, x]) => ({ i: itemDe(id), q: r3(x.q), v: x.v }))
          .sort((a, b) => a.i.nome.localeCompare(b.i.nome, 'pt-BR'));
        return { dir, linhas, v: linhas.reduce((t, l) => t + l.v, 0) };
      });
  }
  const cuFim = custos(o.ate);   // custo médio e valor como estavam na data escolhida
  const ids = new Set(mvs.map(m => m.item_id));
  const linhas = itensOrdenados().filter(i => ids.has(i.id) && doGrupo(i)).map(i => {
    let ini = 0, ent = 0, sai = 0, fim = 0, vEnt = 0, vSai = 0;
    for (const m of mvs) {
      if (m.item_id !== i.id) continue;
      const q = (Number(m.quantidade) || 0) * (m.sentido === 'entrada' ? 1 : -1);
      if (m.data <= o.ate) fim += q;   // posição: só o que já tinha acontecido até a data
      if (m.data < o.de) ini += q;
      else if (m.data <= o.ate) { if (q > 0) { ent += q; vEnt += valorDe(m); } else { sai -= q; vSai += valorDe(m); } }
    }
    const finalPer = ini + ent - sai;
    const st = cuFim.itens.get(i.id) || {};
    return { i, ini: r3(ini), ent: r3(ent), sai: r3(sai), fim: r3(o.tipo === 'posicao' ? fim : finalPer),
      vEnt, vSai, medio: st.medio ?? null, vFim: st.emEstoque ?? null };
  });
  return o.zerados ? linhas : linhas.filter(l => o.tipo === 'posicao' ? Math.abs(l.fim) > 0.0005
    : (Math.abs(l.ini) > 0.0005 || l.ent || l.sai || Math.abs(l.fim) > 0.0005));
}

function abrirRelatorio() {
  const hoje = hojeISO();
  if (!relOpc) relOpc = { tipo: 'resumo', de: hoje.slice(0, 8) + '01', ate: hoje, grupos: grupoVisao ? [grupoVisao] : [], zerados: false, semValor: false };
  const grupos = [...new Set(itensOrdenados().map(i => i.grupo || 'Outros'))];
  window.abrirModal('Emitir relatório do estoque', `
    <div class="qc-tipos">
      ${[['resumo', 'Entradas e saídas do período'], ['consumo', 'Consumo por direcionador'], ['posicao', 'Posição numa data (saldo e valor)']]
        .map(([v, t]) => `<label class="qc-tipo"><input type="radio" name="relTipo" value="${v}"${relOpc.tipo === v ? ' checked' : ''}><span>${t}</span></label>`).join('')}
    </div>
    <div class="grade">
      <label class="campo rel-per">De <input type="date" id="relDe" value="${esc(relOpc.de)}" max="${hoje}"></label>
      <label class="campo"><span id="relRotAte">Até</span> <input type="date" id="relAte" value="${esc(relOpc.ate)}" max="${hoje}"></label>
    </div>
    <div class="campo">Categorias <small>(marque uma ou mais; nenhuma = todas)</small>
      <div style="display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:4px">
        ${grupos.map(g => `<label class="es-check"><input type="checkbox" class="relGrp" value="${esc(g)}"${(relOpc.grupos || []).includes(g) ? ' checked' : ''}> ${esc(g)}</label>`).join('')}
      </div></div>
    <label class="es-check"><input type="checkbox" id="relZer"${relOpc.zerados ? ' checked' : ''}> incluir produtos sem movimento / zerados</label>
    <label class="es-check"><input type="checkbox" id="relSemV"${relOpc.semValor ? ' checked' : ''}> só quantidades (sem valores em R$)</label>
    <p class="dica" id="relDica"></p>
    <div class="barra fim">
      <button class="btn" type="button" id="relCsv">Baixar planilha</button>
      <button class="btn principal" type="button" id="relImp">Imprimir / PDF</button>
    </div>`, corpo => {
    const ler = () => {
      relOpc = { tipo: corpo.querySelector('[name=relTipo]:checked').value, de: $('relDe').value, ate: $('relAte').value,
        grupos: [...corpo.querySelectorAll('.relGrp:checked')].map(c => c.value), zerados: $('relZer').checked, semValor: $('relSemV').checked };
      corpo.querySelectorAll('.rel-per').forEach(el => { el.hidden = relOpc.tipo === 'posicao'; });
      $('relRotAte').textContent = relOpc.tipo === 'posicao' ? 'Posição em' : 'Até';
      $('relDica').textContent = relOpc.tipo === 'resumo' ? 'Por produto: estoque no início do período, entradas, saídas e estoque no fim — como a aba ESTOQUE das planilhas — com o valor das saídas e o valor no fim (custo médio).'
        : relOpc.tipo === 'consumo' ? 'Saídas do tipo Uso no período, somadas por direcionador (plantio/destino) e produto, com o valor pelo custo médio.'
        : 'Como o estoque estava na data escolhida: saldo de cada produto (entradas − saídas até ela), o custo médio daquele dia e o total em R$. Deixe a data de hoje para a posição atual.';
      return relOpc;
    };
    corpo.querySelectorAll('input,select').forEach(el => el.addEventListener('change', ler));
    ler();
    const valido = o => (o.tipo === 'posicao' ? !!o.ate : (o.de && o.ate && o.de <= o.ate)) || (aviso('Confira o período.', true), false);
    $('relImp').onclick = () => { const o = ler(); if (!valido(o)) return; window.fecharModal(); montarRelatorio(o); setTimeout(() => window.print(), 80); };
    $('relCsv').onclick = () => { const o = ler(); if (valido(o)) baixarRelatorio(o); };
  });
}

/* O C.A sai junto do nome do produto, sem coluna nova, para a folha não encher. */
const caTab = i => rotuloCa(i) ? ` <small>${esc(rotuloCa(i))}</small>` : '';
const tituloRel = o => o.tipo === 'resumo' ? 'Entradas e Saídas do Estoque' : o.tipo === 'consumo' ? 'Consumo por Direcionador' : 'Posição do Estoque';
const subRel = o => [o.tipo === 'posicao' ? 'posição em ' + dataBR(o.ate) : dataBR(o.de) + ' a ' + dataBR(o.ate), (o.grupos || []).length ? o.grupos.join(', ') : 'todas as categorias']
  .join(' · ') + ' · emitido em ' + new Date().toLocaleDateString('pt-BR');

function montarRelatorio(o) {
  const d = dadosRelatorio(o);
  const n = v => esc(mostrarNumero(v));
  const sv = !!o.semValor;   // 09/12/2026: pedido dele — relatório só com as quantidades
  let corpo = '';
  if (o.tipo === 'consumo' && sv) {
    corpo = d.length ? `<div class="rel-kpis" style="grid-template-columns:repeat(2,1fr)"><div><span>Direcionadores</span><b>${d.length}</b></div>
        <div><span>Produtos usados</span><b>${new Set(d.flatMap(g => g.linhas.map(l => l.i.id))).size}</b></div></div>` + d.map(g => `<h3 class="rel-secao">${esc(g.dir)}</h3>
      <table class="rel-tab"><thead><tr><th>Produto</th><th class="ce">Categoria</th><th class="ce">Quantidade</th><th class="ce">Unid.</th></tr></thead>
      <tbody>${g.linhas.map(l => `<tr><td>${esc(l.i.nome)}${caTab(l.i)}</td><td class="ce">${esc(l.i.grupo || '')}</td><td class="ce">${n(l.q)}</td><td class="ce">${esc(l.i.unidade || '')}</td></tr>`).join('')}</tbody></table>`).join('')
      : '<p>Nenhuma saída de uso no período.</p>';
  } else if (o.tipo === 'consumo') {
    const totalGeral = d.reduce((t, g) => t + g.v, 0);
    corpo = d.length ? `<div class="rel-kpis" style="grid-template-columns:repeat(2,1fr)"><div><span>Direcionadores</span><b>${d.length}</b></div>
        <div><span>Valor consumido</span><b>${esc(brl(totalGeral))}</b></div></div>` + d.map(g => `<h3 class="rel-secao">${esc(g.dir)}</h3>
      <table class="rel-tab"><thead><tr><th>Produto</th><th class="ce">Categoria</th><th class="ce">Quantidade</th><th class="ce">Unid.</th><th class="ce">Valor</th></tr></thead>
      <tbody>${g.linhas.map(l => `<tr><td>${esc(l.i.nome)}${caTab(l.i)}</td><td class="ce">${esc(l.i.grupo || '')}</td><td class="ce">${n(l.q)}</td><td class="ce">${esc(l.i.unidade || '')}</td><td class="ce">${esc(brl(l.v))}</td></tr>`).join('')}
      <tr class="rel-total"><td colspan="4">Total ${esc(g.dir)}</td><td class="ce">${esc(brl(g.v))}</td></tr></tbody></table>`).join('')
      : '<p>Nenhuma saída de uso no período.</p>';
  } else {
    const grupos = [];
    for (const l of d) { let g = grupos[grupos.length - 1]; if (!g || g.nome !== (l.i.grupo || 'Outros')) grupos.push(g = { nome: l.i.grupo || 'Outros', linhas: [] }); g.linhas.push(l); }
    const res = o.tipo === 'resumo';
    const soma = (ls, k) => ls.reduce((t, l) => t + (l[k] || 0), 0);
    if (sv) {
      const conta = f => d.filter(f).length;
      corpo = (res ? `<div class="rel-kpis" style="grid-template-columns:repeat(4,1fr)"><div><span>Produtos</span><b>${d.length}</b></div>
          <div><span>Com entrada</span><b>${conta(l => l.ent)}</b></div><div><span>Com saída</span><b>${conta(l => l.sai)}</b></div>
          <div><span>Com saldo no fim</span><b>${conta(l => l.fim > 0.0005)}</b></div></div>`
        : `<div class="rel-kpis" style="grid-template-columns:repeat(2,1fr)"><div><span>Produtos</span><b>${d.length}</b></div>
          <div><span>Com saldo em ${esc(dataBR(o.ate))}</span><b>${conta(l => l.fim > 0.0005)}</b></div></div>`)
        + (grupos.map(g => `<h3 class="rel-secao">${esc(g.nome)}</h3>
      <table class="rel-tab"><thead><tr><th>Produto</th><th class="ce">Unid.</th>${res ? '<th class="ce">Estoque inicial</th><th class="ce">Entradas</th><th class="ce">Saídas</th><th class="ce">Estoque final</th>' : '<th class="ce">Saldo</th>'}</tr></thead>
      <tbody>${g.linhas.map(l => `<tr><td>${esc(l.i.nome)}${caTab(l.i)}</td><td class="ce">${esc(l.i.unidade || '')}</td>${res
        ? `<td class="ce">${n(l.ini)}</td><td class="ce">${l.ent ? n(l.ent) : '—'}</td><td class="ce">${l.sai ? n(l.sai) : '—'}</td>` : ''}<td class="ce"><b${l.fim < 0 ? ' style="color:#B23B2E"' : ''}>${n(l.fim)}</b></td></tr>`).join('')}</tbody></table>`).join('') || '<p>Nada nesse filtro.</p>');
    } else
    corpo = (res ? `<div class="rel-kpis" style="grid-template-columns:repeat(4,1fr)"><div><span>Produtos</span><b>${d.length}</b></div>
        <div><span>Valor das entradas</span><b>${esc(brl(soma(d, 'vEnt')))}</b></div><div><span>Valor das saídas</span><b>${esc(brl(soma(d, 'vSai')))}</b></div>
        <div><span>Valor no fim do período</span><b>${esc(brl(soma(d, 'vFim')))}</b></div></div>`
      : `<div class="rel-kpis" style="grid-template-columns:repeat(2,1fr)"><div><span>Produtos</span><b>${d.length}</b></div>
        <div><span>Valor em ${esc(dataBR(o.ate))}</span><b>${esc(brl(soma(d, 'vFim')))}</b></div></div>`)
      + (grupos.map(g => `<h3 class="rel-secao">${esc(g.nome)}</h3>
      <table class="rel-tab"><thead><tr><th>Produto</th><th class="ce">Unid.</th>${res ? '<th class="ce">Estoque inicial</th><th class="ce">Entradas</th><th class="ce">Saídas</th><th class="ce">Estoque final</th><th class="ce">Valor saídas</th><th class="ce">Valor final</th>' : '<th class="ce">Saldo</th><th class="ce">Custo médio</th><th class="ce">Valor</th>'}</tr></thead>
      <tbody>${g.linhas.map(l => `<tr><td>${esc(l.i.nome)}${caTab(l.i)}</td><td class="ce">${esc(l.i.unidade || '')}</td>${res
        ? `<td class="ce">${n(l.ini)}</td><td class="ce">${l.ent ? n(l.ent) : '—'}</td><td class="ce">${l.sai ? n(l.sai) : '—'}</td><td class="ce"><b${l.fim < 0 ? ' style="color:#B23B2E"' : ''}>${n(l.fim)}</b></td><td class="ce">${l.sai && l.medio != null ? esc(brl(l.vSai)) : '—'}</td><td class="ce">${esc(brl(l.vFim))}</td>`
        : `<td class="ce"><b${l.fim < 0 ? ' style="color:#B23B2E"' : ''}>${n(l.fim)}</b></td><td class="ce">${esc(brlU(l.medio))}</td><td class="ce">${esc(brl(l.vFim))}</td>`}</tr>`).join('')}
      <tr class="rel-total"><td colspan="${res ? 6 : 4}">Total ${esc(g.nome)}</td>${res ? `<td class="ce">${esc(brl(soma(g.linhas, 'vSai')))}</td>` : ''}<td class="ce">${esc(brl(soma(g.linhas, 'vFim')))}</td></tr></tbody></table>`).join('') || '<p>Nada nesse filtro.</p>');
  }
  $('qcFolha').innerHTML = `<div class="folha rel">
    <div class="rel-topo"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-tit"><h1>${esc(tituloRel(o))} — ${esc(nomeLocal())}</h1><p>${esc(subRel(o))}</p></div></div>
    ${corpo}
    <div class="rel-pe"><div class="rel-assina"><span></span><small>Responsável pelo estoque</small></div>
      <img class="rel-lop" src="img/lop-marca.png" alt="LOP"></div>
  </div>`;
}

function baixarRelatorio(o) {
  const d = dadosRelatorio(o);
  const num = v => String(v).replace('.', ',');
  const rs = v => v == null || !isFinite(v) ? '' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  let linhas;
  if (o.semValor) {
    if (o.tipo === 'consumo') {
      linhas = [['Direcionador', 'Produto', 'C.A', 'Categoria', 'Quantidade', 'Unidade']];
      d.forEach(g => g.linhas.forEach(l => linhas.push([g.dir, l.i.nome, l.i.ca || '', l.i.grupo || '', num(l.q), l.i.unidade || ''])));
    } else if (o.tipo === 'resumo') {
      linhas = [['Categoria', 'Produto', 'C.A', 'Unidade', 'Estoque inicial', 'Entradas', 'Saídas', 'Estoque final']];
      d.forEach(l => linhas.push([l.i.grupo || '', l.i.nome, l.i.ca || '', l.i.unidade || '', num(l.ini), num(l.ent), num(l.sai), num(l.fim)]));
    } else {
      linhas = [['Categoria', 'Produto', 'C.A', 'Unidade', 'Saldo']];
      d.forEach(l => linhas.push([l.i.grupo || '', l.i.nome, l.i.ca || '', l.i.unidade || '', num(l.fim)]));
    }
  } else if (o.tipo === 'consumo') {
    linhas = [['Direcionador', 'Produto', 'C.A', 'Categoria', 'Quantidade', 'Unidade', 'Valor (R$)']];
    d.forEach(g => g.linhas.forEach(l => linhas.push([g.dir, l.i.nome, l.i.ca || '', l.i.grupo || '', num(l.q), l.i.unidade || '', rs(l.v)])));
  } else if (o.tipo === 'resumo') {
    linhas = [['Categoria', 'Produto', 'C.A', 'Unidade', 'Estoque inicial', 'Entradas', 'Saídas', 'Estoque final', 'Valor entradas (R$)', 'Valor saídas (R$)', 'Valor final (R$)']];
    d.forEach(l => linhas.push([l.i.grupo || '', l.i.nome, l.i.ca || '', l.i.unidade || '', num(l.ini), num(l.ent), num(l.sai), num(l.fim), rs(l.vEnt), rs(l.vSai), rs(l.vFim)]));
  } else {
    linhas = [['Categoria', 'Produto', 'C.A', 'Unidade', 'Saldo', 'Custo médio (R$)', 'Valor (R$)']];
    d.forEach(l => linhas.push([l.i.grupo || '', l.i.nome, l.i.ca || '', l.i.unidade || '', num(l.fim), rs(l.medio), rs(l.vFim)]));
  }
  const csv = '\ufeff' + [[tituloRel(o) + ' — ' + nomeLocal()], [subRel(o)], [], ...linhas].map(r => r.map(q).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `Estoque QC - ${tituloRel(o)}${o.semValor ? ' (quantidades)' : ''} - ${o.tipo === 'posicao' ? o.ate : o.de + ' a ' + o.ate}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ===================================================================
   Entradas e saídas — vários produtos num lançamento só (15/10/2026)
   Pedido dele: entradas e saídas com mais de 10 produtos. O cabeçalho (tipo,
   data, documento, plantio, operador, fazenda) é preenchido UMA vez e os
   produtos vão em linhas: produto + quantidade, Enter pula para a próxima,
   uma linha nova aparece sozinha. Dá também para colar a lista da NF.
   Cada linha vira um movimento; todos levam o mesmo lancamento_id.
   =================================================================== */
const outrasFazendas = () => locais().filter(l => l.id !== (localQc() || {}).id).map(l => l.nome);
const itemPorNome = nome => itensOrdenados().find(i => semAcento(i.nome) === semAcento(nome));
const LINHAS_INICIAIS = 6;
let abertos = new Set();     // lançamentos expandidos na lista do mês

/* Categoria do lançamento (pedido dele, 22/10/2026): escolhe "EPIs" e a lista
   de produtos mostra só os EPIs. Vazio = todas. Quem só vê alguns estoques vê
   só os produtos contados neles. */
const CHAVE_CAT = 'estoque.qc.categoria';
let catMov = '';
try { catMov = localStorage.getItem(CHAVE_CAT) || ''; } catch { /* sem localStorage */ }
function produtosDoForm() {
  const meus = meusLocais();
  return itensOrdenados().filter(i => (!catMov || (i.grupo || 'Outros') === catMov) && grupoPermitido(i.grupo)
    && (!meus.length || meus.some(l => contaNoLocal(i, l))));
}
const listaProdutos = () => produtosDoForm().map(i => `<option value="${esc(i.nome)}">${esc(i.unidade || '')} · ${esc(i.grupo || '')}</option>`).join('');

/* Destino por produto na saída de uso (pedido dele, 22/10/2026):
   lubrificante sai para uma MÁQUINA ou IMPLEMENTO (catálogo de Máquinas e
   Patrimônio, pela função est_destinos_equipamentos) e EPI sai para um
   FUNCIONÁRIO (cadastro de Pessoas, só os ativos). Gravado em
   est_movimentos.equipamento_id/equipamento e funcionario_id/funcionario.
   As listas ficam guardadas no aparelho para servir sem sinal. */
const DEST = { equip: null, func: null };
const CHAVE_DEST = 'estoque.qc.destinos';
try { Object.assign(DEST, JSON.parse(localStorage.getItem(CHAVE_DEST) || '{}')); } catch { /* sem cache */ }
const destinoDe = item => {
  const g = semAcento(item && item.grupo);
  if (g === 'LUBRIFICANTES') return 'equip';
  if (g === 'EPIS') return 'func';
  return null;
};
const rotuloEquip = e => [e.codigo, e.nome].filter(Boolean).join(' - ') + (e.tipo ? ` (${e.tipo}${e.local ? ' · ' + e.local : ''})` : '');
const rotuloFunc = f => f.nome + (f.cadastro ? ` (${f.cadastro})` : '') + (f.fazenda ? ` · ${f.fazenda}` : '');
function achaDestino(tipo, texto) {
  const t = semAcento(texto);
  if (!t) return null;
  if (tipo === 'equip') {
    const e = equipVisiveis().find(x => semAcento(rotuloEquip(x)) === t)
      || equipVisiveis().find(x => semAcento(x.codigo) === t) || null;
    return e ? { id: e.id, nome: [e.codigo, e.nome].filter(Boolean).join(' - ') } : null;
  }
  const f = funcVisiveis().find(x => semAcento(rotuloFunc(x)) === t) || funcVisiveis().find(x => semAcento(x.nome) === t) || null;
  return f ? { id: f.id, nome: f.nome } : null;
}
/* Quem só vê alguns estoques (ex.: Laís, só Quebra Cocão) vê só as máquinas e
   as pessoas daquelas fazendas (22/10/2026). Compara o nome da fazenda sem
   "Faz.", "Fazenda", "Reunidas" e acentos. */
const chaveFaz = t => semAcento(t).replace(/\b(FAZ|FAZENDA|FAZENDAS|REUNIDAS)\b\.?/g, ' ').replace(/[^A-Z0-9]+/g, ' ').trim();
function minhasFazendas() {
  const meus = meusLocais();
  if (!meus.length) return null;
  return todos('est_locais').filter(l => meus.includes(l.id)).map(l => chaveFaz(l.nome)).filter(Boolean);
}
const daFazenda = (texto, faz) => { const k = chaveFaz(texto); return !!k && faz.some(f => k.includes(f) || f.includes(k)); };
const equipVisiveis = () => { const faz = minhasFazendas(); return (DEST.equip || []).filter(e => !faz || daFazenda(e.local, faz)); };
const funcVisiveis = () => { const faz = minhasFazendas(); return (DEST.func || []).filter(f => !faz || daFazenda(f.fazenda, faz)); };

function opcoesDestino() {
  return `<datalist id="qcEquip">${equipVisiveis().map(e => `<option value="${esc(rotuloEquip(e))}">`).join('')}</datalist>
    <datalist id="qcFunc">${funcVisiveis().map(f => `<option value="${esc(rotuloFunc(f))}">`).join('')}</datalist>`;
}
async function carregarDestinos() {
  const sb = window.App && window.App.sb;
  if (!sb || !(window.App.online !== false)) return;
  try {
    const [e, f] = await Promise.all([
      sb.schema('public').rpc('est_destinos_equipamentos'),
      sb.schema('public').from('funcionarios').select('id,nome,cadastro,fazenda,situacao').order('nome'),
    ]);
    if (!e.error) DEST.equip = e.data || [];
    if (!f.error) DEST.func = (f.data || []).filter(x => semAcento(x.situacao || 'ATIVO') === 'ATIVO');
    try { localStorage.setItem(CHAVE_DEST, JSON.stringify(DEST)); } catch { /* cheio */ }
    const lugar = $('qcDestinos');
    if (lugar) lugar.innerHTML = opcoesDestino();
  } catch (err) { console.warn('não li máquinas/funcionários', err); }
}

/* ===================================================================
   EMBALAGENS (13/11/2026, pedido dele: Cadastros › Embalagens)
   Cada produto pode ter embalagens: Bag = 1000 kg, Galão = 20 L, Caixa = 12 un.
   Nas linhas de entrada/saída aparece "em bag (1000 kg)"; a quantidade e o
   R$ digitados por embalagem são convertidos para a unidade do produto.
   =================================================================== */
const embalagensDe = itemId => [...new Map(todos('est_embalagens').map(e => [e.id, e])).values()]
  .filter(e => e.item_id === itemId && e.ativo !== false).sort((a, b) => Number(a.fator) - Number(b.fator))
  .map(e => Object.assign({}, e, { fator: Number(e.fator) }));
function embalagemSel(lin) {
  const sel = lin.querySelector('.qc-emb');
  if (!sel || sel.hidden || !sel.value) return null;
  return [...new Map(todos('est_embalagens').map(e => [e.id, e])).values()].map(e => Object.assign({}, e, { fator: Number(e.fator) })).find(e => e.id === sel.value) || null;
}
let buscaEmb = '';
function desenharEmbalagens() {
  const alvo = $('qcEmbalagensCorpo');
  if (!alvo) return;
  if (!pronto()) { alvo.innerHTML = '<div class="cartao"><div class="vazio">Abrindo…</div></div>'; return; }
  const todas = [...new Map(todos('est_embalagens').map(e => [e.id, e])).values()].filter(e => e.ativo !== false);
  const b = semAcento(buscaEmb);
  const comEmb = itensOrdenados().filter(i => todas.some(e => e.item_id === i.id) && (!b || semAcento(i.nome).includes(b)));
  alvo.innerHTML = `
  <div class="cartao">
    <h2>Embalagens</h2>
    <p class="dica">Como o produto chega: <b>Bag</b> de 1.000 kg, <b>Galão</b> de 20 L, <b>Caixa</b> com 12 un. Na entrada e na saída dá para digitar
      "3 bags" e o estoque grava 3.000 kg (o valor digitado por embalagem também é convertido).</p>
    <form id="emForm" class="grade" autocomplete="off">
      <label class="campo plena">Produto <input type="text" name="prod" list="emProdutos" placeholder="digite o produto"></label>
      <label class="campo">Embalagem <input type="text" name="nome" list="emNomes" placeholder="Bag, Galão, Caixa, Saco…"></label>
      <label class="campo">Quanto tem em 1 embalagem <input type="text" name="fator" inputmode="decimal" placeholder="ex.: 1000"><small class="dc-sem" id="emUni"></small></label>
      <div class="barra fim plena"><button class="btn principal" type="submit">Adicionar embalagem</button></div>
      <datalist id="emProdutos">${itensOrdenados().map(i => `<option value="${esc(i.nome)}">${esc(i.unidade || '')} · ${esc(i.grupo || '')}</option>`).join('')}</datalist>
      <datalist id="emNomes">${[...new Set(['Bag', 'Saco', 'Galão', 'Balde', 'Bombona', 'Caixa', 'Fardo', 'Pacote', 'Tambor', ...todas.map(e => e.nome)])].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    </form>
  </div>
  <div class="cartao">
    <div class="barra entre"><h2 style="margin:0">Produtos com embalagem <small>${comEmb.length}</small></h2>
      <label class="campo" style="margin:0;min-width:220px"><input type="search" id="emBusca" value="${esc(buscaEmb)}" placeholder="Procurar produto"></label></div>
    <div class="lista">${comEmb.map(i => `<div class="item"><span></span><div><div class="nome">${esc(i.nome)}</div>
      <div class="sub">${todas.filter(e => e.item_id === i.id).sort((a, b) => Number(a.fator) - Number(b.fator)).map(e =>
        `${esc(e.nome)} = ${esc(mostrarNumero(e.fator))} ${esc(i.unidade || '')} <button type="button" class="btn mini" data-emtira="${esc(e.id)}" title="Tirar esta embalagem">×</button>`).join(' · ')}</div></div></div>`).join('')
      || '<div class="vazio">Nenhuma embalagem cadastrada ainda.</div>'}</div>
  </div>`;
  const f = $('emForm');
  const uni = () => { const it = itemPorNome(f.prod.value); $('emUni').textContent = it ? `em ${it.unidade || 'unidade'} do produto` : ''; };
  f.prod.addEventListener('input', uni);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const it = itemPorNome(f.prod.value), nome = f.nome.value.trim(), fator = lerNumero(f.fator.value);
    if (!it) { aviso('Escolha um produto do cadastro.', true); return; }
    if (!nome) { aviso('Escreva o nome da embalagem (ex.: Bag).', true); return; }
    if (!(fator > 0)) { aviso('Quanto tem em 1 embalagem: use um número maior que zero.', true); return; }
    if (embalagensDe(it.id).some(x => semAcento(x.nome) === semAcento(nome))) { aviso(`${it.nome} já tem a embalagem ${nome}.`, true); return; }
    await gravar('est_embalagens', { item_id: it.id, nome, fator, ativo: true });
    aviso(`${nome} de ${mostrarNumero(fator)} ${it.unidade || ''} em ${it.nome}.`);
    desenharEmbalagens();
  });
  alvo.querySelectorAll('[data-emtira]').forEach(bt => bt.onclick = async () => {
    const e = todas.find(x => x.id === bt.dataset.emtira);
    if (!e || !confirm(`Tirar a embalagem ${e.nome}?`)) return;
    await gravar('est_embalagens', Object.assign({}, e, { ativo: false }));
    desenharEmbalagens();
  });
  $('emBusca').addEventListener('input', ev => { buscaEmb = ev.target.value; const p = ev.target.selectionStart; desenharEmbalagens(); const el = $('emBusca'); el.focus(); el.setSelectionRange(p, p); });
}

/* Fornecedores cadastrados (Gestão de estoque › Fornecedores) + os já usados. */
const fornecedoresCad = () => [...new Map(todos('est_fornecedores').map(x => [x.id, x])).values()].filter(x => x.ativo !== false);
const listaFornec = () => [...new Set([...fornecedoresCad().map(f => f.nome), ...unicos('fornecedor')])]
  .sort((a, b) => a.localeCompare(b, 'pt-BR')).map(v => `<option value="${esc(v)}">`).join('');

/* "+ Novo cadastro" e "+ Novo" fornecedor dentro da entrada (13/11/2026, pedido
   dele: "ao lançar a entrada ter o botão novo cadastro que abre o painel de
   cadastro sem fechar a entrada"). Painel na própria tela; nada se perde. */
function ligarCadastrosNaEntrada(sentido) {
  const sub = $('qcSub');
  const fechar = () => { sub.hidden = true; sub.innerHTML = ''; };
  const abrir = (html, salvar) => {
    sub.innerHTML = html + `<p class="aviso erro" id="qsAviso" hidden></p>
      <div class="barra fim"><button class="btn" type="button" id="qsFechar">Fechar</button><button class="btn principal" type="button" id="qsOk">Salvar cadastro</button></div>`;
    sub.hidden = false;
    sub.querySelector('input')?.focus();
    sub.querySelector('#qsFechar').onclick = fechar;
    const ok = async () => { const err = await salvar(); if (err) { const a = sub.querySelector('#qsAviso'); a.textContent = err; a.hidden = false; } };
    sub.querySelector('#qsOk').onclick = ok;
    sub.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } }));
  };
  const v = id => (sub.querySelector('#' + id) || {}).value?.trim?.() || '';
  $('qcNovoItem').onclick = () => {
    const grupos = GRUPOS.filter(grupoPermitido);
    abrir(`<h3>Novo cadastro</h3><div class="grade">
      <label class="campo">Tipo <select id="qsGrupo">${grupos.map(g => `<option${g === catMov ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
      <label class="campo plena">Nome <input type="text" id="qsNome" placeholder="ex.: Luva Nitrílica - M ou Detergente 500 mL"></label>
      <label class="campo">Unidade <select id="qsUni">${UNIDADES.map(u => `<option${u === 'un' ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
      <label class="campo" id="qsCaCampo">CA <input type="text" id="qsCa" placeholder="nº do CA (mais de um: vírgula)"></label>
      <label class="campo">Estoque mínimo <input type="text" inputmode="decimal" id="qsMin" placeholder="opcional"></label></div>`, async () => {
      const nome = v('qsNome').replace(/\s+/g, ' '), grupo = v('qsGrupo');
      if (!nome) return 'Escreva o nome.';
      if (itemPorNome(nome)) return `"${nome}" já está cadastrado.`;
      const min = v('qsMin') ? lerNumero(v('qsMin')) : null;
      if (Number.isNaN(min)) return 'Estoque mínimo: use só números.';
      await gravar('est_itens', { nome, grupo, unidade: v('qsUni'), ativo: true, locais_contagem: null, estoque_minimo: min,
        ca: grupo === 'EPIs' ? v('qsCa').split(/[,/;\s]+/).filter(Boolean).join(', ') || null : null });
      $('qcProdutos').innerHTML = listaProdutos();
      let lin = [...document.querySelectorAll('#qcLins .qc-lin')].find(l => !l.querySelector('.qc-prod').value.trim());
      if (!lin) { $('qcLins').insertAdjacentHTML('beforeend', linhaProduto(sentido)); ligarLinhas(sentido); lin = $('qcLins').lastElementChild; }
      lin.querySelector('.qc-prod').value = nome;
      lin.querySelector('.qc-prod').dispatchEvent(new Event('change'));
      fechar();
      aviso(`${nome} cadastrado.`);
      lin.querySelector('.qc-qtd').focus();
      return '';
    });
    const g = sub.querySelector('#qsGrupo'), caC = sub.querySelector('#qsCaCampo');
    const ver = () => { caC.hidden = g.value !== 'EPIs'; };
    g.addEventListener('change', ver); ver();
  };
  $('qcNovoForn').onclick = () => {
    const atual = (document.querySelector('#qcForm [name=fornecedor]') || {}).value || '';
    abrir(`<h3>Novo fornecedor</h3><div class="grade">
      <label class="campo plena">Nome <input type="text" id="qsFNome" value="${esc(atual)}"></label>
      <label class="campo">CNPJ / CPF <input type="text" id="qsFCnpj"></label>
      <label class="campo">Telefone <input type="text" id="qsFTel"></label>
      <label class="campo">Cidade <input type="text" id="qsFCid"></label></div>`, async () => {
      const nome = v('qsFNome');
      if (!nome) return 'Escreva o nome do fornecedor.';
      if (fornecedoresCad().some(f => semAcento(f.nome) === semAcento(nome))) return `"${nome}" já está cadastrado.`;
      await gravar('est_fornecedores', { nome, cnpj: v('qsFCnpj') || null, telefone: v('qsFTel') || null, cidade: v('qsFCid') || null, ativo: true });
      $('qcFornec').innerHTML = listaFornec();
      document.querySelector('#qcForm [name=fornecedor]').value = nome;
      fechar();
      aviso(`Fornecedor ${nome} cadastrado.`);
      return '';
    });
  };
}

function linhaProduto(sentido) {
  const ent = sentido === 'entrada';
  return `<div class="qc-lin${ent ? ' com-valor' : ''}">
    <input type="text" class="qc-prod" list="qcProdutos" placeholder="produto" autocomplete="off" enterkeyhint="next">
    <input type="text" class="qc-qtd" inputmode="decimal" placeholder="qtd" autocomplete="off" enterkeyhint="next">
    ${ent ? '<input type="text" class="qc-vu" inputmode="decimal" placeholder="R$ por unid." autocomplete="off" enterkeyhint="next" aria-label="Valor por unidade">' : ''}
    <button type="button" class="cl-tirar qc-x" title="Tirar a linha" aria-label="Tirar a linha">×</button>
    <div class="qc-extra" hidden><select class="qc-emb" hidden aria-label="Embalagem"></select><select class="qc-ca" hidden aria-label="CA do EPI"></select></div>
    <small class="qc-info"></small>
    ${ent ? '' : `<label class="qc-dest" hidden><span class="qc-dest-rot"></span>
      <input type="text" class="qc-dest-inp" autocomplete="off" enterkeyhint="next"></label>`}
  </div>`;
}

function desenharMov(modo) {
  modoAtual = modo;
  const sentido = sentidoDoModo(modo);
  const M = MODOS[modo];
  const alvo = $(M.corpo);
  // um formulário só na página: o das outras telas sai (os ids se repetiriam)
  for (const k of Object.keys(MODOS)) if (k !== modo) { const el = $(MODOS[k].corpo); if (el) el.innerHTML = ''; }
  if (!pronto()) { alvo.innerHTML = '<div class="cartao"><div class="vazio">Abrindo…</div></div>'; return; }
  if (!localQc()) return semLocal(alvo);
  const ent = sentido === 'entrada';
  const tipos = M.tipos;
  const tr = modo === 'transf', aj = modo === 'ajuste';
  if (catMov && !grupoPermitido(catMov)) catMov = '';
  alvo.innerHTML = `
  <div class="cartao">
    <div class="barra entre"><h2 style="margin:0">${M.titulo} · ${esc(nomeLocal())}</h2>${seletorLocal(false)}</div>
    <form id="qcForm" autocomplete="off">
      <div class="qc-tipos"${tr || aj ? ' hidden' : ''}>${Object.entries(tipos).map(([k, v], n) => `<label class="qc-tipo">
        <input type="radio" name="tipo" value="${k}"${n === 0 ? ' checked' : ''}><span>${v}</span></label>`).join('')}</div>
      ${tr ? `<div class="qc-tipos">${[['envia', 'Enviar — sai deste estoque'], ['recebe', 'Receber — entra neste estoque']].map(([k, v], n) => `<label class="qc-tipo">
        <input type="radio" name="dir" value="${k}"${n === 0 ? ' checked' : ''}><span>${v}</span></label>`).join('')}</div>` : ''}
      ${aj ? `<div class="qc-tipos">${[['entrada', 'Sobra — entra no estoque'], ['saida', 'Falta — sai do estoque']].map(([k, v], n) => `<label class="qc-tipo">
        <input type="radio" name="lado" value="${k}"${n === 0 ? ' checked' : ''}><span>${v}</span></label>`).join('')}</div>` : ''}
      <div class="grade">
        <label class="campo">Data <input type="date" name="data" value="${hojeISO()}" max="${hojeISO()}" required></label>
        <label class="campo">Nº do documento${ent ? ' / NF' : aj ? '' : ' *'} <input type="text" name="documento"></label>
        ${aj ? '' : tr ? `
        <label class="campo qc-so" data-so="transferencia"><span id="qcOutraRot">Estoque de destino *</span>
          <select name="outra"><option value="">—</option>${outrasFazendas().map(n => `<option>${esc(n)}</option>`).join('')}</select></label>
        <label class="campo">Quem levou <input type="text" name="operador" list="qcOperadores"></label>` : ent ? `
        <label class="campo qc-so" data-so="compra">Fornecedor <span class="mv-com-botao"><input type="text" name="fornecedor" list="qcFornec">
          <button type="button" class="btn" id="qcNovoForn">+ Novo</button></span></label>
        <label class="campo qc-so" data-so="devolucao">Quem devolveu <input type="text" name="devolveu" placeholder="funcionário ou setor"></label>`
        : `
        <label class="campo qc-so" data-so="uso">Plantio / destino <small class="dc-sem">(lubrificante e EPI: destino na linha)</small> <input type="text" name="plantio" list="qcPlantios" placeholder="plantio, área, máquina ou local"></label>
        <label class="campo">Operador <span class="qc-op-obrig">*</span> <input type="text" name="operador" list="qcOperadores"></label>`}
        <label class="campo plena">${aj ? 'Motivo do ajuste *' : 'Observação'} <input type="text" name="obs"${aj ? ' placeholder="ex.: diferença na contagem de 13/11, embalagem rasgada…"' : ''}></label>
      </div>
      <div class="ct-chips qc-cats">${[['', 'Todas'], ...GRUPOS.filter(g => grupoPermitido(g) && itensOrdenados().some(i => i.grupo === g)).map(g => [g, g])]
        .map(([id, rot]) => `<button type="button" class="ct-chip" data-qccat="${esc(id)}" aria-pressed="${catMov === id}">${esc(rot)}</button>`).join('')}</div>
      <div class="barra entre qc-prod-cab">
        <h3 class="es-secao" style="margin:0">Produtos <small id="qcConta">0</small> <small id="qcTotal" class="qc-total"></small></h3>
        <span class="barra" style="margin:0">${ent ? '<button type="button" class="btn mini" id="qcNovoItem">+ Novo cadastro</button>' : ''}
          <button type="button" class="btn mini" id="qcColar">Colar lista</button></span>
      </div>
      ${modo === 'saida' ? `<div class="qc-epi-sst"><span>EPI sai pela <b>entrega do SST</b>, que gera a ficha do funcionário.</span>
        <button type="button" class="btn" id="qcIrSst">Entregar EPI (SST) →</button></div>` : ''}
      ${ent ? '<p class="dc-sem qc-vu-dica">Valor por unidade: R$ por kg, por litro ou por peça, como está na nota. Na compra é obrigatório.</p>' : '<p class="dc-sem qc-vu-dica">O valor da saída sai sozinho pelo custo médio das entradas.</p>'}
      <div id="qcSub" class="mv-sub" hidden></div>
      <div class="qc-lins" id="qcLins">${Array.from({ length: LINHAS_INICIAIS }, () => linhaProduto(sentido)).join('')}</div>
      <div class="barra entre">
        <button type="button" class="btn mini" id="qcMais">+ linha</button>
        <button class="btn principal" type="submit" id="qcEnviar">Lançar ${M.titulo.toLowerCase()}</button>
      </div>
      <datalist id="qcProdutos">${listaProdutos()}</datalist>
      <datalist id="qcFornec">${listaFornec()}</datalist>
      <datalist id="qcPlantios">${unicos('plantio').map(v => `<option value="${esc(v)}">`).join('')}</datalist>
      <datalist id="qcOperadores">${unicos('operador').map(v => `<option value="${esc(v)}">`).join('')}</datalist>
      <div id="qcDestinos">${ent ? '' : opcoesDestino()}</div>
    </form>
  </div>
  <div class="cartao" id="qcListaCartao"></div>`;

  const form = $('qcForm');
  const mostrarTipo = () => {
    const t = form.querySelector('[name=tipo]:checked').value;
    form.querySelectorAll('.qc-so').forEach(el => { el.hidden = el.dataset.so !== t; });
  };
  form.querySelectorAll('[name=tipo]').forEach(r => r.addEventListener('change', () => {
    mostrarTipo();
    document.querySelectorAll('#qcLins .qc-prod').forEach(i => i.dispatchEvent(new Event('input')));
  }));
  mostrarTipo();
  /* Transferência nos dois sentidos (17/11/2026, pedido dele: "preciso fazer
     transferencia de entrada e saida! exemplo transferir da morro branco para
     quebra cocao"): Receber escolhe o estoque de ORIGEM — a saída é lançada lá
     e a entrada aqui, sem precisar ter acesso ao outro estoque. */
  form.querySelectorAll('[name=dir]').forEach(r => r.addEventListener('change', () => {
    const rec = form.querySelector('[name=dir]:checked').value === 'recebe';
    $('qcOutraRot').textContent = rec ? 'Estoque de origem *' : 'Estoque de destino *';
    $('qcEnviar').textContent = rec ? 'Lançar transferência recebida' : 'Lançar transferência';
  }));
  ligarLinhas(sentido);
  if (!ent) carregarDestinos();
  $('qcMais').onclick = () => { $('qcLins').insertAdjacentHTML('beforeend', linhaProduto(sentido)); ligarLinhas(sentido); };
  $('qcColar').onclick = () => colarLista(sentido);
  $('qcIrSst')?.addEventListener('click', () => {
    try { if (window.parent && window.parent.irTelaSst) { window.parent.irTelaSst('epiSaida'); return; } } catch { /* fora do LOP */ }
    aviso('Abra SST › EPI\'s › Entregas no LOP.', true);
  });
  if (ent) ligarCadastrosNaEntrada(sentido);
  form.querySelectorAll('[data-qccat]').forEach(b => b.addEventListener('click', () => {
    catMov = b.dataset.qccat;
    try { localStorage.setItem(CHAVE_CAT, catMov); } catch { /* sem localStorage */ }
    form.querySelectorAll('[data-qccat]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('qcProdutos').innerHTML = listaProdutos();
    document.querySelectorAll('#qcLins .qc-prod').forEach(i => { if (i.value) i.dispatchEvent(new Event('input')); });
  }));
  form.addEventListener('submit', e => { e.preventDefault(); lancar(aj ? form.querySelector('[name=lado]:checked').value : sentido, form); });
  desenharListaMes();
}

/** Liga as linhas de produto (as novas também): Enter pula, saldo aparece, linha nova sozinha. */
function ligarLinhas(sentido) {
  const sd = saldos();
  const cu = custos();
  document.querySelectorAll('#qcLins .qc-lin:not([data-ok])').forEach(lin => {
    lin.dataset.ok = '1';
    const prod = lin.querySelector('.qc-prod'), qtd = lin.querySelector('.qc-qtd'), info = lin.querySelector('.qc-info');
    const vuInp = lin.querySelector('.qc-vu');
    const destEl = lin.querySelector('.qc-dest');
    const mostrarDestino = it => {
      if (!destEl) return;
      const uso = (document.querySelector('#qcForm [name=tipo]:checked') || {}).value === 'uso';
      const d = uso ? destinoDe(it) : null;
      destEl.hidden = !d;
      const inp = destEl.querySelector('.qc-dest-inp');
      if (!d) { inp.value = ''; return; }
      destEl.querySelector('.qc-dest-rot').textContent = d === 'equip' ? 'Máquina / implemento *' : 'Funcionário *';
      inp.setAttribute('list', d === 'equip' ? 'qcEquip' : 'qcFunc');
      inp.placeholder = d === 'equip' ? 'código ou nome da máquina/implemento' : 'nome do funcionário';
    };
    const caSel = lin.querySelector('.qc-ca'), embSel = lin.querySelector('.qc-emb'), extra = lin.querySelector('.qc-extra');
    const mostrarCa = it => {
      const epi = !!it && it.grupo === 'EPIs';
      const cas = epi ? casDe(it) : [];
      caSel.hidden = !epi;
      caSel.dataset.item = epi ? it.id : '';
      if (epi) {
        const atual = caSel.dataset.escolhido || caSel.value;
        /* CA novo (13/11/2026, pergunta dele: "se for EPI e tiver um CA novo, como faz?"):
           "+ CA novo…" pede o número e já acrescenta o CA no cadastro do produto. */
        caSel.innerHTML = (cas.length ? '' : '<option value="">sem CA no cadastro</option>')
          + cas.map(c => `<option value="${esc(c)}"${c === atual ? ' selected' : ''}>CA ${esc(c)}</option>`).join('')
          + '<option value="__novo">+ CA novo…</option>';
      } else caSel.innerHTML = '';
      // embalagens do produto (Cadastros › Embalagens): "3 bags" vira 3000 kg
      const embs = it ? embalagensDe(it.id) : [];
      embSel.hidden = !embs.length;
      if (embs.length) {
        const atual = embSel.value;
        embSel.innerHTML = `<option value="">em ${esc(it.unidade || 'unidade')}</option>` + embs.map(e =>
          `<option value="${esc(e.id)}"${e.id === atual ? ' selected' : ''}>em ${esc(e.nome)} (${esc(mostrarNumero(e.fator))} ${esc(it.unidade || '')})</option>`).join('');
      } else embSel.innerHTML = '';
      extra.hidden = caSel.hidden && embSel.hidden;
    };
    const escreverInfo = () => {
      const it = itemPorNome(prod.value);
      mostrarDestino(it);
      mostrarCa(it);
      lin.classList.toggle('desconhecido', !!prod.value.trim() && !it);
      if (!prod.value.trim()) { info.textContent = ''; return; }
      if (!it) { info.textContent = 'não está no cadastro'; return; }
      if (catMov && (it.grupo || 'Outros') !== catMov) { lin.classList.add('desconhecido'); info.textContent = `é de ${it.grupo || 'Outros'}, não de ${catMov}`; return; }
      const st = cu.itens.get(it.id);
      const medio = st && st.medio !== null ? st.medio : null;
      const emb = embalagemSel(lin);
      const q0 = lerNumero(qtd.value), vu0 = vuInp ? lerNumero(vuInp.value) : null;
      const q = emb && q0 > 0 ? q0 * emb.fator : q0, vu = emb && vu0 > 0 ? vu0 / emb.fator : vu0;
      const partes = [`${it.unidade || ''} · saldo ${mostrarNumero(Math.round((sd.get(it.id) || 0) * 1000) / 1000)}`];
      if (emb && q0 > 0) partes.push(`${mostrarNumero(q0)} ${emb.nome} = ${mostrarNumero(q)} ${it.unidade || ''}`);
      if (sentido === 'entrada') {
        if (medio !== null) partes.push('custo médio ' + brlU(medio));
        if (q > 0 && vu > 0) partes.push('total ' + brl(q * vu));
      } else if (medio !== null) {
        partes.push('custo médio ' + brlU(medio) + (q > 0 ? ' · ' + brl(q * medio) : ''));
      } else partes.push('sem custo médio ainda');
      info.textContent = partes.join(' · ');
    };
    const atualizar = () => {
      escreverInfo();
      contar();
      // a última linha preenchida abre uma nova
      const todas = [...document.querySelectorAll('#qcLins .qc-lin')];
      if (todas[todas.length - 1] === lin && prod.value.trim()) {
        $('qcLins').insertAdjacentHTML('beforeend', linhaProduto(sentido)); ligarLinhas(sentido);
      }
    };
    prod.addEventListener('input', atualizar);
    prod.addEventListener('change', atualizar);
    qtd.addEventListener('input', () => { escreverInfo(); contar(); });
    if (vuInp) vuInp.addEventListener('input', () => { escreverInfo(); contar(); });
    embSel.addEventListener('change', () => { escreverInfo(); contar(); });
    caSel.addEventListener('change', async () => {
      if (caSel.value !== '__novo') { caSel.dataset.escolhido = caSel.value; return; }
      const it = todos('est_itens').filter(i => i.id === caSel.dataset.item).pop();
      const n = it ? String(prompt(`Número do CA novo de ${it.nome}:`) || '').replace(/\D/g, '') : '';
      if (!it || !n) { caSel.dataset.escolhido = ''; mostrarCa(it); return; }
      const cas = casDe(it);
      if (!cas.includes(n)) {
        await gravar('est_itens', Object.assign({}, it, { ca: [...cas, n].join(', ') }));
        aviso(`CA ${n} acrescentado em ${it.nome}. Confira a validade em Cadastros › Produtos (Conferir no ConsultaCA).`);
      }
      caSel.dataset.escolhido = n;
      mostrarCa(Object.assign({}, it, { ca: [...new Set([...cas, n])].join(', ') }));
    });
    if (vuInp) vuInp.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const prox = lin.nextElementSibling;
      if (prox) prox.querySelector('.qc-prod').focus();
    });
    prod.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); qtd.focus(); } });
    qtd.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (vuInp) { vuInp.focus(); return; }
      if (destEl && !destEl.hidden) { destEl.querySelector('.qc-dest-inp').focus(); return; }
      const prox = lin.nextElementSibling;
      if (prox) prox.querySelector('.qc-prod').focus();
    });
    if (destEl) destEl.querySelector('.qc-dest-inp').addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const prox = lin.nextElementSibling;
      if (prox) prox.querySelector('.qc-prod').focus();
    });
    lin.querySelector('.qc-x').onclick = () => {
      if (document.querySelectorAll('#qcLins .qc-lin').length > 1) lin.remove();
      else { prod.value = ''; qtd.value = ''; if (vuInp) vuInp.value = ''; info.textContent = ''; }
      contar();
    };
  });
  contar();
}

function linhasPreenchidas() {
  return [...document.querySelectorAll('#qcLins .qc-lin')]
    .map(lin => ({ lin, nome: lin.querySelector('.qc-prod').value.trim(), txt: lin.querySelector('.qc-qtd').value.trim(),
      vuTxt: lin.querySelector('.qc-vu') ? lin.querySelector('.qc-vu').value.trim() : '',
      destTxt: lin.querySelector('.qc-dest-inp') ? lin.querySelector('.qc-dest-inp').value.trim() : '',
      ca: lin.querySelector('.qc-ca') && !lin.querySelector('.qc-ca').hidden && lin.querySelector('.qc-ca').value !== '__novo' ? lin.querySelector('.qc-ca').value : '',
      emb: embalagemSel(lin) }))
    .filter(x => x.nome || x.txt);
}
function contar() {
  const n = linhasPreenchidas().filter(x => x.nome).length;
  const el = $('qcConta');
  if (el) el.textContent = n;
  const b = $('qcEnviar');
  if (b) b.textContent = b.textContent.replace(/ \(\d+\)$/, '') + (n ? ` (${n})` : '');
  const tot = $('qcTotal');
  if (tot) {
    let soma = 0, algum = false;
    for (const x of linhasPreenchidas()) {
      const q = lerNumero(x.txt), v = lerNumero(x.vuTxt);
      if (q > 0 && v > 0) { soma += q * v; algum = true; }
    }
    tot.textContent = algum ? '· total ' + brl(soma) : '';
  }
}

/** Cola a lista (da NF, de uma planilha): "produto ; quantidade" ou produto[tab]quantidade, uma por linha. */
function colarLista(sentido) {
  window.abrirModal('Colar lista de produtos', `
    <p class="dica">Uma linha por produto: o nome e a quantidade${sentido === 'entrada' ? ' (e, se quiser, o valor por unidade)' : ''},
      separados por ponto e vírgula ou colados das colunas da planilha.</p>
    <pre class="cad-exemplo">Afalon ; 20
Atrazina ; 15,5
Luva nitrílica ; 30</pre>
    <label class="campo plena">Lista <textarea id="clTexto" rows="10" placeholder="Cole aqui..."></textarea></label>
    <div class="barra fim"><button class="btn principal" type="button" id="clOk">Pôr na lista</button></div>`, corpo => {
    corpo.querySelector('#clOk').onclick = () => {
      const linhas = corpo.querySelector('#clTexto').value.split(/\r?\n/)
        .map(l => l.split(/\s*[;\t]\s*/)).filter(p => (p[0] || '').trim());
      // tira as linhas vazias do formulário e põe as coladas
      document.querySelectorAll('#qcLins .qc-lin').forEach(lin => {
        if (!lin.querySelector('.qc-prod').value.trim() && !lin.querySelector('.qc-qtd').value.trim()) lin.remove();
      });
      for (const p of linhas) {
        $('qcLins').insertAdjacentHTML('beforeend', linhaProduto(sentido));
        const lin = $('qcLins').lastElementChild;
        lin.querySelector('.qc-prod').value = p[0].trim().replace(/\s+/g, ' ');
        lin.querySelector('.qc-qtd').value = (p[1] || '').trim();
        if (lin.querySelector('.qc-vu')) lin.querySelector('.qc-vu').value = (p[2] || '').replace(/R\$\s*/i, '').trim();
      }
      $('qcLins').insertAdjacentHTML('beforeend', linhaProduto(sentido));
      window.fecharModal();
      ligarLinhas(sentido);
      document.querySelectorAll('#qcLins .qc-prod').forEach(i => i.dispatchEvent(new Event('change')));
      aviso(`${linhas.length} produto(s) na lista. Confira e lance.`);
    };
  });
}

async function lancar(sentido, form) {
  const f = new FormData(form);
  const tipo = f.get('tipo');
  const txt = k => String(f.get(k) || '').trim() || null;
  const preenchidas = linhasPreenchidas();
  if (!preenchidas.length) { aviso('Ponha pelo menos um produto.', true); return; }

  // confere as linhas: produto cadastrado e quantidade válida
  const erros = [];
  const desconhecidos = new Map();
  const linhas = [];
  for (const x of preenchidas) {
    x.lin.classList.remove('erro');
    const item = itemPorNome(x.nome);
    const fator = x.emb ? x.emb.fator : 1;   // embalagem: 3 bags × 1000 = 3000 kg; R$ por bag ÷ 1000
    const qtd = lerNumero(x.txt) * fator;
    const v0 = sentido === 'entrada' ? lerNumero(x.vuTxt) : null;
    const vu = v0 !== null && !Number.isNaN(v0) ? v0 / fator : v0;
    if (!x.nome) { x.lin.classList.add('erro'); erros.push('linha sem produto'); continue; }
    if (!item) { desconhecidos.set(semAcento(x.nome), x.nome); continue; }
    if (catMov && (item.grupo || 'Outros') !== catMov) { x.lin.classList.add('erro'); erros.push(`${item.nome}: não é ${catMov}`); continue; }
    if (!grupoPermitido(item.grupo)) { x.lin.classList.add('erro'); erros.push(`${item.nome}: EPI sai pela entrega do SST`); continue; }
    if (Number.isNaN(qtd) || !qtd || qtd <= 0) { x.lin.classList.add('erro'); erros.push(`${item.nome}: quantidade`); continue; }
    if (Number.isNaN(vu) || (sentido === 'entrada' && tipo === 'compra' && !(vu > 0))) { x.lin.classList.add('erro'); erros.push(`${item.nome}: valor`); continue; }
    let dest = null;
    const dt = sentido === 'saida' && tipo === 'uso' ? destinoDe(item) : null;
    if (dt) {
      const lista = dt === 'equip' ? DEST.equip : DEST.func;
      dest = achaDestino(dt, x.destTxt);
      // sem a lista (aparelho nunca abriu com sinal) vale o texto digitado
      if (!dest && x.destTxt && !(lista && lista.length)) dest = { id: null, nome: x.destTxt };
      if (!dest) { x.lin.classList.add('erro'); erros.push(`${item.nome}: ${dt === 'equip' ? 'máquina/implemento' : 'funcionário'}`); continue; }
    }
    linhas.push({ item, qtd, vu: vu > 0 ? vu : null, dt, dest, ca: x.ca || (item.grupo === 'EPIs' ? casDe(item)[0] || null : null) });
  }
  if (desconhecidos.size) return cadastrarNaHora([...desconhecidos.values()], sentido, form);
  if (erros.length) {
    aviso(`Confira as linhas em vermelho (${erros.length}: ${erros.slice(0, 3).join('; ')}${erros.length > 3 ? '…' : ''}). Precisa de quantidade maior que zero${sentido === 'entrada' && tipo === 'compra' ? ' e valor por unidade (obrigatório na compra)' : ''}${sentido === 'saida' && tipo === 'uso' ? '; lubrificante pede a máquina/implemento e EPI pede o funcionário, escolhidos da lista' : ''}.`, true);
    return;
  }
  if (tipo === 'ajuste' && !txt('obs')) { aviso('Escreva o motivo do ajuste.', true); return; }
  if (sentido === 'saida' && tipo !== 'ajuste') {
    if (!txt('documento')) { aviso('Informe o nº do documento.', true); return; }
    // saída só de EPI (cada um com o funcionário) não pede operador (22/10/2026)
    const soEpi = tipo === 'uso' && linhas.length && linhas.every(l => l.dt === 'func' && l.dest);
    if (!txt('operador') && !soEpi && tipo !== 'transferencia') { aviso('Informe o operador.', true); return; }
    if (tipo === 'uso' && !txt('plantio') && linhas.some(l => !l.dest)) { aviso('Informe o plantio ou destino.', true); return; }
  }
  const recebe = tipo === 'transferencia' && f.get('dir') === 'recebe';
  if (tipo === 'transferencia' && !txt('outra')) { aviso(`Escolha o estoque de ${recebe ? 'origem' : 'destino'}.`, true); return; }
  const outraL = tipo === 'transferencia' ? locais().find(l => semAcento(l.nome) === semAcento(txt('outra') || '')) : null;
  if (recebe && !outraL) { aviso('Escolha o estoque de origem da lista.', true); return; }
  if (recebe) {
    const sd = saldosDoLocal(outraL), soma = new Map();
    for (const l of linhas) soma.set(l.item.id, (soma.get(l.item.id) || 0) + l.qtd);
    const falta = [...soma.entries()].filter(([id, q]) => q > (sd.get(id) || 0) + 0.0001)
      .map(([id, q]) => `${itemDe(id).nome}: vem ${mostrarNumero(q)}, saldo lá ${mostrarNumero(sd.get(id) || 0)}`);
    if (falta.length && !confirm(`No estoque ${outraL.nome} estes itens ficam negativos:\n\n${falta.join('\n')}\n\nLançar mesmo assim?`)) return;
  }

  if (sentido === 'saida' && tipo === 'ajuste') {
    const sd = saldos();
    const soma = new Map();
    for (const l of linhas) soma.set(l.item.id, (soma.get(l.item.id) || 0) + l.qtd);
    const falta = [...soma.entries()].filter(([id, q]) => q > (sd.get(id) || 0) + 0.0001)
      .map(([id, q]) => `${itemDe(id).nome}: sai ${mostrarNumero(q)}, saldo ${mostrarNumero(sd.get(id) || 0)}`);
    if (falta.length && !confirm(`Estes itens ficam com saldo negativo:\n\n${falta.join('\n')}\n\nLançar mesmo assim?`)) return;
  }
  // uso e transferência: sai o que tem, o resto fica pendente (23/10/2026)
  if (sentido === 'saida' && tipo !== 'ajuste' && !recebe) {
    const disp = new Map(saldos());
    const avisos = [];
    for (const l of linhas) {
      const tem = Math.max(0, disp.get(l.item.id) || 0);
      const sai = Math.min(l.qtd, tem);
      l.pend = Math.round((l.qtd - sai) * 1000) / 1000;
      l.qtd = Math.round(sai * 1000) / 1000;
      disp.set(l.item.id, tem - sai);
      if (l.pend > 0) avisos.push(`${l.item.nome}: sai ${mostrarNumero(l.qtd)}, fica pendente ${mostrarNumero(l.pend)} ${l.item.unidade || ''}`);
    }
    if (avisos.length && !confirm(`Falta estoque para estes itens:\n\n${avisos.join('\n')}\n\nSai o que tem e o resto fica em Pendências, para efetivar quando o produto entrar. Lançar assim?`)) {
      for (const l of linhas) { l.qtd += l.pend || 0; l.pend = 0; }
      return;
    }
  }

  $('qcEnviar').disabled = true;
  const lancamento = crypto.randomUUID();
  const base = {
    local_id: recebe ? outraL.id : localQc().id, data: f.get('data') || hojeISO(), sentido, tipo,
    documento: txt('documento'), plantio: sentido === 'saida' && tipo === 'uso' ? txt('plantio') : null,
    operador: sentido === 'saida' ? txt('operador') : null,
    outra_fazenda: tipo === 'transferencia' ? (recebe ? (localQc() || {}).nome : outraL ? outraL.nome : txt('outra')) : tipo === 'devolucao' ? txt('devolveu') : null,
    fornecedor: sentido === 'entrada' && tipo === 'compra' ? txt('fornecedor') : null,
    fornecedor_id: sentido === 'entrada' && tipo === 'compra' ? ((fornecedoresCad().find(x => semAcento(x.nome) === semAcento(txt('fornecedor') || '')) || {}).id || null) : null,
    obs: txt('obs'), criado_por: meuNome(), ativo: true, lancamento_id: lancamento,
  };
  const pendAntes = sentido === 'entrada' ? pendenteDe() : null;
  for (const l of linhas) {
    const linha = { item_id: l.item.id, ca: l.ca || null,
      valor_unitario: sentido === 'entrada' ? l.vu : null,
      equipamento_id: l.dt === 'equip' ? l.dest.id : null, equipamento: l.dt === 'equip' ? l.dest.nome : null,
      funcionario_id: l.dt === 'func' ? l.dest.id : null, funcionario: l.dt === 'func' ? l.dest.nome : null };
    if (l.qtd > 0) await gravar('est_movimentos', Object.assign({ id: crypto.randomUUID() }, base, linha, { quantidade: l.qtd }));
    if (l.pend > 0) await gravar('est_movimentos', Object.assign({ id: crypto.randomUUID() }, base, linha, { quantidade: l.pend, pendente: true, pendente_desde: base.data }));
  }
  /* Transferência para outro estoque cadastrado (13/11/2026): a entrada no
     destino é lançada junto, com o mesmo lançamento. */
  if (sentido === 'saida' && tipo === 'transferencia') {
    const orig = recebe ? outraL : localQc();
    const dest = recebe ? localQc() : outraL;
    if (dest && orig && dest.id !== orig.id) for (const l of linhas) if (l.qtd > 0)
      await gravar('est_movimentos', Object.assign({ id: crypto.randomUUID() }, base, { local_id: dest.id, sentido: 'entrada', tipo: 'transferencia',
        outra_fazenda: orig.nome || null, item_id: l.item.id, ca: l.ca || null, quantidade: l.qtd, operador: null, plantio: null,
        obs: 'Transferência entre estoques' + (base.obs ? ' · ' + base.obs : '') }));
  }
  const nPend = linhas.filter(l => l.pend > 0).length;
  if (recebe) aviso(`Transferência recebida de ${outraL.nome}: ${linhas.length} produto(s) — saída lançada lá e entrada aqui.`);
  else aviso(`${MODOS[modoAtual].titulo} lançad${modoAtual === 'ajuste' ? 'o' : 'a'}: ${linhas.filter(l => l.qtd > 0).length} produto(s)${nPend ? ` · ${nPend} ficaram em Pendências` : ''}.`);
  if (pendAntes) {
    const comPend = [...new Set(linhas.filter(l => pendAntes.get(l.item.id)).map(l => l.item.nome))];
    if (comPend.length) setTimeout(() => aviso(`Tem saída pendente esperando: ${comPend.slice(0, 3).join(', ')}${comPend.length > 3 ? '…' : ''}. Efetive em Pendências.`), 2500);
  }
  mesLista = String(base.data).slice(0, 7);
  abertos.add(lancamento);
  desenharMov(modoAtual);
}

/** Produtos que não estão no cadastro: cadastra todos de uma vez e segue. */
function cadastrarNaHora(nomes, sentido, form) {
  window.abrirModal('Produtos novos', `
    <p>${nomes.length === 1 ? 'Este produto ainda não está' : `Estes ${nomes.length} produtos ainda não estão`} no cadastro de itens:</p>
    <ul class="ct-branco">${nomes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="grade">
      <label class="campo">Unidade <select id="qnUni">${UNIDADES.map(u => `<option>${u}</option>`).join('')}</select></label>
      <label class="campo">Categoria <select id="qnGrupo">${GRUPOS.map(g => `<option${g === catMov ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
    </div>
    <p class="dc-sem">Se for erro de digitação, volte e corrija o nome na linha.</p>
    <div class="barra fim"><button class="btn" type="button" id="qnNao">Corrigir os nomes</button>
      <button class="btn principal" type="button" id="qnSim">Cadastrar e lançar</button></div>`, corpo => {
    corpo.querySelector('#qnNao').onclick = window.fecharModal;
    corpo.querySelector('#qnSim').onclick = async () => {
      for (const nome of nomes) await gravar('est_itens', { nome: nome.replace(/\s+/g, ' '), unidade: corpo.querySelector('#qnUni').value,
        grupo: corpo.querySelector('#qnGrupo').value, ativo: true, locais_contagem: soQc() });
      window.fecharModal();
      lancar(sentido, form);
    };
  });
}

/** Lançamentos do mês, agrupados: um cartão por lançamento (NF/requisição), com os itens dentro. */
function desenharListaMes() {
  const alvo = $('qcListaCartao');
  if (!alvo) return;
  const modo = modoAtual;
  const doMes = movimentosTodos().filter(m => doModo(m, modo) && String(m.data).slice(0, 7) === mesLista);
  const grupos = new Map();
  for (const m of doMes) {
    const k = m.lancamento_id || m.id;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(m);
  }
  const lista = [...grupos.entries()].sort((a, b) => String(b[1][0].data).localeCompare(String(a[1][0].data))
    || String(b[1][0].atualizado_em).localeCompare(String(a[1][0].atualizado_em)));
  const cu = custos();
  const totalDe = ms => { let t = 0, ok = false; for (const x of ms) { const c = cu.mov.get(x.id); if (c && c.total !== null) { t += c.total; ok = true; } } return ok ? t : null; };
  alvo.innerHTML = `
    <div class="barra entre">
      <h2 style="margin:0">${MODOS[modo].lista} do mês</h2>
      <label class="campo" style="margin:0"><input type="month" id="qcMes" value="${esc(mesLista)}" max="${hojeISO().slice(0, 7)}"></label>
    </div>
    <div class="lista">${lista.map(([k, ms]) => {
      const m = ms[0];
      const aberto = abertos.has(k);
      return `<div class="qc-lanc">
        <button type="button" class="qc-lanc-cab" data-abre="${esc(k)}" aria-expanded="${aberto}">
          <span><b>${dataBR(m.data)} · ${esc(rotuloTipo(m))}</b> · ${ms.length} produto(s)${totalDe(ms) !== null ? ' · <b>' + esc(brl(totalDe(ms))) + '</b>' : ''}
            <small>${detalhe(m)}${m.criado_por ? ' · lançado por ' + esc(m.criado_por) : ''}</small></span>
          <span class="qc-seta">${aberto ? '▾' : '▸'}</span>
        </button>
        <div class="qc-lanc-itens"${aberto ? '' : ' hidden'}>${ms.map(x => { const i = itemDe(x.item_id); const c = cu.mov.get(x.id) || {}; const ent = x.sentido === 'entrada'; return `<div class="qc-lanc-item${ent ? ' com-valor' : ''}">
          <span>${esc(i.nome)}${x.equipamento || x.funcionario ? `<small class="qc-dest-txt">→ ${esc(x.equipamento || x.funcionario)}</small>` : ''}</span><strong class="${ent ? 'qc-ent' : 'qc-sai'}">${x.pendente ? '<span class="tag alerta">pendente</span> ' : ''}${ent ? '+' : '−'}${esc(mostrarNumero(x.quantidade))} ${esc(i.unidade || '')}</strong>
          ${ent ? `<label class="qc-vu-ed" title="Valor por unidade (R$)">R$/${esc(i.unidade || 'un')} <input type="text" inputmode="decimal" data-vu="${esc(x.id)}"
            value="${vazio(x.valor_unitario) ? '' : esc(Number(x.valor_unitario).toLocaleString('pt-BR', { maximumFractionDigits: 4 }))}"
            placeholder="${c.vu !== null && c.vu !== undefined ? esc(Number(c.vu).toLocaleString('pt-BR', { maximumFractionDigits: 2 })) + ' (médio)' : '—'}"></label>
            <small class="qc-vu-tot">${c.total !== null && c.total !== undefined ? esc(brl(c.total)) : ''}</small>`
          : x.pendente ? '<small class="qc-vu-tot">esperando estoque</small>' : `<small class="qc-vu-tot" title="Custo médio na data">${c.vu !== null && c.vu !== undefined ? esc(brlU(c.vu)) + ' · ' + esc(brl(c.total)) : 'sem custo médio'}</small>`}
          <button class="btn mini" type="button" data-tirar="${esc(x.id)}">Tirar</button></div>`; }).join('')}
          ${ms.length > 1 ? `<div class="barra fim"><button class="btn mini" type="button" data-tirar-tudo="${esc(k)}">Tirar o lançamento inteiro</button></div>` : ''}
        </div>
      </div>`;
    }).join('') || '<div class="vazio">Nada lançado neste mês.</div>'}</div>`;
  $('qcMes').addEventListener('change', e => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { mesLista = e.target.value; desenharListaMes(); } });
  alvo.querySelectorAll('[data-abre]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.abre;
    if (abertos.has(k)) abertos.delete(k); else abertos.add(k);
    desenharListaMes();
  }));
  alvo.querySelectorAll('[data-vu]').forEach(inp => inp.addEventListener('change', async () => {
    const m = movimentos().find(x => x.id === inp.dataset.vu);
    const v = lerNumero(inp.value);
    if (!m || Number.isNaN(v)) { aviso('Esse valor não deu para entender. Ex.: 3,85', true); return; }
    await gravar('est_movimentos', Object.assign({}, m, { valor_unitario: v > 0 ? v : null }));
    aviso('Valor guardado.');
    desenharListaMes();
  }));
  alvo.querySelectorAll('[data-tirar]').forEach(b => b.addEventListener('click', async () => {
    const m = movimentosTodos().find(x => x.id === b.dataset.tirar);
    if (!m || !confirm(`Tirar ${itemDe(m.item_id).nome} deste lançamento? O saldo volta como estava.`)) return;
    // transferência: tira também o par no outro estoque (saída lá / entrada aqui)
    for (const x of [m, ...parDaTransf([m])]) await gravar('est_movimentos', Object.assign({}, x, { ativo: false }));
    desenharListaMes();
  }));
  alvo.querySelectorAll('[data-tirar-tudo]').forEach(b => b.addEventListener('click', async () => {
    const ms = movimentosTodos().filter(x => (x.lancamento_id || x.id) === b.dataset.tirarTudo);
    if (!confirm(`Tirar o lançamento inteiro (${ms.length} produtos)? Os saldos voltam como estavam.`)) return;
    for (const m of [...ms, ...parDaTransf(ms)]) await gravar('est_movimentos', Object.assign({}, m, { ativo: false }));
    desenharListaMes();
  }));
}
/** Movimentos do outro lado de uma transferência (mesmo lançamento e item, outro estoque). */
function parDaTransf(ms) {
  const t = ms.filter(m => m.tipo === 'transferencia' && m.lancamento_id);
  if (!t.length) return [];
  return [...new Map(todos('est_movimentos').map(x => [x.id, x])).values()].filter(x => x.ativo !== false && x.tipo === 'transferencia'
    && t.some(m => x.lancamento_id === m.lancamento_id && x.item_id === m.item_id && x.local_id !== m.local_id && x.sentido !== m.sentido));
}

/* ===================================================================
   Movimentações — painel consolidado (pedido dele, 15/10/2026): todas as
   entradas e saídas em ordem de data, com filtros, totais e impressão.
   =================================================================== */
const pf = { de: hojeISO().slice(0, 8) + '01', ate: hojeISO(), sentido: '', tipo: '', grupo: '', texto: '' };

function filtrados() {
  const t = semAcento(pf.texto);
  return movimentos().filter(m => {
    const d = String(m.data).slice(0, 10);
    if (pf.de && d < pf.de) return false;
    if (pf.ate && d > pf.ate) return false;
    if (pf.sentido && m.sentido !== pf.sentido) return false;
    if (pf.tipo && m.tipo !== pf.tipo) return false;
    const i = itemDe(m.item_id);
    if (pf.grupo && (i.grupo || 'Outros') !== pf.grupo) return false;
    if (t && ![i.nome, m.documento, m.plantio, m.equipamento, m.funcionario, m.operador, m.outra_fazenda, m.fornecedor, m.obs]
      .some(v => semAcento(v).includes(t))) return false;
    return true;
  }).sort((a, b) => String(b.data).localeCompare(String(a.data))
    || String(b.atualizado_em || '').localeCompare(String(a.atualizado_em || '')));
}

const nomeTipo = m => rotuloTipo(m);

/* Movimentações separadas por data e, dentro do dia, por nº do documento
   (pedido dele, 16/11/2026). Sem documento: agrupa pelo lançamento. */
function blocosMov(lista) {
  const blocos = [], mapa = new Map();
  for (const m of lista) {
    const data = String(m.data).slice(0, 10), doc = String(m.documento || '').trim();
    const chave = data + '|' + (doc ? 'd:' + semAcento(doc) : 'l:' + (m.lancamento_id || m.id));
    let b = mapa.get(chave);
    if (!b) { b = { chave, data, doc, quem: m.fornecedor || m.outra_fazenda || m.plantio || '', itens: [] }; mapa.set(chave, b); blocos.push(b); }
    b.itens.push(m);
  }
  return blocos;
}

/* A moldura (filtros, períodos e botões) e o resultado (os quatro números e a
   lista) são desenhados em separado. Antes a tela inteira era remontada a cada
   filtro, e o campo de data era destruído debaixo do dedo: ao digitar o ano, a
   data já ficava inteira no primeiro dígito (01/10/0002), o `change` disparava,
   o painel se refazia e o foco ia embora — ficava impossível digitar o ano
   (anomalia do Lincoln, 23/11/2026). Mexendo só no resultado, os campos ficam
   de pé e a digitação segue até o fim. */
function desenharPainel() {
  const alvo = $('qcPainelCorpo');
  if (!pronto()) { alvo.innerHTML = '<div class="cartao"><div class="vazio">Abrindo…</div></div>'; return; }
  if (!localQc()) return semLocal(alvo);
  $('qcPainelFolha').innerHTML = '';
  const grupos = [...new Set(itensOrdenados().map(i => i.grupo || 'Outros'))];
  const tipos = pf.sentido === 'entrada' ? TIPOS_ENTRADA : pf.sentido === 'saida' ? TIPOS_SAIDA
    : { ...TIPOS_ENTRADA, uso: 'Uso' };
  alvo.innerHTML = `
  <div class="cartao">
    <div class="barra entre"><h2 style="margin:0">Movimentações · ${esc(nomeLocal())}</h2>${seletorLocal(false)}</div>
    <p class="dica">Todas as entradas e saídas, da mais nova para a mais antiga.</p>
    <div class="grade">
      <label class="campo">De <input type="date" id="pfDe" value="${esc(pf.de)}"></label>
      <label class="campo">Até <input type="date" id="pfAte" value="${esc(pf.ate)}"></label>
      <label class="campo">Entradas e saídas <select id="pfSentido">
        <option value="">Todas</option><option value="entrada"${pf.sentido === 'entrada' ? ' selected' : ''}>Só entradas</option>
        <option value="saida"${pf.sentido === 'saida' ? ' selected' : ''}>Só saídas</option></select></label>
      <label class="campo">Tipo <select id="pfTipo"><option value="">Todos</option>${Object.entries(tipos).map(([k, v]) =>
        `<option value="${k}"${pf.tipo === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="campo">Categoria <select id="pfGrupo"><option value="">Todas</option>${grupos.map(g =>
        `<option${pf.grupo === g ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
      <label class="campo">Procurar <input type="text" id="pfTexto" value="${esc(pf.texto)}" placeholder="produto, documento, plantio, operador…"></label>
    </div>
    <div class="ct-chips">
      ${[['mes', 'Este mês'], ['30', 'Últimos 30 dias'], ['ano', 'Este ano'], ['tudo', 'Tudo']].map(([k, v]) =>
        `<button type="button" class="ct-chip" data-periodo="${k}">${v}</button>`).join('')}
    </div>
    <div class="es-cards" id="pfResumo"></div>
    <div class="barra fim" style="margin-top:10px">
      <button class="btn" type="button" id="pfCsv">Baixar planilha</button>
      <button class="btn" type="button" id="pfImprimir">Imprimir</button>
    </div>
  </div>
  <div class="cartao" id="pfLista"></div>`;

  /* Datas, tipo, categoria e procura só mudam o resultado — a moldura fica de
     pé. "Entradas e saídas" troca a lista de tipos, então essa refaz a moldura. */
  $('pfDe').onchange = e => { pf.de = e.target.value; desenharMovResultado(); };
  $('pfAte').onchange = e => { pf.ate = e.target.value; desenharMovResultado(); };
  $('pfSentido').onchange = e => { pf.sentido = e.target.value; pf.tipo = ''; desenharPainel(); };
  $('pfTipo').onchange = e => { pf.tipo = e.target.value; desenharMovResultado(); };
  $('pfGrupo').onchange = e => { pf.grupo = e.target.value; desenharMovResultado(); };
  $('pfTexto').oninput = e => { pf.texto = e.target.value; desenharMovResultado(); };
  alvo.querySelectorAll('[data-periodo]').forEach(b => b.onclick = () => {
    const hoje = hojeISO();
    if (b.dataset.periodo === 'mes') { pf.de = hoje.slice(0, 8) + '01'; pf.ate = hoje; }
    if (b.dataset.periodo === '30') { const d = new Date(); d.setDate(d.getDate() - 30); pf.de = d.toISOString().slice(0, 10); pf.ate = hoje; }
    if (b.dataset.periodo === 'ano') { pf.de = hoje.slice(0, 4) + '-01-01'; pf.ate = hoje; }
    if (b.dataset.periodo === 'tudo') { pf.de = ''; pf.ate = ''; }
    $('pfDe').value = pf.de; $('pfAte').value = pf.ate;
    desenharMovResultado();
  });
  $('pfCsv').addEventListener('click', () => baixarCsv(filtrados(), custos()));
  $('pfImprimir').addEventListener('click', () => { montarFolhaMov(filtrados(), custos()); setTimeout(() => window.print(), 50); });
  desenharMovResultado();
}

/** Os quatro números e a lista — tudo o que depende dos filtros. */
function desenharMovResultado() {
  const resumo = $('pfResumo'), corpo = $('pfLista');
  if (!resumo || !corpo) return;
  const lista = filtrados();
  const ent = lista.filter(m => m.sentido === 'entrada'), sai = lista.filter(m => m.sentido === 'saida');
  const cu = custos();
  const vt = l => l.reduce((t, m) => t + ((cu.mov.get(m.id) || {}).total || 0), 0);
  const lancs = l => new Set(l.map(m => m.lancamento_id || m.id)).size;
  const agro = ehQcLocal(localQc());
  let dia = null;
  resumo.innerHTML = `
    <div class="es-card es-ok"><span>Entradas</span><strong>${ent.length}</strong><small>itens em ${lancs(ent)} lançamento(s) · ${esc(brl(vt(ent)))}</small></div>
    <div class="es-card es-sobra"><span>Saídas</span><strong>${sai.length}</strong><small>itens em ${lancs(sai)} lançamento(s) · ${esc(brl(vt(sai)))}</small></div>
    <div class="es-card es-transf"><span>Transferências</span><strong>${lista.filter(m => m.tipo === 'transferencia').length}</strong><small>entrando e saindo</small></div>
    <div class="es-card"><span>Produtos diferentes</span><strong>${new Set(lista.map(m => m.item_id)).size}</strong><small>no período</small></div>`;
  corpo.innerHTML = `
    <div class="qc-mov${agro ? ' com-agro' : ''}">${agro && lista.length ? `<div class="qc-agro-cab"><span>${lista.filter(m => m.agro_ok).length} de ${lista.length} lançados no Agro</span><b>Agro</b></div>` : ''}${blocosMov(lista).map(b => {
      const cab = b.data !== dia ? `<h3 class="es-secao">${esc(dataBR(dia = b.data))} <small>${esc(new Date(b.data + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long' }))}</small></h3>` : '';
      const tudo = b.itens.every(m => m.agro_ok);
      const doc = `<div class="qc-doc"><span>${b.doc ? 'Doc. <b>' + esc(b.doc) + '</b>' : '<b>Sem documento</b>'}${b.quem ? ' · ' + esc(b.quem) : ''}
          <small>${b.itens.length} ${b.itens.length === 1 ? 'item' : 'itens'}</small></span>
        ${agro ? `<label class="qc-agro" title="Marcar todo o documento como lançado no Agro"><input type="checkbox" data-agro-doc="${esc(b.chave)}"${tudo ? ' checked' : ''}></label>` : ''}</div>`;
      return cab + doc + b.itens.map(m => {
      const i = itemDe(m.item_id);
      const e = m.sentido === 'entrada';
      return `<div class="qc-mov-lin ${e ? 'ent' : 'sai'}${m.agro_ok ? ' agro-ok' : ''}">
        <span class="qc-mov-sinal">${e ? 'E' : 'S'}</span>
        <div class="qc-mov-txt"><b>${esc(i.nome)}</b> <span class="tag ${e ? 'ativo' : 'alerta'}">${esc(nomeTipo(m))}</span>
          <small>${detalhe(m)}</small></div>
        <strong class="${e ? 'qc-ent' : 'qc-sai'}">${e ? '+' : '−'}${esc(mostrarNumero(m.quantidade))} ${esc(i.unidade || '')}
          ${(cu.mov.get(m.id) || {}).total != null ? `<small class="qc-mov-rs">${esc(brl(cu.mov.get(m.id).total))}</small>` : ''}</strong>
        ${agro ? `<label class="qc-agro" title="${m.agro_ok ? esc('Lançado no Agro' + (m.agro_por ? ' por ' + m.agro_por : '') + (m.agro_em ? ' em ' + new Date(m.agro_em).toLocaleString('pt-BR') : '')) : 'Marcar como verificado e lançado no Agro'}"><input type="checkbox" data-agro="${esc(m.id)}"${m.agro_ok ? ' checked' : ''}></label>` : ''}
      </div>`; }).join('');
    }).join('') || '<div class="vazio">Nenhuma movimentação com esses filtros.</div>'}</div>`;

  const csv = $('pfCsv'), imp = $('pfImprimir');
  if (csv) csv.disabled = !lista.length;
  if (imp) imp.disabled = !lista.length;

  if (agro) {
    const marcar = async (ms, ok) => {
      const agora = new Date().toISOString(), quem = meuNome();
      try {
        for (const m of ms) if (!!m.agro_ok !== ok)
          await gravar('est_movimentos', Object.assign({}, m, ok ? { agro_ok: true, agro_em: agora, agro_por: quem } : { agro_ok: false, agro_em: null, agro_por: null }));
      } catch (e) { aviso('Não consegui marcar o Agro: ' + (e.message || e), true); }
      desenharMovResultado();
    };
    const porId = new Map(lista.map(m => [m.id, m]));
    corpo.querySelectorAll('[data-agro]').forEach(c => c.onchange = () => marcar([porId.get(c.dataset.agro)].filter(Boolean), c.checked));
    const blocos = new Map(blocosMov(lista).map(b => [b.chave, b.itens]));
    corpo.querySelectorAll('[data-agro-doc]').forEach(c => c.onchange = () => marcar(blocos.get(c.dataset.agroDoc) || [], c.checked));
  }
}

const periodoTxt = () => pf.de || pf.ate ? `${pf.de ? dataBR(pf.de) : 'início'} a ${pf.ate ? dataBR(pf.ate) : 'hoje'}` : 'todo o período';

function baixarCsv(lista, cu) {
  const c = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rs = (v, casas = 2) => v == null || !isFinite(v) ? '' : Number(v).toFixed(casas).replace('.', ',');
  const linhas = [['Data', 'Entrada/Saída', 'Tipo', 'Produto', 'Categoria', 'Quantidade', 'Unidade', 'Valor unitário (R$)', 'Valor total (R$)', 'Documento',
    'Plantio', 'Máquina / implemento', 'Funcionário', 'Operador', 'Fazenda (origem/destino)', 'Fornecedor', 'Observação', 'Lançado por'].concat(ehQcLocal(localQc()) ? ['Agro'] : [])]
    .concat(lista.map(m => { const i = itemDe(m.item_id); const k = cu.mov.get(m.id) || {}; return [dataBR(m.data), m.sentido === 'entrada' ? 'Entrada' : 'Saída',
      nomeTipo(m), i.nome, i.grupo || '', String(m.quantidade).replace('.', ','), i.unidade || '', rs(k.vu, 4), rs(k.total), m.documento, m.plantio,
      m.equipamento, m.funcionario, m.operador, m.outra_fazenda, m.fornecedor, m.obs, m.criado_por].concat(ehQcLocal(localQc()) ? [m.agro_ok ? 'Sim' : 'Não'] : []); }));
  const blob = new Blob(['﻿' + linhas.map(l => l.map(c).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `movimentacoes-quebra-cocao-${(pf.de || 'inicio')}_${(pf.ate || 'hoje')}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function montarFolhaMov(lista, cu) {
  const agro = ehQcLocal(localQc());
  $('qcPainelFolha').innerHTML = `<div class="folha rel">
    <div class="rel-topo"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-tit"><h1>Movimentações do Estoque — ${esc(nomeLocal())}</h1>
        <p>${esc(periodoTxt())} · ${lista.length} lançamento(s) · emitido em ${esc(new Date().toLocaleDateString('pt-BR'))}</p></div></div>
    <table class="rel-tab rel-mov" style="margin-top:6mm"><thead><tr><th class="ce">Data</th><th class="ce">E/S</th><th>Tipo</th><th>Produto</th>
      <th class="ce">Qtd.</th><th class="ce">Valor</th><th>Documento</th><th>Destino / Operador / Fazenda</th>${agro ? '<th class="ce">Agro</th>' : ''}</tr></thead>
    <tbody>${lista.map(m => { const i = itemDe(m.item_id); return `<tr><td class="ce">${esc(dataBR(m.data))}</td>
      <td class="ce">${m.sentido === 'entrada' ? 'E' : 'S'}</td><td>${esc(nomeTipo(m))}</td><td>${esc(i.nome)}</td>
      <td class="ce">${m.sentido === 'entrada' ? '+' : '−'}${esc(mostrarNumero(m.quantidade))} ${esc(i.unidade || '')}</td>
      <td class="ce">${esc(brl((cu.mov.get(m.id) || {}).total))}</td>
      <td>${esc(m.documento || '')}</td><td>${esc([m.plantio, m.equipamento, m.funcionario, m.operador, m.outra_fazenda, m.fornecedor].filter(Boolean).join(' · '))}</td>${agro ? `<td class="ce">${m.agro_ok ? '✓' : ''}</td>` : ''}</tr>`; }).join('')}</tbody></table>
    <div class="rel-pe"><div class="rel-assina"><span></span><small>Responsável pelo estoque</small></div>
      <img class="rel-lop" src="img/lop-marca.png" alt="LOP"></div>
  </div>`;
}

/* ===================================================================
   Importar as planilhas antigas (15/10/2026) — ver qc-importar.js.
   Grava direto no servidor em lotes (são milhares de linhas; uma por uma pela
   fila levaria minutos) e depois confere o saldo de cada produto com o
   "ESTOQUE FINAL" da planilha.
   =================================================================== */
const ORIGEM_IMPORT = 'Importação planilha';

async function prepararImportacao(arquivos) {
  let lidos;
  try { lidos = await Promise.all(arquivos.map(f => lerPlanilhaQc(f))); }
  catch (e) { aviso(e.message || 'Não consegui ler a planilha.', true); return; }
  const itens = new Map(todos('est_itens').filter(i => i.ativo !== false).map(i => [semAcento(i.nome), i]));
  const jaImportado = g => movimentos().some(m => m.criado_por === ORIGEM_IMPORT && (itemDe(m.item_id).grupo || '') === g);
  window.abrirModal('Importar planilhas da Quebra Cocão', `
    ${lidos.map(r => {
      const nomes = new Set([...r.produtos.map(p => semAcento(p.nome)), ...r.movs.map(m => semAcento(m.produto))]);
      const novos = [...nomes].filter(n => !itens.has(n)).length;
      const ent = r.movs.filter(m => m.sentido === 'entrada').length, sai = r.movs.length - ent;
      const conta = t => r.movs.filter(m => m.tipo === t).length;
      return `<div class="qc-imp">
        <h3 class="es-secao">${esc(r.grupo)} <small>${esc(r.arquivo)}</small></h3>
        <p>${r.produtos.length} produtos (${novos} novos no cadastro) · ${r.produtos.filter(p => p.inicial).length} com estoque inicial ·
          <strong>${ent}</strong> entradas e <strong>${sai}</strong> saídas
          (compra ${conta('compra')}, uso ${conta('uso')}, transferência ${conta('transferencia')}, ajuste ${conta('ajuste')})</p>
        ${r.semTipo.length ? `<p class="es-nota">${r.semTipo.length} linha(s) <strong>sem TIPO</strong> ficam de fora (a planilha também não soma):
          ${r.semTipo.map(x => `linha ${x.linha}: ${esc(x.data ? dataBR(x.data) : '')} ${esc(x.produto)} ${esc(mostrarNumero(x.quantidade))}`).join('; ')}</p>` : ''}
        ${jaImportado(r.grupo) ? '<p class="es-nota"><strong>Já foi importada antes.</strong> Importar de novo troca a importação anterior desta categoria.</p>' : ''}
      </div>`;
    }).join('')}
    <p class="dc-sem">O estoque inicial entra como "Saldo inicial" no dia anterior à primeira movimentação. Lançamentos feitos no app
      não são tocados.</p>
    <div class="barra fim"><button class="btn" type="button" id="qiNao">Cancelar</button>
      <button class="btn principal" type="button" id="qiSim">Importar</button></div>
    <div id="qiProgresso" class="dc-sem"></div>`, corpo => {
    corpo.querySelector('#qiNao').onclick = window.fecharModal;
    corpo.querySelector('#qiSim').onclick = async () => {
      corpo.querySelector('#qiSim').disabled = true; corpo.querySelector('#qiNao').disabled = true;
      try { await importar(lidos, txt => { corpo.querySelector('#qiProgresso').textContent = txt; }); }
      catch (e) {
        console.error(e);
        corpo.querySelector('#qiProgresso').textContent = 'Parou com erro: ' + (e.message || e);
        corpo.querySelector('#qiNao').disabled = false;
      }
    };
  });
}

async function emLotes(tabela, linhas, progresso, rotulo) {
  const salvos = [];
  for (let i = 0; i < linhas.length; i += 400) {
    const r = await window.App.sb.from(tabela).upsert(linhas.slice(i, i + 400), { onConflict: 'id' }).select();
    if (r.error) throw r.error;
    salvos.push(...(r.data || []));
    progresso(`${rotulo}: ${Math.min(i + 400, linhas.length)} de ${linhas.length}…`);
  }
  // cópia local, para a tela já mostrar sem esperar a próxima carga
  salvos.forEach(x => { x._base = x.atualizado_em ?? null; });
  await window.gravarLocal(tabela, salvos);
  const lista = window.App.dados[tabela] || (window.App.dados[tabela] = []);
  const pos = new Map(lista.map((x, k) => [x.id, k]));
  for (const x of salvos) { if (pos.has(x.id)) lista[pos.get(x.id)] = x; else lista.push(x); }
  return salvos;
}

async function importar(lidos, progresso) {
  if (!window.App.online) throw new Error('Precisa de internet para importar.');
  const lc = localQc();
  const quem = ORIGEM_IMPORT;

  // 1. produtos que faltam no cadastro
  const itens = new Map(todos('est_itens').filter(i => i.ativo !== false).map(i => [semAcento(i.nome), i]));
  const novos = [];
  for (const r of lidos) {
    const nomes = new Map();
    for (const p of r.produtos) nomes.set(semAcento(p.nome), p.nome);
    for (const m of r.movs) if (!nomes.has(semAcento(m.produto))) nomes.set(semAcento(m.produto), m.produto);
    for (const [k, nome] of nomes) if (!itens.has(k)) {
      const it = { id: crypto.randomUUID(), nome, unidade: unidadeDe(nome, r.grupo), grupo: r.grupo, ativo: true,
        locais_contagem: soQc() };
      itens.set(k, it); novos.push(it);
    }
  }
  if (novos.length) await emLotes('est_itens', novos, progresso, 'Cadastrando produtos');

  // 2. tira a importação anterior das mesmas categorias
  const grupos = new Set(lidos.map(r => r.grupo));
  const antigos = movimentos().filter(m => m.criado_por === quem && grupos.has(itemDe(m.item_id).grupo || ''));
  if (antigos.length) await emLotes('est_movimentos', antigos.map(m => {
    const { _base, ...resto } = m; return Object.assign(resto, { ativo: false });
  }), progresso, 'Tirando a importação anterior');

  // 3. saldo inicial + movimentações
  const movs = [];
  for (const r of lidos) {
    const primeira = r.movs.map(m => m.data).sort()[0] || hojeISO();
    const d = new Date(primeira + 'T12:00'); d.setDate(d.getDate() - 1);
    const dataIni = d.toISOString().slice(0, 10);
    const lanIni = crypto.randomUUID();
    for (const p of r.produtos) if (p.inicial) movs.push({
      id: crypto.randomUUID(), local_id: lc.id, data: dataIni, sentido: 'entrada', tipo: 'saldo_inicial',
      item_id: itens.get(semAcento(p.nome)).id, quantidade: p.inicial, obs: 'Estoque inicial da planilha',
      criado_por: quem, ativo: true, lancamento_id: lanIni,
    });
    const lancs = new Map();
    for (const m of r.movs) {
      const chave = [m.data, m.sentido, m.tipo, m.documento || '', m.operador || m.fornecedor || ''].join('|');
      if (!lancs.has(chave)) lancs.set(chave, crypto.randomUUID());
      movs.push({
        id: crypto.randomUUID(), local_id: lc.id, data: m.data, sentido: m.sentido, tipo: m.tipo,
        item_id: itens.get(semAcento(m.produto)).id, quantidade: m.quantidade,
        documento: m.documento, plantio: m.plantio, operador: m.operador, fornecedor: m.fornecedor,
        outra_fazenda: m.outra_fazenda, obs: m.obs, criado_por: quem, ativo: true, lancamento_id: lancs.get(chave),
      });
    }
  }
  await emLotes('est_movimentos', movs, progresso, 'Importando movimentações');
  window.avisarDados && window.avisarDados();

  // 4. confere com o ESTOQUE FINAL da planilha
  const sd = saldos();
  const difs = [];
  for (const r of lidos) for (const p of r.produtos) {
    const v = sd.get(itens.get(semAcento(p.nome)).id) || 0;
    if (Math.abs(v - p.final) > 0.01) difs.push(`${p.nome}: app ${mostrarNumero(Math.round(v * 1000) / 1000)} · planilha ${mostrarNumero(Math.round(p.final * 1000) / 1000)}`);
  }
  window.abrirModal('Importação concluída', `
    <p><strong>${movs.length}</strong> lançamentos importados${novos.length ? ` e <strong>${novos.length}</strong> produtos cadastrados` : ''}.</p>
    ${difs.length ? `<p class="es-nota">${difs.length} produto(s) com saldo diferente do "ESTOQUE FINAL" da planilha
      (normalmente por lançamento feito no app depois):</p><ul class="ct-branco">${difs.map(d => `<li>${esc(d)}</li>`).join('')}</ul>`
      : '<p>O saldo de <strong>todos os produtos</strong> bateu com o "ESTOQUE FINAL" das planilhas.</p>'}
    ${novos.length ? '<p class="dc-sem">Confira a unidade dos produtos novos em Cadastros › Itens (o app deduziu pelo nome).</p>' : ''}
    <div class="barra fim"><button class="btn principal" type="button" onclick="fecharModal()">Ver o estoque</button></div>`);
  desenharVisao();
}

/* ===================================================================
   Pendências (pedido dele, 23/10/2026) — saídas que esperam estoque.
   Efetivar: vira saída de verdade com o que tiver de saldo; se tiver menos
   que o pendente, sai o que tem e o resto continua pendente. A data da
   saída é a escolhida na tela (hoje, ou a data original do pedido).
   =================================================================== */
let dataEfetivar = 'hoje';
function desenharPendencias() {
  const alvo = $('qcPendCorpo');
  if (!alvo) return;
  if (!pronto()) { alvo.innerHTML = '<div class="cartao"><div class="vazio">Abrindo…</div></div>'; return; }
  if (!localQc()) return semLocal(alvo);
  const sd = saldos();
  const lista = pendencias().sort((a, b) => String(a.pendente_desde || a.data).localeCompare(String(b.pendente_desde || b.data))
    || String(a.atualizado_em || '').localeCompare(String(b.atualizado_em || '')));
  // quanto cada pendência consegue sair agora, da mais antiga para a mais nova
  const disp = new Map(sd);
  const podeSair = new Map();
  for (const m of lista) {
    const tem = Math.max(0, disp.get(m.item_id) || 0);
    const q = Math.min(Number(m.quantidade) || 0, tem);
    podeSair.set(m.id, Math.round(q * 1000) / 1000);
    disp.set(m.item_id, tem - q);
  }
  const prontas = lista.filter(m => podeSair.get(m.id) > 0).length;
  alvo.innerHTML = `
  <div class="cartao">
    <div class="barra entre"><h2 style="margin:0">Saídas pendentes · ${esc(nomeLocal())}</h2>${seletorLocal(false)}</div>
    <p class="dica">Saída pedida sem estoque suficiente: o que tinha já saiu e o resto ficou aqui. Pendência não mexe no saldo.
      Quando o produto entrar, toque em <strong>Efetivar</strong>.</p>
    <div class="barra">
      <label class="campo" style="margin:0">Data da saída ao efetivar
        <select id="qcPendData"><option value="hoje"${dataEfetivar === 'hoje' ? ' selected' : ''}>Hoje</option>
          <option value="original"${dataEfetivar === 'original' ? ' selected' : ''}>A data do pedido</option></select></label>
      <button class="btn principal" type="button" id="qcPendTudo"${prontas ? '' : ' disabled'}>Efetivar tudo o que tem saldo (${prontas})</button>
      <button class="btn" type="button" id="qcPendRel"${lista.length ? '' : ' disabled'}>Emitir relatório</button>
    </div>
    <div class="lista">${lista.map(m => {
      const i = itemDe(m.item_id);
      const pode = podeSair.get(m.id);
      const q = Number(m.quantidade) || 0;
      return `<div class="item"><span></span>
        <div><div class="nome">${esc(i.nome)} <span class="tag alerta">falta ${esc(mostrarNumero(q))} ${esc(i.unidade || '')}</span></div>
          <div class="sub">pedido em ${dataBR(m.pendente_desde || m.data)} · ${esc(TIPOS_SAIDA[m.tipo] || m.tipo)} · ${detalhe(m)}${m.equipamento || m.funcionario ? ' · → ' + esc(m.equipamento || m.funcionario) : ''}</div>
          <div class="sub">saldo agora ${esc(mostrarNumero(sd.get(m.item_id) || 0))} ${esc(i.unidade || '')}${pode > 0 ? (pode < q ? ` · dá para sair ${esc(mostrarNumero(pode))}` : ' · <b>dá para sair tudo</b>') : ' · ainda sem estoque'}</div></div>
        <div class="acoes" style="text-align:right">
          <button class="btn mini principal" type="button" data-efetivar="${esc(m.id)}"${pode > 0 ? '' : ' disabled'}>Efetivar${pode > 0 && pode < q ? ' ' + esc(mostrarNumero(pode)) : ''}</button>
          <button class="btn mini" type="button" data-cancelar="${esc(m.id)}">Cancelar</button></div>
      </div>`;
    }).join('') || '<div class="vazio">Nenhuma saída pendente.</div>'}</div>
  </div>`;
  $('qcPendData').addEventListener('change', e => { dataEfetivar = e.target.value; });
  $('qcPendFolha').innerHTML = '';
  $('qcPendRel').addEventListener('click', () => {
    montarFolhaPend(lista, sd, podeSair);
    // a página inteira vira paisagem só nesta impressão: com só a folha em
    // paisagem o navegador soltava uma 1ª página retrato em branco (23/10/2026)
    document.documentElement.classList.add('imp-pais');
    window.addEventListener('afterprint', () => document.documentElement.classList.remove('imp-pais'), { once: true });
    setTimeout(() => window.print(), 50);
  });
  const efetivar = async (m, q) => {
    const total = Number(m.quantidade) || 0;
    const data = dataEfetivar === 'original' ? (m.pendente_desde || m.data) : hojeISO();
    const obs = [m.obs, `pendência de ${dataBR(m.pendente_desde || m.data)} efetivada por ${meuNome()}`].filter(Boolean).join(' · ');
    if (q >= total - 0.0001) {
      await gravar('est_movimentos', Object.assign({}, m, { pendente: false, data, obs }));
    } else {
      const { id, atualizado_em, ...resto } = m;
      await gravar('est_movimentos', Object.assign({}, resto, { id: crypto.randomUUID(), quantidade: q, pendente: false, data, obs }));
      await gravar('est_movimentos', Object.assign({}, m, { quantidade: Math.round((total - q) * 1000) / 1000 }));
    }
  };
  alvo.querySelectorAll('[data-efetivar]').forEach(b => b.addEventListener('click', async () => {
    const m = pendencias().find(x => x.id === b.dataset.efetivar);
    const q = podeSair.get(b.dataset.efetivar);
    if (!m || !(q > 0)) return;
    b.disabled = true;
    await efetivar(m, q);
    aviso(`Saída efetivada: ${itemDe(m.item_id).nome}, ${mostrarNumero(q)} ${itemDe(m.item_id).unidade || ''}.`);
    desenharPendencias();
  }));
  $('qcPendTudo').addEventListener('click', async () => {
    const fila = lista.filter(m => podeSair.get(m.id) > 0);
    if (!confirm(`Efetivar ${fila.length} pendência(s) com o saldo que tem hoje?`)) return;
    $('qcPendTudo').disabled = true;
    for (const m of fila) await efetivar(m, podeSair.get(m.id));
    aviso(`${fila.length} pendência(s) efetivada(s).`);
    desenharPendencias();
  });
  alvo.querySelectorAll('[data-cancelar]').forEach(b => b.addEventListener('click', async () => {
    const m = pendencias().find(x => x.id === b.dataset.cancelar);
    if (!m || !confirm(`Cancelar a pendência de ${itemDe(m.item_id).nome} (${mostrarNumero(m.quantidade)})? Ela some sem dar saída.`)) return;
    await gravar('est_movimentos', Object.assign({}, m, { ativo: false }));
    desenharPendencias();
  }));
}

/* Relatório das pendências (pedido dele, 23/10/2026) — para mandar ao
   responsável: o que foi pedido, o que saiu, o que falta e o saldo de hoje. */
function montarFolhaPend(lista, sd, podeSair) {
  const saiu = m => movimentos().filter(x => x.sentido === 'saida' && x.item_id === m.item_id
    && (m.lancamento_id ? x.lancamento_id === m.lancamento_id : x.documento === m.documento && x.data === m.data))
    .reduce((t, x) => t + (Number(x.quantidade) || 0), 0);
  const linhas = lista.map(m => {
    const i = itemDe(m.item_id), u = i.unidade || '';
    const s = Math.round(saiu(m) * 1000) / 1000, p = Number(m.quantidade) || 0;
    const pode = podeSair.get(m.id) || 0;
    return `<tr><td class="ce">${esc(dataBR(m.pendente_desde || m.data))}</td><td class="ce">${esc(m.documento || '')}</td><td>${esc(i.nome)}</td>
      <td class="ce">${esc(mostrarNumero(Math.round((s + p) * 1000) / 1000))} ${esc(u)}</td><td class="ce">${esc(mostrarNumero(s))} ${esc(u)}</td>
      <td class="ce"><b>${esc(mostrarNumero(p))} ${esc(u)}</b></td><td class="ce">${esc(mostrarNumero(sd.get(m.item_id) || 0))} ${esc(u)}</td>
      <td>${esc([m.plantio, m.equipamento, m.funcionario, m.operador].filter(Boolean).join(' · '))}</td>
      <td class="ce">${pode > 0 ? (pode < p ? 'Dá para sair ' + esc(mostrarNumero(pode)) : 'Dá para efetivar') : 'Aguardando entrada'}</td></tr>`;
  });
  $('qcPendFolha').innerHTML = `<div class="folha rel qc-folha-pais">
    <div class="rel-topo"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-tit"><h1>Saídas Pendentes — ${esc(nomeLocal())}</h1>
        <p>${lista.length} pendência(s) · saídas pedidas sem estoque suficiente · emitido em ${esc(new Date().toLocaleDateString('pt-BR'))}</p></div></div>
    <p style="font-size:9pt;color:#51534A;margin:5mm 0 3mm">O que havia no estoque já saiu; a quantidade pendente aguarda entrada do produto (compra, transferência ou ajuste de balanço) para ser efetivada.</p>
    <table class="rel-tab rel-mov"><thead><tr><th class="ce">Pedido em</th><th class="ce">Doc.</th><th>Produto</th><th class="ce">Pedido</th>
      <th class="ce">Saiu</th><th class="ce">Pendente</th><th class="ce">Saldo hoje</th><th>Plantio / destino · Operador</th><th class="ce">Situação</th></tr></thead>
    <tbody>${linhas.join('')}</tbody></table>
    <div class="rel-pe" style="justify-content:flex-end"><img class="rel-lop" src="img/lop-marca.png" alt="LOP"></div>
  </div>`;
}

/* ===================================================================
   ligação com o app.js
   =================================================================== */
const DESENHOS = { qcVisao: desenharVisao, qcPainel: desenharPainel, qcEntrada: () => desenharMov('entrada'), qcSaida: () => desenharMov('saida'),
  qcTransf: () => desenharMov('transf'), qcAjuste: () => desenharMov('ajuste'), qcEmbalagens: () => desenharEmbalagens(), qcPendencias: desenharPendencias };
export function abrirQc(tela) { telaAberta = tela; (DESENHOS[tela] || (() => {}))(); }
export function soltarQc() {
  telaAberta = null;
  for (const k of Object.keys(MODOS)) { const el = $(MODOS[k].corpo); if (el) el.innerHTML = ''; }
}

/* troca de estoque no alto de qualquer tela da gestão */
document.addEventListener('change', e => {
  if (e.target && e.target.id === 'gsLocal') {
    localSel = e.target.value;
    try { localStorage.setItem(CHAVE_LOCAL_G, localSel); } catch { /* sem localStorage */ }
    abertos = new Set();
    if (telaAberta && DESENHOS[telaAberta]) DESENHOS[telaAberta]();
  }
});
window.addEventListener('estoque-dados', () => {
  if (!telaAberta || !DESENHOS[telaAberta]) return;
  const foco = document.activeElement;
  // nunca redesenha com um formulário sendo preenchido
  if (foco && foco.closest && foco.closest('#qcForm, #qcVisaoCorpo, #qcPainelCorpo, #qcPendCorpo') && /INPUT|SELECT|TEXTAREA/.test(foco.tagName)) return;
  const form = $('qcForm');
  if (form && [...form.querySelectorAll('input[type=text]')].some(i => i.value)) { desenharListaMes(); return; }
  if (document.querySelector('#modal') && !document.querySelector('#modal.oculto')) return;
  DESENHOS[telaAberta]();
});
