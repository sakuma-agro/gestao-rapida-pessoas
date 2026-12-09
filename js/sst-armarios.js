// sst-armarios.js — SST › Armários › Mapa dos armários (09/12/2026, prévia A aprovada por ele)
//
// Pedido dele: "quero saber quem tem armário na Faca, por um mapa". Então a
// tela desenha a PAREDE do vestiário: uma porta por armário, em fileiras, com
// o número grande e o nome de quem usa — e uma folha para pendurar na parede.
//
// Antes disso o número do armário só existia no navegador de quem imprimia a
// etiqueta (js/etiquetas.js), por isso ninguém conseguia responder de quem era
// cada porta. Agora cada porta é uma linha de sst_armarios (supabase/sst-armarios.sql).
//
// Cores (iguais à prévia): ocupado · livre · reserva · quebrado.
// Uma pessoa tem um armário só: ao pôr alguém numa porta, a porta antiga dela
// fica livre (o app avisa antes).
import { estado } from './store.js';
import { mostrar } from './jornada-relatorios.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const so = v => String(v == null ? '' : v).trim();
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const br = s => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—';
const quem = () => estado.sessao?.user?.email || null;
const num = v => { const n = parseInt(so(v), 10); return Number.isNaN(n) ? Infinity : n; };

export const TELAS_ARMARIOS = ['armMapa'];

const SITUACOES = [
  { id: 'ocupado',  nome: 'Ocupado' },
  { id: 'livre',    nome: 'Livre' },
  { id: 'reserva',  nome: 'Reserva' },
  { id: 'quebrado', nome: 'Quebrado' },
];
const nomeSit = id => SITUACOES.find(s => s.id === id)?.nome || id;

const A = { lista: [], carregado: false, fazenda: '', vestiario: '', busca: '' };

/* ===================================================================
   DADOS
   =================================================================== */
async function carregar() {
  const c = estado.cliente;
  if (!c || !estado.sessao) throw new Error('Sem conexão com o banco.');
  const { data, error } = await c.from('sst_armarios').select('*');
  if (error) throw error;
  A.lista = data || [];
  A.carregado = true;
}

const ativos = () => (estado.funcionarios || []).filter(f => (f.situacao || 'ATIVO') === 'ATIVO');
const funcionario = id => (estado.funcionarios || []).find(f => String(f.id) === String(id));

/** Fazendas: as do cadastro de funcionários mais as que já têm armário. */
const fazendas = () => [...new Set([
  ...(estado.funcionarios || []).map(f => so(f.fazenda)),
  ...A.lista.map(a => so(a.fazenda)),
].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

const vestiarios = faz => [...new Set(A.lista.filter(a => so(a.fazenda) === faz).map(a => so(a.vestiario) || 'Único'))]
  .sort((a, b) => a.localeCompare(b, 'pt-BR'));

function ajustarFiltros() {
  const fs = fazendas();
  if (!fs.includes(A.fazenda)) A.fazenda = fs[0] || '';
  const vs = vestiarios(A.fazenda);
  // abre no vestiário com mais armários (o principal), e não no primeiro do alfabeto
  if (!vs.includes(A.vestiario)) {
    A.vestiario = vs.slice().sort((x, y) =>
      A.lista.filter(a => so(a.fazenda) === A.fazenda && (so(a.vestiario) || 'Único') === y).length -
      A.lista.filter(a => so(a.fazenda) === A.fazenda && (so(a.vestiario) || 'Único') === x).length)[0] || '';
  }
}

const doVestiario = () => A.lista
  .filter(a => so(a.fazenda) === A.fazenda && (so(a.vestiario) || 'Único') === (A.vestiario || 'Único'))
  .sort((x, y) => (x.fileira - y.fileira) || (x.ordem - y.ordem) || num(x.numero) - num(y.numero));

const nomeNaPorta = a => {
  if (so(a.nome_livre)) return so(a.nome_livre);
  const f = funcionario(a.funcionario_id);
  return f ? f.nome : '';
};

/** Quem está ativo, é desta fazenda e ainda não tem porta neste vestiário. */
function semArmario() {
  const comArmario = new Set(A.lista.filter(a => a.funcionario_id).map(a => String(a.funcionario_id)));
  return ativos().filter(f => so(f.fazenda) === A.fazenda && !comArmario.has(String(f.id)))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const casa = (a, b) => {
  const t = so(b).toLowerCase();
  if (!t) return false;
  return [a.numero, nomeNaPorta(a)].some(v => String(v || '').toLowerCase().includes(t));
};

/* O mapa visto de fora (etiqueta de armário e tarefas do desligamento):
   lê uma vez e responde qual é o armário da pessoa. Sem banco, devolve nada
   em vez de dar erro — quem chama continua funcionando como antes. */
export async function carregarMapaArmarios() {
  if (!A.carregado) await carregar();
  return A.lista;
}

export function armarioDe(funcionarioId) {
  if (!funcionarioId) return null;
  return A.lista.find(a => String(a.funcionario_id) === String(funcionarioId)) || null;
}

/** "nº 79 · FAZ. FACA · Único", ou '' quando a pessoa não tem armário. */
export function textoArmario(funcionarioId) {
  const a = armarioDe(funcionarioId);
  if (!a) return '';
  return `nº ${a.numero} · ${[so(a.fazenda), so(a.vestiario) || 'Único'].filter(Boolean).join(' · ')}`;
}

/* ===================================================================
   GRAVAR
   =================================================================== */
async function gravar(reg) {
  const cli = estado.cliente;
  const linha = { ...reg, atualizado_em: new Date().toISOString(), atualizado_por: quem() };
  const { data, error } = await cli.from('sst_armarios').upsert(linha).select().single();
  if (error) { alert('Não consegui gravar: ' + error.message); return null; }
  const i = A.lista.findIndex(x => x.id === data.id);
  if (i >= 0) A.lista[i] = data; else A.lista.push(data);
  return data;
}

async function apagar(a) {
  const { error } = await estado.cliente.from('sst_armarios').delete().eq('id', a.id);
  if (error) { alert('Não consegui apagar: ' + error.message); return false; }
  A.lista = A.lista.filter(x => x.id !== a.id);
  return true;
}

/* ===================================================================
   A TELA
   =================================================================== */
export async function abrirArmarios(tela) {
  if (tela !== 'armMapa') return;
  const alvo = $('telaArmMapa');
  if (!alvo) return;
  if (!A.carregado) {
    alvo.innerHTML = '<div class="cartao"><p class="dica">Carregando os armários…</p></div>';
    try { await carregar(); }
    catch (e) {
      alvo.innerHTML = `<div class="cartao"><div class="aviso erro">Não consegui ler os armários: ${esc(e.message)}</div></div>`;
      return;
    }
  }
  desenhar();
}

export function limparArmarios() {
  A.lista = []; A.carregado = false; A.fazenda = ''; A.vestiario = ''; A.busca = '';
}

function desenhar() {
  const alvo = $('telaArmMapa');
  if (!alvo) return;
  ajustarFiltros();
  const fs = fazendas();
  const vs = vestiarios(A.fazenda);
  const portas = doVestiario();
  const conta = s => portas.filter(a => a.situacao === s).length;
  const fileiras = [...new Set(portas.map(a => a.fileira || 1))].sort((a, b) => a - b);
  const sem = semArmario();

  alvo.innerHTML = `<div class="cartao naoimprimir">
    <div class="barra entre" style="margin:0">
      <div><h2 style="margin:0">Mapa dos armários</h2>
        <p class="dica" style="margin:2px 0 0">A parede do vestiário: cada porta com o número e o nome. Toque numa porta para trocar a pessoa ou liberar.</p></div>
    </div>
    <div class="jor-barra rel-filtros" style="margin-top:10px">
      <label>Fazenda <select id="armFaz" class="dc-mini">
        ${fs.map(f => `<option${f === A.fazenda ? ' selected' : ''}>${esc(f)}</option>`).join('') || '<option value="">—</option>'}
      </select></label>
      <label>Vestiário <select id="armVest" class="dc-mini">
        ${vs.map(v => `<option${v === A.vestiario ? ' selected' : ''}>${esc(v)}</option>`).join('') || '<option value="">—</option>'}
      </select></label>
      <label>Buscar <input id="armBusca" class="dc-mini" type="search" placeholder="nome ou nº" value="${esc(A.busca)}"></label>
      <button class="btn mini" type="button" id="armNovoVest">+ Vestiário</button>
      <button class="btn mini" type="button" id="armNovaPorta"${A.vestiario ? '' : ' disabled'}>+ Armário</button>
      <button class="btn principal" type="button" id="armImp"${portas.length ? '' : ' disabled'}>Imprimir a folha</button>
    </div>
  </div>

  ${portas.length ? `<div class="cartao naoimprimir arm-resumo">
    <div class="arm-cards">
      <div class="arm-card"><span>Armários</span><strong>${portas.length}</strong></div>
      <div class="arm-card arm-ocupado"><span>Ocupados</span><strong>${conta('ocupado')}</strong></div>
      <div class="arm-card arm-livre"><span>Livres</span><strong>${conta('livre')}</strong></div>
      <div class="arm-card arm-reserva"><span>Reserva</span><strong>${conta('reserva')}</strong></div>
      <div class="arm-card arm-quebrado"><span>Quebrados</span><strong>${conta('quebrado')}</strong></div>
    </div>
    ${sem.length ? `<p class="dica" style="margin:8px 0 0"><b>Sem armário nesta fazenda:</b> ${sem.map(f => esc(f.nome)).join(' · ')}</p>` : ''}
  </div>` : ''}

  <div class="cartao">
    ${portas.length ? fileiras.map(n => `
      <div class="arm-fileira-nome">Fileira ${n}</div>
      <div class="arm-parede">
        ${portas.filter(a => (a.fileira || 1) === n).map(porta).join('')}
      </div>`).join('') : `
      <p class="dica">Este vestiário ainda não tem armário nenhum.</p>
      <div class="barra" style="margin-top:8px">
        <button class="btn principal" type="button" id="armCriar16">Criar 16 armários aqui</button>
      </div>`}
    <div class="arm-legenda">
      ${SITUACOES.map(s => `<span><i class="arm-bola arm-${s.id}"></i>${s.nome.toLowerCase()}</span>`).join('')}
    </div>
  </div>`;

  ligar(alvo);
}

function porta(a) {
  const nome = nomeNaPorta(a);
  const achado = A.busca && casa(a, A.busca) ? ' arm-achado' : '';
  const legenda = a.situacao === 'ocupado' ? (nome || 'sem nome') : nomeSit(a.situacao).toLowerCase();
  return `<button class="arm-porta arm-${a.situacao}${achado}" type="button" data-arm="${esc(a.id)}">
    <span class="arm-num">${esc(a.numero)}</span>
    <span class="arm-nome">${esc(legenda)}</span>
    ${so(a.observacao) ? `<span class="arm-obs">${esc(a.observacao)}</span>` : ''}
  </button>`;
}

function ligar(tela) {
  $('armFaz')?.addEventListener('change', ev => { A.fazenda = ev.target.value; A.vestiario = ''; desenhar(); });
  $('armVest')?.addEventListener('change', ev => { A.vestiario = ev.target.value; desenhar(); });
  $('armBusca')?.addEventListener('input', ev => {
    A.busca = ev.target.value;
    const pos = ev.target.selectionStart;
    desenhar();
    const campo = $('armBusca');
    if (campo) { campo.focus(); campo.setSelectionRange(pos, pos); }
  });
  $('armNovoVest')?.addEventListener('click', () => formVestiario());
  $('armNovaPorta')?.addEventListener('click', () => formPorta(null));
  $('armCriar16')?.addEventListener('click', () => criarVarias(A.fazenda, A.vestiario || 'Único', 1, 16));
  $('armImp')?.addEventListener('click', () => mostrar(folhaMapa(), { barra: true }));
  tela.querySelectorAll('[data-arm]').forEach(b => b.addEventListener('click', () => {
    formPorta(A.lista.find(x => String(x.id) === b.dataset.arm));
  }));
}

/* ===================================================================
   DIÁLOGOS
   =================================================================== */
function dialogo(html, ligarDlg) {
  let d = $('dlgArm');
  if (!d) { d = document.createElement('dialog'); d.id = 'dlgArm'; d.className = 'rs-largo'; document.body.appendChild(d); }
  d.innerHTML = `<form method="dialog" onsubmit="return false">${html}</form>`;
  d.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', () => d.close()));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  ligarDlg?.(d);
  return d;
}
const fechar = () => $('dlgArm')?.open && $('dlgArm').close();

/** Porta: quem usa, situação, número e fileira. */
function formPorta(a) {
  const novo = !a;
  const portas = doVestiario();
  const proximo = String(Math.max(0, ...portas.map(p => num(p.numero)).filter(n => n !== Infinity)) + 1);
  const v = a || {
    fazenda: A.fazenda, vestiario: A.vestiario || 'Único', numero: proximo,
    fileira: portas.length ? Math.max(...portas.map(p => p.fileira || 1)) : 1,
    situacao: 'livre', funcionario_id: null, nome_livre: '', observacao: '',
  };
  const gente = ativos().sort((x, y) => (so(y.fazenda) === A.fazenda) - (so(x.fazenda) === A.fazenda) || x.nome.localeCompare(y.nome, 'pt-BR'));
  dialogo(`<h2>${novo ? 'Novo armário' : 'Armário ' + esc(v.numero)}</h2>
    <p class="dica">${esc(v.fazenda)} · ${esc(v.vestiario)}</p>
    <div class="campos">
      <label class="campo">Número <input id="armNum" type="text" inputmode="numeric" value="${esc(v.numero)}"></label>
      <label class="campo">Fileira <input id="armFil" type="number" min="1" max="20" value="${esc(v.fileira || 1)}"></label>
      <label class="campo">Situação <select id="armSit">
        ${SITUACOES.map(s => `<option value="${s.id}"${s.id === v.situacao ? ' selected' : ''}>${s.nome}</option>`).join('')}
      </select></label>
      <label class="campo plena">Quem usa <select id="armFunc">
        <option value="">— ninguém —</option>
        ${gente.map(f => `<option value="${esc(f.id)}"${String(f.id) === String(v.funcionario_id) ? ' selected' : ''}>${esc(f.nome)}${so(f.fazenda) && so(f.fazenda) !== A.fazenda ? ' (' + esc(f.fazenda) + ')' : ''}</option>`).join('')}
      </select></label>
      <label class="campo plena">Ou nome à mão <input id="armLivre" type="text" value="${esc(v.nome_livre)}" placeholder="visitante, ou quem ainda não está no cadastro"></label>
      <label class="campo plena">Observação <input id="armObs" type="text" value="${esc(v.observacao)}" placeholder="fechadura trocada, chave com o encarregado…"></label>
    </div>
    <div class="barra fim">
      ${novo ? '' : '<button class="btn" type="button" id="armApagar">Apagar armário</button>'}
      ${novo ? '' : '<button class="btn" type="button" id="armLiberar">Deixar livre</button>'}
      <button class="btn" type="button" data-fechar>Cancelar</button>
      <button class="btn principal" type="button" id="armOk">Gravar</button>
    </div>`, () => {
    $('armFunc').addEventListener('change', ev => { if (ev.target.value) $('armSit').value = 'ocupado'; });
    $('armLivre').addEventListener('input', ev => { if (so(ev.target.value)) $('armSit').value = 'ocupado'; });

    $('armLiberar')?.addEventListener('click', async () => {
      await gravar({ ...a, situacao: 'livre', funcionario_id: null, nome_livre: null });
      fechar(); desenhar();
    });
    $('armApagar')?.addEventListener('click', async () => {
      if (!confirm(`Apagar o armário ${v.numero} deste vestiário?`)) return;
      if (await apagar(a)) { fechar(); desenhar(); }
    });
    $('armOk').addEventListener('click', async () => {
      const numero = so($('armNum').value);
      if (!numero) return alert('Dê um número ao armário.');
      const repetido = A.lista.find(x => x.id !== v.id && so(x.fazenda) === so(v.fazenda)
        && (so(x.vestiario) || 'Único') === (so(v.vestiario) || 'Único') && so(x.numero) === numero);
      if (repetido) return alert(`Já existe o armário ${numero} neste vestiário.`);

      const funcId = $('armFunc').value || null;
      const livre = so($('armLivre').value) || null;
      let situacao = $('armSit').value;
      if (situacao === 'ocupado' && !funcId && !livre) return alert('Para ficar ocupado, escolha quem usa (ou escreva o nome à mão).');
      if (situacao !== 'ocupado' && (funcId || livre) && !confirm(`Marcar como ${nomeSit(situacao).toLowerCase()} tira o nome da porta. Continuar?`)) return;
      const limparNome = situacao !== 'ocupado';

      // uma pessoa, um armário: libera a porta antiga dela
      let antiga = null;
      if (funcId && !limparNome) {
        antiga = A.lista.find(x => x.id !== v.id && String(x.funcionario_id) === String(funcId));
        if (antiga) {
          const onde = `${antiga.fazenda} · ${antiga.vestiario} · nº ${antiga.numero}`;
          if (!confirm(`${funcionario(funcId)?.nome} já está no armário ${onde}. Mudar para este e liberar o outro?`)) return;
        }
      }

      const ok = await gravar({
        ...v, numero, fileira: Number($('armFil').value) || 1, ordem: num(numero) === Infinity ? 0 : num(numero),
        situacao, funcionario_id: limparNome ? null : funcId, nome_livre: limparNome ? null : livre,
        observacao: so($('armObs').value) || null,
      });
      if (ok && antiga) await gravar({ ...antiga, situacao: 'livre', funcionario_id: null, nome_livre: null });
      if (ok) { fechar(); desenhar(); }
    });
  });
}

/** Vestiário novo: nome e quantos armários já cria. */
function formVestiario() {
  const fs = fazendas();
  dialogo(`<h2>Novo vestiário</h2>
    <p class="dica">Um vestiário por fazenda, ou dois quando tem masculino e feminino separados.</p>
    <div class="campos">
      <label class="campo">Fazenda <select id="avFaz">
        ${fs.map(f => `<option${f === A.fazenda ? ' selected' : ''}>${esc(f)}</option>`).join('')}
      </select></label>
      <label class="campo">Nome <input id="avNome" type="text" value="" placeholder="Masculino, Feminino ou Único"></label>
      <label class="campo">Do número <input id="avDe" type="number" min="1" value="1"></label>
      <label class="campo">Até o número <input id="avAte" type="number" min="1" value="16"></label>
    </div>
    <div class="barra fim"><button class="btn" type="button" data-fechar>Cancelar</button>
      <button class="btn principal" type="button" id="avOk">Criar</button></div>`, () => {
    $('avOk').addEventListener('click', async () => {
      const faz = $('avFaz').value;
      const nome = so($('avNome').value) || 'Único';
      const de = Number($('avDe').value) || 1;
      const ate = Number($('avAte').value) || de;
      if (ate < de) return alert('O número final tem de ser maior que o inicial.');
      if (ate - de > 199) return alert('No máximo 200 armários de uma vez.');
      if (vestiarios(faz).includes(nome)) return alert(`A ${faz} já tem o vestiário "${nome}".`);
      fechar();
      A.fazenda = faz; A.vestiario = nome;
      await criarVarias(faz, nome, de, ate);
    });
  });
}

/** Cria as portas de uma vez, 4 por fileira (como a prévia que ele aprovou). */
async function criarVarias(fazenda, vestiario, de, ate) {
  const cli = estado.cliente;
  const linhas = [];
  for (let n = de; n <= ate; n++) {
    linhas.push({
      fazenda, vestiario, numero: String(n), ordem: n, fileira: Math.floor((n - de) / 4) + 1,
      situacao: 'livre', atualizado_por: quem(),
    });
  }
  const { data, error } = await cli.from('sst_armarios').insert(linhas).select();
  if (error) return alert('Não consegui criar os armários: ' + error.message);
  A.lista.push(...(data || []));
  A.fazenda = fazenda; A.vestiario = vestiario;
  desenhar();
}

/* ===================================================================
   A FOLHA (para pendurar no vestiário)
   =================================================================== */
function folhaMapa() {
  const portas = doVestiario();
  const fileiras = [...new Set(portas.map(a => a.fileira || 1))].sort((a, b) => a - b);
  const conta = s => portas.filter(a => a.situacao === s).length;
  const bloco = n => `<div class="arm-folha-fileira">
    <div class="arm-folha-nome">Fileira ${n}</div>
    <div class="arm-folha-parede">
      ${portas.filter(a => (a.fileira || 1) === n).map(a => `<div class="arm-folha-porta arm-${a.situacao}">
        <span class="arm-num">${esc(a.numero)}</span>
        <span class="arm-nome">${esc(a.situacao === 'ocupado' ? (nomeNaPorta(a) || 'sem nome') : nomeSit(a.situacao).toLowerCase())}</span>
        ${so(a.observacao) ? `<span class="arm-obs">${esc(a.observacao)}</span>` : ''}
      </div>`).join('')}
    </div></div>`;
  return `<article class="rel">
    <header class="rel-cabecalho">
      <img src="img/sakuma-logo.png" alt="SAKUMA Agronegócios">
      <div class="rel-titulo"><h1>Mapa dos armários</h1><p>${esc(A.fazenda)} · vestiário ${esc(A.vestiario || 'Único')}</p></div>
      <div class="rel-comp"><span>emitido em</span><strong>${br(hoje())}</strong><span></span></div>
    </header>
    ${fileiras.map(bloco).join('')}
    <p class="rel-nota">${portas.length} armários · ${conta('ocupado')} ocupados · ${conta('livre')} livres · ${conta('reserva')} em reserva · ${conta('quebrado')} quebrados.
      Armário é de uso pessoal: o EPI fica guardado limpo e separado dos defensivos (NR-31 e NR-24).</p>
    <footer class="rel-rodape"><img src="img/lop-marca.png" alt="LOP"><span class="rel-lop">Inteligência para o agronegócio</span></footer>
  </article>`;
}
