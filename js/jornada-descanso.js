// jornada-descanso.js — descansos da semana (23/12/2026)
//
// 1. acertarSemana(): quando um Descanso é marcado/desmarcado em Boletins
//    diários, ou um boletim da semana muda, recalcula o sábado e o domingo
//    daquela pessoa — só os lançamentos EM ABERTO; fechado não muda.
// 2. desenharDescansos(): tela DP › Gestão de jornada › Descansos da semana.
//
// As regras moram em jornada-escala.js (puro) e o cálculo em jornada-motor.js.

import { estado } from './store.js';
import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';
import { apurarDia, minParaDecimal } from './jornada-motor.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const br = s => s.split('-').reverse().join('/');
const curto = s => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const hh = m => minParaDecimal(m || 0).toFixed(2).replace('.', ',');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const CAMPOS = [['minTrabalhados', 'min_trabalhados'], ['minPrevistos', 'min_previstos'], ['minExtra50', 'min_extra_50'],
  ['minExtra100', 'min_extra_100'], ['minDeficit', 'min_deficit'], ['minNoturnos', 'min_noturnos'],
  ['minIntervaloSuprimido', 'min_intervalo_suprimido']];

function entrada(fid, data, boletins, descanso) {
  const v = jd.vinculoDe(fid), u = jd.unidadeDe(v), tipo = jd.dados.tipos.find(t => t.id === boletins[0]?.tipo_id);
  return {
    data,
    boletins: boletins.map(b => ({ numero: b.numero, ini: b.hora_ini?.slice(0, 5), fim: b.hora_fim?.slice(0, 5),
      intervalo: Number(b.intervalo_min || 0), heEspecial: Number(b.he_especial_min || 0) })),
    jornadaDia: jd.jornadaComDescanso(v, data, descanso),
    tipo: tipo ? { codigo: tipo.codigo, nome: tipo.nome, apura: tipo.apura, deducao: tipo.deducao,
      contaDias: tipo.conta_dias, percentualForcado: tipo.percentual_forcado } : null,
    feriado: jd.feriadoEm(data, jd.fazendaDe(u)?.municipio, u?.destino_id),
    regimeSetor: jd.setorDe(v)?.regime || 'boletim',
    funcao: { faixaNoturna: jd.funcaoDe(v)?.faixa_noturna || null },
    parametros: jd.parametrosEm(data),
    funcionarioAtivo: true,
    descanso,
  };
}

/** Recalcula sábado e domingo da semana. Devolve [{ data, antes, depois, texto, fechado }]. */
export async function acertarSemana(fid, data) {
  const dias = escala.semanaDe(data);
  if (!fid || !escala.vale(dias[6])) return [];
  const semana = await jd.carregarSemana(fid, data);
  const mudou = [];
  for (const d of dias.slice(5).filter(escala.vale)) {
    const descanso = jd.descansoEm(fid, d, semana);
    if (!descanso) continue;
    const { boletins, apuracoes } = await jd.boletinsDoDia(fid, d);
    const ord = [...boletins].sort((a, b) => String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
    const fechado = b => jd.travada(b.competencia, jd.dados.unidades.find(u => u.id === b.unidade_id)?.destino_id);
    const apura = b => jd.dados.tipos.find(t => t.id === b.tipo_id)?.apura !== false;
    const ja = Object.fromEntries(CAMPOS.map(([, k]) => [k, 0]));
    const horas = ord.filter(apura);
    for (const b of ord) {
      const a = apuracoes.find(x => x.boletim_id === b.id) || {};
      const soma = apura(b);
      if (fechado(b)) {
        if (soma) CAMPOS.forEach(([, k]) => { ja[k] += a[k] || 0; });
        if (JSON.stringify(a.parametros?._descanso || null) !== JSON.stringify(descanso)) mudou.push({ data: d, fechado: true, texto: descanso.texto });
        continue;
      }
      // Dia com vários boletins: apura até este e grava só a diferença.
      const r = apurarDia(entrada(fid, d, soma ? horas.slice(0, horas.indexOf(b) + 1) : [b], descanso));
      const novo = {};
      for (const [m, k] of CAMPOS) {
        novo[k] = soma ? Math.max(0, r[m] - ja[k]) : r[m];
        // O déficit é o do dia inteiro: fica no último boletim do dia.
        if (soma && k === 'min_deficit') novo[k] = horas.indexOf(b) === horas.length - 1 ? r[m] : 0;
        else if (soma) ja[k] += novo[k];
      }
      const igual = CAMPOS.every(([, k]) => (a[k] || 0) === novo[k])
        && JSON.stringify(a.parametros?._descanso || null) === JSON.stringify(descanso);
      if (igual) continue;
      const { _base, ...semB } = a;
      await jd.salvar('apuracoes', { ...semB, boletim_id: b.id, ...novo, avisos: r.avisos, memoria: r.memoria,
        parametros: { ...jd.parametrosEm(d), _descanso: descanso }, calculado_em: new Date().toISOString() });
      await jd.registrar({ tabela: 'jor_apuracoes', registro_id: b.id, acao: 'recalcular',
        antes: Object.fromEntries(CAMPOS.map(([, k]) => [k, a[k] || 0])), depois: novo,
        justificativa: `Descanso da semana: ${descanso.texto}` });
      mudou.push({ data: d, antes: (a.min_extra_50 || 0) + (a.min_extra_100 || 0),
        depois: novo.min_extra_50 + novo.min_extra_100, texto: descanso.texto });
    }
  }
  return mudou;
}

/** Frase curta para o aviso da tela ('' quando as horas não mudaram). */
export function fraseDoAcerto(mudou) {
  return mudou.filter(m => m.fechado || m.antes !== m.depois).map(m => m.fechado
    ? `${curto(m.data)} já foi enviado ao DP e não mudou`
    : `${escala.NOMES[escala.dow(m.data)]} ${curto(m.data)} recalculado: ${m.texto} (extras ${hh(m.antes)} → ${hh(m.depois)})`).join('; ');
}

/* ===================================================================
   TELA — Descansos da semana
   =================================================================== */

const est = { data: null, busca: '', vez: 0 };

export async function desenharDescansos(aviso = () => {}) {
  const alvo = $('telaJorDescansos');
  if (!est.data || !escala.vale(escala.semanaDe(est.data)[6])) est.data = hoje();
  const dias = escala.semanaDe(est.data), h = hoje(), vez = ++est.vez;
  if (!alvo.innerHTML) alvo.innerHTML = '<div class="vazio">Carregando a semana…</div>';
  let bols = [];
  try {
    await jd.carregarEntregas(dias[0], dias[6]);
    bols = await jd.boletinsComTipo(dias[0], dias[6]);
  } catch (e) { aviso('Sem conexão: mostrando o que está neste aparelho.'); bols = jd.dados.boletins.filter(b => b.data_fato >= dias[0] && b.data_fato <= dias[6]); }
  if (vez !== est.vez) return;                       // trocou de semana no meio
  const codigo = b => jd.dados.tipos.find(t => t.id === b.tipo_id)?.codigo;
  const pessoas = jd.pessoasDp().filter(f => (f.situacao || 'ATIVO') === 'ATIVO' && jd.vinculoDe(f.id)
    && (!f.admissao || f.admissao.slice(0, 10) <= dias[6]))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const linha = f => {
    const v = jd.vinculoDe(f.id), u = jd.unidadeDe(v);
    const meus = bols.filter(b => b.funcionario_id === f.id && b.situacao !== 'cancelado');
    const semana = { fid: f.id, ini: dias[0], fim: dias[6], boletins: meus };
    let descansos = 0; const nota = [];
    const cel = dias.map((d, i) => {
      const marca = jd.dados.bolEntregas.find(x => x.funcionario_id === f.id && x.data === d)?.situacao;
      const b = meus.filter(x => x.data_fato === d);
      const horario = b.some(x => x.hora_ini && codigo(x) !== 'ATESTADO');
      if (jd.feriadoEm(d, jd.fazendaDe(u)?.municipio, u?.destino_id)) return `<td class="ds-fer">Feriado${horario ? '<small>trabalhou</small>' : ''}</td>`;
      if (b.some(x => ['FALTA', 'FALTAJ'].includes(codigo(x))) || marca === 'faltou') return '<td class="ds-falta">Faltou</td>';
      if (b.some(x => codigo(x) === 'ATESTADO') || marca === 'atestado') return '<td class="ds-neutro">Atestado</td>';
      if (['ferias', 'afastado'].includes(marca)) return `<td class="ds-neutro">${marca === 'ferias' ? 'Férias' : 'Afastado'}</td>`;
      if (i < 5) {
        if (horario && jd.diasMarcados(f.id, d, semana).includes(d)) { nota.push(`${escala.NOMES[escala.dow(d)]} a 100%`); return '<td class="ds-cem" title="Descanso combinado, marcado no lançamento">100%<small>trabalhou</small></td>'; }
        if (horario) return '<td>✓</td>';
        if (marca === 'folga') { descansos++; return '<td class="ds-desc">Descanso</td>'; }
        return `<td>${marca === 'entregou' ? '✓' : '<span class="dc-sem">—</span>'}</td>`;
      }
      if (horario) {
        const x = jd.descansoEm(f.id, d, semana);
        if (x?.estado === 'trocado') { nota.push(`${escala.NOMES[i === 5 ? 6 : 0]} é dia normal`); return `<td class="ds-troca">Trocado<small>com ${escala.NOMES[escala.dow(x.com)].slice(0, 3)}</small></td>`; }
        if (x) { nota.push(`${escala.NOMES[i === 5 ? 6 : 0]} a 100%`); return `<td class="ds-cem" title="${esc(x.texto)}">100%<small>trabalhou</small></td>`; }
        return '<td>✓</td>';
      }
      if (d > h) return '<td><span class="dc-sem">—</span></td>';
      descansos++; return '<td class="ds-desc">Descanso</td>';
    }).join('');
    const completa = dias[6] <= h;
    return `<tr data-nome="${esc(f.nome.toLowerCase())}"><td>${esc(f.nome)}</td>${cel}
      <td class="ds-res">${completa || nota.length ? `<b>${descansos} descanso${descansos === 1 ? '' : 's'}</b>${nota.length ? ' · ' + nota.join(' · ') : ''}` : '<span class="dc-sem">semana em andamento</span>'}</td></tr>`;
  };

  alvo.innerHTML = `<header class="jor-cabecalho"><div>
      <div class="jor-cabecalho__titulo">Descansos da semana</div>
      <div class="jor-cabecalho__sub">Quem descansou, quem trocou e quem recebe a 100%</div></div>
      <div class="jor-cabecalho__direita">semana<strong class="jor-cabecalho__competencia">${curto(dias[0])} a ${br(dias[6])}</strong></div></header>
    <div class="jor-corpo"><div class="jor-barra">
        <button class="btn mini" type="button" id="dsAnt" ${escala.vale(escala.somar(dias[0], -1)) ? '' : 'disabled'}>◀ Semana anterior</button>
        <button class="btn mini" type="button" id="dsProx" ${dias[6] >= h ? 'disabled' : ''}>Próxima semana ▶</button>
        <input type="search" id="dsBusca" placeholder="Buscar funcionário" value="${esc(est.busca)}"></div>
      <div class="ds-rola"><table class="dc-planilha ds-tab"><thead><tr><th>Funcionário</th>
        ${dias.map(d => `<th class="ce">${escala.NOMES[escala.dow(d)].slice(0, 3)}<br><small>${curto(d)}</small></th>`).join('')}<th>Resultado</th></tr></thead>
        <tbody>${pessoas.map(linha).join('')}</tbody></table></div>
      <p class="dc-sem jor-nota">Tela só de consulta. O descanso em dia de semana é marcado em <b>Boletins diários</b>; sábado e domingo
        sem trabalho já contam como descanso. Falta não abate.</p></div>`;
  const filtrar = () => alvo.querySelectorAll('tr[data-nome]').forEach(t => { t.hidden = !t.dataset.nome.includes(est.busca.toLowerCase()); });
  filtrar();
  $('dsBusca').addEventListener('input', ev => { est.busca = ev.target.value; filtrar(); });
  const ir = n => { est.data = escala.somar(dias[0], n); desenharDescansos(aviso); };
  $('dsAnt').addEventListener('click', () => ir(-7));
  $('dsProx').addEventListener('click', () => ir(7));
}
export const limparDescansos = () => { est.data = null; est.busca = ''; est.vez++; if ($('telaJorDescansos')) $('telaJorDescansos').innerHTML = ''; };
