// jornada-boletins.js — DP → Boletins diários (24/09/2026)
//
// Substitui a planilha "Controle_Entrega_Boletim.xlsx": marca, dia a dia, quem
// entregou o boletim de serviço e, de quem não entregou, emite o relatório
// individual do que falta (folha A4 + texto pronto para o WhatsApp).
//
// Decisões do Guilherme em 24/09/2026:
//   • situações da planilha: Entregou (1), Não entregou (0), Faltou, Férias,
//     Afastado — o "2" da planilha era erro e não existe aqui; Folga entrou
//     para o dia de semana sem serviço não ficar "sem marcação" para sempre;
//   • quem aparece: só ATIVOS do Campo (setor de regime "boletim" no vínculo
//     ou, sem vínculo, setor CAMPO no cadastro). Administrativo fica de fora;
//   • nada importado da planilha — começa do zero;
//   • relatório individual em PDF A4 no padrão SAKUMA + texto para o WhatsApp;
//   • (mais tarde, no mesmo dia) situação "Em correção": boletim devolvido ao
//     funcionário para corrigir. Conta como pendência e dá para cobrar só ela;
//   • relatório individual em calendário: não entregou marrom, em correção
//     amarelo, falta vermelho, legenda ao lado; sem e-mail e sem responsável.
//
// O que o app preenche sozinho (em itálico na tela; marcar por cima vale mais):
//   • boletim lançado na Gestão de jornada naquele dia → Entregou;
//   • afastamento lançado em DP → Férias e afastamentos → Afastado;
//   • férias lançadas → Férias.
// Domingo e feriado não cobram boletim — dá para marcar, mas o vazio não pesa.
//
// Banco: jor_bol_entregas (chave = funcionario_id|AAAA-MM-DD), RLS
// app_pode('jornada'). O "não entregou" que chega depois vira Entregou com
// entregue_em = dia em que chegou: some das pendências e fica o atraso.

import { montarMulti } from './multisel.js';
import { estado } from './store.js';
import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';
import * as conf from './conferencia-faltas.js';
import { acertarSemana, fraseDoAcerto } from './jornada-descanso.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const MESES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const MESES_L = ['janeiro','fevereiro','março','abril','maio','junho',
                 'julho','agosto','setembro','outubro','novembro','dezembro'];
const SEMANA = ['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
const SEM_CURTA = ['dom','seg','ter','qua','qui','sex','sáb'];
const SEM_LETRA = ['D','S','T','Q','Q','S','S'];

/* ---------------- datas (texto AAAA-MM-DD, sem fuso) ---------------- */
const D = s => { const [a, m, d] = s.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); };
const iso = dt => dt.toISOString().slice(0, 10);
export const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDias = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const dow = s => D(s).getUTCDay();
const br = s => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—';
const brCurto = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '';
const fimDoMes = ym => iso(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)));
const usuario = () => estado.sessao?.user?.email || null;
const agora = () => new Date().toISOString();

/* ---------------- situações ---------------- */
export const SIT = {
  entregou:     { rot: 'Entregou',     curto: '✓',  cls: 'bd-ok' },
  nao_entregou: { rot: 'Não entregou', curto: '✗',  cls: 'bd-nao' },
  correcao:     { rot: 'Em correção',  curto: 'EC', cls: 'bd-corr' },
  faltou:       { rot: 'Faltou',       curto: 'FT', cls: 'bd-falta' },
  atestado:     { rot: 'Atestado',     curto: 'AT', cls: 'bd-atest' },
  ferias:       { rot: 'Férias',       curto: 'FE', cls: 'bd-neutro' },
  afastado:     { rot: 'Afastado',     curto: 'AF', cls: 'bd-neutro' },
  folga:        { rot: 'Descanso',     curto: 'DS', cls: 'bd-neutro' },
};
const ORDEM = Object.keys(SIT);
/* Pendência = o que o funcionário ainda deve ao DP: boletim que não veio e
   boletim devolvido para correção (pedido dele em 24/09/2026). */
export const PEND = ['nao_entregou', 'correcao'];
const ehPend = s => PEND.includes(s);
const TIPOS_PEND = { '': 'Todos os pendentes', nao_entregou: 'Só não entregou', correcao: 'Só em correção' };

/* ---------------- quem entra ---------------- */
const pessoa = id => jd.pessoasDp().find(f => f.id === id) || null;
const ativa = f => (f.situacao || 'ATIVO') === 'ATIVO';
const doCampo = f => {
  const s = jd.setorDe(jd.vinculoDe(f.id));
  if (s) return s.regime === 'boletim';
  return String(f.setor || '').trim().toUpperCase() === 'CAMPO';
};
export const equipe = () => jd.pessoasDp().filter(f => ativa(f) && doCampo(f))
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
const admissao = f => (f?.admissao || '').slice(0, 10) || null;

const municipioDe = fid => jd.fazendaDe(jd.unidadeDe(jd.vinculoDe(fid)))?.municipio || null;
const destinoDe = fid => jd.unidadeDe(jd.vinculoDe(fid))?.destino_id || null;
export const feriado = (d, fid) => jd.feriadoEm(d, fid ? municipioDe(fid) : null, fid ? destinoDe(fid) : null);
/** Domingo, feriado e, na escala de 42 h (16/12/2026), também o sábado: dá
    para marcar, mas o vazio não é cobrado. */
export const naoCobra = (d, fid) => dow(d) === 0 || (dow(d) === 6 && escala.vale(d)) || !!feriado(d, fid);

/* ---------------- a situação de um dia ---------------- */
const chave = (fid, d) => `${fid}|${d}`;
const marcacao = (fid, d) => (jd.dados.bolEntregas || []).find(x => x.chave === chave(fid, d)) || null;
const fimAfast = a => a.fim_real || a.fim_previsto || '9999-12-31';

/**
 * O que vale naquele dia para aquela pessoa.
 * origem: 'marcado' (alguém marcou) · 'jornada' · 'dp' (férias/afastamento) · null
 */
export function situacaoDia(fid, d) {
  const m = marcacao(fid, d);
  if (m) return { sit: m.situacao, origem: 'marcado', reg: m };
  const bj = (jd.dados.bolJornada || []).find(b => b.funcionario_id === fid && b.data_fato === d);
  if (bj) return { sit: 'entregou', origem: 'jornada', bol: bj };
  if ((jd.dados.afastamentos || []).some(a => a.funcionario_id === fid && a.situacao !== 'cancelado' &&
      a.data_ini <= d && fimAfast(a) >= d)) return { sit: 'afastado', origem: 'dp' };
  if ((jd.dados.feriasGozos || []).some(g => g.funcionario_id === fid && g.situacao === 'lancado' &&
      g.data_ini <= d && g.data_fim >= d)) return { sit: 'ferias', origem: 'dp' };
  return { sit: null, origem: null };
}
/** O que o app preencheria sozinho naquele dia, ignorando a marcação manual. */
function situacaoAuto(fid, d) {
  if ((jd.dados.bolJornada || []).some(b => b.funcionario_id === fid && b.data_fato === d)) return 'entregou';
  if ((jd.dados.afastamentos || []).some(a => a.funcionario_id === fid && a.situacao !== 'cancelado' &&
      a.data_ini <= d && fimAfast(a) >= d)) return 'afastado';
  if ((jd.dados.feriasGozos || []).some(g => g.funcionario_id === fid && g.situacao === 'lancado' &&
      g.data_ini <= d && g.data_fim >= d)) return 'ferias';
  return null;
}
const ORIGEM_TXT = { jornada: 'boletim lançado na Gestão de jornada', dp: 'lançado em Férias e afastamentos' };

/** Pendências (não entregou / em correção) de uma pessoa, em ordem de data. tipo '' = as duas. */
export const pendenciasDe = (fid, ini = '', fim = '', tipo = '') => (jd.dados.bolEntregas || [])
  .filter(x => x.funcionario_id === fid && (tipo ? x.situacao === tipo : ehPend(x.situacao)) &&
    (!ini || x.data >= ini) && (!fim || x.data <= fim))
  .sort((a, b) => a.data.localeCompare(b.data));

/** Todas as pessoas com pendência — inclusive quem saiu do Campo ou foi desligado. */
/* Ordem (13/10/2026, pedido dele): 'qtd' = quem mais deve boletim primeiro;
   'nome' = ordem alfabética. */
const ORDENS = { qtd: 'Mais pendências primeiro', nome: 'Nome (A a Z)' };
/* Situação do funcionário (23/10/2026, pedido dele): ativos, inativos ou todos. */
const SITS_PEND = { '': 'Ativos e inativos', ativos: 'Só ativos', inativos: 'Só inativos' };
const casaSit = (f, sit) => !sit || (sit === 'ativos' ? ativa(f) : !ativa(f));
function comPendencia(ini, fim, fazenda, tipo = '', ordem = 'qtd', sit = '') {
  const ids = [...new Set((jd.dados.bolEntregas || []).filter(x => ehPend(x.situacao)).map(x => x.funcionario_id))];
  const porNome = (a, b) => a.f.nome.localeCompare(b.f.nome, 'pt-BR');
  return ids.map(id => ({ f: pessoa(id), p: pendenciasDe(id, ini, fim, tipo) }))
    .filter(x => x.f && x.p.length && casaFazenda(x.f, fazenda) && casaSit(x.f, sit))
    .sort(ordem === 'nome' ? porNome : (a, b) => b.p.length - a.p.length || porNome(a, b));
}

/* O controle começou no dia da primeira marcação (nada foi importado da
   planilha). Antes dela, dia vazio não é cobrado — senão o app estrearia
   com centenas de "sem marcação". */
const inicioControle = () => (jd.dados.bolEntregas || []).reduce((m, x) => !m || x.data < m ? x.data : m, null) || hoje();

/** Dias cobrados (seg–sáb, fora feriado, desde o início do controle e a admissão, até hoje) sem nada. */
function semMarcacao(lista, ini, fim) {
  const r = [];
  const ate = fim < hoje() ? fim : hoje();
  if (ini < inicioControle()) ini = inicioControle();
  for (const f of lista) {
    const adm = admissao(f);
    for (let d = ini; d <= ate; d = addDias(d, 1)) {
      if (adm && d < adm) continue;
      if (naoCobra(d, f.id)) continue;
      if (!situacaoDia(f.id, d).sit) r.push({ f, d });
    }
  }
  return r;
}

/* 29/09/2026: filtro de fazenda com caixas de marcar — `fz` é uma lista; vazia = todas. */
const casaFazenda = (f, fz) => { const l = [].concat(fz || []).filter(Boolean);
  return !l.length || l.some(z => z === '-' ? !f.fazenda : f.fazenda === z); };
const rotFazendas = fz => [].concat(fz || []).filter(Boolean).map(z => z === '-' ? 'sem fazenda' : z).join(', ');
const opcoesFazenda = (semFazenda = false) => [...fazendas().map(z => [z, z]), ...(semFazenda ? [['-', 'Sem fazenda']] : [])];
const fazendas = () => [...new Set(equipe().map(f => f.fazenda).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

/* ---------------- escrita ---------------- */
async function marcar(fid, d, sit, extra = {}) {
  const k = chave(fid, d);
  const antes = marcacao(fid, d);
  if (!sit) { await jd.apagar('bolEntregas', k); await acertarDescanso(fid, d, antes?.situacao, null); return; }
  await jd.salvar('bolEntregas', {
    chave: k, funcionario_id: fid, data: d, situacao: sit,
    observacao: extra.observacao ?? antes?.observacao ?? null,
    entregue_em: sit === 'entregou' ? (extra.entregue_em ?? (ehPend(antes?.situacao) && d < hoje() ? hoje() : antes?.entregue_em ?? null)) : null,
    marcado_por: usuario(), marcado_em: agora(),
  });
  await acertarDescanso(fid, d, antes?.situacao, sit);
}
/* Descanso ou falta marcados (ou tirados) mudam o sábado/domingo trabalhado
   da mesma semana: recalcula o que está em aberto (23/12/2026). */
async function acertarDescanso(fid, d, antes, depois) {
  if (antes === depois || !['folga', 'faltou'].some(s => s === antes || s === depois)) return;
  try {
    const m = await acertarSemana(fid, d);
    const frase = fraseDoAcerto(m);
    if (frase) avisar(`${pessoa(fid)?.nome || ''}: ${frase}.`, true);
  } catch (e) { avisar('Marcado, mas não consegui recalcular o fim de semana: ' + e.message); }
}

/* ---------------- carregamento ---------------- */
const carregados = new Set();
async function garantir(ini, fim, forcar = false) {
  if (!jd.dados.carregado) {
    try { await jd.carregar(); } catch (e) { avisar('Não consegui carregar os dados do DP: ' + e.message); }
  }
  const k = ini + '|' + fim;
  if (!forcar && carregados.has(k)) return;
  try { await jd.carregarEntregas(ini, fim); carregados.add(k); }
  catch (e) { avisar('Sem conexão: mostrando o que ficou guardado neste aparelho. ' + (e.message || '')); }
}

/* ===================================================================
   DOCUMENTOS
   =================================================================== */

function cabecalhoDoc(titulo, sub, direita) {
  return `<header class="rel-cabecalho">
    <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
    <div class="rel-titulo"><h1>${esc(titulo)}</h1><p>${esc(sub)}</p></div>
    <div class="rel-comp">${direita}</div></header>`;
}
const rodapeLop = () => `<footer class="rel-rodape"><img src="img/lop-marca.png" alt="LOP"><span class="rel-lop">Inteligência para o agronegócio</span></footer>`;
const rotPeriodo = (ini, fim) => !ini && !fim ? 'todas em aberto' : `${ini ? br(ini) : 'início'} a ${fim ? br(fim) : br(hoje())}`;
const campo = (rot, v) => `<div><span>${esc(rot)}</span><b>${esc(v || '—')}</b></div>`;

/* Plural simples: "1 boletim", "3 boletins". */
const nBol = n => `${n} ${n === 1 ? 'boletim' : 'boletins'}`;
const CINZA = '#51534A';
/* Cores do calendário (pedido dele em 24/09/2026): não entregou marrom,
   em correção amarelo, falta vermelho. Iguais às da grade do app. */
const COR_CAL = {
  nao_entregou: { fundo: '#744F28', letra: '#fff' },
  correcao:     { fundo: '#F2C500', letra: '#51534A' },
  faltou:       { fundo: '#C0392B', letra: '#fff' },
  atestado:     { fundo: '#9DD3F0', letra: '#1f4f6b' },
};

/**
 * Relatório individual — modelo calendário (escolhido em 24/09/2026).
 * Os meses que têm pendência, com os dias pintados, e a legenda ao lado com
 * a contagem. Sem e-mail e sem linha de responsável no pé (pedido dele).
 * As faltas do mês entram no calendário só como informação.
 */
export function relIndividual(fid, ini = '', fim = '', tipo = '') {
  const f = pessoa(fid);
  const p = pendenciasDe(fid, ini, fim, tipo);
  const quem = [f?.cargo, f?.fazenda].filter(Boolean).map(esc).join(' · ');
  const meses = [...new Set(p.map(x => x.data.slice(0, 7)))].sort();
  const marca = new Map(p.map(x => [x.data, x.situacao]));
  const info = (jd.dados.bolEntregas || []).filter(x => x.funcionario_id === fid && ['faltou', 'atestado'].includes(x.situacao) &&
    meses.includes(x.data.slice(0, 7)));
  info.forEach(x => { if (!marca.has(x.data)) marca.set(x.data, x.situacao); });
  const n = k => [...marca.values()].filter(v => v === k).length;
  const nNao = n('nao_entregou'), nCor = n('correcao'), nFal = n('faltou'), nAte = n('atestado');

  const quad = (k, extra = '') => `<span style="display:inline-block;width:16px;height:16px;border-radius:3px;vertical-align:-3px;${
    k ? `background:${COR_CAL[k].fundo}` : 'border:1px solid #D5D7D0'};${extra}"></span>`;
  const cal = ym => {
    const d1 = ym + '-01', dias = +fimDoMes(ym).slice(8), pul = dow(d1);
    const cels = [...Array(pul).fill(''), ...Array.from({ length: dias }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
    return `<div style="width:270px">
      <div style="font-size:12px;font-weight:700;color:${CINZA};margin-bottom:6px;text-transform:capitalize">${MESES_L[+ym.slice(5) - 1]} ${ym.slice(0, 4)}</div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px;font-size:11px;text-align:center">
        ${SEM_LETRA.map(l => `<div style="font-weight:700;color:#8A8D86;padding:2px 0">${l}</div>`).join('')}
        ${cels.map(d => {
          if (!d) return '<div></div>';
          const k = marca.get(d);
          return k ? `<div style="background:${COR_CAL[k].fundo};color:${COR_CAL[k].letra};font-weight:700;border-radius:4px;padding:5px 0">${+d.slice(8)}</div>`
            : `<div style="color:${CINZA};border:1px solid #EEE;border-radius:4px;padding:4px 0">${+d.slice(8)}</div>`;
        }).join('')}
      </div></div>`;
  };
  const linhaLeg = (k, rot, qtd, nota) => `<div style="display:flex;gap:9px;align-items:flex-start;margin-bottom:10px">
    ${quad(k, 'flex:none;margin-top:1px')}<div style="font-size:12px;color:${CINZA};line-height:1.35">
    <b>${rot}</b>${qtd == null ? '' : ` — ${qtd}`}<br><span style="font-size:10.5px;color:#8A8D86">${nota}</span></div></div>`;
  const legenda = `<div style="flex:1;min-width:200px;border:1px solid #E1E2DE;border-radius:8px;padding:12px 14px;background:#F7F8F5">
    <div style="font-size:10px;font-weight:700;color:#8A8D86;letter-spacing:.4px;margin-bottom:10px">LEGENDA</div>
    ${tipo !== 'correcao' ? linhaLeg('nao_entregou', 'Não entregou', nNao, 'Entregar o boletim no DP') : ''}
    ${tipo !== 'nao_entregou' ? linhaLeg('correcao', 'Em correção', nCor, 'Boletim devolvido: corrigir e devolver ao DP') : ''}
    ${nFal ? linhaLeg('faltou', 'Falta', nFal, 'Dia de falta — só informação') : ''}
    ${nAte ? linhaLeg('atestado', 'Atestado', nAte, 'Dia com atestado — só informação') : ''}
    ${linhaLeg('', 'Dia normal', null, 'Nada a fazer')}
  </div>`;
  const partes = [nNao && tipo !== 'correcao' ? `${nNao} não ${nNao === 1 ? 'entregue' : 'entregues'}` : '',
                  nCor && tipo !== 'nao_entregou' ? `${nCor} em correção` : ''].filter(Boolean);
  const titulo = tipo === 'correcao' ? 'Boletins devolvidos para correção' : 'Boletins que faltam entregar';

  return `<article class="rel">
    ${cabecalhoDoc(titulo, 'Aviso ao funcionário', `data<strong>${br(hoje())}</strong>`)}
    <div style="margin:4px 0 14px"><div style="font-size:17px;font-weight:700;color:${CINZA}">${esc(f?.nome || '')}</div>
      <div style="font-size:11px;color:#8A8D86;margin-top:2px">${quem}</div></div>
    ${p.length ? `
      <div style="font-size:13px;color:${CINZA};margin-bottom:14px">Faltam <b>${nBol(p.length)}</b>${partes.length > 1 ? `: ${partes.join(' e ')}` : ''}.</div>
      <div style="display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap">
        <div style="display:flex;flex-direction:column;gap:18px">${meses.map(cal).join('')}</div>
        ${legenda}
      </div>
      <div class="rel-resumo" style="font-size:12px;margin-top:16px">${
        tipo === 'correcao' ? 'Corrija os boletins dos dias pintados e devolva no escritório (DP).'
        : tipo === 'nao_entregou' ? 'Entregue no escritório (DP) os boletins dos dias pintados.'
        : 'Entregue no escritório (DP) os boletins dos dias pintados — os amarelos precisam ser corrigidos antes.'}</div>`
      : '<div class="rel-resumo" style="font-size:12px"><b>Tudo em dia.</b> Nenhum boletim pendente.</div>'}
    ${rodapeLop()}</article>`;
}

/** Relatório geral: todos que têm pendência. */
export function relGeral(ini = '', fim = '', fazenda = '', tipo = '', ordem = 'qtd', so = null, sit = '') {
  const l = comPendencia(ini, fim, fazenda, tipo, ordem, sit).filter(x => !so || so.has(x.f.id));
  const tot = l.reduce((s, x) => s + x.p.length, 0);
  const data = y => y.situacao === 'correcao' ? `${brCurto(y.data)} <span class="rel-mini">(correção)</span>` : brCurto(y.data);
  return `<article class="rel">
    ${cabecalhoDoc(tipo === 'correcao' ? 'Boletins devolvidos para correção' : 'Boletins de serviço pendentes',
      `${sit === 'ativos' ? 'Funcionários ativos' : sit === 'inativos' ? 'Funcionários inativos' : 'Todos os funcionários'} · ${TIPOS_PEND[tipo].toLowerCase()}`,
      `posição em<strong>${br(hoje())}</strong>${esc(rotPeriodo(ini, fim))}${rotFazendas(fazenda) ? ' · ' + esc(rotFazendas(fazenda)) : ''}`)}
    <table class="rel-tabela"><thead><tr><th>Funcionário</th><th>Fazenda</th><th class="rel-num">Pendentes</th><th>Datas</th></tr></thead>
    <tbody>${l.map(x => `<tr><td>${esc(x.f.nome)}${ativa(x.f) ? '' : ' <span class="rel-mini">(inativo)</span>'}</td><td>${esc(x.f.fazenda || '—')}</td>
      <td class="rel-num">${x.p.length}</td><td>${x.p.map(data).join(', ')}</td></tr>`).join('')
      || '<tr><td colspan="4" class="rel-vazio">Ninguém com boletim pendente.</td></tr>'}</tbody>
    <tfoot><tr><td colspan="2">Total</td><td class="rel-num">${tot}</td><td>${l.length} pessoa(s)</td></tr></tfoot></table>
    ${rodapeLop()}</article>`;
}

/** O texto para o WhatsApp — o mesmo recado da "Área para enviar via Whatsapp". */
export function textoZap(fid, ini = '', fim = '', tipo = '') {
  const f = pessoa(fid);
  const p = pendenciasDe(fid, ini, fim, tipo);
  if (!p.length) return `*BOLETIM DE SERVIÇO*\n*${f?.nome || ''}*\n\nNenhum boletim pendente. Obrigado!`;
  const bloco = (k, rot) => {
    const l = p.filter(x => x.situacao === k);
    return l.length ? `${rot}\n` + l.map(x => `• ${brCurto(x.data)} (${SEM_CURTA[dow(x.data)]})`).join('\n') : '';
  };
  return `*BOLETIM DE SERVIÇO*\n*${f?.nome || ''}*\n\n` +
    [bloco('nao_entregou', 'Não entregou:'), bloco('correcao', 'Devolvido para correção:')].filter(Boolean).join('\n\n') +
    `\n\nTotal: ${nBol(p.length)} pendente${p.length === 1 ? '' : 's'}. Favor entregar no DP.\n\nSAKUMA Agronegócios`;
}
const linkZap = t => `https://wa.me/?text=${encodeURIComponent(t)}`;

/* ---------------- Relatório individual como imagem (WhatsApp) ----------------
   Pedido dele (02/10/2026): o botão WhatsApp manda o relatório individual
   como JPEG e, de texto, só o nome da pessoa. Desenhado em canvas, como a
   imagem dos aniversariantes — mesmo conteúdo da folha (calendários pintados,
   legenda e recado). O wa.me só carrega texto; por isso navigator.share. */
const carregarImg = src => new Promise(ok => {
  const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src;
});

function quebrar(g, texto, larg) {
  const linhas = []; let lin = '';
  texto.split(' ').forEach(p => {
    const t = lin ? lin + ' ' + p : p;
    if (g.measureText(t).width > larg && lin) { linhas.push(lin); lin = p; } else lin = t;
  });
  if (lin) linhas.push(lin);
  return linhas;
}

function caixa(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export async function imagemIndividual(fid, ini = '', fim = '', tipo = '') {
  const f = pessoa(fid);
  const p = pendenciasDe(fid, ini, fim, tipo);
  const meses = [...new Set(p.map(x => x.data.slice(0, 7)))].sort();
  const marca = new Map(p.map(x => [x.data, x.situacao]));
  (jd.dados.bolEntregas || []).filter(x => x.funcionario_id === fid && ['faltou', 'atestado'].includes(x.situacao) &&
    meses.includes(x.data.slice(0, 7))).forEach(x => { if (!marca.has(x.data)) marca.set(x.data, x.situacao); });
  const n = k => [...marca.values()].filter(v => v === k).length;
  const nNao = n('nao_entregou'), nCor = n('correcao'), nFal = n('faltou'), nAte = n('atestado');
  const partes = [nNao && tipo !== 'correcao' ? `${nNao} não ${nNao === 1 ? 'entregue' : 'entregues'}` : '',
                  nCor && tipo !== 'nao_entregou' ? `${nCor} em correção` : ''].filter(Boolean);
  const titulo = tipo === 'correcao' ? 'Boletins devolvidos para correção' : 'Boletins que faltam entregar';
  const recado = !p.length ? 'Tudo em dia. Nenhum boletim pendente.'
    : tipo === 'correcao' ? 'Corrija os boletins dos dias pintados e devolva no escritório (DP).'
    : tipo === 'nao_entregou' ? 'Entregue no escritório (DP) os boletins dos dias pintados.'
    : 'Entregue no escritório (DP) os boletins dos dias pintados — os amarelos precisam ser corrigidos antes.';
  const leg = [
    tipo !== 'correcao' && ['nao_entregou', 'Não entregou', nNao, 'Entregar o boletim no DP'],
    tipo !== 'nao_entregou' && ['correcao', 'Em correção', nCor, 'Boletim devolvido: corrigir e devolver ao DP'],
    nFal && ['faltou', 'Falta', nFal, 'Dia de falta — só informação'],
    nAte && ['atestado', 'Atestado', nAte, 'Dia com atestado — só informação'],
    ['', 'Dia normal', null, 'Nada a fazer'],
  ].filter(Boolean);

  const [logo, lop] = await Promise.all([carregarImg('img/sakuma-logo.png'), carregarImg('img/lop-marca.png')]);
  const F = (t, peso = '') => `${peso} ${t}px Arial, Helvetica, sans-serif`.trim();
  const SUAVE = '#8A8D86', VERDE = '#84BD00';
  const L = 1080, m = 56;
  const cel = 66, gap = 6, wCal = 7 * cel + 6 * gap;            // 498
  const semanas = ym => Math.ceil((dow(ym + '-01') + +fimDoMes(ym).slice(8)) / 7);
  const hCal = ym => 44 + 36 + semanas(ym) * (cel * .82 + gap);
  const xLeg = m + wCal + 40, wLeg = L - m - xLeg;
  const hLeg = 56 + leg.length * 86;

  // medir o recado antes de criar a tela
  const med = document.createElement('canvas').getContext('2d');
  med.font = F(24);
  const linhasRec = quebrar(med, recado, L - 2 * m - 48);
  const yCorpo = 330;
  const hCorpo = p.length ? Math.max(meses.reduce((s, ym) => s + hCal(ym) + 28, 0), hLeg) : 0;
  const yRec = yCorpo + hCorpo + (p.length ? 20 : 0);
  const hRec = 36 + linhasRec.length * 34;
  const A = yRec + hRec + 120;

  const tela = document.createElement('canvas');
  tela.width = L; tela.height = A;
  const g = tela.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, L, A);
  g.textBaseline = 'alphabetic';

  // cabeçalho: marca, título, data
  let xTit = m;
  if (logo) { const h = 84, w = h * logo.naturalWidth / logo.naturalHeight; g.drawImage(logo, m, 40, w, h); xTit = m + w + 28; }
  g.fillStyle = '#744F28'; g.font = F(34, 'bold'); g.fillText(titulo, xTit, 86);
  g.fillStyle = SUAVE; g.font = F(22); g.fillText('Aviso ao funcionário', xTit, 118);
  g.textAlign = 'right'; g.fillStyle = SUAVE; g.font = F(18); g.fillText('data', L - m, 70);
  g.fillStyle = CINZA; g.font = F(26, 'bold'); g.fillText(br(hoje()), L - m, 102);
  g.textAlign = 'left';
  g.fillStyle = VERDE; g.fillRect(m, 146, L - 2 * m, 5);

  // pessoa
  g.fillStyle = CINZA; g.font = F(34, 'bold'); g.fillText(f?.nome || '', m, 206);
  g.fillStyle = SUAVE; g.font = F(22); g.fillText([f?.cargo, f?.fazenda].filter(Boolean).join(' · '), m, 240);
  if (p.length) {
    g.fillStyle = CINZA; g.font = F(26);
    const a = 'Faltam ', b = nBol(p.length), c = partes.length > 1 ? `: ${partes.join(' e ')}.` : '.';
    g.fillText(a, m, 292); let x = m + g.measureText(a).width;
    g.font = F(26, 'bold'); g.fillText(b, x, 292); x += g.measureText(b).width;
    g.font = F(26); g.fillText(c, x, 292);
  }

  if (p.length) {
    // calendários
    let y = yCorpo;
    meses.forEach(ym => {
      g.fillStyle = CINZA; g.font = F(26, 'bold'); g.textAlign = 'left';
      const nomeMes = MESES_L[+ym.slice(5) - 1];
      g.fillText(nomeMes[0].toUpperCase() + nomeMes.slice(1) + ' ' + ym.slice(0, 4), m, y + 28);
      const yT = y + 44, hC = cel * .82;
      g.textAlign = 'center';
      SEM_LETRA.forEach((l, i) => { g.fillStyle = SUAVE; g.font = F(20, 'bold'); g.fillText(l, m + i * (cel + gap) + cel / 2, yT + 24); });
      const pul = dow(ym + '-01'), dias = +fimDoMes(ym).slice(8);
      for (let d = 1; d <= dias; d++) {
        const pos = pul + d - 1, cx = m + (pos % 7) * (cel + gap), cy = yT + 36 + Math.floor(pos / 7) * (hC + gap);
        const k = marca.get(`${ym}-${String(d).padStart(2, '0')}`);
        caixa(g, cx, cy, cel, hC, 7);
        if (k) { g.fillStyle = COR_CAL[k].fundo; g.fill(); g.fillStyle = COR_CAL[k].letra; g.font = F(22, 'bold'); }
        else { g.strokeStyle = '#E4E5E1'; g.lineWidth = 1.5; g.stroke(); g.fillStyle = CINZA; g.font = F(22); }
        g.fillText(String(d), cx + cel / 2, cy + hC / 2 + 8);
      }
      g.textAlign = 'left';
      y += hCal(ym) + 28;
    });

    // legenda
    caixa(g, xLeg, yCorpo, wLeg, hLeg, 12);
    g.fillStyle = '#F7F8F5'; g.fill(); g.strokeStyle = '#E1E2DE'; g.lineWidth = 2; g.stroke();
    g.fillStyle = SUAVE; g.font = F(17, 'bold'); g.fillText('LEGENDA', xLeg + 22, yCorpo + 36);
    leg.forEach(([k, rot, qtd, nota], i) => {
      const ly = yCorpo + 58 + i * 86;
      caixa(g, xLeg + 22, ly, 28, 28, 5);
      if (k) { g.fillStyle = COR_CAL[k].fundo; g.fill(); } else { g.strokeStyle = '#D5D7D0'; g.lineWidth = 2; g.stroke(); }
      g.fillStyle = CINZA; g.font = F(22, 'bold');
      g.fillText(rot + (qtd == null ? '' : ` — ${qtd}`), xLeg + 64, ly + 22);
      g.fillStyle = SUAVE; g.font = F(17);
      quebrar(g, nota, wLeg - 86).slice(0, 2).forEach((t, j) => g.fillText(t, xLeg + 64, ly + 48 + j * 21));
    });
  }

  // recado
  caixa(g, m, yRec, L - 2 * m, hRec, 10);
  g.fillStyle = '#F1F7E3'; g.fill();
  g.fillStyle = VERDE; g.fillRect(m, yRec, 7, hRec);
  g.fillStyle = CINZA; g.font = F(24, !p.length ? 'bold' : '');
  linhasRec.forEach((t, i) => g.fillText(t, m + 28, yRec + 42 + i * 34));

  // pé: marca da LOP, pequena, à direita
  if (lop) { const h = 40, w = h * lop.naturalWidth / lop.naturalHeight; g.globalAlpha = .75; g.drawImage(lop, L - m - w, A - 70, w, h); g.globalAlpha = 1; }

  return new Promise(ok => tela.toBlob(ok, 'image/jpeg', 0.92));
}

const nomeArquivo = (f) => 'boletins-' + String(f?.nome || 'funcionario').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.jpg';

/* 13/10/2026: o nome e o recado vão escritos dentro da imagem.
   16/10/2026: o nome vai também na legenda — ver legendaDe(). */
const ZAP_WEB = 'https://web.whatsapp.com/';
/* 13/10/2026: uma aba só do WhatsApp Web — reaproveita a que já abriu. */
let janZap = null;
export function abrirZapWeb() {
  if (janZap && !janZap.closed) { try { janZap.focus(); } catch {} return; }
  janZap = window.open(ZAP_WEB, 'lop-whatsapp');
  try { if (janZap) janZap.opener = null; } catch {}
}
const podeCompartilhar = arqs => !!(navigator.canShare && navigator.canShare({ files: arqs }));
function baixarArquivos(arqs) {
  arqs.forEach((arq, i) => setTimeout(() => {
    const url = URL.createObjectURL(arq), a = document.createElement('a');
    a.href = url; a.download = arq.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, i * 350));
}
/** Carrega os meses das pendências (para as faltas aparecerem) e desenha a imagem. */
async function arquivoDe(fid) {
  const meses = [...new Set(pendenciasDe(fid, est.pIni, est.pFim, est.pTipo).map(x => x.data.slice(0, 7)))];
  for (const ym of meses) await garantir(ym + '-01', fimDoMes(ym));
  const jpg = await imagemIndividual(fid, est.pIni, est.pFim, est.pTipo);
  return new File([jpg], nomeArquivo(pessoa(fid)), { type: 'image/jpeg' });
}

/* 16/10/2026 (pedido dele): a imagem vai com o NOME do funcionário na
   legenda (text do navigator.share). Sem legenda o WhatsApp agrupava as
   imagens enviadas em sequência num álbum só; com o nome cada uma sai
   separada e já identificada. Vale no individual e no lote. */
const legendaDe = fid => (pessoa(fid)?.nome || '').trim();
async function copiarTexto(t) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }

/** Botão WhatsApp de uma pessoa: imagem do relatório + nome na legenda. */
async function enviarZap(fid, botao) {
  const rotulo = botao?.innerHTML;
  if (botao) { botao.disabled = true; botao.textContent = 'Preparando...'; }
  try {
    const arquivo = await arquivoDe(fid);
    const nome = legendaDe(fid);
    if (podeCompartilhar([arquivo])) {
      await navigator.share({ files: [arquivo], text: nome });
    } else {
      baixarArquivos([arquivo]);
      const copiou = await copiarTexto(nome);
      abrirZapWeb();
      avisar(`A imagem foi baixada (${arquivo.name}). No WhatsApp que abriu, anexe o arquivo` +
        (copiou ? ' e cole o nome na legenda (já está copiado).' : ` e escreva "${nome}" na legenda.`), true);
    }
  } catch (e) {
    if (!(e && e.name === 'AbortError')) avisar('Não consegui preparar a imagem: ' + (e?.message || e));
  } finally {
    if (botao) { botao.disabled = false; botao.innerHTML = rotulo; }
  }
}

/* ---------------- Envio em lote (13/10/2026; legenda em 16/10/2026) ----------------
   Marca as pessoas na lista e envia: uma imagem por pessoa, com o NOME na
   legenda. O compartilhar do celular só leva uma legenda por envio — mandar
   todas de uma vez fazia o WhatsApp juntar as imagens num álbum sem nome. Por
   isso o diálogo tem um botão por pessoa; cada toque abre o WhatsApp com a
   imagem e o nome, e o botão fica verde ("Enviado"). As imagens são
   preparadas antes: o navegador só abre o compartilhar logo depois de um
   toque. */
async function enviarLote(ids, botao) {
  if (!ids.length) return;
  const rotulo = botao?.innerHTML;
  const arqs = [];
  try {
    for (let i = 0; i < ids.length; i++) {
      if (botao) { botao.disabled = true; botao.textContent = `Preparando ${i + 1} de ${ids.length}...`; }
      arqs.push(await arquivoDe(ids[i]));
    }
  } catch (e) {
    avisar('Não consegui preparar as imagens: ' + (e?.message || e));
    return;
  } finally {
    if (botao) { botao.disabled = false; botao.innerHTML = rotulo; }
  }
  const compartilha = podeCompartilhar(arqs.slice(0, 1));
  const dlg = $('dlgBd');
  $('dlgBdCorpo').innerHTML = `<h3>Enviar pelo WhatsApp</h3>
    <p class="dc-sem">${arqs.length} ${arqs.length === 1 ? 'imagem pronta' : 'imagens prontas'} — toque em cada pessoa:
      a imagem vai com o nome dela na legenda, como mensagem própria. O botão fica verde depois de enviado.</p>
    ${compartilha ? `<div class="bd-lote-envio">${ids.map((id, i) => `<button class="btn mini btn-zap" type="button" data-i="${i}"><img class="ic-zap" src="img/whatsapp.png" alt=""><span>${esc(legendaDe(id))}</span></button>`).join('')}</div>`
      : `<ul class="bd-lote-lista">${ids.map(id => `<li>${esc(legendaDe(id))}</li>`).join('')}</ul>
         <div class="jor-caixa">Este navegador não envia arquivos direto para o WhatsApp. Baixe as imagens e anexe no WhatsApp Web, escrevendo o nome de cada pessoa na legenda (o arquivo já tem o nome).</div>`}
    <div class="barra entre" style="margin-top:12px"><button class="btn" type="button" id="bdLoteFechar">Fechar</button>
      <span><span class="dc-sem" id="bdLoteConta">${compartilha ? `0 de ${arqs.length} enviados` : ''}</span>
        <button class="btn ${compartilha ? 'mini' : 'principal'}" type="button" id="bdLoteBaixar">Baixar ${arqs.length === 1 ? 'a imagem' : 'as imagens'}</button></span></div>`;
  if (!dlg.open) dlg.showModal();
  $('bdLoteFechar').addEventListener('click', () => dlg.close());
  $('bdLoteBaixar').addEventListener('click', () => {
    baixarArquivos(arqs);
    if (!compartilha) abrirZapWeb();
  });
  let enviados = 0;
  $('dlgBdCorpo').querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', async () => {
    const i = +b.dataset.i;
    try {
      await navigator.share({ files: [arqs[i]], text: legendaDe(ids[i]) });
      if (!b.classList.contains('bd-enviado')) {
        b.classList.add('bd-enviado'); enviados++;
        $('bdLoteConta').textContent = `${enviados} de ${arqs.length} enviados`;
      }
      const prox = $('dlgBdCorpo').querySelector('[data-i]:not(.bd-enviado)');
      if (prox) prox.focus();
    } catch (e) {
      if (!(e && e.name === 'AbortError')) avisar('O WhatsApp não aceitou o envio: ' + (e?.message || e));
    }
  }));
}

export function csvMes(ym, lista) {
  const q = c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`;
  const dias = diasDoMes(ym);
  const cols = ['Funcionario', 'Fazenda', ...dias.map(d => brCurto(d)), 'Nao entregou', 'Em correcao'];
  const linhas = lista.map(f => {
    let n = 0, c = 0;
    const cel = dias.map(d => { const s = situacaoDia(f.id, d).sit; if (s === 'nao_entregou') n++; if (s === 'correcao') c++; return s ? SIT[s].rot : ''; });
    return [f.nome, f.fazenda || '', ...cel, n, c];
  });
  return { nome: `Boletins_${ym}.csv`, conteudo: '﻿' + [cols, ...linhas].map(l => l.map(q).join(';')).join('\r\n') };
}
function baixarCSV({ nome, conteudo }) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo], { type: 'text/csv;charset=utf-8;' }));
  a.download = nome;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* Prévia no #jorImpressao, como os outros documentos do app. Quem limpa na
   troca de tela é o limparPrevias() do app.js, que chama fecharDocBoletins(). */
let barraAtual = null;
function mostrarDoc(html, barraId) {
  const alvo = $('jorImpressao');
  alvo.innerHTML = html;
  alvo.hidden = false;
  if (barraAtual && barraAtual !== barraId && $(barraAtual)) $(barraAtual).hidden = true;
  barraAtual = barraId;
  if ($(barraId)) $(barraId).hidden = false;
  alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
export function fecharDocBoletins() {
  if (barraAtual && $(barraAtual)) $(barraAtual).hidden = true;
  barraAtual = null;
}
function fecharPrevia() {
  const alvo = $('jorImpressao');
  alvo.innerHTML = ''; alvo.hidden = true;
  fecharDocBoletins();
}
function imprimirDoc() {
  document.body.classList.add('jor-imprimindo');
  const soltar = () => { document.body.classList.remove('jor-imprimindo'); removeEventListener('afterprint', soltar); };
  addEventListener('afterprint', soltar);
  print();
  setTimeout(soltar, 3000);
}
/* Div sem classe em volta: .jor-acoes tem display próprio e venceria o hidden. */
const barraDoc = id => `<div id="${id}" hidden><div class="jor-acoes">
  <button class="btn principal" type="button" data-doc-imprimir>Imprimir / salvar em PDF</button>
  <button class="btn mini" type="button" data-doc-fechar>Fechar prévia</button></div></div>`;
function ligarBarraDoc(raiz) {
  raiz.querySelectorAll('[data-doc-imprimir]').forEach(b => b.addEventListener('click', imprimirDoc));
  raiz.querySelectorAll('[data-doc-fechar]').forEach(b => b.addEventListener('click', fecharPrevia));
}

/* ===================================================================
   TELAS
   =================================================================== */

let avisar = () => {};
let irPara = () => {};
const est = { dia: null, mes: null, busca: '', fazenda: [], pIni: '', pFim: '', pFaz: [], pTipo: '', pSit: '', pOrdem: 'qtd', sel: new Set() };

function cabecalho(titulo, sub, direita) {
  return `<header class="jor-cabecalho"><div>
    <div class="jor-cabecalho__titulo">${esc(titulo)}</div>
    <div class="jor-cabecalho__sub">${esc(sub || '')}</div></div>
    <div class="jor-cabecalho__direita">${direita}</div></header>`;
}
const filtros = (idBusca, idFaz) => `
  <input id="${idBusca}" type="search" placeholder="Buscar funcionário" value="${esc(est.busca)}">
  <div id="${idFaz}" aria-label="Fazenda"></div>`;
const normal = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const filtrada = () => equipe().filter(f => casaFazenda(f, est.fazenda) &&
  (!est.busca || normal(f.nome + ' ' + (f.apelido || '')).includes(normal(est.busca))));
function ligarFiltros(idBusca, idFaz, redesenhar) {
  $(idBusca)?.addEventListener('input', ev => {
    est.busca = ev.target.value; redesenhar();
    const el = $(idBusca); el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch {}
  });
  montarMulti($(idFaz), { opcoes: opcoesFazenda(true), marcados: est.fazenda, todas: 'Todas as fazendas', plural: 'fazendas' });
  $(idFaz)?.addEventListener('change', () => { est.fazenda = $(idFaz).valores; redesenhar(); });
}

export async function abrirBoletins(tela) {
  if (!est.dia) est.dia = hoje();
  if (!est.mes) est.mes = hoje().slice(0, 7);
  if (tela === 'bdDia') {
    await garantir(est.dia.slice(0, 8) + '01', fimDoMes(est.dia.slice(0, 7)), true);
    desenharDia();
  }
  if (tela === 'bdMes') {
    await garantir(est.mes + '-01', fimDoMes(est.mes), true);
    desenharMes();
  }
  if (tela === 'bdPend') {
    const ini = addDias(hoje(), -45);
    await garantir(ini, hoje(), true);
    desenharPend();
  }
}

/* ---------------- Marcar o dia ---------------- */

function desenharDia() {
  const d = est.dia;
  const todos = equipe().filter(f => !admissao(f) || admissao(f) <= d);
  const lista = filtrada().filter(f => !admissao(f) || admissao(f) <= d);
  const cont = { entregou: 0, nao_entregou: 0, correcao: 0, outros: 0, vazio: 0 };
  todos.forEach(f => {
    const s = situacaoDia(f.id, d).sit;
    if (!s) { if (!naoCobra(d, f.id)) cont.vazio++; }
    else if (s === 'entregou' || ehPend(s)) cont[s]++;
    else cont.outros++;
  });
  const fer = feriado(d);
  const vazios = lista.filter(f => !situacaoDia(f.id, d).sit);
  const aviso = escala.vale(d) && [0, 6].includes(dow(d)) ? 'Dia de descanso — não cobra boletim. Marque só quem trabalhou.' : dow(d) === 0 ? 'Domingo — dia sem boletim. Marque só quem trabalhou.'
    : fer ? `Feriado (${esc(fer.nome)}) — dia sem boletim. Marque só quem trabalhou.` : '';

  $('telaBdDia').innerHTML = cabecalho('Boletins diários', 'Marque quem entregou o boletim de serviço do dia',
    `dia<strong class="jor-cabecalho__competencia">${br(d)}</strong>${SEMANA[dow(d)]}`) + `
    <div class="jor-corpo">
      <div class="jor-barra bd-barra">
        <span class="bd-dia">
          <button class="btn mini" type="button" id="bdAnt" aria-label="Dia anterior">◀</button>
          <input type="date" id="bdData" value="${d}" max="${hoje()}">
          <button class="btn mini" type="button" id="bdProx" aria-label="Próximo dia" ${d >= hoje() ? 'disabled' : ''}>▶</button>
          ${d !== hoje() ? '<button class="btn mini" type="button" id="bdHoje">Hoje</button>' : ''}
        </span>
        ${filtros('bdBusca', 'bdFaz')}
      </div>
      ${aviso ? `<div class="jor-caixa">${aviso}</div>` : ''}
      <div class="pv-cards bd-cards">
        <div class="pv-card pv-calma"><span>Entregou</span><strong>${cont.entregou}</strong><small>de ${todos.length} no Campo</small></div>
        <div class="pv-card ${cont.nao_entregou + cont.correcao ? 'pv-atencao' : 'pv-ok'}"><span>Não entregou · em correção</span><strong>${cont.nao_entregou + cont.correcao}</strong><small>${cont.nao_entregou} não entregou · ${cont.correcao} em correção</small></div>
        <div class="pv-card pv-ok"><span>Falta · atestado · férias · afast. · descanso</span><strong>${cont.outros}</strong><small>não cobra boletim</small></div>
        <div class="pv-card ${cont.vazio ? 'pv-alerta' : 'pv-ok'}"><span>Sem marcação</span><strong>${cont.vazio}</strong><small>${cont.vazio ? 'falta marcar' : 'dia completo'}</small></div>
      </div>
      <div class="jor-acoes">
        <button class="btn principal" type="button" id="bdTodos" ${vazios.length ? '' : 'disabled'}>Marcar ${vazios.length} sem marcação como Entregou</button>
        <span class="dc-sem bd-dica">Depois, troque só as exceções.</span>
        <button class="btn" type="button" id="bdConf" title="Folha da semana com quem ficou sem boletim, para o gerente de campo marcar e assinar">Conferência de faltas (semana)</button>
      </div>
      <div class="bd-lista">
        ${lista.map(f => {
          const s = situacaoDia(f.id, d);
          const auto = s.origem && s.origem !== 'marcado';
          const atraso = s.reg?.entregue_em && s.reg.entregue_em > d;
          return `<div class="bd-linha">
            <div class="bd-quem"><b>${esc(f.nome)}</b>
              <span class="dc-sem">${esc(f.fazenda || 'sem fazenda')}${auto ? ` · <i>${esc(ORIGEM_TXT[s.origem])}</i>` : ''}${
                atraso ? ` · <span class="tag alerta">chegou em ${br(s.reg.entregue_em)}</span>` : ''}</span></div>
            <div class="bd-botoes" role="group" aria-label="Situação de ${esc(f.nome)}">
              ${ORDEM.map(k => `<button type="button" class="bd-op ${SIT[k].cls} ${auto && s.sit === k ? 'bd-auto' : ''}"
                data-fid="${f.id}" data-sit="${k}" aria-pressed="${s.sit === k}">${SIT[k].rot}</button>`).join('')}
            </div></div>${notaDescanso(f.id, d, s.sit)}`;
        }).join('') || '<div class="vazio">Ninguém do Campo com esse filtro.</div>'}
      </div>
      ${quadroEscritorio(d)}
      <p class="dc-sem jor-nota"><b>Descanso</b> = dia combinado, abate o sábado ou domingo trabalhado na mesma semana. <b>Faltou</b> não abate.
        Clique de novo no botão marcado para desmarcar. Em itálico é o que o app preencheu sozinho
        (boletim lançado na Gestão de jornada, férias ou afastamento) — marcar por cima vale mais.</p>
    </div>`;

  const irDia = n => { est.dia = n; abrirBoletins('bdDia'); };
  $('bdAnt').addEventListener('click', () => irDia(addDias(d, -1)));
  $('bdProx').addEventListener('click', () => { if (d < hoje()) irDia(addDias(d, 1)); });
  $('bdHoje')?.addEventListener('click', () => irDia(hoje()));
  $('bdData').addEventListener('change', ev => { const v = ev.target.value; if (v && v <= hoje()) irDia(v); });
  ligarFiltros('bdBusca', 'bdFaz', desenharDia);
  $('bdConf').addEventListener('click', () => abrirConferencia(conf.semanaSugerida(d, hoje())));
  $('bdTodos').addEventListener('click', async () => {
    const alvo = filtrada().filter(f => (!admissao(f) || admissao(f) <= d) && !situacaoDia(f.id, d).sit);
    for (const f of alvo) await marcar(f.id, d, 'entregou');
    avisar(`${alvo.length} marcado(s) como Entregou em ${br(d)}.` + (navigator.onLine ? '' : ' Sem rede — vai subir sozinho.'), true);
    desenharDia();
  });
  document.querySelectorAll('#telaBdDia .bd-op').forEach(b => b.addEventListener('click', async () => {
    const fid = b.dataset.fid, k = b.dataset.sit;
    const s = situacaoDia(fid, d);
    const nova = s.origem === 'marcado' && s.sit === k ? null : k;
    await marcar(fid, d, nova);
    desenharDia();
  }));
}

/* Conferência de faltas (30/12/2026): folha semanal para o gerente de campo.
   A janela abre no toque, antes de buscar os dados, senão o navegador bloqueia.
   Segue o filtro de fazenda da tela. */
/** Horas extras do mês por pessoa: { min, ate }. Mesma conta do Ponto 1 e 2, sem os
    dias de descanso trabalhados (são dias, não horas). Se a tela do DP estava em
    outro mês, volta para ele no fim. */
async function extrasDoMes(mes) {
  const r = new Map(), aberta = jd.competenciaCarregada();
  try {
    if (navigator.onLine && estado.cliente && estado.sessao) await jd.carregar(mes);
    if (!jd.dados.boletins.some(b => b.competencia === mes)) return r;
    const rel = await import('./jornada-relatorios.js');
    const ate = new Map();
    for (const b of jd.dados.boletins) if (b.competencia === mes && b.situacao !== 'cancelado' && b.data_fato >= mes &&
      b.data_fato > (ate.get(b.funcionario_id) || '')) ate.set(b.funcionario_id, b.data_fato);
    for (const d of jd.destinosDp()) for (const [l, p] of rel.pontosDoMes(mes, d.id).sep) {
      const id = l.vinculo.funcionario_id;
      if (ate.has(id)) r.set(id, { min: Math.max(0, p.p1_50 + p.p2_50 + p.p2_100), ate: ate.get(id) });
    }
  } catch (e) { avisar('A folha saiu sem as horas extras: ' + (e.message || e)); }
  finally { if (aberta && jd.competenciaCarregada() !== aberta) await jd.carregar(aberta).catch(() => {}); }
  return r;
}
async function abrirConferencia(ini, w = window.open('', '_blank')) {
  if (!w) { avisar('O navegador bloqueou a janela da folha. Libere os pop-ups deste site e toque de novo.'); return; }
  const dias = conf.diasDaSemana(ini);
  const extras = await extrasDoMes(ini.slice(0, 8) + '01');
  await garantir(dias[0], dias[6], true);
  if (w.closed) return;
  const pessoas = equipe().filter(f => casaFazenda(f, est.fazenda)).map(f => ({ id: f.id, nome: f.nome, fazenda: f.fazenda, admissao: admissao(f), extra: extras.get(f.id) || null,
    destino: jd.destinoDe(jd.unidadeDe(jd.vinculoDe(f.id)))?.nome || 'Sem destino' }));
  const grupos = conf.montar(pessoas, ini, hoje(), {
    sit: (id, d) => situacaoDia(id, d).sit,
    lancado: (id, d) => (jd.dados.bolJornada || []).some(b => b.funcionario_id === id && b.data_fato === d),
    cobra: (id, d) => d >= inicioControle() && !naoCobra(d, id),
  });
  w.document.open();
  w.document.write(conf.htmlConferencia(grupos, ini, { base: new URL('./', location.href.split(/[?#]/)[0]).href, filtro: rotFazendas(est.fazenda) }));
  w.document.close();
  const b = id => w.document.getElementById(id);
  b('cfAnt').onclick = () => abrirConferencia(addDias(ini, -7), w);
  b('cfProx').disabled = addDias(ini, 7) >= hoje();
  b('cfProx').onclick = () => abrirConferencia(addDias(ini, 7), w);
  b('cfImp').onclick = () => w.print();
}

/* Descanso em dia de semana (23/12/2026): lembra o que ele abate. */
function notaDescanso(fid, d, sit) {
  if (sit !== 'folga' || !escala.vale(d) || escala.fimDeSemana(d)) return '';
  const s = escala.semanaDe(d);
  return `<div class="bd-desc"><b>Descanso na ${escala.NOMES[dow(d)]}, ${brCurto(d)}.</b> Se trabalhar no sábado ou domingo desta semana
    (${brCurto(s[0])} a ${brCurto(s[6])}), um dia abate o outro.</div>`;
}
/* Escritório não entrega boletim, mas também troca descanso (23/12/2026). */
function quadroEscritorio(d) {
  if (!escala.vale(d) || escala.fimDeSemana(d)) return '';
  const l = jd.pessoasDp().filter(f => ativa(f) && jd.vinculoDe(f.id) && !doCampo(f) && (!admissao(f) || admissao(f) <= d))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return l.length ? `<h3 class="jor-h3">Escritório <span class="dc-sem">— marque só quem descansou neste dia</span></h3>
    <div class="bd-lista">${l.map(f => { const s = situacaoDia(f.id, d).sit;
      return `<div class="bd-linha"><div class="bd-quem"><b>${esc(f.nome)}</b></div><div class="bd-botoes">
        <button type="button" class="bd-op bd-neutro" data-fid="${f.id}" data-sit="folga" aria-pressed="${s === 'folga'}">Descanso</button></div></div>${notaDescanso(f.id, d, s)}`; }).join('')}</div>` : '';
}

/* ---------------- Mês ---------------- */

const diasDoMes = ym => { const r = []; for (let d = ym + '-01', f = fimDoMes(ym); d <= f; d = addDias(d, 1)) r.push(d); return r; };

function desenharMes() {
  const ym = est.mes;
  const dias = diasDoMes(ym);
  const lista = filtrada();
  const h = hoje();
  const pendMes = lista.reduce((s, f) => s + dias.filter(d => ehPend(situacaoDia(f.id, d).sit)).length, 0);
  const sm = semMarcacao(lista, ym + '-01', fimDoMes(ym)).length;
  const ini0 = inicioControle();
  const rolaAntes = document.querySelector('#telaBdMes .bd-rola');
  const posAntes = rolaAntes ? [rolaAntes.scrollTop, rolaAntes.scrollLeft] : null;

  $('telaBdMes').innerHTML = cabecalho('Boletins do mês', 'A grade da planilha: uma linha por pessoa, uma coluna por dia',
    `mês<strong class="jor-cabecalho__competencia">${MESES[+ym.slice(5) - 1]}/${ym.slice(0, 4)}</strong>`) + `
    <div class="jor-corpo">
      <div class="jor-barra bd-barra">
        <input type="month" id="bdMesSel" value="${ym}" max="${h.slice(0, 7)}">
        ${filtros('bdBuscaMes', 'bdFazMes')}
        <button class="btn mini" type="button" id="bdCsvMes">Baixar o mês (CSV)</button>
      </div>
      ${sm ? `<div class="jor-caixa alerta"><b>${sm} dia(s) cobrado(s) sem marcação</b> neste mês (fora descanso e feriado). Aparecem com contorno tracejado.</div>` : ''}
      <div class="bd-legenda">${ORDEM.map(k => `<span><i class="bd-cel ${SIT[k].cls}">${SIT[k].curto}</i>${SIT[k].rot}</span>`).join('')}
        <span><i class="bd-cel bd-nc"></i>Descanso / feriado</span><span><i class="bd-cel bd-vazio-cob"></i>Sem marcação</span></div>
      <div class="bd-rola dm-rola bd-fixa"><table class="bd-grade"><thead><tr><th class="bd-nome">Funcionário</th>
        ${dias.map(d => `<th class="${naoCobra(d) ? 'bd-nc' : ''}" title="${SEMANA[dow(d)]}${feriado(d) ? ' · ' + esc(feriado(d).nome) : ''}">${+d.slice(8)}<small>${SEM_LETRA[dow(d)]}</small></th>`).join('')}
        <th class="bd-tot" title="Pendentes no mês (não entregou + em correção)">Pend.</th></tr></thead><tbody>
        ${lista.map(f => {
          const adm = admissao(f);
          let n = 0;
          const cels = dias.map(d => {
            if (d > h || (adm && d < adm)) return `<td class="bd-fora"></td>`;
            const s = situacaoDia(f.id, d);
            if (ehPend(s.sit)) n++;
            const nc = naoCobra(d, f.id);
            const cls = s.sit ? SIT[s.sit].cls : nc ? 'bd-nc' : d < ini0 ? '' : 'bd-vazio-cob';
            const tit = `${br(d)} · ${s.sit ? SIT[s.sit].rot : 'sem marcação'}${s.origem && s.origem !== 'marcado' ? ' (' + ORIGEM_TXT[s.origem] + ')' : ''}${
              s.reg?.entregue_em && s.reg.entregue_em > d ? ' · chegou em ' + br(s.reg.entregue_em) : ''}`;
            return `<td class="${cls}${s.origem && s.origem !== 'marcado' ? ' bd-auto' : ''}${s.reg?.entregue_em > d ? ' bd-atraso' : ''}">
              <button type="button" data-fid="${f.id}" data-d="${d}" title="${esc(tit)}">${s.sit ? SIT[s.sit].curto : ''}</button></td>`;
          }).join('');
          return `<tr><th class="bd-nome"><button type="button" class="bd-pessoa" data-pessoa="${f.id}">${esc(f.nome)}</button></th>${cels}
            <td class="bd-tot ${n ? 'bd-tem' : ''}">${n || ''}</td></tr>`;
        }).join('') || `<tr><td colspan="${dias.length + 2}" class="vazio">Ninguém do Campo com esse filtro.</td></tr>`}
      </tbody><tfoot><tr><th class="bd-nome">Pendentes no dia</th>
        ${dias.map(d => { const n = lista.filter(f => ehPend(situacaoDia(f.id, d).sit)).length; return `<td>${n || ''}</td>`; }).join('')}
        <td class="bd-tot">${pendMes || ''}</td></tr></tfoot></table></div>
      ${barraDoc('bdBarraMes')}
      <p class="dc-sem jor-nota">Clique na célula e escolha a situação no menu (Esc fecha).
        Clique no nome para ver as pendências da pessoa e emitir o relatório. Célula com ponto marrom: boletim que chegou atrasado.</p>
    </div>`;

  ajustarAltura();
  const rola = document.querySelector('#telaBdMes .bd-rola');
  if (rola && posAntes) { rola.scrollTop = posAntes[0]; rola.scrollLeft = posAntes[1]; }

  $('bdMesSel').addEventListener('change', ev => { if (ev.target.value) { est.mes = ev.target.value; abrirBoletins('bdMes'); } });
  ligarFiltros('bdBuscaMes', 'bdFazMes', desenharMes);
  $('bdCsvMes').addEventListener('click', () => baixarCSV(csvMes(ym, lista)));
  ligarBarraDoc($('telaBdMes'));
  document.querySelectorAll('#telaBdMes td button[data-d]').forEach(b => b.addEventListener('click', ev => {
    ev.stopPropagation();
    menuCelula(b);
  }));
  document.querySelectorAll('#telaBdMes [data-pessoa]').forEach(b => b.addEventListener('click', () => dlgPessoa(b.dataset.pessoa)));
}

/* Menu ao clicar na célula (pedido dele em 24/09/2026 — ficar clicando até
   chegar na situação certa dava trabalho). Um clique abre, outro escolhe. */
/* Grade congelada (02/10/2026, pedido dele): o cabeçalho dos dias, a coluna
   dos nomes e a linha "Pendentes no dia" ficam parados; só os funcionários
   rolam. A caixa da grade ocupa a altura que sobra da janela. Mesma receita
   da grade de Folha, holerite e recibo (.dm-rola). */
function ajustarAltura() {
  // 13/10/2026: Pendências também — cabeçalho verde da tabela parado e a
  // barra de botões (Relatório geral / Enviar selecionados) sempre à vista.
  [['telaBdMes', '.bd-rola'], ['telaBdPend', '.bd-pend-rola']].forEach(([tela, sel]) => {
    const rola = document.querySelector(`#${tela} ${sel}`);
    if (!rola || $(tela).hidden) return;
    const livre = window.innerHeight - Math.max(rola.getBoundingClientRect().top, 0) - 16;
    rola.style.maxHeight = Math.max(320, livre) + 'px';
  });
}
window.addEventListener('resize', () => ajustarAltura());

function fecharMenu() {
  const m = $('bdMenu');
  if (m) m.remove();
  document.removeEventListener('pointerdown', foraDoMenu, true);
  document.removeEventListener('keydown', teclaMenu, true);
  window.removeEventListener('resize', fecharMenu);
  document.querySelector('#telaBdMes .bd-rola')?.removeEventListener('scroll', fecharMenu);
}
function foraDoMenu(ev) { if (!ev.target.closest('#bdMenu')) fecharMenu(); }
function teclaMenu(ev) {
  if (ev.key === 'Escape') { ev.preventDefault(); fecharMenu(); return; }
  if (!['ArrowDown', 'ArrowUp'].includes(ev.key)) return;
  const bs = [...document.querySelectorAll('#bdMenu button')];
  const i = bs.indexOf(document.activeElement);
  ev.preventDefault();
  bs[(i + (ev.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length]?.focus();
}
function menuCelula(cel) {
  fecharMenu();
  const fid = cel.dataset.fid, d = cel.dataset.d;
  const s = situacaoDia(fid, d);
  const f = pessoa(fid);
  const m = document.createElement('div');
  m.id = 'bdMenu';
  m.className = 'bd-menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<div class="bd-menu-tit"><b>${esc((f?.apelido || f?.nome || '').split(' ').slice(0, 2).join(' '))}</b>${brCurto(d)} · ${SEM_CURTA[dow(d)]}</div>
    ${ORDEM.map(k => `<button type="button" role="menuitem" data-sit="${k}" class="${s.sit === k ? 'bd-atual' : ''}">
      <i class="bd-cel ${SIT[k].cls}">${SIT[k].curto}</i>${SIT[k].rot}${s.sit === k && s.origem !== 'marcado' ? ' <small>(automático)</small>' : ''}</button>`).join('')}
    ${s.origem === 'marcado' ? `<button type="button" role="menuitem" data-sit="" class="bd-menu-apaga"><i class="bd-cel"></i>Apagar marcação${
      situacaoAuto(fid, d) ? ' <small>(volta ao automático)</small>' : ''}</button>` : ''}
    ${s.origem === 'jornada' ? `<div class="bd-menu-nota">Este ✓ vem do <b>boletim nº ${esc(s.bol?.numero || '—')}</b> lançado na Gestão de jornada.
        Para tirar, cancele o boletim lá — ou escolha outra situação acima, que vale mais.</div>
      <button type="button" role="menuitem" class="bd-menu-apaga" data-ir="jorBoletins"><i class="bd-cel">↗</i>Abrir boletins lançados</button>`
      : s.origem === 'dp' ? `<div class="bd-menu-nota">Vem de <b>DP › Férias › ${s.sit === 'ferias' ? 'Lançamentos' : 'Afastamentos'}</b>.
        Para tirar, corrija lá — ou escolha outra situação acima, que vale mais.</div>` : ''}`;
  document.body.appendChild(m);
  // Posição: embaixo da célula; se não couber, em cima. Nunca sai da tela.
  const r = cel.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
  const top = r.bottom + h + 8 <= innerHeight ? r.bottom + 4 : Math.max(8, r.top - h - 4);
  m.style.left = left + 'px'; m.style.top = top + 'px';
  (m.querySelector('.bd-atual') || m.querySelector('button')).focus();
  m.querySelector('[data-ir]')?.addEventListener('click', () => { fecharMenu(); irPara('jorBoletins'); });
  m.querySelectorAll('button[data-sit]').forEach(b => b.addEventListener('click', async () => {
    fecharMenu();
    await marcar(fid, d, b.dataset.sit || null);
    desenharMes();                                   // guarda e devolve a rolagem da grade
    document.querySelector(`#telaBdMes button[data-fid="${fid}"][data-d="${d}"]`)?.focus({ preventScroll: true });
  }));
  setTimeout(() => {
    document.addEventListener('pointerdown', foraDoMenu, true);
    document.addEventListener('keydown', teclaMenu, true);
    window.addEventListener('resize', fecharMenu);
    document.querySelector('#telaBdMes .bd-rola')?.addEventListener('scroll', fecharMenu);
  });
}
export const fecharMenuBoletins = fecharMenu;

/* ---------------- Pendências ---------------- */

function desenharPend() {
  const rolaAntes = document.querySelector('#telaBdPend .bd-pend-rola');
  const posAntes = rolaAntes ? rolaAntes.scrollTop : null;
  const l = comPendencia(est.pIni, est.pFim, est.pFaz, est.pTipo, est.pOrdem, est.pSit);
  // seleção para o envio em lote: só vale para quem está na lista agora
  const naLista = new Set(l.map(x => x.f.id));
  [...est.sel].forEach(id => { if (!naLista.has(id)) est.sel.delete(id); });
  const nSel = est.sel.size, todosSel = l.length > 0 && nSel === l.length;
  const todosPend = comPendencia(est.pIni, est.pFim, est.pFaz, '', 'qtd', est.pSit).flatMap(x => x.p);
  const nNao = todosPend.filter(x => x.situacao === 'nao_entregou').length;
  const nCor = todosPend.filter(x => x.situacao === 'correcao').length;
  const tagData = y => y.situacao === 'correcao'
    ? `<span class="bd-dt bd-corr" title="Em correção">${brCurto(y.data)}</span>` : `<span class="bd-dt bd-nao" title="Não entregou">${brCurto(y.data)}</span>`;
  const ini30 = addDias(hoje(), -30);
  const sm = semMarcacao(equipe(), ini30, addDias(hoje(), -1));

  $('telaBdPend').innerHTML = cabecalho('Pendências de boletim', 'Quem não entregou ou está com boletim em correção — relatório e WhatsApp',
    `posição em<strong class="jor-cabecalho__competencia">${br(hoje())}</strong>`) + `
    <div class="jor-corpo">
      <div class="jor-barra bd-barra">
        <label class="fer-filtro">De <input type="date" id="bdPIni" value="${est.pIni}" max="${hoje()}"></label>
        <label class="fer-filtro">até <input type="date" id="bdPFim" value="${est.pFim}" max="${hoje()}"></label>
        <select id="bdPTipo" class="dc-mini bd-sel" aria-label="O que cobrar">
          ${Object.entries(TIPOS_PEND).map(([k, v]) => `<option value="${k}" ${est.pTipo === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <select id="bdPSit" class="dc-mini bd-sel" aria-label="Situação do funcionário">
          ${Object.entries(SITS_PEND).map(([k, v]) => `<option value="${k}" ${est.pSit === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <div id="bdPFaz" aria-label="Fazenda"></div>
        <label class="fer-filtro">Ordem <select id="bdPOrdem" class="dc-mini bd-sel" aria-label="Ordem da lista">
          ${Object.entries(ORDENS).map(([k, v]) => `<option value="${k}" ${est.pOrdem === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select></label>
        ${est.pIni || est.pFim || est.pFaz.length || est.pTipo || est.pSit ? '<button class="btn mini" type="button" id="bdPLimpa">Limpar filtro</button>' : ''}
      </div>
      <div class="pv-cards bd-cards">
        <button type="button" class="pv-card ${nNao ? 'pv-atencao' : 'pv-ok'}" data-tipo="nao_entregou" aria-pressed="${est.pTipo === 'nao_entregou'}"><span>Não entregou</span><strong>${nNao}</strong><small>${est.pIni || est.pFim ? 'no período' : 'todos em aberto'}</small></button>
        <button type="button" class="pv-card ${nCor ? 'pv-alerta' : 'pv-ok'}" data-tipo="correcao" aria-pressed="${est.pTipo === 'correcao'}"><span>Em correção</span><strong>${nCor}</strong><small>devolvidos para corrigir</small></button>
        <div class="pv-card ${l.length ? 'pv-atencao' : 'pv-ok'}"><span>Pessoas devendo</span><strong>${l.length}</strong><small>com ao menos 1 boletim</small></div>
        <div class="pv-card ${sm.length ? 'pv-alerta' : 'pv-ok'}"><span>Sem marcação</span><strong>${sm.length}</strong><small>dias cobrados · últimos 30 dias</small></div>
      </div>
      ${sm.length ? `<div class="jor-caixa alerta"><b>${sm.length} dia(s) sem marcação</b> nos últimos 30 dias — enquanto não marcar, eles não viram pendência.
        <button class="btn mini" type="button" id="bdIrMes">Abrir o mês</button></div>` : ''}
      <div class="jor-acoes">
        <button class="btn principal" type="button" id="bdRelGeral" ${l.length ? '' : 'disabled'}>Relatório geral (${nSel ? 'selecionados' : 'todos'})</button>
        <button class="btn btn-zap" type="button" id="bdLote" ${nSel ? '' : 'disabled'} title="${nSel ? '' : 'Marque as pessoas na lista'}"><img class="ic-zap" src="img/whatsapp.png" alt="">Enviar selecionados${nSel ? ` (${nSel})` : ''}</button>
        ${nSel ? '<button class="btn mini" type="button" id="bdSelLimpa">Limpar seleção</button>' : ''}
        ${est.pTipo ? `<span class="dc-sem">Mostrando: <b>${TIPOS_PEND[est.pTipo].toLowerCase()}</b> — relatórios e WhatsApp seguem o filtro.</span>` : ''}
      </div>
      ${barraDoc('bdBarraPend')}
      <div class="fer-rola dm-rola bd-pend-rola"><table class="dc-planilha fer-tabela bd-pend"><thead><tr><th class="bd-sel-c"><input type="checkbox" id="bdSelTodos" aria-label="Selecionar todos" ${todosSel ? 'checked' : ''} ${l.length ? '' : 'disabled'}></th><th>Funcionário</th><th class="ce">Pendentes</th><th>Datas</th><th></th></tr></thead><tbody>
        ${l.map(x => `<tr class="fer-clica${est.sel.has(x.f.id) ? ' bd-marcado' : ''}" data-pessoa="${x.f.id}" tabindex="0">
          <td class="bd-sel-c"><input type="checkbox" data-sel="${x.f.id}" aria-label="Selecionar ${esc(x.f.nome)}" ${est.sel.has(x.f.id) ? 'checked' : ''}></td>
          <td><b>${esc(x.f.nome)}</b>${ativa(x.f) ? '' : ' <span class="tag inativo">inativo</span>'}<br><span class="dc-sem">${esc(x.f.fazenda || 'sem fazenda')}</span></td>
          <td class="ce"><span class="pv-num-perigo">${x.p.length}</span></td>
          <td>${x.p.slice(0, 8).map(tagData).join(' ')}${x.p.length > 8 ? ` <span class="dc-sem">+${x.p.length - 8}</span>` : ''}</td>
          <td class="bd-acoes-l"><button class="btn mini" type="button" data-rel="${x.f.id}">Relatório</button>
            <button class="btn mini btn-zap" type="button" data-zap="${x.f.id}"><img class="ic-zap" src="img/whatsapp.png" alt="">WhatsApp</button></td></tr>`).join('')
          || '<tr><td colspan="5" class="vazio">Ninguém com boletim pendente. 👏</td></tr>'}
      </tbody></table></div>
      <p class="dc-sem jor-nota">Data em marrom: não entregou · em amarelo: devolvido para correção. Clique nos cartões para cobrar só um tipo.
        Marque as caixas para enviar em lote: sai uma imagem por pessoa, cada uma como mensagem própria no WhatsApp.
        Clique na pessoa para ver as datas e dar baixa quando o boletim chegar ou voltar corrigido.</p>
    </div>`;

  ajustarAltura();
  const rolaP = document.querySelector('#telaBdPend .bd-pend-rola');
  if (rolaP && posAntes != null) rolaP.scrollTop = posAntes;
  const setP = (k, v) => { est[k] = v; desenharPend(); };
  $('bdPIni').addEventListener('change', ev => setP('pIni', ev.target.value));
  $('bdPFim').addEventListener('change', ev => setP('pFim', ev.target.value));
  montarMulti($('bdPFaz'), { opcoes: opcoesFazenda(), marcados: est.pFaz, todas: 'Todas as fazendas', plural: 'fazendas' });
  $('bdPFaz').addEventListener('change', () => setP('pFaz', $('bdPFaz').valores));
  $('bdPTipo').addEventListener('change', ev => setP('pTipo', ev.target.value));
  $('bdPSit').addEventListener('change', ev => setP('pSit', ev.target.value));
  document.querySelectorAll('#telaBdPend [data-tipo]').forEach(b => b.addEventListener('click', () =>
    setP('pTipo', est.pTipo === b.dataset.tipo ? '' : b.dataset.tipo)));
  $('bdPLimpa')?.addEventListener('click', () => { est.pIni = ''; est.pFim = ''; est.pFaz = []; est.pTipo = ''; est.pSit = ''; desenharPend(); });
  $('bdIrMes')?.addEventListener('click', () => { est.mes = sm[0].d.slice(0, 7); irPara('bdMes'); });
  $('bdPOrdem').addEventListener('change', ev => setP('pOrdem', ev.target.value));
  $('bdRelGeral').addEventListener('click', () => mostrarDoc(relGeral(est.pIni, est.pFim, est.pFaz, est.pTipo, est.pOrdem, nSel ? est.sel : null, est.pSit), 'bdBarraPend'));
  $('bdLote').addEventListener('click', ev => enviarLote(l.map(x => x.f.id).filter(id => est.sel.has(id)), ev.currentTarget));
  $('bdSelLimpa')?.addEventListener('click', () => { est.sel.clear(); desenharPend(); });
  $('bdSelTodos')?.addEventListener('change', ev => {
    if (ev.target.checked) l.forEach(x => est.sel.add(x.f.id)); else est.sel.clear();
    desenharPend();
  });
  ligarBarraDoc($('telaBdPend'));
  const t = $('telaBdPend');
  t.querySelectorAll('[data-rel]').forEach(b => b.addEventListener('click', ev => {
    ev.stopPropagation(); verRelatorio(b.dataset.rel, 'bdBarraPend');
  }));
  t.querySelectorAll('[data-zap]').forEach(b => b.addEventListener('click', ev => {
    ev.stopPropagation(); enviarZap(b.dataset.zap, b);
  }));
  t.querySelectorAll('.bd-sel-c').forEach(c => c.addEventListener('click', ev => ev.stopPropagation()));
  t.querySelectorAll('[data-sel]').forEach(c => c.addEventListener('change', () => {
    if (c.checked) est.sel.add(c.dataset.sel); else est.sel.delete(c.dataset.sel);
    desenharPend();
  }));
  t.querySelectorAll('tr[data-pessoa]').forEach(r => {
    r.addEventListener('click', () => dlgPessoa(r.dataset.pessoa));
    r.addEventListener('keydown', ev => { if (ev.key === 'Enter') dlgPessoa(r.dataset.pessoa); });
  });
}

/* ---------------- Diálogo da pessoa ---------------- */

function dlgPessoa(fid) {
  const f = pessoa(fid);
  if (!f) return;
  const p = pendenciasDe(fid, est.pIni, est.pFim, est.pTipo);
  const dlg = $('dlgBd');
  $('dlgBdCorpo').innerHTML = `<h3>${esc(f.nome)}</h3>
    <p class="dc-sem">${esc(f.fazenda || 'sem fazenda')}${f.cargo ? ' · ' + esc(f.cargo) : ''} · ${p.length} boletim(ns) pendente(s)${
      est.pIni || est.pFim ? ' no período ' + esc(rotPeriodo(est.pIni, est.pFim)) : ''}</p>
    ${p.length ? `<table class="dc-planilha"><thead><tr><th>Data</th><th>Dia</th><th>Situação</th><th></th></tr></thead><tbody>
      ${p.map(x => `<tr><td>${br(x.data)}</td><td>${SEMANA[dow(x.data)]}</td>
        <td><span class="bd-dt ${SIT[x.situacao].cls}">${SIT[x.situacao].rot}</span></td>
        <td class="ce"><button class="btn mini" type="button" data-chegou="${x.data}" data-sit="${x.situacao}">${
          x.situacao === 'correcao' ? 'Voltou corrigido' : 'Chegou hoje'}</button></td></tr>`).join('')}
    </tbody></table>` : '<div class="vazio">Nada pendente.</div>'}
    <label class="campo plena" style="margin-top:10px">Recado para o WhatsApp
      <textarea id="bdZapTexto" rows="7" readonly>${esc(textoZap(fid, est.pIni, est.pFim, est.pTipo))}</textarea></label>
    <div class="barra entre" style="margin-top:10px"><button class="btn" type="button" id="bdDlgFechar">Fechar</button>
      <span><button class="btn mini" type="button" id="bdCopiar">Copiar texto</button>
      <button class="btn mini btn-zap" type="button" id="bdDlgZap"><img class="ic-zap" src="img/whatsapp.png" alt="">WhatsApp</button>
      <button class="btn principal" type="button" id="bdDlgRel">Relatório individual</button></span></div>`;
  if (!dlg.open) dlg.showModal();
  $('bdDlgFechar').addEventListener('click', () => dlg.close());
  $('bdCopiar').addEventListener('click', async () => {
    const t = $('bdZapTexto').value;
    try { await navigator.clipboard.writeText(t); avisar('Texto copiado — é só colar na conversa.', true); }
    catch { $('bdZapTexto').select(); document.execCommand?.('copy'); avisar('Texto selecionado — use Ctrl+C.', true); }
  });
  $('bdDlgZap').addEventListener('click', ev => enviarZap(fid, ev.currentTarget));
  $('bdDlgRel').addEventListener('click', () => {
    dlg.close();
    const tela = !$('telaBdMes')?.hidden ? 'bdMes' : 'bdPend';
    verRelatorio(fid, tela === 'bdMes' ? 'bdBarraMes' : 'bdBarraPend');
  });
  $('dlgBdCorpo').querySelectorAll('[data-chegou]').forEach(b => b.addEventListener('click', async () => {
    await marcar(fid, b.dataset.chegou, 'entregou', { entregue_em: hoje() });
    avisar(b.dataset.sit === 'correcao' ? `Boletim de ${br(b.dataset.chegou)} voltou corrigido em ${br(hoje())}.`
      : `Boletim de ${br(b.dataset.chegou)} baixado — chegou em ${br(hoje())}.`, true);
    dlgPessoa(fid);
    const aberta = ['bdPend', 'bdMes', 'bdDia'].find(t => !$('tela' + t[0].toUpperCase() + t.slice(1))?.hidden);
    if (aberta === 'bdPend') desenharPend();
    if (aberta === 'bdMes') desenharMes();
  }));
}

/* O calendário mostra as faltas dos meses que têm pendência: carrega esses
   meses antes de montar a folha. */
async function verRelatorio(fid, barra) {
  const meses = [...new Set(pendenciasDe(fid, est.pIni, est.pFim, est.pTipo).map(x => x.data.slice(0, 7)))];
  for (const ym of meses) await garantir(ym + '-01', fimDoMes(ym));
  mostrarDoc(relIndividual(fid, est.pIni, est.pFim, est.pTipo), barra);
}

/* ---------------- resumo para o Painel do DP ---------------- */
export function resumoPainel() {
  const pend = (jd.dados.bolEntregas || []).filter(x => ehPend(x.situacao));
  return { pendentes: pend.length, pessoas: new Set(pend.map(x => x.funcionario_id)).size,
    naoEntregou: pend.filter(x => x.situacao === 'nao_entregou').length, correcao: pend.filter(x => x.situacao === 'correcao').length };
}

/* Painel do DP (23/10/2026, pedido dele): "lancei todos os boletins que
   recebi?". Conta por funcionário × dia, pela DATA DO FATO no mês:
   recebido = marcado Entregou em Boletins diários OU já lançado na Gestão de
   jornada (se foi lançado, chegou); lançado = tem boletim na Gestão de
   jornada; pendente = recebido sem lançamento; a cobrar = não entregou ou
   em correção no mês. Os dados já vêm recortados pelo DP do login. */
/* Situação marcada em Boletins diários → tipo do dia na Gestão de jornada.
   Folga não tem tipo na Gestão de jornada (não entra no Relatório Horas Extras). */
const SIT_OCOR = { faltou: 'FALTA', atestado: 'ATESTADO' };

export function recebidosDoMes(ini, fim, fonte = jd.dados) {
  // ini pode ser uma função (vários meses escolhidos no painel, 23/10/2026).
  const noMes = typeof ini === 'function' ? ini : d => d >= ini && d <= fim;
  const lanc = new Set((fonte.bolJornada || [])
    .filter(b => b.situacao !== 'cancelado' && noMes(b.data_fato) && jd.noMeuDp(b.funcionario_id))
    .map(b => b.funcionario_id + '|' + b.data_fato));
  const marc = (fonte.bolEntregas || []).filter(x => noMes(x.data) && jd.noMeuDp(x.funcionario_id));
  const ent = marc.filter(x => x.situacao === 'entregou');
  const rec = new Set([...lanc, ...ent.map(x => x.funcionario_id + '|' + x.data)]);
  const pend = ent.filter(x => !lanc.has(x.funcionario_id + '|' + x.data));
  const grupos = new Map();
  for (const x of pend) {
    if (!grupos.has(x.funcionario_id)) grupos.set(x.funcionario_id, []);
    grupos.get(x.funcionario_id).push(x.data);
  }
  const nomes = new Map(jd.pessoasDp().map(f => [f.id, f.nome]));
  const porPessoa = [...grupos].map(([fid, dias]) => ({ fid, nome: nomes.get(fid) || '—', dias: dias.sort() }))
    .sort((a, b) => b.dias.length - a.dias.length || a.nome.localeCompare(b.nome, 'pt-BR'));
  // Faltas e atestados marcados em Boletins diários e ainda sem lançamento na
  // Gestão de jornada (23/10/2026, pedido dele: "o painel não me lembra de
  // lançar as faltas e atestados" — sem eles o Relatório Horas Extras sai
  // incompleto). Uma linha por pessoa × tipo, com os dias.
  const ocor = marc.filter(x => SIT_OCOR[x.situacao] && !lanc.has(x.funcionario_id + '|' + x.data));
  const gOc = new Map();
  for (const x of ocor) {
    const k = x.funcionario_id + '|' + x.situacao;
    if (!gOc.has(k)) gOc.set(k, { fid: x.funcionario_id, sit: x.situacao, tipo: SIT_OCOR[x.situacao], dias: [] });
    gOc.get(k).dias.push(x.data);
  }
  const ocorrencias = [...gOc.values()].map(o => ({ ...o, nome: nomes.get(o.fid) || '—', dias: o.dias.sort() }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.sit.localeCompare(b.sit));
  return { recebidos: rec.size, lancados: lanc.size, pendentes: pend.length,
    cobrar: marc.filter(x => ehPend(x.situacao)).length, porPessoa,
    ocorPendentes: ocor.length, ocorrencias };
}

/* ===================================================================
   LIGAÇÃO
   =================================================================== */

export function ligarBoletins(navegar, aviso) {
  if (navegar) irPara = navegar;
  if (aviso) avisar = aviso;
}

export function limparBoletins() {
  carregados.clear();
  Object.assign(est, { dia: null, mes: null, busca: '', fazenda: [], pIni: '', pFim: '', pFaz: [], pTipo: '', pSit: '', pOrdem: 'qtd', sel: new Set() });
}
