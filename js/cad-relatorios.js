// cad-relatorios.js — Cadastros › Relatórios (29/09/2026)
//
// Mesmo formato do DP › Relatórios, a pedido dele: filtros no alto, uma aba
// por assunto e, em cada relatório, Visualizar, Imprimir e Excel. Tudo sai do
// cadastro de funcionários (estado.funcionarios) — não depende do RH nem do DP.
//
// Documentos no padrão SAKUMA (verde #84BD00, marrom #744F28, cinza #51534A,
// Arial, sem preto), marca no alto e LOP no rodapé, como os do DP e do RH.

import { estado } from './store.js';
import { montarMulti } from './multisel.js';
import { mostrar, imprimir } from './jornada-relatorios.js';
import { quadroPara } from './rh.js';
import * as jd from './jornada-dados.js';
import { pode } from './acesso.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const br = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
const anosDesde = iso => {
  if (!iso) return null;
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const [ha, hm, hd] = hoje().split('-').map(Number);
  let n = ha - a;
  if (hm < m || (hm === m && hd < d)) n--;
  return n >= 0 ? n : null;
};
const tempoCasa = iso => {
  const n = anosDesde(iso);
  if (n == null) return '';
  return n === 0 ? 'menos de 1 ano' : n === 1 ? '1 ano' : `${n} anos`;
};
const limpo = s => String(s || '').trim();
/* Mesma fazenda escrita de dois jeitos (COCAO / COCÃO) virava duas opções no
   filtro: desmarcava uma e a outra continuava saindo (07/12/2026). Aqui caixa,
   acento e espaço não contam; vale a grafia mais usada no cadastro. */
const chaveFaz = s => limpo(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toUpperCase();
let grafias = new Map();   // refeito toda vez que a tela é desenhada
function grafiaFaz() {
  const conta = new Map();
  for (const f of estado.funcionarios) {
    const t = limpo(f.fazenda);
    if (!t) continue;
    const k = chaveFaz(t);
    if (!conta.has(k)) conta.set(k, new Map());
    conta.get(k).set(t, (conta.get(k).get(t) || 0) + 1);
  }
  return new Map([...conta].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))[0][0]]));
}
const fazDe = f => limpo(f.fazenda) && (grafias.get(chaveFaz(f.fazenda)) || limpo(f.fazenda));
const fazendas = () => [...grafias.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const cpfBR = c => {
  const d = String(c || '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : limpo(c);
};

/* ---------------- filtros ---------------- */

const est = {
  aba: 'equipe',
  situacao: 'ATIVO',
  empregador: '',
  fazendas: [],
  mes: new Date().getMonth(),
  folhaPorFazenda: false,   // Funcionários por fazenda: cada empregador + fazenda em uma folha
  quadradinho: false,       // quadradinho vazio ao lado do nome, para marcar à caneta
};

const doFiltro = () => estado.funcionarios.filter(f =>
  (!est.situacao || (f.situacao || 'ATIVO') === est.situacao) &&
  (!est.empregador || limpo(f.empregador) === est.empregador) &&
  (!est.fazendas.length || est.fazendas.some(z => z === '-' ? !fazDe(f) : fazDe(f) === z)))
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

const valores = campo => [...new Set(estado.funcionarios.map(f => limpo(f[campo])).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, 'pt-BR'));

const rotSituacao = () => est.situacao === 'ATIVO' ? 'só ativos' : est.situacao === 'INATIVO' ? 'só inativos' : 'ativos e inativos';
const rotFazendas = () => est.fazendas.length
  ? est.fazendas.map(z => z === '-' ? 'sem fazenda' : z).join(', ') : 'todas as fazendas';
const recorte = () => [est.empregador, rotFazendas(), rotSituacao()].filter(Boolean).join(' · ');

/* ---------------- moldura do documento ---------------- */

function documento({ titulo, subtitulo, corpo, paisagem = false }) {
  return `
  <article class="rel${paisagem ? ' rel-paisagem' : ''}">
    <header class="rel-cabecalho">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo">
        <h1>${esc(titulo)}</h1>
        <p>${esc(subtitulo)}</p>
      </div>
      <div class="rel-comp">
        <span>emitido em</span>
        <strong>${br(hoje())}</strong>
        <span>${esc(recorte())}</span>
      </div>
    </header>
    ${corpo}
    <footer class="rel-rodape">
      <img src="img/lop-marca.png" alt="LOP">
      <span class="rel-lop">Inteligência para o agronegócio</span>
    </footer>
  </article>`;
}

const tabela = (cols, linhas, total, vazio = 'Ninguém neste recorte.') => `
  <table class="rel-tabela">
    <thead><tr>${cols.map(c => `<th${c.num ? ' class="rel-num"' : ''}>${esc(c.t)}</th>`).join('')}</tr></thead>
    <tbody>${linhas.length ? linhas.map(l => `<tr>${l.map((v, i) =>
      `<td${cols[i].num ? ' class="rel-num"' : ''}>${v}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${cols.length}" class="rel-vazio">${vazio}</td></tr>`}</tbody>
    ${total ? `<tfoot><tr><td colspan="${cols.length}">${total}</td></tr></tfoot>` : ''}
  </table>`;

function baixarCsv(nome, linhas) {
  const limpar = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const csv = linhas.map(l => l.map(limpar).join(';')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const nomeArq = base => `${base}-${recorte().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\W+/g, '-').replace(/^-|-$/g, '').toLowerCase()}-${hoje()}.csv`;

/* ---------------- os relatórios ---------------- */

/* Quadro de pessoal: o mesmo documento de sempre, com os filtros daqui. */
function quadro() {
  return quadroPara({
    gente: doFiltro(),
    rotulo: [est.empregador, rotFazendas()].filter(Boolean).join(' · '),
    empFixo: !!est.empregador,
    fazUma: est.fazendas.length === 1,
    situacao: rotSituacao(),
  });
}

/* Nome com o quadradinho vazio na frente (07/12/2026) — só no papel e na prévia;
   o Excel continua só com o nome. */
const comQuad = html => est.quadradinho ? `<span class="rel-quad"></span>${html}` : html;

function lista() {
  const l = doFiltro();
  const cols = ['Nome', 'Empregador', 'Fazenda', 'Setor', 'Cargo', 'Admissão', 'Tempo de casa', 'Situação'];
  const linhas = l.map(f => [f.nome, limpo(f.empregador), fazDe(f), limpo(f.setor), limpo(f.cargo),
    br(f.admissao), tempoCasa(f.admissao), f.situacao || 'ATIVO']);
  return {
    html: documento({
      titulo: 'LISTA DE FUNCIONÁRIOS', subtitulo: 'Cadastro · quem está no recorte escolhido', paisagem: true,
      corpo: tabela(cols.map(t => ({ t })), linhas.map(r => r.map((v, i) => i ? esc(v) : comQuad(esc(v)))), `${l.length} funcionário(s)`),
    }),
    csv: [cols, ...linhas],
  };
}

/* Painel do começo do relatório (07/12/2026): quantos por empregador, fazenda e
   sexo; o mais novo, o mais velho, o de mais casa e o mais recente. As barras
   são SVG porque forma desenhada sempre imprime, fundo não. */
function painelEquipe(l) {
  const contar = (de, ordem) => {
    const m = new Map();
    for (const f of l) { const k = de(f); m.set(k, (m.get(k) || 0) + 1); }
    return [...m].sort(ordem || ((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR')));
  };
  const barras = (titulo, itens) => `<div class="rel-pn-q"><h3>${titulo}</h3>${itens.map(([t, n]) => `
      <div class="rel-pn-l"><span>${esc(t)}</span><b>${n}<small> · ${Math.round(n * 100 / l.length)}%</small></b>
        <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="4" fill="#E8EBE0"/><rect width="${n * 100 / l.length}" height="4" fill="#84BD00"/></svg></div>`).join('')}</div>`;
  // Empate (mesma data) mostra os nomes; com mais de dois, "e mais N".
  const ponta = (titulo, campo, maior, texto) => {
    // nascimento com menos de 14 anos é erro de digitação no cadastro: fica fora
    const com = l.filter(f => f[campo] && anosDesde(f[campo]) != null && (campo !== 'nascimento' || anosDesde(f[campo]) >= 14));
    if (!com.length) return `<div><span>${titulo}</span><b>—</b><small>sem data no cadastro</small></div>`;
    const dia = f => String(f[campo]).slice(0, 10);
    const alvo = com.map(dia).reduce((a, b) => (maior ? b > a : b < a) ? b : a);
    const q = com.filter(f => dia(f) === alvo);
    const nomes = q.length <= 2 ? q.map(f => f.nome).join(' e ') : `${q[0].nome} e mais ${q.length - 1}`;
    return `<div><span>${titulo}</span><b>${esc(nomes)}</b><small>${texto(alvo)}</small></div>`;
  };
  const anos = d => { const n = anosDesde(d); return `${n} ${n === 1 ? 'ano' : 'anos'}`; };
  return `<section class="rel-pn">
    <div class="rel-pn-tres">
      ${barras('Por empregador', contar(f => limpo(f.empregador) || 'Sem empregador'))}
      ${barras('Por fazenda', contar(f => fazDe(f) || 'Sem fazenda no cadastro'))}
      <div>${barras('Por sexo', contar(f => ({ M: 'Homens', F: 'Mulheres' }[limpo(f.sexo).toUpperCase()] || 'Não informado')))}
        <div class="rel-pn-total"><span>Total de funcionários</span><b>${l.length}</b></div></div>
    </div>
    <div class="rel-pn-pontas">
      ${ponta('Mais novo', 'nascimento', true, d => `${anos(d)} · nasc. ${br(d)}`)}
      ${ponta('Mais velho', 'nascimento', false, d => `${anos(d)} · nasc. ${br(d)}`)}
      ${ponta('Mais tempo de casa', 'admissao', false, d => `${tempoCasa(d)} · desde ${br(d)}`)}
      ${ponta('Mais recente na casa', 'admissao', true, d => `admissão em ${br(d)}`)}
    </div>
  </section>`;
}

/* Funcionários por fazenda (07/12/2026): pedido dele, no estilo dos relatórios
   do DP — um bloco por empregador + fazenda (FABIO — LOTE 35, MASSATO — LOTE 35).
   No lugar da coluna Empregador, nascimento e idade. Pode sair tudo seguido ou
   uma folha para cada bloco. Quem não tem fazenda no cadastro fica no fim. */
// comCpf (08/12/2026): o relatório com os dados do funcionário, como item separado —
// CPF, data de nascimento e idade em colunas próprias, função e sem setor.
function porFazenda(comCpf = false) {
  const l = doFiltro();
  const mapa = new Map();
  for (const f of l) {
    const emp = limpo(f.empregador) || 'SEM EMPREGADOR', faz = fazDe(f);
    const k = emp + '|' + faz;
    if (!mapa.has(k)) mapa.set(k, { emp, faz: faz || 'SEM FAZENDA NO CADASTRO', sem: !faz, gente: [] });
    mapa.get(k).gente.push(f);
  }
  const grupos = [...mapa.values()].sort((a, b) =>
    a.sem - b.sem || a.emp.localeCompare(b.emp, 'pt-BR') || a.faz.localeCompare(b.faz, 'pt-BR'));
  const comSit = est.situacao !== 'ATIVO';   // só ativos: a coluna seria toda igual
  const fim = f => [...(comCpf ? [] : [limpo(f.setor)]), limpo(f.cargo), br(f.admissao), tempoCasa(f.admissao), ...(comSit ? [f.situacao || 'ATIVO'] : [])];
  const colsFim = [...(comCpf ? ['Função'] : ['Setor', 'Cargo']), 'Admissão', 'Tempo de casa', ...(comSit ? ['Situação'] : [])];
  const cpf = f => comCpf ? [cpfBR(f.cpf)] : [];
  const colCpf = comCpf ? ['CPF'] : [];
  const cols = ['Nome', ...colCpf, ...(comCpf ? ['Data de nascimento', 'Idade'] : ['Nascimento - Idade']), ...colsFim];
  const idade = f => anosDesde(f.nascimento);
  const nasc = f => !f.nascimento ? '' : br(f.nascimento) + (idade(f) == null ? '' : ` - ${idade(f)} ${idade(f) === 1 ? 'ano' : 'anos'}`);
  const conta = n => `${n} ${n === 1 ? 'funcionário' : 'funcionários'}`;
  const MAI = t => t.toLocaleUpperCase('pt-BR');

  // O título vai dentro do cabeçalho da tabela: se ela passar de uma folha
  // para outra, o nome repete no alto.
  const bloco = g => tabela(cols.map(t => ({ t })),
    g.gente.map(f => [f.nome, ...cpf(f), ...(comCpf ? [br(f.nascimento), f.nascimento && idade(f) != null ? `${idade(f)} ${idade(f) === 1 ? 'ano' : 'anos'}` : ''] : [nasc(f)]), ...fim(f)].map((v, i) => i ? esc(v) || '—' : comQuad(esc(v)))), conta(g.gente.length))
    .replace('class="rel-tabela"', `class="rel-tabela rel-porfaz${comCpf ? ' com-cpf' : ''}"`)
    .replace('<thead>', () => `<colgroup>${cols.map(() => '<col>').join('')}</colgroup><thead><tr class="rel-porfaz-nome"><th colspan="${cols.length}">${esc(MAI(`${g.emp} — ${g.faz}`))}</th></tr>`);
  const folha = (corpo, i, n) => `
  <article class="rel rel-dp rel-paisagem rel-porfaz-folha${i ? ' folha2' : ''}">
    <header class="rel-cabecalho rel-cab-dp">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo">
        <h1>FUNCIONÁRIOS POR FAZENDA${comCpf ? ' — COM CPF' : ''}</h1>
        <p>POSIÇÃO EM ${br(hoje())}</p>
      </div>
      <div class="rel-comp">${esc(est.empregador || 'todos os empregadores')}<br>${esc(rotSituacao())}${n > 1 ? `<br>folha ${i + 1} de ${n}` : ''}</div>
    </header>
    ${corpo}
    <footer class="rel-rodape">
      <img src="img/lop-marca.png" alt="LOP">
      <span class="rel-lop">Inteligência para o agronegócio</span>
    </footer>
  </article>`;

  const corpos = !grupos.length ? ['<p class="rel-vazio">Ninguém neste recorte.</p>']
    : est.folhaPorFazenda ? [painelEquipe(l), ...grupos.map(bloco)]
    : [painelEquipe(l) + grupos.map(bloco).join('')];
  return {
    html: corpos.map((c, i) => folha(c, i, corpos.length)).join(''),
    csv: [['Empregador', 'Fazenda', 'Nome', ...colCpf, 'Nascimento', 'Idade', ...colsFim],
      ...grupos.flatMap(g => g.gente.map(f => [g.emp, g.faz, f.nome, ...cpf(f), br(f.nascimento), idade(f) ?? '', ...fim(f)]))],
  };
}

function emergencia() {
  const l = doFiltro();
  const cols = ['Nome', 'Fazenda', 'Telefone', 'Recado', 'Contato de emergência', 'Parentesco', 'Telefone de emergência'];
  const linhas = l.map(f => [f.nome, fazDe(f), limpo(f.telefone), limpo(f.telefone_recado),
    limpo(f.emergencia_nome), limpo(f.emergencia_parentesco), limpo(f.emergencia_telefone)]);
  const sem = l.filter(f => !limpo(f.emergencia_telefone)).length;
  return {
    html: documento({
      titulo: 'CONTATOS DE EMERGÊNCIA', subtitulo: 'Para deixar na sede e nos veículos', paisagem: true,
      corpo: tabela(cols.map(t => ({ t })), linhas.map(r => r.map(v => esc(v) || '—')),
        `${l.length} funcionário(s)${sem ? ` · ${sem} sem telefone de emergência no cadastro` : ''}`),
    }),
    csv: [cols, ...linhas],
  };
}

function transporte() {
  const l = doFiltro();
  const sim = v => v === true || v === 'true' ? 'Sim' : v === false || v === 'false' ? 'Não' : '';
  const cols = ['Nome', 'Fazenda', 'Município', 'Bairro', 'Transporte da empresa', 'Ponto de embarque', 'Alojamento'];
  const linhas = l.map(f => [f.nome, fazDe(f), limpo(f.municipio), limpo(f.bairro),
    sim(f.transporte_empresa), limpo(f.ponto_embarque), sim(f.alojamento)]);
  return {
    html: documento({
      titulo: 'TRANSPORTE E ALOJAMENTO', subtitulo: 'Onde mora, embarque e alojamento', paisagem: true,
      corpo: tabela(cols.map(t => ({ t })), linhas.map(r => r.map(v => esc(v) || '—')), `${l.length} funcionário(s)`),
    }),
    csv: [cols, ...linhas],
  };
}

function aniversariantes() {
  const l = doFiltro()
    .filter(f => f.nascimento && Number(String(f.nascimento).slice(5, 7)) - 1 === est.mes)
    .sort((a, b) => String(a.nascimento).slice(8, 10).localeCompare(String(b.nascimento).slice(8, 10)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const cols = ['Dia', 'Nome', 'Fazenda', 'Idade que completa'];
  const ano = new Date().getFullYear();
  const linhas = l.map(f => [String(f.nascimento).slice(8, 10), f.nome + (f.apelido ? ` (${limpo(f.apelido)})` : ''),
    fazDe(f), String(ano - Number(String(f.nascimento).slice(0, 4)))]);
  return {
    html: documento({
      titulo: `ANIVERSARIANTES DE ${MESES[est.mes].toUpperCase()}`, subtitulo: `${ano} · SAKUMA Agronegócios`,
      corpo: tabela([{ t: 'Dia' }, { t: 'Nome' }, { t: 'Fazenda' }, { t: 'Idade que completa', num: true }],
        linhas.map(r => r.map(esc)), `${l.length} aniversariante(s) em ${MESES[est.mes]}`),
    }),
    csv: [cols, ...linhas],
  };
}

/* O que falta no cadastro — para completar antes que outro módulo precise. */
const CAMPOS = [
  ['admissao', 'admissão'], ['nascimento', 'nascimento'], ['sexo', 'sexo'], ['origem', 'origem (regional/migrante)'], ['cpf', 'CPF'],
  ['pis', 'PIS'], ['cargo', 'cargo'], ['setor', 'setor'], ['empregador', 'empregador'],
  ['fazenda', 'fazenda'], ['telefone', 'telefone'], ['emergencia_telefone', 'contato de emergência'],
];
function incompleto() {
  const l = doFiltro().map(f => ({ f, falta: CAMPOS.filter(([k]) => !limpo(f[k])).map(([, t]) => t) }))
    .filter(x => x.falta.length)
    .sort((a, b) => b.falta.length - a.falta.length || a.f.nome.localeCompare(b.f.nome, 'pt-BR'));
  const porCampo = CAMPOS.map(([, t]) => [t, l.filter(x => x.falta.includes(t)).length]).filter(([, n]) => n);
  const cols = ['Nome', 'Fazenda', 'CPF', 'Faltam', 'O que falta'];
  const linhas = l.map(x => [x.f.nome, fazDe(x.f), cpfBR(x.f.cpf), String(x.falta.length), x.falta.join(', ')]);
  const total = doFiltro().length;
  return {
    html: documento({
      titulo: 'CADASTRO INCOMPLETO', subtitulo: 'Quem tem campo importante em branco',
      corpo: `
        <div class="rel-ficha">
          <div><span>No recorte</span><b>${total}</b></div>
          <div><span>Completos</span><b>${total - l.length}</b></div>
          <div><span>Com falta</span><b>${l.length}</b></div>
        </div>
        ${porCampo.length ? `<p class="rel-nota">${porCampo.map(([t, n]) => `<b>${esc(t)}</b>: ${n}`).join(' · ')}</p>` : ''}
        ${tabela([{ t: 'Nome' }, { t: 'Fazenda' }, { t: 'CPF' }, { t: 'Faltam', num: true }, { t: 'O que falta' }],
          linhas.map(r => r.map(v => esc(v) || '—')), l.length ? `${l.length} cadastro(s) para completar` : '',
          'Todos os cadastros deste recorte estão completos.')}`,
    }),
    csv: [cols, ...linhas],
  };
}

const ABAS = [
  ['equipe', 'Equipe'],
  ['contato', 'Contato e transporte'],
  ['aniversario', 'Aniversários'],
  ['conferencia', 'Conferência do cadastro'],
];
const RELS = {
  equipe: [
    { k: 'quadro', nome: 'Quadro de pessoal', desc: 'Composição do time: empregador, fazenda, setor, cargo, sexo, idade e tempo de casa', gerar: quadro, principal: true },
    { k: 'lista', nome: 'Lista de funcionários', desc: 'Nome, empregador, fazenda, setor, cargo, admissão e tempo de casa', gerar: lista, fazenda: true },
    { k: 'porfazenda', nome: 'Funcionários por fazenda', desc: 'Painel da equipe no início e os funcionários separados por empregador e fazenda', gerar: () => porFazenda(), fazenda: true, folha: true },
    { k: 'porfazendacpf', nome: 'Funcionários por fazenda com CPF', desc: 'Nome, CPF, data de nascimento, idade, função, admissão e tempo de casa', gerar: () => porFazenda(true), fazenda: true, folha: true },
  ],
  contato: [
    { k: 'emergencia', nome: 'Contatos de emergência', desc: 'Telefone, recado e a quem avisar em caso de acidente', gerar: emergencia, principal: true },
    { k: 'transporte', nome: 'Transporte e alojamento', desc: 'Município, bairro, ponto de embarque e alojamento', gerar: transporte },
  ],
  aniversario: [
    { k: 'aniv', nome: 'Aniversariantes do mês', desc: 'Dia, nome, fazenda e a idade que completa', gerar: aniversariantes, principal: true },
  ],
  conferencia: [
    { k: 'incompleto', nome: 'Cadastro incompleto', desc: 'Quem está sem admissão, nascimento, sexo, CPF, PIS, cargo, fazenda, telefone ou contato de emergência', gerar: incompleto, principal: true },
  ],
};
const DICAS = {
  equipe: 'Os filtros do alto valem para todos os relatórios desta tela.',
  contato: 'Uso interno — traz telefones. Imprima só o que for para ficar na sede ou nos veículos.',
  aniversario: 'Escolha o mês ao lado. A folha decorada para o mural continua em Funcionários › Aniversariantes.',
  conferencia: 'Uso interno — para completar o cadastro antes que outro módulo precise do dado.',
};

/* ---------------- a tela ---------------- */

export function desenharCadRelatorios() {
  const alvo = $('telaCadRelatorios');
  if (!alvo) return;
  grafias = grafiaFaz();
  const n = doFiltro().length;
  const emps = valores('empregador');

  alvo.innerHTML = `
    <header class="jor-cabecalho"><div>
      <div class="jor-cabecalho__titulo">Relatórios</div>
      <div class="jor-cabecalho__sub">Uma aba por assunto; prévia na tela primeiro</div></div>
      <div class="jor-cabecalho__direita">posição em<strong class="jor-cabecalho__competencia">${br(hoje())}</strong></div></header>
    <div class="jor-corpo">
      <div class="jor-barra rel-filtros cr-filtros">
        <label>Situação <select id="crSit" class="dc-mini">
          <option value="ATIVO"${est.situacao === 'ATIVO' ? ' selected' : ''}>Só ativos</option>
          <option value=""${est.situacao === '' ? ' selected' : ''}>Todos</option>
          <option value="INATIVO"${est.situacao === 'INATIVO' ? ' selected' : ''}>Só inativos</option></select></label>
        <label>Empregador <select id="crEmp" class="dc-mini">
          <option value="">Todos os empregadores</option>
          ${emps.map(e => `<option${e === est.empregador ? ' selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
        <div class="cr-campo">Fazenda <div id="crFaz"></div></div>
        <span class="dc-sem">${n} pessoa(s) no recorte</span>
      </div>
      <div class="rel-abas" role="tablist">
        ${ABAS.map(([k, t]) => `<button type="button" role="tab" class="rel-aba${k === est.aba ? ' ativa' : ''}" data-cr-aba="${k}">${t}</button>`).join('')}
      </div>
      <div class="rel-abacorpo">
        ${est.aba === 'aniversario' ? `<div class="jor-barra rel-filtros"><label>Mês <select id="crMes" class="dc-mini">
          ${MESES.map((m, i) => `<option value="${i}"${i === est.mes ? ' selected' : ''}>${m}</option>`).join('')}</select></label></div>` : ''}
        <p class="dc-sem jor-nota rel-dica">${DICAS[est.aba]}</p>
        ${RELS[est.aba].map(r => `<div class="rel-linha">
          <b>${esc(r.nome)}</b><span class="dc-sem">${esc(r.desc)}</span>
          <span class="rel-linha__acoes">
            ${r.fazenda ? `<label class="cr-folha"><input type="checkbox" data-cr-quad${est.quadradinho ? ' checked' : ''}> Com quadradinho para marcar</label>` : ''}
            ${r.folha ? `<label class="cr-folha"><input type="checkbox" data-cr-folha${est.folhaPorFazenda ? ' checked' : ''}> Uma folha para cada</label>` : ''}
            ${r.fazenda ? '<span data-cr-faz aria-label="Fazenda"></span>' : ''}
            <button class="btn${r.principal ? ' principal' : ''}" type="button" data-cr-ver="${r.k}">Visualizar</button>
            <button class="btn" type="button" data-cr-imp="${r.k}">Imprimir</button>
            <button class="btn mini" type="button" data-cr-csv="${r.k}">Excel</button>
          </span></div>`).join('')}
      </div>
    </div>`;

  const fechar = () => { const p = $('jorImpressao'); if (p) { p.hidden = true; p.innerHTML = ''; } };
  $('crSit').addEventListener('change', ev => { est.situacao = ev.target.value; fechar(); desenharCadRelatorios(); });
  $('crEmp').addEventListener('change', ev => { est.empregador = ev.target.value; fechar(); desenharCadRelatorios(); });
  $('crMes')?.addEventListener('change', ev => { est.mes = Number(ev.target.value); fechar(); desenharCadRelatorios(); });
  const semFaz = estado.funcionarios.some(f => !fazDe(f));
  // O mesmo filtro de fazenda no alto e na linha do relatório: mexeu num, vale no outro.
  [$('crFaz'), ...alvo.querySelectorAll('[data-cr-faz]')].forEach(el => {
    montarMulti(el, {
      opcoes: [...fazendas().map(z => [z, z]), ...(semFaz ? [['-', 'Sem fazenda']] : [])],
      marcados: est.fazendas, todas: 'Todas as fazendas', plural: 'fazendas',
    });
    el.addEventListener('change', () => { est.fazendas = el.valores; fechar(); desenharCadRelatorios(); });
  });
  alvo.querySelectorAll('[data-cr-quad]').forEach(c => c.addEventListener('change', () => {
    est.quadradinho = c.checked; fechar(); desenharCadRelatorios();
  }));
  alvo.querySelectorAll('[data-cr-folha]').forEach(c => c.addEventListener('change', () => {
    est.folhaPorFazenda = c.checked; fechar(); desenharCadRelatorios();
  }));
  alvo.querySelectorAll('[data-cr-aba]').forEach(b => b.addEventListener('click', () => {
    est.aba = b.dataset.crAba; fechar(); desenharCadRelatorios();
  }));

  const achar = k => RELS[est.aba].find(r => r.k === k);
  alvo.querySelectorAll('[data-cr-ver]').forEach(b => b.addEventListener('click', () => mostrar(achar(b.dataset.crVer).gerar().html, { barra: true })));
  alvo.querySelectorAll('[data-cr-imp]').forEach(b => b.addEventListener('click', () => {
    mostrar(achar(b.dataset.crImp).gerar().html, { barra: true });
    setTimeout(() => imprimir(), 300);   // deixa a marca carregar antes do papel
  }));
  alvo.querySelectorAll('[data-cr-csv]').forEach(b => b.addEventListener('click', () => {
    const r = achar(b.dataset.crCsv);
    baixarCsv(nomeArq(r.nome.toLowerCase().replace(/\s+/g, '-')), r.gerar().csv);
  }));
}

/* ===================================================================
   FÉRIAS DO MÊS (15/10/2026)
   Pedido dele: um acesso rápido em Cadastros com quem está de férias no mês,
   só para ver — Vinícius, Laís e Lincoln não editam nada aqui. Os dados são os
   lançamentos do DP › Férias (jor_ferias_gozos, situação "lancado"); esta
   tela não grava em lugar nenhum. A permissão é a da tela (pessoas:cadFerias).
   =================================================================== */

const fer = { mes: hoje().slice(0, 7), empregador: '', fazendas: [] };

const addDiaIso = (s, n) => {
  const [a, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
};
const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => i === 1 ? v - 1 : +v)) -
  Date.UTC(...a.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 86400000) + 1;
const fimMes = ym => { const [a, m] = ym.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
const rotMes = ym => `${MESES[Number(ym.slice(5, 7)) - 1]} de ${ym.slice(0, 4)}`;

function feriasDoMes() {
  const ini = fer.mes + '-01', fim = fimMes(fer.mes), h = hoje();
  const porId = new Map(estado.funcionarios.map(f => [f.id, f]));
  return (jd.dados.feriasGozos || [])
    .filter(g => g.situacao === 'lancado' && g.data_ini && g.data_fim)
    .map(g => ({ g, f: porId.get(g.funcionario_id) }))
    .filter(({ g, f }) => f &&
      String(g.data_ini).slice(0, 10) <= fim && String(g.data_fim).slice(0, 10) >= ini &&
      (!fer.empregador || limpo(f.empregador) === fer.empregador) &&
      (!fer.fazendas.length || fer.fazendas.some(z => z === '-' ? !fazDe(f) : fazDe(f) === z)))
    .map(({ g, f }) => {
      const di = String(g.data_ini).slice(0, 10), df = String(g.data_fim).slice(0, 10);
      const a = di > ini ? di : ini, b = df < fim ? df : fim;
      const sit = di > h ? 'Programada' : df < h ? 'Concluída' : 'Em férias';
      return { f, di, df, volta: addDiaIso(df, 1), total: diasEntre(di, df), noMes: diasEntre(a, b), sit };
    })
    .sort((x, y) => x.di.localeCompare(y.di) || x.f.nome.localeCompare(y.f.nome, 'pt-BR'));
}

function relFerias() {
  const l = feriasDoMes();
  const agora = l.filter(x => x.sit === 'Em férias').length;
  const pessoas = new Set(l.map(x => x.f.id)).size;
  const diasMes = l.reduce((s, x) => s + x.noMes, 0);
  const cols = ['Nome', 'Empregador', 'Fazenda', 'Cargo', 'Saída', 'Último dia', 'Retorno', 'Dias', 'Dias no mês', 'Situação'];
  const linhas = l.map(x => [x.f.nome, limpo(x.f.empregador), fazDe(x.f), limpo(x.f.cargo),
    br(x.di), br(x.df), br(x.volta), String(x.total), String(x.noMes), x.sit]);
  const filtro = [fer.empregador, fer.fazendas.length ? fer.fazendas.map(z => z === '-' ? 'sem fazenda' : z).join(', ') : 'todas as fazendas'].filter(Boolean).join(' · ');
  const html = `
  <article class="rel rel-paisagem">
    <header class="rel-cabecalho">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo">
        <h1>FUNCIONÁRIOS EM FÉRIAS</h1>
        <p>${esc(rotMes(fer.mes))} · lançamentos do DP › Férias</p>
      </div>
      <div class="rel-comp"><span>emitido em</span><strong>${br(hoje())}</strong><span>${esc(filtro)}</span></div>
    </header>
    <div class="rel-ficha">
      <div><span>Pessoas no mês</span><b>${pessoas}</b></div>
      <div><span>Em férias hoje</span><b>${fer.mes === hoje().slice(0, 7) ? agora : '—'}</b></div>
      <div><span>Dias de férias no mês</span><b>${diasMes}</b></div>
    </div>
    ${tabela(cols.map((t, i) => ({ t, num: i === 7 || i === 8 })),
      linhas.map(r => r.map((v, i) => i === 9
        ? `<span class="cf-sit cf-sit--${v === 'Em férias' ? 'em' : v === 'Programada' ? 'prog' : 'fim'}">${esc(v)}</span>`
        : esc(v) || '—')),
      l.length ? `${l.length} período(s) de férias · ${pessoas} pessoa(s)` : '',
      `Ninguém de férias em ${rotMes(fer.mes)} neste recorte.`)}
    <footer class="rel-rodape">
      <img src="img/lop-marca.png" alt="LOP">
      <span class="rel-lop">Inteligência para o agronegócio</span>
    </footer>
  </article>`;
  return { html, csv: [cols, ...linhas], l, agora, pessoas, diasMes };
}

export function desenharCadFerias() {
  const alvo = $('telaCadFerias');
  if (!alvo) return;
  grafias = grafiaFaz();
  const r = relFerias();
  const semDados = !pode('jornada');   // o banco só abre as férias para quem tem o DP
  const emps = valores('empregador');
  const doMesAtual = fer.mes === hoje().slice(0, 7);

  alvo.innerHTML = `
    <header class="jor-cabecalho"><div>
      <div class="jor-cabecalho__titulo">Férias do mês</div>
      <div class="jor-cabecalho__sub">Quem sai, quem está fora e quando volta — só para consulta; os lançamentos são feitos no DP › Férias</div></div>
      <div class="jor-cabecalho__direita">mês<strong class="jor-cabecalho__competencia">${esc(rotMes(fer.mes))}</strong></div></header>
    <div class="jor-corpo">
      <div class="jor-barra rel-filtros cr-filtros">
        <label>Mês <span class="cf-mes">
          <button class="btn mini" type="button" id="cfAnt" aria-label="Mês anterior">‹</button>
          <input type="month" id="cfMes" class="dc-mini" value="${fer.mes}">
          <button class="btn mini" type="button" id="cfProx" aria-label="Próximo mês">›</button>
          ${doMesAtual ? '' : '<button class="btn mini" type="button" id="cfHoje">Este mês</button>'}
        </span></label>
        <label>Empregador <select id="cfEmp" class="dc-mini">
          <option value="">Todos os empregadores</option>
          ${emps.map(e => `<option${e === fer.empregador ? ' selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
        <div class="cr-campo">Fazenda <div id="cfFaz"></div></div>
      </div>
      <div class="cf-kpis">
        <div><span>Pessoas no mês</span><b>${r.pessoas}</b></div>
        <div><span>Em férias hoje</span><b>${doMesAtual ? r.agora : '—'}</b></div>
        <div><span>Dias de férias no mês</span><b>${r.diasMes}</b></div>
      </div>
      ${semDados ? '<p class="dc-sem jor-nota">Não consegui ler as férias do DP neste login. Fale com o administrador.</p>' : ''}
      <div class="cf-lista">
        ${r.l.length ? `<table class="cf-tabela">
          <thead><tr><th>Nome</th><th>Fazenda</th><th>Saída</th><th>Retorno</th><th class="rel-num">Dias</th><th>Situação</th></tr></thead>
          <tbody>${r.l.map(x => `<tr>
            <td><b>${esc(x.f.nome)}</b><small>${esc([limpo(x.f.cargo), limpo(x.f.empregador)].filter(Boolean).join(' · '))}</small></td>
            <td>${esc(fazDe(x.f)) || '—'}</td>
            <td>${br(x.di)}</td>
            <td>${br(x.volta)}</td>
            <td class="rel-num">${x.total}${x.noMes !== x.total ? `<small>${x.noMes} no mês</small>` : ''}</td>
            <td><span class="cf-sit cf-sit--${x.sit === 'Em férias' ? 'em' : x.sit === 'Programada' ? 'prog' : 'fim'}">${x.sit}</span></td>
          </tr>`).join('')}</tbody></table>`
        : `<p class="dc-sem cf-vazio">Ninguém de férias em ${esc(rotMes(fer.mes))} neste recorte.</p>`}
      </div>
      <div class="rel-linha">
        <b>Funcionários em férias</b><span class="dc-sem">Documento no padrão SAKUMA com saída, último dia, retorno e dias no mês</span>
        <span class="rel-linha__acoes">
          <button class="btn principal" type="button" id="cfVer">Visualizar</button>
          <button class="btn" type="button" id="cfImp">Imprimir</button>
          <button class="btn mini" type="button" id="cfCsv">Excel</button>
        </span></div>
    </div>`;

  const fechar = () => { const p = $('jorImpressao'); if (p) { p.hidden = true; p.innerHTML = ''; } };
  const irMes = ym => { if (/^\d{4}-\d{2}$/.test(ym)) { fer.mes = ym; fechar(); desenharCadFerias(); } };
  const passo = n => { const [a, m] = fer.mes.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); irMes(d.toISOString().slice(0, 7)); };
  $('cfMes').addEventListener('change', ev => irMes(ev.target.value));
  $('cfAnt').addEventListener('click', () => passo(-1));
  $('cfProx').addEventListener('click', () => passo(1));
  $('cfHoje')?.addEventListener('click', () => irMes(hoje().slice(0, 7)));
  $('cfEmp').addEventListener('change', ev => { fer.empregador = ev.target.value; fechar(); desenharCadFerias(); });
  const semFaz = estado.funcionarios.some(f => !fazDe(f));
  montarMulti($('cfFaz'), {
    opcoes: [...fazendas().map(z => [z, z]), ...(semFaz ? [['-', 'Sem fazenda']] : [])],
    marcados: fer.fazendas, todas: 'Todas as fazendas', plural: 'fazendas',
  });
  $('cfFaz').addEventListener('change', () => { fer.fazendas = $('cfFaz').valores; fechar(); desenharCadFerias(); });
  $('cfVer').addEventListener('click', () => mostrar(relFerias().html, { barra: true }));
  $('cfImp').addEventListener('click', () => { mostrar(relFerias().html, { barra: true }); setTimeout(() => imprimir(), 300); });
  $('cfCsv').addEventListener('click', () => baixarCsv(`ferias-${fer.mes}-${hoje()}.csv`, relFerias().csv));
}
