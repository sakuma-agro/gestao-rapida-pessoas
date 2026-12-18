// recibo-servico.js — DP › Recibo de serviços (18/12/2026)
//
// Substitui a planilha "Recibo NOVO - José Dalmo Ferreira.xlsx": uma aba por
// recibo de pagamento a prestador (turma de diaristas, fretes). Cada recibo
// tem quem paga (produtor), quem recebe (prestador), um ou mais serviços com
// as linhas qtde × valor e a comissão do turmeiro (10% na planilha), os
// fretes e os adiantamentos/descontos que abatem do total.
//
//   • O app calcula os totais e escreve o valor por extenso (na planilha era
//     digitado à mão e errava).
//   • Bloco sem linhas não sai no papel: sem frete, sem a tabela de fretes;
//     sem adiantamento, sem o bloco de adiantamento (pergunta dele, 18/12).
//   • Dois modelos de impressão: "Igual à planilha" (padrão) e "Detalhado"
//     (proposta: mostra a base da comissão, resumo do pagamento, declaração
//     de quitação e assinatura de quem conferiu).
//   • O recibo guarda o retrato de quem paga e de quem recebe no dia: mudar o
//     cadastro depois não muda recibo antigo.
//   • As 20 abas da planilha entraram como histórico (origem 'planilha').
//
// Tabelas: jor_rs_partes (pagador/prestador) e jor_recibos_servico.

import { estado } from './store.js';
import * as jd from './jornada-dados.js';
import { podeTela } from './acesso.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
const fmt = (v, d = 2) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const brl = v => 'R$ ' + fmt(v);
const brData = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
const hojeIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const usuario = () => estado.sessao?.user?.email || null;
const numTxt = n => 'RS-' + String(n || 0).padStart(4, '0');
/* Situação do pagamento (18/12/2026, pedido dele): a pagar ou pago, quando e como. */
const FORMAS = ['Pix', 'Dinheiro', 'Transferência', 'Cheque', 'Boleto'];
const tagSituacao = r => r.pago
  ? `<span class="tag ativo" title="Pago${r.pago_em ? ' em ' + brData(r.pago_em) : ''}">Pago${r.forma ? ' · ' + esc(r.forma) : ''}</span>${r.pago_em ? `<br><span class="dc-sem">${brData(r.pago_em)}</span>` : ''}`
  : '<span class="tag alerta">A pagar</span>';

/* "1.035,86" / "1035,86" / "1035.86" → 1035.86 ; vazio → 0 */
function lerValor(t) {
  t = String(t ?? '').trim().replace(/[R$\s]/g, '');
  if (!t) return 0;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}
const paraCampo = (v, d = 2) => v === '' || v == null ? '' : fmt(v, d);
const qtdeCampo = v => v === '' || v == null ? '' : (Number.isInteger(+v) ? String(v) : fmt(v, 2).replace(/0$/, ''));

/* ---------------- valor por extenso ---------------- */

const UN = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze',
  'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CT = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function ate999(n) {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100), r = n % 100, p = [];
  if (c) p.push(CT[c]);
  if (r < 20) { if (r) p.push(UN[r]); }
  else { p.push(DZ[Math.floor(r / 10)] + (r % 10 ? ' e ' + UN[r % 10] : '')); }
  return p.join(' e ');
}
function inteiroExtenso(n) {
  if (n === 0) return 'zero';
  const grupos = [];
  let x = n;
  while (x > 0) { grupos.push(x % 1000); x = Math.floor(x / 1000); }
  const nomes = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões']];
  const partes = [];
  for (let i = grupos.length - 1; i >= 0; i--) {
    const g = grupos[i];
    if (!g) continue;
    let t = i === 1 && g === 1 ? 'mil' : ate999(g) + (i ? ' ' + nomes[i][g === 1 ? 0 : 1] : '');
    partes.push({ t, g, i });
  }
  // "e" antes do último grupo quando ele é < 100 ou centena redonda
  return partes.map((p, k) => {
    if (k === 0) return p.t;
    const ultimo = k === partes.length - 1;
    return (ultimo && (p.g < 100 || p.g % 100 === 0) ? ' e ' : ', ') + p.t;
  }).join('').replace(/, /g, ' ');
}
export function extenso(valor) {
  const neg = valor < 0;
  const v = Math.abs(r2(valor));
  const reais = Math.floor(v), cent = Math.round((v - reais) * 100);
  const milhaoRedondo = reais >= 1e6 && reais % 1e6 === 0;
  let t = '';
  if (reais) t = inteiroExtenso(reais) + (milhaoRedondo ? ' de' : '') + (reais === 1 ? ' real' : ' reais');
  if (cent) t += (t ? ' e ' : '') + inteiroExtenso(cent) + (cent === 1 ? ' centavo' : ' centavos');
  if (!t) t = 'zero real';
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return neg ? 'Menos ' + t.charAt(0).toLowerCase() + t.slice(1) : t;
}

/* ---------------- contas ---------------- */

const totalItens = s => r2((s.itens || []).reduce((a, i) => a + (Number(i.qtde) || 0) * (Number(i.valor) || 0), 0));
const comissaoDe = s => r2(totalItens(s) * (Number(s.comissao) || 0) / 100);
export function contas(rec) {
  const servicos = r2((rec.servicos || []).reduce((a, s) => a + totalItens(s), 0));
  const comissao = r2((rec.servicos || []).reduce((a, s) => a + comissaoDe(s), 0));
  const fretes = r2((rec.fretes || []).reduce((a, f) => a + (Number(f.qtde) || 0) * (Number(f.valor) || 0), 0));
  const descontos = r2((rec.descontos || []).reduce((a, d) => a + (Number(d.valor) || 0), 0));
  return { servicos, comissao, fretes, descontos, total: r2(servicos + comissao + fretes - descontos) };
}

/* Tira linhas vazias antes de gravar/imprimir. */
function limpo(rec) {
  const servicos = (rec.servicos || []).map(s => ({
    descricao: String(s.descricao || '').trim(),
    comissao: Number(s.comissao) || 0,
    itens: (s.itens || []).filter(i => (Number(i.qtde) || 0) && (Number(i.valor) || String(i.descricao || '').trim()))
      .map(i => ({ qtde: Number(i.qtde) || 0, descricao: String(i.descricao || '').trim(), valor: Number(i.valor) || 0 })),
  })).filter(s => s.itens.length);
  const fretes = (rec.fretes || []).filter(f => (Number(f.qtde) || 0) && (Number(f.valor) || 0))
    .map(f => ({ descricao: String(f.descricao || '').trim(), qtde: Number(f.qtde), valor: Number(f.valor) }));
  const descontos = (rec.descontos || []).filter(d => Number(d.valor) || 0)
    .map(d => ({ data: d.data || null, descricao: String(d.descricao || '').trim() || 'Adiantamento', valor: Number(d.valor) }));
  return { ...rec, servicos, fretes, descontos };
}

/* ---------------- dados ---------------- */

let avisar = () => {};
let irPara = () => {};
const est = {
  form: null,            // rascunho da Emissão
  editId: null,          // recibo sendo corrigido
  filtro: { prestador: '', pagador: '', ano: '', situacao: '', busca: '' },
  extrato: { prestador: '', de: '', ate: '' },
  cad: null,             // parte em edição nos Cadastros
};
const MODELO_KEY = 'gr.rsv.modelo';
const modelo = () => { try { return localStorage.getItem(MODELO_KEY) || 'planilha'; } catch { return 'planilha'; } };
const setModelo = m => { try { localStorage.setItem(MODELO_KEY, m); } catch {} };

const partes = tipo => (jd.dados.rsPartes || []).filter(p => p.tipo === tipo && p.ativo !== false)
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || String(a.endereco || '').localeCompare(String(b.endereco || ''), 'pt-BR'));
const parteDe = id => (jd.dados.rsPartes || []).find(p => p.id === id) || null;
const recibos = () => (jd.dados.rsRecibos || []).filter(r => r.ativo !== false);
const reciboDe = id => (jd.dados.rsRecibos || []).find(r => r.id === id) || null;
const proximoNumero = () => (jd.dados.rsRecibos || []).reduce((m, r) => Math.max(m, r.numero || 0), 0) + 1;

/* "Faz. Lote 35 Padap - S/N - ..." → "Faz. Lote 35 Padap" */
const local = end => String(end || '').split(' - ')[0].trim();
const rotuloPagador = p => p ? p.nome + (p.endereco ? ' · ' + local(p.endereco) : '') : '';
const snapPagador = p => p ? { nome: p.nome, cpf: p.cpf || '', ie: p.ie || '', endereco: p.endereco || '' } : {};
const snapPrestador = p => p ? { nome: p.nome, cpf: p.cpf || '', pix: p.pix || '' } : {};

const novoServico = () => ({ descricao: '', comissao: 10, itens: [{ qtde: '', descricao: 'Diárias', valor: '' }] });
function novoForm() {
  // Começa com quem pagou e quem recebeu no último recibo (o caso mais comum).
  const ult = [...recibos()].sort((a, b) => (b.numero || 0) - (a.numero || 0))[0];
  const ativo = id => { const p = parteDe(id); return p && p.ativo !== false ? p : null; };
  const pag = ativo(ult?.pagador_id) || partes('pagador')[0], pre = ativo(ult?.prestador_id) || partes('prestador')[0];
  return {
    pagador_id: pag?.id || '', prestador_id: pre?.id || '',
    data: hojeIso(), cidade: 'São Gotardo - MG', referencia: '',
    servicos: [novoServico()], fretes: [], descontos: [],
  };
}

/* ---------------- telas ---------------- */

function cabecalho(titulo, sub, direita = '') {
  return `<header class="jor-cabecalho"><div>
    <div class="jor-cabecalho__titulo">${esc(titulo)}</div>
    <div class="jor-cabecalho__sub">${esc(sub || '')}</div></div>
    <div class="jor-cabecalho__direita">${direita}</div></header>`;
}

export async function abrirRecibosServico(tela) {
  if (!jd.dados.carregado) {
    try { await jd.carregar(); } catch (e) { avisar('Não consegui carregar os dados do DP: ' + e.message); }
  }
  if (tela === 'rsvEmissao') desenharEmissao();
  if (tela === 'rsvRecibos') desenharRecibos();
  if (tela === 'rsvPrestador') desenharExtrato();
  if (tela === 'rsvCadastros') desenharCadastros();
}

/* ======== Emissão ======== */

function desenharEmissao() {
  if (!est.form) est.form = novoForm();
  const f = est.form;
  const pode = podeTela('rsvEmissao');
  const pag = parteDe(f.pagador_id), pre = parteDe(f.prestador_id);
  const editando = est.editId ? reciboDe(est.editId) : null;
  const opc = (tipo, sel) => partes(tipo).map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(tipo === 'pagador' ? rotuloPagador(p) : p.nome)}</option>`).join('');

  const linhaItem = (si, ii, i) => `<tr>
      <td><input data-rs="item" data-s="${si}" data-i="${ii}" data-k="qtde" inputmode="decimal" value="${esc(qtdeCampo(i.qtde))}" placeholder="0"></td>
      <td><input data-rs="item" data-s="${si}" data-i="${ii}" data-k="descricao" value="${esc(i.descricao)}" placeholder="Diárias, Bags, Horas extras…" list="rsvSugDesc"></td>
      <td><input data-rs="item" data-s="${si}" data-i="${ii}" data-k="valor" inputmode="decimal" value="${esc(paraCampo(i.valor))}" placeholder="0,00"></td>
      <td class="rsv-num" data-tot-item="${si}-${ii}">${brl((Number(i.qtde) || 0) * (Number(i.valor) || 0))}</td>
      <td><button type="button" class="rsv-x" data-rs-del="item" data-s="${si}" data-i="${ii}" title="Tirar a linha">×</button></td></tr>`;

  const blocoServico = (s, si) => `<div class="rsv-bloco">
      <h3>Serviço ${f.servicos.length > 1 ? si + 1 : ''}
        ${f.servicos.length > 1 ? `<button type="button" class="btn mini rsv-tirar" data-rs-del="servico" data-s="${si}">Tirar este serviço</button>` : ''}</h3>
      <label class="campo">Descrição do serviço<input data-rs="serv" data-s="${si}" data-k="descricao" value="${esc(s.descricao)}" placeholder="Ex.: Colheita Manual - Batata Pivô 1 - Pl 2"></label>
      <table class="rsv-tab"><thead><tr><th style="width:110px">Qtde</th><th>Descrição</th><th style="width:140px">Valor unitário</th>
        <th style="width:140px" class="rsv-num">Valor total</th><th style="width:34px"></th></tr></thead>
        <tbody>${s.itens.map((i, ii) => linhaItem(si, ii, i)).join('')}</tbody>
        <tfoot><tr><td colspan="3">Total do serviço</td><td class="rsv-num" data-tot-serv="${si}">${brl(totalItens(s))}</td><td></td></tr></tfoot></table>
      <div class="rsv-com"><button type="button" class="btn mini" data-rs-add="item" data-s="${si}">+ linha</button><span class="cresce"></span>
        <label class="rsv-chk"><input type="checkbox" data-rs="comOn" data-s="${si}"${Number(s.comissao) ? ' checked' : ''}> Comissão</label>
        <input class="rsv-pct" data-rs="serv" data-s="${si}" data-k="comissao" inputmode="decimal" value="${esc(Number(s.comissao) ? qtdeCampo(s.comissao) : '')}" ${Number(s.comissao) ? '' : 'disabled'}> %
        = <b data-tot-com="${si}">${brl(comissaoDe(s))}</b></div>
    </div>`;

  const temDescFrete = true;
  $('telaRsvEmissao').innerHTML = cabecalho(editando ? `Corrigir recibo ${numTxt(editando.numero)}` : 'Recibo de serviços',
    'Recibo de pagamento a prestador — turma, diárias, fretes',
    editando ? '<button class="btn mini" type="button" id="rsvCancelarEd">Cancelar correção</button>' : '') + `
  <div class="jor-corpo">
  ${!pode ? '<div class="jor-caixa alerta">Você pode ver, mas não emitir recibos. Peça a liberação da tela Emissão recibo.</div>' : ''}
  ${!partes('pagador').length || !partes('prestador').length ? `<div class="jor-caixa alerta">Cadastre primeiro quem paga e quem recebe em <a href="#" id="rsvIrCad">Recibo de serviços › Cadastros</a>.</div>` : ''}
  <div class="rsv-grade">
   <div class="cartao">
    <div class="rsv-duas">
     <div class="rsv-quem"><label class="campo">Recebi(emos) de — quem paga
       <select data-rs="pagador">${opc('pagador', f.pagador_id)}</select></label>
       <small>${pag ? `CPF ${esc(pag.cpf || '—')} · Inscr. Produtor ${esc(pag.ie || '—')}<br>${esc(pag.endereco || '')}` : ''}</small></div>
     <div class="rsv-quem"><label class="campo">Prestador — quem recebe
       <select data-rs="prestador">${opc('prestador', f.prestador_id)}</select></label>
       <small>${pre ? `CPF ${esc(pre.cpf || '—')}${pre.pix ? ' · Pix ' + esc(pre.pix) : ''}` : ''}<br><a href="#" id="rsvNovoPre">+ cadastrar prestador</a></small></div>
    </div>
    ${f.servicos.map(blocoServico).join('')}
    <button type="button" class="btn rsv-mais" data-rs-add="servico">+ Outro serviço no mesmo recibo</button>

    <div class="rsv-bloco">
     <h3>Fretes <span class="dc-sem">— sem linha, a tabela não sai no recibo</span></h3>
     ${f.fretes.length ? `<table class="rsv-tab"><thead><tr><th>Descrição (opcional)</th><th style="width:110px">Qtde</th><th style="width:140px">Valor unitário</th>
       <th style="width:140px" class="rsv-num">Valor total</th><th style="width:34px"></th></tr></thead><tbody>
       ${f.fretes.map((x, k) => `<tr><td><input data-rs="frete" data-i="${k}" data-k="descricao" value="${esc(x.descricao)}" placeholder="Ex.: Faz. Faca"></td>
         <td><input data-rs="frete" data-i="${k}" data-k="qtde" inputmode="decimal" value="${esc(qtdeCampo(x.qtde))}"></td>
         <td><input data-rs="frete" data-i="${k}" data-k="valor" inputmode="decimal" value="${esc(paraCampo(x.valor))}"></td>
         <td class="rsv-num" data-tot-frete="${k}">${brl((Number(x.qtde) || 0) * (Number(x.valor) || 0))}</td>
         <td><button type="button" class="rsv-x" data-rs-del="frete" data-i="${k}">×</button></td></tr>`).join('')}</tbody>
       <tfoot><tr><td colspan="3">Total fretes</td><td class="rsv-num" data-tot="fretes"></td><td></td></tr></tfoot></table>` : ''}
     <button type="button" class="btn mini rsv-mais" data-rs-add="frete">+ frete</button>
    </div>

    <div class="rsv-bloco">
     <h3>Adiantamentos e descontos <span class="dc-sem">— abatem do total; sem linha, não sai no recibo</span></h3>
     ${f.descontos.length ? `<table class="rsv-tab"><thead><tr><th style="width:160px">Data</th><th>Descrição</th><th style="width:150px" class="rsv-num">Valor</th><th style="width:34px"></th></tr></thead><tbody>
       ${f.descontos.map((x, k) => `<tr><td><input type="date" data-rs="desc" data-i="${k}" data-k="data" value="${esc(x.data || '')}"></td>
         <td><input data-rs="desc" data-i="${k}" data-k="descricao" value="${esc(x.descricao)}" placeholder="Adiantamento"></td>
         <td><input data-rs="desc" data-i="${k}" data-k="valor" inputmode="decimal" class="rsv-dir" value="${esc(paraCampo(x.valor))}"></td>
         <td><button type="button" class="rsv-x" data-rs-del="desc" data-i="${k}">×</button></td></tr>`).join('')}</tbody>
       <tfoot><tr><td colspan="2">Total abatido</td><td class="rsv-num" data-tot="descontos"></td><td></td></tr></tfoot></table>` : ''}
     <button type="button" class="btn mini rsv-mais" data-rs-add="desc">+ adiantamento</button>
    </div>

    <div class="rsv-tres">
     <label class="campo">Referência (dias trabalhados)<input data-rs="campo" data-k="referencia" value="${esc(f.referencia)}" placeholder="Ex.: Ref. dias 22/04 23/04 24/04"></label>
     <label class="campo">Data<input type="date" data-rs="campo" data-k="data" value="${esc(f.data)}"></label>
     <label class="campo">Cidade<input data-rs="campo" data-k="cidade" value="${esc(f.cidade)}"></label>
    </div>
    <datalist id="rsvSugDesc">${sugestoesDescricao().map(d => `<option value="${esc(d)}">`).join('')}</datalist>
   </div>

   <div class="cartao rsv-res">
    <h2>Resumo</h2>
    <div class="rsv-linha"><span>Total serviços</span><b data-tot="servicos"></b></div>
    <div class="rsv-linha"><span>Comissão</span><b data-tot="comissao"></b></div>
    <div class="rsv-linha"><span>Fretes</span><b data-tot="fretes2"></b></div>
    <div class="rsv-linha rsv-menos"><span>Adiantamentos</span><b data-tot="descontos2"></b></div>
    <div class="rsv-linha rsv-total"><span>Total a receber</span><span data-tot="total"></span></div>
    <div class="rsv-ext" data-tot="extenso"></div>
    ${pode ? `<button class="btn principal" type="button" id="rsvGravar">${editando ? 'Gravar correção e imprimir' : 'Gravar e imprimir'}</button>
    <button class="btn" type="button" id="rsvPrevia">Só ver a prévia</button>
    <button class="btn" type="button" id="rsvCopiar">Copiar de um recibo anterior</button>
    <button class="btn" type="button" id="rsvLimpar">Começar de novo</button>` : ''}
    <p class="dc-sem rsv-nota">O número (RS-0000) sai ao gravar. "Copiar" traz quem paga, quem recebe, os serviços e os valores — é só trocar as quantidades.</p>
   </div>
  </div></div>`;
  atualizarTotais();
  const tela = $('telaRsvEmissao');
  if (!tela.dataset.ligado) { tela.dataset.ligado = '1'; ligarEmissao(); }
}

function sugestoesDescricao() {
  const s = new Set(['Diárias', 'Diárias (domingo)', 'Horas extras', 'Bags - Dom.', 'Bags - Nor.']);
  recibos().forEach(r => (r.servicos || []).forEach(sv => (sv.itens || []).forEach(i => i.descricao && s.add(i.descricao))));
  return [...s].slice(0, 80);
}

function atualizarTotais() {
  const f = est.form, c = contas(f), tela = $('telaRsvEmissao');
  const put = (sel, t) => tela.querySelectorAll(sel).forEach(el => { el.textContent = t; });
  put('[data-tot="servicos"]', brl(c.servicos));
  put('[data-tot="comissao"]', brl(c.comissao));
  put('[data-tot="fretes"]', brl(c.fretes)); put('[data-tot="fretes2"]', brl(c.fretes));
  put('[data-tot="descontos"]', brl(c.descontos)); put('[data-tot="descontos2"]', c.descontos ? '− ' + brl(c.descontos) : brl(0));
  put('[data-tot="total"]', brl(c.total));
  put('[data-tot="extenso"]', extenso(c.total));
  f.servicos.forEach((s, si) => {
    put(`[data-tot-serv="${si}"]`, brl(totalItens(s)));
    put(`[data-tot-com="${si}"]`, brl(comissaoDe(s)));
    s.itens.forEach((i, ii) => put(`[data-tot-item="${si}-${ii}"]`, brl((Number(i.qtde) || 0) * (Number(i.valor) || 0))));
  });
  f.fretes.forEach((x, k) => put(`[data-tot-frete="${k}"]`, brl((Number(x.qtde) || 0) * (Number(x.valor) || 0))));
}

function ligarEmissao() {
  const tela = $('telaRsvEmissao');
  const num = v => lerValor(v);
  tela.addEventListener('input', ev => {
    const f = est.form;
    const el = ev.target, t = el.dataset.rs;
    if (!t) return;
    const si = +el.dataset.s, i = +el.dataset.i, k = el.dataset.k;
    const ehNum = k === 'qtde' || k === 'valor' || k === 'comissao';
    const v = ehNum ? num(el.value) : el.value;
    if (t === 'item') f.servicos[si].itens[i][k] = v;
    else if (t === 'serv') f.servicos[si][k] = v;
    else if (t === 'frete') f.fretes[i][k] = v;
    else if (t === 'desc') f.descontos[i][k] = v;
    else if (t === 'campo') f[k] = v;
    atualizarTotais();
  });
  tela.addEventListener('change', ev => {
    const f = est.form;
    const el = ev.target, t = el.dataset.rs;
    if (t === 'pagador') { f.pagador_id = el.value; desenharEmissao(); }
    if (t === 'prestador') { f.prestador_id = el.value; desenharEmissao(); }
    if (t === 'comOn') { f.servicos[+el.dataset.s].comissao = el.checked ? 10 : 0; desenharEmissao(); }
    // valores: ao sair do campo, mostra formatado
    if ((t === 'item' || t === 'frete' || t === 'desc') && el.dataset.k === 'valor' && el.value.trim()) el.value = paraCampo(lerValor(el.value));
  });
  tela.addEventListener('click', ev => {
    const f = est.form;
    const b = ev.target.closest('button,a');
    if (!b) return;
    const add = b.dataset.rsAdd, del = b.dataset.rsDel;
    if (add === 'item') { const s = f.servicos[+b.dataset.s]; const ult = s.itens[s.itens.length - 1];
      s.itens.push({ qtde: '', descricao: ult?.descricao || 'Diárias', valor: ult?.valor ?? '' }); return redesenharFoco(`[data-s="${b.dataset.s}"][data-i="${s.itens.length - 1}"][data-k="qtde"]`); }
    if (add === 'servico') { f.servicos.push(novoServico()); return redesenharFoco(`[data-rs="serv"][data-s="${f.servicos.length - 1}"][data-k="descricao"]`); }
    if (add === 'frete') { const u = f.fretes[f.fretes.length - 1]; f.fretes.push({ descricao: '', qtde: '', valor: u?.valor ?? '' });
      return redesenharFoco(`[data-rs="frete"][data-i="${f.fretes.length - 1}"][data-k="qtde"]`); }
    if (add === 'desc') { f.descontos.push({ data: hojeIso(), descricao: 'Adiantamento', valor: '' });
      return redesenharFoco(`[data-rs="desc"][data-i="${f.descontos.length - 1}"][data-k="valor"]`); }
    if (del === 'item') { const s = f.servicos[+b.dataset.s]; s.itens.splice(+b.dataset.i, 1); if (!s.itens.length) s.itens.push({ qtde: '', descricao: 'Diárias', valor: '' }); return desenharEmissao(); }
    if (del === 'servico') { if (confirm('Tirar este serviço do recibo?')) { f.servicos.splice(+b.dataset.s, 1); desenharEmissao(); } return; }
    if (del === 'frete') { f.fretes.splice(+b.dataset.i, 1); return desenharEmissao(); }
    if (del === 'desc') { f.descontos.splice(+b.dataset.i, 1); return desenharEmissao(); }
    if (b.id === 'rsvIrCad' || b.id === 'rsvNovoPre') { ev.preventDefault(); est.cad = b.id === 'rsvNovoPre' ? { tipo: 'prestador' } : null; irPara('rsvCadastros'); return; }
    if (b.id === 'rsvGravar') return gravar();
    if (b.id === 'rsvPrevia') { const r = montarRecibo(); if (r) mostrarDoc([r]); return; }
    if (b.id === 'rsvCopiar') return escolherCopia();
    if (b.id === 'rsvLimpar') { if (confirm('Apagar o que está preenchido e começar um recibo novo?')) { est.form = novoForm(); est.editId = null; desenharEmissao(); } return; }
    if (b.id === 'rsvCancelarEd') { est.form = novoForm(); est.editId = null; desenharEmissao(); }
  });
}

function redesenharFoco(sel) {
  desenharEmissao();
  const el = $('telaRsvEmissao').querySelector(sel);
  if (el) { el.focus(); el.select?.(); }
}

/* Monta o registro a partir do formulário (sem gravar). */
function montarRecibo() {
  const f = est.form;
  const pag = parteDe(f.pagador_id), pre = parteDe(f.prestador_id);
  if (!pag) { avisar('Escolha quem paga.'); return null; }
  if (!pre) { avisar('Escolha o prestador (quem recebe).'); return null; }
  const base = limpo(f);
  if (!base.servicos.length && !base.fretes.length) { avisar('Lance pelo menos uma linha com quantidade e valor.'); return null; }
  const ant = est.editId ? reciboDe(est.editId) : null;
  const rec = {
    ...(ant ? { id: ant.id, numero: ant.numero, origem: ant.origem, criado_por: ant.criado_por, pago: ant.pago, pago_em: ant.pago_em, forma: ant.forma }
      : { numero: null, pago: false, pago_em: null, forma: null }),
    data: f.data || null, cidade: f.cidade || '', referencia: f.referencia || null,
    pagador_id: pag.id, prestador_id: pre.id,
    pagador: snapPagador(pag), prestador: snapPrestador(pre),
    servicos: base.servicos, fretes: base.fretes, descontos: base.descontos,
    ativo: true,
  };
  rec.total = contas(rec).total;
  return rec;
}

async function gravar() {
  const rec = montarRecibo();
  if (!rec) return;
  const editando = !!est.editId;
  if (!editando) { rec.numero = proximoNumero(); rec.criado_por = usuario(); rec.criado_em = new Date().toISOString(); }
  try {
    const salvo = await jd.salvar('rsRecibos', rec);
    avisar(`Recibo ${numTxt(rec.numero)} ${editando ? 'corrigido' : 'gravado'} — ${brl(rec.total)}.`, true);
    est.form = novoForm(); est.editId = null;
    desenharEmissao();
    mostrarDoc([reciboDe(salvo.id) || salvo]);
  } catch (e) { avisar('Não consegui gravar o recibo: ' + e.message); }
}

function paraForm(r, copia) {
  return {
    pagador_id: r.pagador_id || '', prestador_id: r.prestador_id || '',
    data: copia ? hojeIso() : (r.data || ''), cidade: r.cidade || 'São Gotardo - MG',
    referencia: copia ? '' : (r.referencia || ''),
    servicos: (r.servicos || []).length ? JSON.parse(JSON.stringify(r.servicos)) : [novoServico()],
    fretes: JSON.parse(JSON.stringify(r.fretes || [])),
    descontos: copia ? [] : JSON.parse(JSON.stringify(r.descontos || [])),
  };
}

function escolherCopia() {
  let d = $('dlgRsvCopiar');
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgRsvCopiar'; document.body.appendChild(d); }
  const lista = [...recibos()].sort((a, b) => (b.numero || 0) - (a.numero || 0)).slice(0, 40);
  d.innerHTML = `<form method="dialog" onsubmit="return false" class="rsv-dlg">
    <h3>Copiar de um recibo anterior</h3>
    <p class="dica">Traz quem paga, quem recebe, os serviços, as quantidades e os valores. Adiantamentos e referência ficam em branco.</p>
    <div class="rsv-lista-dlg">${lista.map(r => `<button type="button" class="rsv-op" data-copiar="${esc(r.id)}">
      <b>${numTxt(r.numero)}</b> · ${esc(brData(r.data) || 'sem data')} · ${esc(r.prestador?.nome || '')}<br>
      <span>${esc(descServicos(r))} — ${brl(r.total)}</span></button>`).join('') || '<p class="dc-sem">Nenhum recibo ainda.</p>'}</div>
    <div class="barra fim"><button class="btn" type="button" data-fechar>Cancelar</button></div></form>`;
  d.querySelector('[data-fechar]').onclick = () => d.close();
  d.querySelectorAll('[data-copiar]').forEach(b => b.onclick = () => {
    const r = reciboDe(b.dataset.copiar);
    est.form = paraForm(r, true); est.editId = null;
    d.close(); desenharEmissao();
    avisar(`Copiado de ${numTxt(r.numero)}. Confira as quantidades.`, true);
  });
  d.showModal();
}

const descServicos = r => {
  const ds = (r.servicos || []).map(s => s.descricao).filter(Boolean);
  if (!ds.length) return (r.servicos?.[0]?.itens?.[0]?.descricao) || (r.fretes?.length ? 'Fretes' : '—');
  return ds[0] + (ds.length > 1 ? ` + ${ds.length - 1} serviço(s)` : '');
};

/* ======== Recibos emitidos ======== */

function filtrados() {
  const F = est.filtro, b = F.busca.trim().toLowerCase();
  return recibos().filter(r =>
    (!F.prestador || r.prestador_id === F.prestador) &&
    (!F.pagador || r.pagador_id === F.pagador) &&
    (!F.ano || String(r.data || '').startsWith(F.ano)) &&
    (!F.situacao || (F.situacao === 'pago') === !!r.pago) &&
    (!b || [numTxt(r.numero), r.prestador?.nome, r.pagador?.nome, r.referencia, r.observacao,
      ...(r.servicos || []).flatMap(s => [s.descricao, ...(s.itens || []).map(i => i.descricao)])]
      .join(' ').toLowerCase().includes(b)))
    .sort((a, b2) => String(b2.data || '').localeCompare(String(a.data || '')) || (b2.numero || 0) - (a.numero || 0));
}

function desenharRecibos() {
  const F = est.filtro;
  const anos = [...new Set(recibos().map(r => String(r.data || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  const lista = filtrados();
  const tot = r2(lista.reduce((a, r) => a + Number(r.total || 0), 0));
  const aPagar = lista.filter(r => !r.pago), pagos = lista.filter(r => r.pago);
  const soma = ls => r2(ls.reduce((a, r) => a + Number(r.total || 0), 0));
  const pode = podeTela('rsvEmissao');
  const opc = (tipo, sel) => `<option value="">Todos</option>` + partes(tipo).map(p =>
    `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(tipo === 'pagador' ? rotuloPagador(p) : p.nome)}</option>`).join('');

  $('telaRsvRecibos').innerHTML = cabecalho('Recibos emitidos', 'Todos os recibos de serviço, com os da planilha antiga') + `
  <div class="jor-corpo">
   <div class="rsv-cards">
    <div class="rsv-card"><span>Recibos</span><b>${lista.length}</b></div>
    <div class="rsv-card"><span>Total</span><b>${brl(tot)}</b></div>
    <div class="rsv-card rsv-card-apagar"><span>A pagar · ${aPagar.length} recibo(s)</span><b>${brl(soma(aPagar))}</b></div>
    <div class="rsv-card"><span>Pago · ${pagos.length} recibo(s)</span><b>${brl(soma(pagos))}</b></div>
   </div>
   <div class="jor-barra rsv-filtros">
    <label class="campo">Prestador<select data-f="prestador">${opc('prestador', F.prestador)}</select></label>
    <label class="campo">Quem paga<select data-f="pagador">${opc('pagador', F.pagador)}</select></label>
    <label class="campo">Situação<select data-f="situacao">${[['', 'Todas'], ['apagar', 'A pagar'], ['pago', 'Pagos']].map(([v, t]) =>
      `<option value="${v}"${v === F.situacao ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="campo">Ano<select data-f="ano"><option value="">Todos</option>${anos.map(a => `<option${a === F.ano ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
    <label class="campo rsv-busca">Procurar<input type="search" data-f="busca" value="${esc(F.busca)}" placeholder="serviço, pivô, talhão, nº…"></label>
    <button class="btn" type="button" id="rsvCsv">Excel (CSV)</button>
   </div>
   ${lista.length ? `<table class="dc-planilha rsv-lista"><thead><tr><th>Nº</th><th>Data</th><th>Prestador</th><th>Quem paga</th><th>Serviço</th>
     <th class="ce">Total a receber</th><th class="ce">Situação</th><th></th></tr></thead><tbody>
     ${lista.map(r => `<tr><td><b>${numTxt(r.numero)}</b>${r.origem === 'planilha' ? ' <span class="tag neutra" title="Trazido da planilha antiga">planilha</span>' : ''}</td>
       <td>${esc(brData(r.data) || '—')}</td><td>${esc(r.prestador?.nome || '')}</td>
       <td>${esc(r.pagador?.nome || '')}<br><span class="dc-sem">${esc(local(r.pagador?.endereco))}</span></td>
       <td>${esc(descServicos(r))}</td>
       <td class="ce"><b${Number(r.total) < 0 ? ' class="jor-pend"' : ''}>${brl(r.total)}</b></td>
       <td class="ce">${tagSituacao(r)}</td>
       <td class="rsv-acoes">${pode ? `<button class="btn mini${r.pago ? '' : ' principal'}" data-pagar="${esc(r.id)}">${r.pago ? 'Pagamento' : 'Pagar'}</button>` : ''}<button class="btn mini" data-ver="${esc(r.id)}">Imprimir</button>
         ${pode ? `<button class="btn mini" data-editar="${esc(r.id)}">Corrigir</button><button class="btn mini" data-copia="${esc(r.id)}">Copiar</button>
         <button class="btn mini perigo" data-excluir="${esc(r.id)}" title="Cancelar o recibo">×</button>` : ''}</td></tr>`).join('')}</tbody>
     <tfoot><tr class="jor-total"><td colspan="5">Total — ${lista.length} recibo(s)</td><td class="ce">${brl(tot)}</td><td class="ce">${aPagar.length ? `a pagar ${brl(soma(aPagar))}` : ''}</td><td></td></tr></tfoot></table>`
     : '<div class="vazio">Nenhum recibo com esses filtros.</div>'}
   <p class="dc-sem jor-nota">"planilha" = recibo trazido da planilha antiga (as abas viraram RS-0001 a RS-0020, pela data).</p>
  </div>`;

  const tela = $('telaRsvRecibos');
  tela.querySelectorAll('[data-f]').forEach(el => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => {
    F[el.dataset.f] = el.value;
    const pos = el.selectionStart;
    desenharRecibos();
    if (el.tagName === 'INPUT') { const n = tela.querySelector('[data-f="busca"]'); n.focus(); try { n.setSelectionRange(pos, pos); } catch {} }
  }));
  tela.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => mostrarDoc([reciboDe(b.dataset.ver)]));
  tela.querySelectorAll('[data-editar]').forEach(b => b.onclick = () => {
    const r = reciboDe(b.dataset.editar);
    est.form = paraForm(r, false); est.editId = r.id; irPara('rsvEmissao');
  });
  tela.querySelectorAll('[data-copia]').forEach(b => b.onclick = () => {
    const r = reciboDe(b.dataset.copia);
    est.form = paraForm(r, true); est.editId = null; irPara('rsvEmissao');
    avisar(`Copiado de ${numTxt(r.numero)}. Confira as quantidades.`, true);
  });
  tela.querySelectorAll('[data-excluir]').forEach(b => b.onclick = async () => {
    const r = reciboDe(b.dataset.excluir);
    if (!confirm(`Cancelar o recibo ${numTxt(r.numero)} (${brl(r.total)})?\n\nEle sai da lista e dos totais. O número não é reaproveitado.`)) return;
    await jd.salvar('rsRecibos', { ...semBase(r), ativo: false });
    avisar(`Recibo ${numTxt(r.numero)} cancelado.`, true);
    desenharRecibos();
  });
  tela.querySelectorAll('[data-pagar]').forEach(b => b.onclick = () => abrirPagamento(reciboDe(b.dataset.pagar), desenharRecibos));
  $('rsvCsv').onclick = () => csv(lista);
}
const semBase = r => { const { _base, ...x } = r; return x; };

/* Registrar o pagamento: data, forma e observação. "Voltar para a pagar" desfaz. */
function abrirPagamento(r, depois) {
  if (!r) return;
  let d = $('dlgRsvPagar');
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgRsvPagar'; document.body.appendChild(d); }
  const forma = r.forma || (r.prestador?.pix ? 'Pix' : 'Pix');
  d.innerHTML = `<form method="dialog" onsubmit="return false">
    <h3>${r.pago ? 'Pagamento do' : 'Pagar o'} recibo ${numTxt(r.numero)}</h3>
    <p class="dica">${esc(r.prestador?.nome || '')} · <b>${brl(r.total)}</b> · ${esc(descServicos(r))}</p>
    <div class="grade">
      <label class="campo">Pago em<input type="date" id="rsvPgData" value="${esc(r.pago_em || hojeIso())}"></label>
      <div class="campo plena"><span>Como foi pago</span><div class="rsv-formas">${FORMAS.map(f =>
        `<label class="rsv-forma"><input type="radio" name="rsvPgForma" value="${f}"${f === forma ? ' checked' : ''}> ${f}</label>`).join('')}</div></div>
      ${r.prestador?.pix ? `<p class="dc-sem plena">Pix do prestador: <b>${esc(r.prestador.pix)}</b></p>` : ''}
    </div>
    <div class="barra entre">
      <span>${r.pago ? '<button class="btn perigo" type="button" id="rsvPgVoltar">Voltar para a pagar</button>' : ''}</span>
      <span><button class="btn" type="button" data-fechar>Cancelar</button>
      <button class="btn principal" type="button" id="rsvPgOk">${r.pago ? 'Salvar' : 'Marcar como pago'}</button></span></div></form>`;
  d.querySelector('[data-fechar]').onclick = () => d.close();
  $('rsvPgOk').onclick = async () => {
    const f = d.querySelector('[name="rsvPgForma"]:checked')?.value || null;
    const data = $('rsvPgData').value || hojeIso();
    try {
      await jd.salvar('rsRecibos', { ...semBase(reciboDe(r.id)), pago: true, pago_em: data, forma: f });
      d.close(); avisar(`${numTxt(r.numero)} pago em ${brData(data)}${f ? ' · ' + f : ''}.`, true); depois?.();
    } catch (e) { avisar('Não consegui salvar o pagamento: ' + e.message); }
  };
  $('rsvPgVoltar') && ($('rsvPgVoltar').onclick = async () => {
    await jd.salvar('rsRecibos', { ...semBase(reciboDe(r.id)), pago: false, pago_em: null, forma: null });
    d.close(); avisar(`${numTxt(r.numero)} voltou para a pagar.`, true); depois?.();
  });
  d.showModal();
}

function csv(lista) {
  const q = c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`;
  const v = n => fmt(n);
  const cols = ['Numero', 'Data', 'Prestador', 'Quem paga', 'Local', 'Servico', 'Servicos', 'Comissao', 'Fretes', 'Adiantamentos', 'Total a receber', 'Situacao', 'Pago em', 'Forma', 'Referencia'];
  const ls = lista.map(r => { const c = contas(r); return [numTxt(r.numero), brData(r.data), r.prestador?.nome, r.pagador?.nome, local(r.pagador?.endereco),
    (r.servicos || []).map(s => s.descricao).filter(Boolean).join(' | '), v(c.servicos), v(c.comissao), v(c.fretes), v(c.descontos), v(r.total), r.pago ? 'Pago' : 'A pagar', brData(r.pago_em), r.forma || '', r.referencia || '']; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + [cols, ...ls].map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'Recibos_de_servico.csv';
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ======== Por prestador (extrato) ======== */

function desenharExtrato() {
  const E = est.extrato;
  const pres = partes('prestador');
  if (!E.prestador) {
    const ult = [...recibos()].sort((a, b) => (b.numero || 0) - (a.numero || 0))[0];
    E.prestador = (ult && parteDe(ult.prestador_id)?.ativo !== false ? ult.prestador_id : '') || pres[0]?.id || '';
  }
  const p = parteDe(E.prestador);
  const lista = recibosDoExtrato();
  const c = somaContas(lista);
  $('telaRsvPrestador').innerHTML = cabecalho('Por prestador', 'Extrato do que cada prestador recebeu no período') + `
  <div class="jor-corpo">
   <div class="jor-barra rsv-filtros">
    <label class="campo">Prestador<select id="rsvExPre">${pres.map(x => `<option value="${esc(x.id)}"${x.id === E.prestador ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
    <label class="campo">De<input type="date" id="rsvExDe" value="${esc(E.de)}"></label>
    <label class="campo">Até<input type="date" id="rsvExAte" value="${esc(E.ate)}"></label>
    <button class="btn principal" type="button" id="rsvExImp"${lista.length ? '' : ' disabled'}>Imprimir extrato</button>
   </div>
   <div class="rsv-cards">
    <div class="rsv-card"><span>Recibos</span><b>${lista.length}</b></div>
    <div class="rsv-card"><span>Serviços + comissão</span><b>${brl(c.servicos + c.comissao)}</b></div>
    <div class="rsv-card"><span>Fretes</span><b>${brl(c.fretes)}</b></div>
    <div class="rsv-card"><span>Líquido do período</span><b>${brl(c.total)}</b></div>
    <div class="rsv-card rsv-card-apagar"><span>Ainda a pagar</span><b>${brl(lista.filter(r => !r.pago).reduce((a, r) => r2(a + Number(r.total || 0)), 0))}</b></div>
   </div>
   ${lista.length ? `<table class="dc-planilha"><thead><tr><th>Nº</th><th>Data</th><th>Quem paga</th><th>Serviço</th>
     <th class="ce">Serviços</th><th class="ce">Comissão</th><th class="ce">Fretes</th><th class="ce">Adiantamentos</th><th class="ce">Líquido</th><th class="ce">Situação</th></tr></thead><tbody>
     ${lista.map(r => { const k = contas(r); return `<tr><td>${numTxt(r.numero)}</td><td>${esc(brData(r.data) || '—')}</td>
       <td>${esc(r.pagador?.nome || '')} <span class="dc-sem">${esc(local(r.pagador?.endereco))}</span></td><td>${esc(descServicos(r))}</td>
       <td class="ce">${brl(k.servicos)}</td><td class="ce">${k.comissao ? brl(k.comissao) : '—'}</td><td class="ce">${k.fretes ? brl(k.fretes) : '—'}</td>
       <td class="ce">${k.descontos ? '− ' + brl(k.descontos) : '—'}</td><td class="ce"><b>${brl(r.total)}</b></td><td class="ce">${tagSituacao(r)}</td></tr>`; }).join('')}</tbody>
     <tfoot><tr class="jor-total"><td colspan="4">Total</td><td class="ce">${brl(c.servicos)}</td><td class="ce">${brl(c.comissao)}</td>
       <td class="ce">${brl(c.fretes)}</td><td class="ce">${c.descontos ? '− ' + brl(c.descontos) : '—'}</td><td class="ce">${brl(c.total)}</td><td></td></tr></tfoot></table>
     <h3 class="jor-h3">Quantidades no período</h3>${tabelaQuantidades(lista, 'dc-planilha')}`
     : '<div class="vazio">Nenhum recibo desse prestador no período.</div>'}
  </div>`;
  $('rsvExPre').onchange = e => { E.prestador = e.target.value; desenharExtrato(); };
  $('rsvExDe').onchange = e => { E.de = e.target.value; desenharExtrato(); };
  $('rsvExAte').onchange = e => { E.ate = e.target.value; desenharExtrato(); };
  $('rsvExImp').onclick = () => mostrarHTML(extratoHTML(p, lista));
}

function recibosDoExtrato() {
  const E = est.extrato;
  return recibos().filter(r => r.prestador_id === E.prestador &&
    (!E.de || (r.data && r.data >= E.de)) && (!E.ate || (r.data && r.data <= E.ate)))
    .sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')) || (a.numero || 0) - (b.numero || 0));
}
function somaContas(lista) {
  const z = { servicos: 0, comissao: 0, fretes: 0, descontos: 0, total: 0 };
  lista.forEach(r => { const c = contas(r); for (const k in z) z[k] = r2(z[k] + c[k]); });
  return z;
}
/* Soma por descrição + valor unitário: quantas diárias a quanto, quantas horas… */
function tabelaQuantidades(lista, cls) {
  const m = new Map();
  lista.forEach(r => (r.servicos || []).forEach(s => (s.itens || []).forEach(i => {
    const k = (i.descricao || '—') + '|' + Number(i.valor);
    const x = m.get(k) || { d: i.descricao || '—', v: Number(i.valor), q: 0 };
    x.q += Number(i.qtde) || 0; m.set(k, x);
  })));
  const ls = [...m.values()].sort((a, b) => a.d.localeCompare(b.d, 'pt-BR') || a.v - b.v);
  return `<table class="${cls}"><thead><tr><th>Descrição</th><th class="${cls === 'rel-tabela' ? 'rel-num' : 'ce'}">Qtde</th>
    <th class="${cls === 'rel-tabela' ? 'rel-num' : 'ce'}">Valor unitário</th><th class="${cls === 'rel-tabela' ? 'rel-num' : 'ce'}">Total</th></tr></thead><tbody>
    ${ls.map(x => `<tr><td>${esc(x.d)}</td><td class="${cls === 'rel-tabela' ? 'rel-num' : 'ce'}">${fmt(x.q, x.q % 1 ? 2 : 0)}</td>
      <td class="${cls === 'rel-tabela' ? 'rel-num' : 'ce'}">${brl(x.v)}</td><td class="${cls === 'rel-tabela' ? 'rel-num' : 'ce'}">${brl(x.q * x.v)}</td></tr>`).join('')}</tbody></table>`;
}

function extratoHTML(p, lista) {
  const c = somaContas(lista), E = est.extrato;
  const per = E.de || E.ate ? `${brData(E.de) || 'início'} a ${brData(E.ate) || 'hoje'}` : 'todo o período';
  return `<article class="rel rsd">
    <header class="rel-cabecalho"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo"><h1>Extrato de serviços prestados</h1><p>${esc(p?.nome || '')}${p?.cpf ? ' · CPF ' + esc(p.cpf) : ''}</p></div>
      <div class="rel-comp">período<strong>${esc(per)}</strong></div></header>
    <table class="rel-tabela"><thead><tr><th>Nº</th><th>Data</th><th>Quem paga</th><th>Serviço</th><th class="rel-num">Serviços</th>
      <th class="rel-num">Comissão</th><th class="rel-num">Fretes</th><th class="rel-num">Adiant.</th><th class="rel-num">Líquido</th><th>Situação</th></tr></thead><tbody>
      ${lista.map(r => { const k = contas(r); return `<tr><td>${numTxt(r.numero)}</td><td>${esc(brData(r.data) || '—')}</td>
        <td>${esc(r.pagador?.nome || '')}<br><span class="rel-mini">${esc(local(r.pagador?.endereco))}</span></td><td>${esc(descServicos(r))}</td>
        <td class="rel-num">${brl(k.servicos)}</td><td class="rel-num">${k.comissao ? brl(k.comissao) : '—'}</td>
        <td class="rel-num">${k.fretes ? brl(k.fretes) : '—'}</td><td class="rel-num">${k.descontos ? '− ' + brl(k.descontos) : '—'}</td>
        <td class="rel-num"><b>${brl(r.total)}</b></td><td>${r.pago ? `Pago${r.forma ? ' · ' + esc(r.forma) : ''}${r.pago_em ? '<br><span class="rel-mini">' + brData(r.pago_em) + '</span>' : ''}` : '<b class="rel-obs">A pagar</b>'}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="4">Total — ${lista.length} recibo(s)</td><td class="rel-num">${brl(c.servicos)}</td><td class="rel-num">${brl(c.comissao)}</td>
        <td class="rel-num">${brl(c.fretes)}</td><td class="rel-num">${c.descontos ? '− ' + brl(c.descontos) : '—'}</td><td class="rel-num">${brl(c.total)}</td><td></td></tr></tfoot></table>
    ${lista.some(r => !r.pago) ? `<p class="rel-obs"><b>Ainda a pagar: ${brl(lista.filter(r => !r.pago).reduce((a, r) => r2(a + Number(r.total || 0)), 0))}</b></p>` : ''}
    <div class="rel-secao">Quantidades no período</div>
    ${tabelaQuantidades(lista, 'rel-tabela')}
    <footer class="rel-rodape"><img src="img/lop-marca.png" alt="LOP"><span class="rel-lop">Inteligência para o agronegócio</span></footer>
  </article>`;
}

/* ======== Cadastros ======== */

function desenharCadastros() {
  const pode = podeTela('rsvEmissao') || podeTela('rsvCadastros');
  const bloco = (tipo, titulo) => {
    const ls = (jd.dados.rsPartes || []).filter(p => p.tipo === tipo)
      .sort((a, b) => (a.ativo === false) - (b.ativo === false) || a.nome.localeCompare(b.nome, 'pt-BR'));
    return `<div class="cartao"><div class="rsv-cab-cad"><h2>${titulo}</h2>
      ${pode ? `<button class="btn mini principal" data-novo="${tipo}">+ ${tipo === 'pagador' ? 'quem paga' : 'prestador'}</button>` : ''}</div>
      <table class="dc-planilha"><thead><tr><th>Nome</th><th>CPF</th>${tipo === 'pagador' ? '<th>Inscr. Produtor</th><th>Endereço</th>' : '<th>Pix</th>'}<th class="ce">Recibos</th><th></th></tr></thead><tbody>
      ${ls.map(p => `<tr class="${p.ativo === false ? 'rsv-inativo' : ''}"><td><b>${esc(p.nome)}</b>${p.ativo === false ? ' <span class="tag neutra">inativo</span>' : ''}</td><td>${esc(p.cpf || '')}</td>
        ${tipo === 'pagador' ? `<td>${esc(p.ie || '')}</td><td>${esc(p.endereco || '')}</td>` : `<td>${esc(p.pix || '')}</td>`}
        <td class="ce">${recibos().filter(r => r[tipo + '_id'] === p.id).length}</td>
        <td class="ce">${pode ? `<button class="btn mini" data-ed="${esc(p.id)}">Editar</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="dc-sem">Ninguém cadastrado.</td></tr>`}
      </tbody></table></div>`;
  };
  $('telaRsvCadastros').innerHTML = cabecalho('Cadastros do recibo', 'Quem paga (produtor) e quem recebe (prestador)') + `
  <div class="jor-corpo rsv-cads">${bloco('pagador', 'Quem paga')}${bloco('prestador', 'Prestadores')}
   <p class="dc-sem jor-nota">Mudar um cadastro não muda recibo já emitido: cada recibo guarda os dados do dia em que foi feito.</p></div>`;
  const tela = $('telaRsvCadastros');
  tela.querySelectorAll('[data-novo]').forEach(b => b.onclick = () => editarParte({ tipo: b.dataset.novo }));
  tela.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => editarParte(parteDe(b.dataset.ed)));
  if (est.cad) { const c = est.cad; est.cad = null; editarParte(c); }
}

function editarParte(p) {
  let d = $('dlgRsvParte');
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgRsvParte'; document.body.appendChild(d); }
  const pag = p.tipo === 'pagador';
  d.innerHTML = `<form method="dialog" onsubmit="return false">
    <h3>${p.id ? 'Editar' : 'Cadastrar'} ${pag ? 'quem paga' : 'prestador'}</h3>
    <div class="grade">
      <label class="campo plena">Nome<input id="rsvPNome" value="${esc(p.nome || '')}" placeholder="${pag ? 'Ex.: Massato Sakuma' : 'Ex.: José Dalmo Ferreira'}"></label>
      <label class="campo">CPF / CNPJ<input id="rsvPCpf" value="${esc(p.cpf || '')}"></label>
      ${pag ? `<label class="campo">Inscr. Produtor<input id="rsvPIe" value="${esc(p.ie || '')}"></label>
        <label class="campo plena">Endereço (sai no recibo)<input id="rsvPEnd" value="${esc(p.endereco || '')}" placeholder="Faz. ... - S/N - Zona Rural - Cidade - MG  Cep: ..."></label>`
      : `<label class="campo">Chave Pix<input id="rsvPPix" value="${esc(p.pix || '')}"></label>`}
    </div>
    <div class="aviso erro" id="rsvPErro" hidden></div>
    <div class="barra entre">
      <span>${p.id ? `<button class="btn ${p.ativo === false ? '' : 'perigo'}" type="button" id="rsvPAtivo">${p.ativo === false ? 'Reativar' : 'Inativar'}</button>` : ''}</span>
      <span><button class="btn" type="button" data-fechar>Cancelar</button>
      <button class="btn principal" type="button" id="rsvPOk">Salvar</button></span></div></form>`;
  d.querySelector('[data-fechar]').onclick = () => d.close();
  $('rsvPOk').onclick = async () => {
    const nome = $('rsvPNome').value.trim();
    if (nome.length < 3) { $('rsvPErro').textContent = 'Escreva o nome.'; $('rsvPErro').hidden = false; return; }
    const reg = { ...(p.id ? semBase(parteDe(p.id) || p) : { ativo: true }), tipo: p.tipo, nome,
      cpf: $('rsvPCpf').value.trim() || null,
      ...(pag ? { ie: $('rsvPIe').value.trim() || null, endereco: $('rsvPEnd').value.trim() || null } : { pix: $('rsvPPix').value.trim() || null }) };
    try {
      const s = await jd.salvar('rsPartes', reg);
      d.close(); avisar(`${nome} salvo.`, true);
      if (est.form && !p.id) { if (pag) est.form.pagador_id = est.form.pagador_id || s.id; else est.form.prestador_id = s.id; }
      desenharCadastros();
    } catch (e) { $('rsvPErro').textContent = 'Não consegui salvar: ' + e.message; $('rsvPErro').hidden = false; }
  };
  $('rsvPAtivo') && ($('rsvPAtivo').onclick = async () => {
    await jd.salvar('rsPartes', { ...semBase(parteDe(p.id)), ativo: p.ativo === false });
    d.close(); desenharCadastros();
  });
  d.showModal(); $('rsvPNome').focus();
}

/* ======== Impressão ======== */

function mostrarDoc(lista) { mostrarHTML(null, lista); }

function mostrarHTML(html, recs) {
  const alvo = $('jorImpressao');
  const m = modelo();
  const corpo = () => recs ? recs.map(r => m === 'detalhado' ? reciboDetalhado(r) : reciboPlanilha(r)).join('') : html;
  alvo.innerHTML = `<div class="rel-barra-tela">
      ${recs ? `<span class="rsv-modelos">Modelo:
        <button class="btn mini${m === 'planilha' ? ' principal' : ''}" type="button" data-modelo="planilha">Igual à planilha</button>
        <button class="btn mini${m === 'detalhado' ? ' principal' : ''}" type="button" data-modelo="detalhado">Detalhado</button></span>` : ''}
      <button class="btn principal" type="button" data-rsv-imprimir>Imprimir / salvar em PDF</button>
      <button class="btn mini" type="button" data-rsv-fechar>Fechar prévia</button></div>` + corpo();
  alvo.querySelectorAll('[data-modelo]').forEach(b => b.onclick = () => { setModelo(b.dataset.modelo); mostrarHTML(html, recs); });
  alvo.querySelector('[data-rsv-imprimir]').onclick = () => {
    caberNaFolha(alvo);
    document.body.classList.add('jor-imprimindo');
    const soltar = () => { document.body.classList.remove('jor-imprimindo'); removeEventListener('afterprint', soltar); };
    addEventListener('afterprint', soltar);
    print();
    setTimeout(soltar, 3000);
  };
  alvo.querySelector('[data-rsv-fechar]').onclick = () => { alvo.hidden = true; alvo.innerHTML = ''; };
  alvo.hidden = false;
  caberNaFolha(alvo);
  alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* Uma folha só (18/12/2026, pedido dele): mede a altura do recibo na tela e,
   se passar da A4, encolhe tudo por igual na impressão (--rsv-zoom). A medida
   usa a classe .rsv-medir, que copia a margem e a letra do papel. */
function caberNaFolha(alvo) {
  const pxMm = 96 / 25.4, folha = 297 * pxMm;
  alvo.classList.add('rsv-medir');   // mede com a margem e a letra do papel
  alvo.querySelectorAll('.rsp, .rsd').forEach(el => {
    el.style.removeProperty('--rsv-zoom');
    const h = el.getBoundingClientRect().height;
    // Nunca menos de 85%: a letra continua legível (recibo maior que isso
    // passa para a segunda folha em vez de virar letra miúda).
    const z = Math.max(0.85, Math.min(1, (folha - 4 * pxMm) / h));
    if (z < 1) el.style.setProperty('--rsv-zoom', z.toFixed(3));
    // Não coube nem em 85%: deixa correr para a segunda folha (nada cortado).
    el.classList.toggle('rsv-longo', (folha - 4 * pxMm) / h < 0.85);
  });
  alvo.classList.remove('rsv-medir');
}

const q2 = v => fmt(v, 2);

/* Modelo 1 — igual à planilha. Blocos sem linhas não saem. */
export function reciboPlanilha(r) {
  const c = contas(r);
  const pg = r.pagador || {}, pr = r.prestador || {};
  const fretesComDesc = (r.fretes || []).some(f => f.descricao);
  const soAdiant = (r.descontos || []).every(d => /^adiantamento$/i.test(d.descricao || ''));
  const servico = s => `<table class="rsp-tab">
      <tr class="rsp-tit"><td colspan="5">DESCRIÇÃO SERVIÇO:&nbsp;&nbsp;&nbsp; ${esc(s.descricao)}</td></tr>
      <tr class="rsp-th"><th class="c">QTDE</th><th class="c">DESCRIÇÃO</th><th class="c" colspan="2">VALOR UNITÁRIO</th><th class="r">VALOR TOTAL</th></tr>
      ${(s.itens || []).map(i => `<tr><td class="c">${q2(i.qtde)}</td><td class="c">${esc(i.descricao)}</td><td class="rs">R$</td>
        <td class="r">${q2(i.valor)}</td><td class="r">R$ ${q2((Number(i.qtde) || 0) * (Number(i.valor) || 0))}</td></tr>`).join('')}
      <tr class="rsp-tot"><td colspan="2" class="c">TOTAL SERVIÇOS:</td><td class="rs">R$</td><td></td><td class="r">${q2(totalItens(s))}</td></tr>
      ${Number(s.comissao) ? `<tr class="rsp-com"><td colspan="2" class="c">COMISSÃO ${fmt(s.comissao, Number(s.comissao) % 1 ? 1 : 0)} %</td><td class="rs">R$</td><td></td><td class="r">${q2(comissaoDe(s))}</td></tr>` : ''}
    </table>`;
  return `<article class="rsp">
    <div class="rsp-cab"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios"><h1>RECIBO PAGAMENTO SERVIÇOS</h1><div class="rsp-num">Nº ${numTxt(r.numero)}</div></div>
    <div class="rsp-pg">Recebi(emos) de: <b>${esc(pg.nome)}</b></div>
    <div class="rsp-l2"><div>CPF: <b>${esc(pg.cpf)}</b></div><div>Inscr. Produtor: <b>${esc(pg.ie)}</b></div></div>
    <div class="rsp-end">Endereço: <b>${esc(pg.endereco)}</b></div>
    <div class="rsp-imp">A Importância de: ${esc(extenso(c.total))}</div>
    ${(r.servicos || []).map(servico).join('')}
    ${(r.fretes || []).length ? `<table class="rsp-tab rsp-fr">
      <tr class="rsp-tit"><td colspan="${fretesComDesc ? 5 : 4}" class="c">FRETES</td></tr>
      <tr class="rsp-th">${fretesComDesc ? '<th>DESCRIÇÃO</th>' : ''}<th class="c">QTDE</th><th class="c" colspan="2">VALOR UNITÁRIO</th><th class="r">VALOR TOTAL</th></tr>
      ${r.fretes.map(f => `<tr>${fretesComDesc ? `<td>${esc(f.descricao)}</td>` : ''}<td class="c">${q2(f.qtde)}</td><td class="rs">R$</td><td class="r">${q2(f.valor)}</td>
        <td class="r">R$ ${q2(f.qtde * f.valor)}</td></tr>`).join('')}
      <tr class="rsp-tot"><td colspan="${fretesComDesc ? 4 : 3}" class="c">Total Fretes</td><td class="r">R$ ${q2(c.fretes)}</td></tr></table>` : ''}
    ${(r.descontos || []).length ? `<table class="rsp-tab rsp-ad">
      <tr class="rsp-tit"><td colspan="4" class="c">${soAdiant ? 'Adiantamento' : 'Adiantamentos e descontos'}</td></tr>
      <tr class="rsp-th"><th class="c">Data</th><th>${soAdiant ? '' : 'Descrição'}</th><th></th><th class="r">Valor</th></tr>
      ${r.descontos.map(d => `<tr><td class="c">${esc(brData(d.data))}</td><td>${soAdiant ? '' : esc(d.descricao)}</td><td class="rs">R$</td><td class="r">${q2(d.valor)}</td></tr>`).join('')}
      <tr class="rsp-tot"><td class="c">TOTAL</td><td></td><td class="rs">R$</td><td class="r">${q2(c.descontos)}</td></tr></table>` : ''}
    <div class="rsp-final"><span>TOTAL Á RECEBER</span><span>R$</span><span>${q2(c.total)}</span></div>
    ${r.referencia ? `<div class="rsp-ref">${esc(r.referencia)}</div>` : ''}
    <div class="rsp-data">DATA: ${esc(brData(r.data) || '____/____/________')} &nbsp; ${esc(r.cidade || '')}</div>
    <div class="rsp-ass">${esc(pr.nome)}<br>CPF: ${esc(pr.cpf)}</div>
    ${pr.pix ? `<div class="rsp-pix">Pix: ${esc(pr.pix)}</div>` : ''}
    <div class="rsp-pe"><img src="img/lop-marca.png" alt="LOP"></div>
  </article>`;
}

/* Modelo 2 — detalhado (proposta 18/12/2026): as mesmas contas, mais claras
   para quem recebe — base da comissão à vista, resumo do pagamento com o
   líquido, declaração de quitação e assinatura de quem conferiu. */
export function reciboDetalhado(r) {
  const c = contas(r);
  const pg = r.pagador || {}, pr = r.prestador || {};
  const tabServ = s => `<div class="rsd-sec">${esc(s.descricao || 'Serviço')}</div>
    <table class="rel-tabela rsd-tab"><thead><tr><th class="rel-num" style="width:16%">Qtde</th><th>Descrição</th>
      <th class="rel-num" style="width:20%">Valor unitário</th><th class="rel-num" style="width:20%">Total</th></tr></thead><tbody>
      ${(s.itens || []).map(i => `<tr><td class="rel-num">${fmt(i.qtde, Number(i.qtde) % 1 ? 2 : 0)}</td><td>${esc(i.descricao)}</td>
        <td class="rel-num">${brl(i.valor)}</td><td class="rel-num">${brl((Number(i.qtde) || 0) * (Number(i.valor) || 0))}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Subtotal do serviço</td><td class="rel-num">${brl(totalItens(s))}</td></tr>
      ${Number(s.comissao) ? `<tr class="rsd-com"><td colspan="3">Comissão do turmeiro — ${fmt(s.comissao, Number(s.comissao) % 1 ? 1 : 0)}% sobre ${brl(totalItens(s))}</td><td class="rel-num">${brl(comissaoDe(s))}</td></tr>` : ''}</tfoot></table>`;
  return `<article class="rel rsd">
    <header class="rsd-topo"><img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <h1>Recibo de Pagamento de Serviços</h1>
      <div class="rsd-num"><b>${numTxt(r.numero)}</b><span>${esc(r.cidade || '')}${r.data ? ', ' + esc(brData(r.data)) : ''}</span></div></header>
    <table class="rsd-quem"><tbody>
      <tr><th>Pagador</th><td><b>${esc(pg.nome)}</b> · CPF ${esc(pg.cpf || '—')} · Inscr. Produtor ${esc(pg.ie || '—')}<br><span>${esc(pg.endereco || '')}</span></td></tr>
      <tr><th>Prestador</th><td><b>${esc(pr.nome)}</b> · CPF ${esc(pr.cpf || '—')}${pr.pix ? ' · Pix ' + esc(pr.pix) : ''}</td></tr>
    </tbody></table>
    ${(r.servicos || []).map(tabServ).join('')}
    ${(r.fretes || []).length ? `<div class="rsd-sec">Fretes</div><table class="rel-tabela rsd-tab"><thead><tr><th class="rel-num" style="width:16%">Qtde</th><th>Descrição</th>
      <th class="rel-num" style="width:20%">Valor unitário</th><th class="rel-num" style="width:20%">Total</th></tr></thead><tbody>
      ${r.fretes.map(f => `<tr><td class="rel-num">${fmt(f.qtde, f.qtde % 1 ? 2 : 0)}</td><td>${esc(f.descricao || 'Frete')}</td><td class="rel-num">${brl(f.valor)}</td><td class="rel-num">${brl(f.qtde * f.valor)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total de fretes</td><td class="rel-num">${brl(c.fretes)}</td></tr></tfoot></table>` : ''}
    ${(r.descontos || []).length ? `<div class="rsd-sec">Adiantamentos e descontos já pagos</div><table class="rel-tabela rsd-tab"><thead><tr><th style="width:16%">Data</th><th>Descrição</th><th class="rel-num" style="width:20%">Valor</th></tr></thead><tbody>
      ${r.descontos.map(d => `<tr><td>${esc(brData(d.data) || '—')}</td><td>${esc(d.descricao)}</td><td class="rel-num">${brl(d.valor)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="2">Total já adiantado</td><td class="rel-num">${brl(c.descontos)}</td></tr></tfoot></table>` : ''}
    <div class="rsd-resumo">
      <div class="rsd-contas">
        <div><span>Serviços</span><b>${brl(c.servicos)}</b></div>
        ${c.comissao ? `<div><span>(+) Comissão</span><b>${brl(c.comissao)}</b></div>` : ''}
        ${c.fretes ? `<div><span>(+) Fretes</span><b>${brl(c.fretes)}</b></div>` : ''}
        ${c.descontos ? `<div><span>(−) Adiantamentos</span><b>${brl(c.descontos)}</b></div>` : ''}
      </div>
      <div class="rsd-liq"><span>Líquido a receber</span><b>${brl(c.total)}</b><em>${esc(extenso(c.total))}</em></div>
    </div>
    ${r.referencia ? `<p class="rsd-ref"><b>Referência:</b> ${esc(r.referencia)}</p>` : ''}
    <p class="rsd-decl">Declaro que recebi de <b>${esc(pg.nome)}</b> a importância líquida de <b>${brl(c.total)}</b>
      (${esc(extenso(c.total).toLowerCase())}), referente aos serviços discriminados acima${c.descontos ? ', já descontados os adiantamentos recebidos' : ''}${r.pago && r.forma ? (r.forma === 'Pix' && pr.pix ? `, paga por Pix na chave ${esc(pr.pix)}` : `, paga em ${esc(r.forma.toLowerCase())}`) : (pr.pix ? `, a ser paga por Pix na chave ${esc(pr.pix)}` : '')},
      e dou plena quitação dos valores deste recibo.</p>
    <div class="rel-assinaturas rsd-ass">
      <div class="rel-assina"><span></span><small>${esc(pr.nome)} · CPF ${esc(pr.cpf || '')}<br>Prestador</small></div>
      <div class="rel-assina"><span></span><small>Conferido por<br>SAKUMA Agronegócios</small></div>
    </div>
    <footer class="rel-rodape"><img src="img/lop-marca.png" alt="LOP"><span class="rel-lop">Inteligência para o agronegócio</span></footer>
  </article>`;
}

export function ligarRecibosServico(navegar, aviso) {
  if (navegar) irPara = navegar;
  if (aviso) avisar = aviso;
}
