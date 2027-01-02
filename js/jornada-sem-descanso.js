// jornada-sem-descanso.js — DP › Gestão de jornada › Quem não descansou (02/01/2027)
//
// Pedido do Guilherme: ver quem não descansou no mês. Uma linha por pessoa, com
// a maior sequência de dias trabalhados, os descansos e o mês dia a dia; e o
// aviso no Painel do DP de quem já está há 6 dias ou mais sem descansar.
// Só consulta: nada aqui grava.
//
// Cada dia é um destes:
//   T trabalhou    boletim com horário, ou "Entregou" em Boletins diários
//   D descansou    "Descanso" marcado, ou sábado/domingo/feriado sem trabalho
//   F faltou · A atestado, férias ou afastado: param a sequência, não são descanso
//   N sem registro dia de semana sem nada, e tudo depois do último registro da
//                  pessoa (o boletim pode não ter chegado): também para a sequência

import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const curto = s => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const menor = (a, b) => a < b ? a : b;

export const LIMITE = 7;     // 7 dias seguidos = semana sem descanso
export const AVISO = 6;      // o Painel avisa antes do sétimo dia
const ATRAS = 120;           // quantos dias antes do mês a sequência é procurada
const FRESCO = 10;           // aviso só com registro recente
const NOMES = { T: 'trabalhou', D: 'descansou', F: 'faltou', A: 'atestado, férias ou afastado', N: 'sem registro' };

/* ---------------- conta (pura) ---------------- */

/**
 * Situação de cada dia entre `ini` e `fim`.
 *   trabalhados, faltas, atestados  Set de datas (Gestão de jornada)
 *   marcas                          { data: situação } de Boletins diários
 */
export function diasDe({ ini, fim, trabalhados, faltas, atestados, marcas, ehFeriado, admissao }) {
  let ultimo = '';
  for (const d of [...trabalhados, ...faltas, ...atestados, ...Object.keys(marcas).filter(d => marcas[d] !== 'nao_entregou')]) if (d > ultimo) ultimo = d;
  const saida = {};
  for (let d = ini; d <= fim; d = escala.somar(d, 1)) {
    const m = marcas[d];
    saida[d] = admissao && d < admissao ? 'N'
      : trabalhados.has(d) ? 'T'
      : faltas.has(d) || m === 'faltou' ? 'F'
      : atestados.has(d) || ['atestado', 'ferias', 'afastado'].includes(m) ? 'A'
      : m === 'folga' ? 'D'
      : m === 'entregou' || m === 'correcao' ? 'T'
      : m === 'nao_entregou' || d > ultimo ? 'N'
      : escala.fimDeSemana(d) || ehFeriado(d) ? 'D' : 'N';
  }
  return saida;
}

/** Sequências de dias trabalhados: [{ ini, fim, n }]. */
export function sequencias(dias) {
  const out = [];
  for (const d of Object.keys(dias).sort()) {
    if (dias[d] !== 'T') continue;
    const u = out[out.length - 1];
    if (u && escala.somar(u.fim, 1) === d) { u.fim = d; u.n++; } else out.push({ ini: d, fim: d, n: 1 });
  }
  return out;
}

/* ---------------- leitura ---------------- */

async function levantar(ini, fim) {
  const [bols, marcas] = await Promise.all([jd.boletinsComTipo(ini, fim), jd.marcasDoPeriodo(ini, fim)]);
  const codigo = new Map(jd.dados.tipos.map(t => [t.id, t.codigo]));
  const por = new Map();
  const de = fid => por.get(fid) || por.set(fid, { trabalhados: new Set(), faltas: new Set(), atestados: new Set(), marcas: {} }).get(fid);
  for (const b of bols) {
    if (b.situacao === 'cancelado') continue;
    const c = codigo.get(b.tipo_id), p = de(b.funcionario_id);
    if (c === 'FALTA' || c === 'FALTAJ') p.faltas.add(b.data_fato);
    else if (c === 'ATESTADO') p.atestados.add(b.data_fato);
    else if (b.hora_ini) p.trabalhados.add(b.data_fato);
  }
  for (const m of marcas) de(m.funcionario_id).marcas[m.data] = m.situacao;
  return jd.pessoasDp().filter(f => jd.vinculoDe(f.id)).map(f => {
    const u = jd.unidadeDe(jd.vinculoDe(f.id)), mun = jd.fazendaDe(u)?.municipio;
    const dias = diasDe({ ini, fim, ...de(f.id), admissao: (f.admissao || '').slice(0, 10),
      ehFeriado: d => !!jd.feriadoEm(d, mun, u?.destino_id) });
    return { f, destino: u?.destino_id || null, dias, seqs: sequencias(dias) };
  });
}

/* ---------------- aviso do Painel ---------------- */

let avisoPronto = null, avisoBuscando = false;

/** Quem está há AVISO dias ou mais sem descansar, até o último registro.
    Devolve null enquanto busca; `aoChegar` redesenha o Painel. */
export function resumoPainel(aoChegar) {
  if (avisoPronto && Date.now() - avisoPronto.em < 120000) return avisoPronto.lista;
  if (!avisoBuscando) {
    avisoBuscando = true;
    const h = hoje();
    levantar(escala.somar(h, -ATRAS), h).then(ls => {
      avisoPronto = { em: Date.now(), lista: ls.filter(l => (l.f.situacao || 'ATIVO') === 'ATIVO').map(l => {
        const s = l.seqs[l.seqs.length - 1];
        // Ainda valendo: depois dela não há descanso, falta nem atestado, só dia sem registro.
        const aberta = s && s.n >= AVISO && s.fim >= escala.somar(h, -FRESCO)
          && Object.keys(l.dias).every(d => d <= s.fim || l.dias[d] === 'N');
        return aberta ? { nome: l.f.nome, n: s.n, fim: s.fim } : null;
      }).filter(Boolean).sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR')) };
      aoChegar();
    }).catch(() => { avisoPronto = { em: Date.now(), lista: [] }; }).finally(() => { avisoBuscando = false; });
  }
  return avisoPronto?.lista || null;
}

/* ---------------- tela ---------------- */

const est = { busca: '', dp: '', so7: false, vez: 0 };

export async function desenharSemDescanso({ competencia, cabecalho, aviso, verLancamentos, mostrar }) {
  const alvo = $('telaJorSemDescanso'), vez = ++est.vez;
  const ini = competencia.slice(0, 7) + '-01';
  const fimMes = escala.somar(escala.somar(ini, 31).slice(0, 7) + '-01', -1);
  const topo = cabecalho('Quem não descansou', 'Dias trabalhados seguidos e descansos de cada funcionário no mês');
  alvo.innerHTML = topo + '<div class="jor-corpo"><div class="vazio">Calculando os descansos do mês…</div></div>';
  let todas;
  // Uma semana além do mês: o registro seguinte confirma o descanso do último fim de semana.
  try { todas = await levantar(escala.somar(ini, -ATRAS), menor(escala.somar(fimMes, 7), ini > hoje() ? escala.somar(fimMes, 7) : hoje())); }
  catch (e) {
    if (vez === est.vez) alvo.innerHTML = topo + '<div class="jor-corpo"><div class="vazio">Não consegui buscar os lançamentos. Confira a internet e abra a tela de novo.</div></div>';
    return;
  }
  if (vez !== est.vez) return;                       // trocou de mês no meio
  const dias = []; for (let d = ini; d <= fimMes; d = escala.somar(d, 1)) dias.push(d);

  const linhas = [], sem = [];
  for (const l of todas) {
    const q = k => dias.filter(d => l.dias[d] === k).length;
    if (!q('T')) { if ((l.f.situacao || 'ATIVO') === 'ATIVO' && (l.f.admissao || '').slice(0, 10) <= fimMes) sem.push(l); continue; }
    // A maior que passou pelo mês, contada inteira (com os dias de antes).
    const maior = l.seqs.filter(s => s.ini <= fimMes && s.fim >= ini).sort((a, b) => b.n - a.n || b.fim.localeCompare(a.fim))[0];
    linhas.push({ ...l, maior, desc: q('D'), semReg: dias.filter(d => l.dias[d] === 'N' && d >= (l.f.admissao || '').slice(0, 10)).length,
      dom: dias.filter(d => escala.dow(d) === 0 && l.dias[d] === 'T').length });
  }
  linhas.sort((a, b) => b.maior.n - a.maior.n || a.desc - b.desc || a.f.nome.localeCompare(b.f.nome, 'pt-BR'));
  const destinos = jd.destinosDp();
  if (est.dp && !destinos.some(d => d.id === est.dp)) est.dp = '';
  const nomeDp = id => jd.dados.destinos.find(d => d.id === id)?.nome || '—';
  const corte = escala.somar(ini, -ATRAS);           // sequência que começa aqui pode ser maior
  const visiveis = () => linhas.filter(l => (!est.dp || l.destino === est.dp) && (!est.so7 || l.maior.n >= LIMITE)
    && l.f.nome.toLowerCase().includes(est.busca.toLowerCase()));
  const faixa = l => `<span class="sd-faixa" role="img" aria-label="${l.desc} descanso(s) no mês">${dias.map(d =>
    `<i class="sd-${l.dias[d] || 'N'}${escala.fimDeSemana(d) ? ' fds' : ''}" title="${curto(d)} ${NOMES[l.dias[d] || 'N']}"></i>`).join('')}</span>`;
  const tag = n => `<span class="sd-tag ${n >= 15 ? 'forte' : n >= LIMITE ? 'medio' : ''}">${n} dia${n > 1 ? 's' : ''}</span>`;
  const periodo = s => `${s.ini <= corte ? 'antes de ' : ''}${curto(s.ini)} a ${curto(s.fim)}`;
  const regua = `<span class="sd-faixa sd-regua">${dias.map(d => `<i>${+d.slice(8) % 5 === 0 || d === ini ? +d.slice(8) : ''}</i>`).join('')}</span>`;
  const tabela = (ls, imp) => `<table class="${imp ? 'rel-tabela rel-tabela-dp' : 'dc-planilha'} sd-tab"><thead><tr><th>Funcionário</th><th class="ce">DP</th>
      <th class="ce">Maior sequência<br>sem descanso</th><th class="ce">Descansos<br>no mês</th><th class="ce">Domingos<br>trabalhados</th><th>Dia a dia${regua}</th></tr></thead><tbody>
    ${ls.map(l => `<tr><td>${imp ? esc(l.f.nome) : `<button type="button" class="jor-pt-nome" data-sd-func="${l.f.id}" title="Ver os lançamentos">${esc(l.f.nome)}</button>`}</td>
      <td class="ce">${esc(nomeDp(l.destino))}</td><td class="ce">${tag(l.maior.n)}<small>${periodo(l.maior)}</small></td>
      <td class="ce"><b>${l.desc}</b></td><td class="ce">${l.dom || '—'}</td><td>${faixa(l)}</td></tr>`).join('')}</tbody></table>`;
  const legenda = `<div class="sd-leg">${['T', 'D', 'F', 'A', 'N'].map(k => `<span><i class="sd-${k}"></i>${NOMES[k]}</span>`).join('')}</div>`;
  const nota = 'A sequência conta os dias trabalhados desde o mês anterior. Falta e atestado param a sequência, mas não são descanso. Sem registro: dia de semana sem lançamento, ou depois do último boletim da pessoa.';

  const miolo = () => {
    const ls = visiveis(), base = linhas.filter(l => !est.dp || l.destino === est.dp);
    const c = (v, r, t = '') => `<div class="jor-cartao ${t}"><b>${esc(v)}</b><span>${esc(r)}</span></div>`;
    const n7 = base.filter(l => l.maior.n >= LIMITE).length, n15 = base.filter(l => l.maior.n >= 15).length;
    const semReg = base.reduce((t, l) => t + l.semReg, 0), fora = sem.filter(l => !est.dp || l.destino === est.dp);
    $('sdMiolo').innerHTML = `<div class="jor-cartoes">
        ${c(n7, '7 DIAS SEGUIDOS OU MAIS', n7 ? 'alerta' : 'ok')}${c(n15, '15 DIAS SEGUIDOS OU MAIS', n15 ? 'alerta' : 'ok')}
        ${c(base.filter(l => !l.desc).length, 'NENHUM DESCANSO NO MÊS')}${c(semReg, 'DIAS SEM REGISTRO', semReg ? 'pendente' : 'ok')}</div>
      ${legenda}
      ${ls.length ? `<div class="jor-rolar">${tabela(ls)}</div>` : '<div class="vazio">Ninguém com esse filtro.</div>'}
      <p class="dc-sem jor-nota">${nota}${fora.length ? ` Sem dia trabalhado lançado no mês: ${fora.map(l => esc(l.f.nome)).sort((a, b) => a.localeCompare(b, 'pt-BR')).join(', ')}.` : ''}</p>`;
    alvo.querySelectorAll('[data-sd-func]').forEach(b => b.addEventListener('click', () => verLancamentos(b.dataset.sdFunc)));
  };

  alvo.innerHTML = topo + `<div class="jor-corpo"><div class="jor-barra">
      <input type="search" id="sdBusca" placeholder="Buscar funcionário" value="${esc(est.busca)}">
      ${destinos.length > 1 ? `<select id="sdDp" aria-label="DP"><option value="">Todos os DP</option>${destinos.map(d => `<option value="${d.id}" ${est.dp === d.id ? 'selected' : ''}>${esc(d.nome)}</option>`).join('')}</select>` : ''}
      <label class="sd-so7"><input type="checkbox" id="sdSo7" ${est.so7 ? 'checked' : ''}> Só quem passou de 6 dias</label>
      <button class="btn mini" type="button" id="sdImprimir">Imprimir</button></div>
    <div id="sdMiolo"></div></div>`;
  miolo();
  $('sdBusca').addEventListener('input', ev => { est.busca = ev.target.value; miolo(); });
  $('sdDp')?.addEventListener('change', ev => { est.dp = ev.target.value; miolo(); });
  $('sdSo7').addEventListener('change', ev => { est.so7 = ev.target.checked; miolo(); });
  $('sdImprimir').addEventListener('click', () => {
    const ls = visiveis();
    if (!ls.length) { aviso('Ninguém com esse filtro para imprimir.'); return; }
    mostrar({ corpo: legenda + tabela(ls, true) + `<p class="rel-nota">${nota}</p>`, destino: { nome: est.dp ? nomeDp(est.dp) : 'Todos os DP' } });
  });
}

export const limparSemDescanso = () => { Object.assign(est, { busca: '', dp: '', so7: false }); est.vez++; avisoPronto = null;
  if ($('telaJorSemDescanso')) $('telaJorSemDescanso').innerHTML = ''; };
