// areas.js — as áreas do LOP - Gestão Rápida (09/10/2026)
//
// O app virou plataforma: depois do login a pessoa escolhe a ÁREA, e cada área
// tem o seu menu. "Pessoas" é tudo o que este app já era (Cadastros, SST, RH,
// DP) e continua igual. "Manutenções" mora na pasta manutencoes/ e abre numa
// moldura (iframe) desta mesma página: lá dentro as telas, os estilos e a base
// sem internet são os de sempre, sem se misturar com os daqui, e o login é o
// deste app — a moldura pede o token ao cliente daqui (window.grCliente).
//
// Área nova no futuro: um item em AREAS e a regra dela em liberada().
import { desenharPainelMelhorias } from './melhorias.js';
import { estado } from './store.js';
import { desenharBackupInicio } from './backup.js';
import { desenharFraseInicio, desenharAlertaAtividade } from './reuniao.js';
import { desenharAlertaEmprestimo } from './alerta-emprestimo.js';
import { moduloAtual, ligarAreaDoModulo } from './acesso.js';
import { acesso, modulosLiberados, mostrarInicio, abrirModulo, telasLiberadas, montarMenu,
  registrarMenuArea, pintarModulos, desmarcarModulos, telaNaFaixa, aoPintarFaixa } from './acesso.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Sobe a cada publicação da área Manutenções (e nos ?v= do manutencoes/index.html). */
const VERSAO_AREA = '64';
/* Sobe a cada publicação da área Programação Campo (e nos ?v= do programacao/index.html). */
const VERSAO_PROG = '19';
/* Sobe a cada publicação da área Estoque (e nos ?v= do estoque/index.html). */
const VERSAO_EST = '67';
/* Sobe a cada publicação da área Custo Base (e nos ?v= do custobase/index.html). */
const VERSAO_CB = '23';
/* Sobe a cada publicação da área Colheita e Produção (e nos ?v= do colheita/index.html). */
const VERSAO_CP = '11';
/* Sobe a cada publicação da área Projetos (PMBOK) (e nos ?v= do projetos/index.html). */
const VERSAO_PJ = '3';
/* Sobe a cada publicação da área Outorga e Irrigação (e nos ?v= do outorga/index.html). */
const VERSAO_OT = '2';

/* Ordem dos cartões (15/10/2026, pedido dele): Pessoas · Máquinas e
   Patrimônio · Certificação · Vistorias e Segurança · Programação Campo ·
   Estoque · (Usuários - Acessos, só admin). */
export const AREAS = [
  /* Cronograma geral (28/10/2026, pedido dele): as tarefas e os vencimentos
     de todas as áreas num lugar só, por pessoa do escritório, com Calendário
     e Kanban. Mora nesta página (js/cronograma.js), sem moldura.
     09/11/2026: primeiro cartão da tela inicial, antes de Pessoas (pedido dele). */
  /* 09/11/2026, pedido dele: a área ganhou nome próprio, "Rastro" (Gestão de
     tarefas e prazos). O id segue 'cronograma'. */
  { id: 'cronograma', nome: 'Rastro', icone: 'icons/area-cronograma.v3.svg',
    desc: 'Calendário · Kanban por situação e por pessoa · Vencimentos de todas as áreas' },
  /* Compras (10/11/2026, pedido dele): quem tem login lança o que precisa
     ser comprado e o comprador vê no quadro. Para TODO login (inclusive quem
     não tem o Rastro). Mora nesta página (js/compras.js); o QR code da parede
     abre ?area=compras. */
  { id: 'compras', nome: 'Compras', icone: 'icons/area-compras.v1.svg',
    desc: 'Pedir compra · Meus pedidos · Quadro do comprador' },
  /* Evento Cultura (11/11/2026, pedido dele): fotos e vídeos dos eventos de
     cultura por ano, guardados no Google Drive com link público só de leitura.
     Para TODO login, como Compras. Mora nesta página (js/evento-cultura.js). */
  { id: 'evento', nome: 'Evento Cultura', icone: 'icons/area-evento.v1.svg',
    desc: 'Fotos e vídeos dos eventos de cultura · 2026' },
  { id: 'pessoas', nome: 'Pessoas', icone: 'icons/area-pessoas.v2.svg',
    desc: 'Cadastros · RH · DP' },
  /* SST (13/11/2026, pedido dele): saiu de Pessoas e virou área própria, logo
     abaixo dela. Mesmo jeito da Certificação: um módulo só (SST), sempre aberto. */
  { id: 'sst', nome: 'SST', icone: 'icons/area-sst.v1.svg',
    desc: "EPI's · Exames · Treinamentos · Inspeções · Extintores · Brigada · NRs · Campanhas · Acidentes" },
  /* 15/10/2026, pedido dele: a área Manutenções virou "Máquinas e Patrimônio" e
     ganhou o módulo Patrimônio. Só o nome mudou: o id segue 'manutencoes', a
     pasta segue manutencoes/ e o banco segue no esquema manutencao. */
  { id: 'manutencoes', nome: 'Máquinas e Patrimônio', icone: 'icons/area-manutencoes.v2.svg',
    desc: 'Máquinas · Patrimônio · Vencimentos · Ordens de serviço · Check list' },
  { id: 'certificacao', nome: 'Certificação', icone: 'icons/area-certificacao.v2.svg',
    desc: 'IFA · GRASP · Rainforest · SMETA — listas, cronograma e caderno de campo' },
  /* Junção (09/12/2026, pedido dele): o cartão saiu da tela inicial. Inspeções,
     Equipamentos e relatórios estão no SST; Anomalias e Antes e Depois no Rastro.
     O id continua (links antigos e a liberação "vistorias" do banco). */
  { id: 'vistorias', nome: 'Vistorias e Segurança', icone: 'icons/area-vistorias.v2.svg', oculta: true,
    desc: 'Vistorias · Checklists · Anomalias · Extintores' },
  /* Programação Campo (15/10/2026, pedido dele): o app avulso veio para dentro
     do LOP para usar os cadastros de funcionários (Pessoas) e de máquinas e
     implementos (Máquinas e Patrimônio). Mora em programacao/, numa moldura. */
  { id: 'programacao', nome: 'Programação Campo', icone: 'icons/area-programacao.v3.svg',
    desc: 'Painel anual · Por plantio · Atividades · Reunião semanal · Relatório diário' },
  /* Estoque (15/10/2026, pedido dele): o app avulso Gestão Rápida (Estoque
     Inteligente) veio para dentro do LOP. Balanço, não movimento: contagem,
     acerto entre as fazendas e cadastros. Mora em estoque/, numa moldura. */
  { id: 'estoque', nome: 'Estoque', icone: 'icons/area-estoque.v3.svg',
    desc: 'Contagem · Acerto entre fazendas · Cadastros' },
  /* Custo Base (20/10/2026, pedido dele): o rateio mensal do custo
     administrativo por cultura/plantio, que era a planilha "Rateio -
     Direcionador Mensal ADM". Mora em custobase/, numa moldura. */
  { id: 'custobase', nome: 'Custo Base', icone: 'icons/area-custobase.v3.svg',
    desc: 'Rateio mensal culturas · Hora-homem' },
  /* Colheita e Produção (20/10/2026, pedido dele): as planilhas "Controle
     Colheita" de cenoura, batata, café, milho, trigo e abacate numa área só.
     Mora em colheita/, numa moldura. */
  { id: 'colheita', nome: 'Colheita e Produção', icone: 'icons/area-colheita.v3.svg',
    desc: 'Painel da safra · Cargas · Balança · Beneficiamento · Comercialização · Cadastros · Pagamento de fretes' },
  /* Projetos (PMBOK) (23/10/2026, pedido dele): os projetos internos da SAKUMA
     pelas boas práticas do Guia PMBOK e do material do MBA — termo de
     abertura, partes interessadas, escopo e requisitos, EAP, rede e caminho
     crítico, RACI, riscos, comunicação, custos, mudanças, encerramento e
     lições aprendidas. Mora em projetos/, numa moldura. */
  /* Outorga e Irrigação (12/11/2026, pedido dele): o app avulso "Controle de
     Outorga e Irrigação" veio para dentro do LOP (e foi aposentado) —
     recebimento das fichas do mês e impressão das fichas de outorga e de
     irrigação. Mora em outorga/, numa moldura. */
  { id: 'outorga', nome: 'Outorga e Irrigação', icone: 'icons/area-outorga.v1.svg',
    desc: 'Recebimento das fichas do mês · Imprimir fichas de outorga e irrigação · Cadastros' },
  { id: 'projetos', nome: 'Projetos (PMBOK)', icone: 'icons/area-projetos.v2.svg',
    desc: 'Painel · Projetos (termo, EAP, rede, riscos, custos, mudanças) · Alertas · Lições aprendidas' },
  /* Usuários - Acessos (14/10/2026, pedido dele): a antiga "Configurações ·
     quem entra e o que vê" virou um cartão da tela principal. É a tela
     telaConfig (quem acessa o quê + backup), só para administrador. */
  /* 21/10/2026, pedido dele: o cartão virou "LOP - Principal", com o ícone da
     LOP, juntando Usuários - Acessos e o Backup (que saiu da tela inicial).
     O id continua 'usuarios' (é o que o resto do app e os acessos conhecem). */
  { id: 'usuarios', nome: 'LOP - Principal', icone: 'icons/lop-gr-maskable-192.v1.png',
    desc: 'Usuários - Acessos · Backup' },
];

/* Tela inicial em colunas por grupo (09/11/2026, pedido dele — opção A). */
const GRUPOS = [
  { nome: 'Pessoas e conformidade', cor: '#84BD00', ids: ['pessoas', 'sst', 'certificacao', 'evento'] },
  { nome: 'Campo', cor: '#744F28', ids: ['programacao', 'colheita', 'outorga'] },
  { nome: 'Operação e custos', cor: '#51534A', ids: ['manutencoes', 'estoque', 'custobase'] },
  { nome: 'Gestão', cor: '#7552B0', ids: ['cronograma', 'compras', 'projetos'] }, // 09/11/2026: Rastro acima de Projetos (pedido dele)
];
/* O que aparece embaixo do nome em cada linha (curto; o completo fica no title). */
const CURTA = {
  pessoas: 'Cadastros, RH, DP', sst: "EPI's, exames, inspeções", vistorias: 'Apontamentos, normas', certificacao: 'Lista mestra, POPs',
  programacao: 'Mês e semana', colheita: 'Carregamentos, safra', outorga: 'Fichas do mês',
  manutencoes: 'Manutenções, OS', estoque: 'Contagem, acerto', custobase: 'Rateio mensal',
  projetos: 'PMBOK', cronograma: 'Gestão de tarefas e prazos', compras: 'Pedir compra, acompanhar', evento: 'Fotos e vídeos · 2026',
};
const ROTULO = { projetos: 'Projetos' };

/* Nome e inicial no menu do usuário (topo), com Trocar senha e Sair dentro. */
function pintarUsuario() {
  const n = (acesso.nome || acesso.email || '').trim();
  $('usuIni').textContent = (n[0] || '?').toUpperCase();
  $('usuNome').textContent = n.split(/[\s@]/)[0] || 'Conta';
}

/* Sobe a cada publicação da área Vistorias (pasta vistorias/, gerada pelo
   montar.py do repositório sakuma-vistorias). */
const VERSAO_VIST = '25';

/* Menu da área Vistorias e Segurança (14/10/2026, pedido dele: "pegando
   referência do Pessoas, módulos, submódulos"). Ele escolheu agrupar por etapa
   do trabalho. As telas continuam as da moldura (vistorias/): cada tela daqui
   aperta a aba correspondente lá dentro — o `aba` é o nome da aba na moldura.
   O topo próprio da moldura some dentro do LOP (vistorias/lop-antes.js). */
const VIST_MODULOS = [
  /* 14/10/2026, ajuste dele: "Em aberto" é das inspeções e fica aqui;
     Anomalias e Antes e Depois são módulos, cada um com o seu em aberto. */
  { id: 'vsInsp', nome: 'Inspeções', icone: 'capacete', subs: [
    { id: 'vsSubVistoria', nome: 'Vistoria', telas: [['vsVistoria', 'Vistoria']] },
    { id: 'vsSubChecklists', nome: 'Checklists prontos', telas: [['vsChecklists', 'Checklists prontos']] },
    { id: 'vsSubAberto', nome: 'Em aberto', telas: [['vsAberto', 'Em aberto']] },
  ] },
  { id: 'vsAnom', nome: 'Anomalias', icone: 'alerta', inicial: 'vsAnAberto', subs: [
    { id: 'vsSubAnNovo', nome: 'Novo apontamento', telas: [['vsAnNovo', 'Novo apontamento']] },
    { id: 'vsSubAnAberto', nome: 'Em aberto', telas: [['vsAnAberto', 'Em aberto']] },
    { id: 'vsSubAnHist', nome: 'Histórico', telas: [['vsAnHist', 'Histórico']] },
  ] },
  { id: 'vsAntDep', nome: 'Antes e Depois', icone: 'antesDepois', inicial: 'vsAdAberto', subs: [
    { id: 'vsSubAdNovo', nome: 'Novo registro', telas: [['vsAdNovo', 'Novo registro']] },
    { id: 'vsSubAdAberto', nome: 'Em aberto', telas: [['vsAdAberto', 'Em aberto']] },
    { id: 'vsSubAdFechados', nome: 'Fechados', telas: [['vsAdFechados', 'Fechados']] },
    { id: 'vsSubAdHist', nome: 'Histórico', telas: [['vsAdHist', 'Histórico']] },
  ] },
  { id: 'vsEquip', nome: 'Equipamentos', icone: 'extintor', subs: [
    { id: 'vsSubEx', nome: 'Extintores', telas: [['vsEx', 'Extintores']] },
    { id: 'vsSubExSem', nome: 'Inspeção semanal', telas: [['vsExSem', 'Inspeção semanal']] },
    { id: 'vsSubExTri', nome: 'Inspeção trimestral', telas: [['vsExTri', 'Inspeção trimestral']] },
    { id: 'vsSubExHist', nome: 'Histórico das inspeções', telas: [['vsExHist', 'Histórico das inspeções']] },
    /* 07/12/2026, pedido dele: kits de primeiros socorros com o nome e a validade dos itens */
    { id: 'vsSubKit', nome: 'Primeiros socorros', telas: [['vsKit', 'Primeiros socorros']] },
  ] },
  { id: 'vsRel', nome: 'Relatórios', icone: 'grafico', subs: [
    { id: 'vsSubPainel', nome: 'Painel geral', telas: [['vsPainel', 'Painel geral']] },
    { id: 'vsSubRelatorio', nome: 'Relatório da vistoria', telas: [['vsRelatorio', 'Relatório da vistoria']] },
  ] },
  /* Configurações do Vistorias (prazos, normas, anomalias, checklists): à direita da barra */
  { id: 'vsCfg', nome: 'Configurações', icone: 'config', direita: true, subs: [
    { id: 'vsSubConfig', nome: 'Configurações', telas: [['vsConfig', 'Configurações']] },
  ] },
];
registrarMenuArea(VIST_MODULOS);
/* Tela do topo → aba da moldura. As de Anomalias e Antes e Depois a moldura
   abre sozinha (window.vsIr no lop-depois.js), porque escolhem a vista lá dentro. */
const ABA_VIST = { vsVistoria: 'vistoria', vsChecklists: 'checklists', vsAberto: 'aberto',
  vsAnNovo: 'an', vsAnAberto: 'an', vsAnHist: 'an',
  vsAdNovo: 'ad', vsAdAberto: 'ad', vsAdFechados: 'ad', vsAdHist: 'ad',
  vsEx: 'ex', vsExSem: 'ex', vsExTri: 'ex', vsExHist: 'ex', vsKit: 'ex', vsPainel: 'pg', vsRelatorio: 'relatorio', vsConfig: 'config' };
const TELA_DA_ABA = { vistoria: 'vsVistoria', checklists: 'vsChecklists', aberto: 'vsAberto', an: 'vsAnAberto',
  ad: 'vsAdAberto', ex: 'vsEx', pg: 'vsPainel', relatorio: 'vsRelatorio', config: 'vsConfig' };
/* A barra de módulos pintada agora é a do Vistorias? (cada área pinta a sua) */
const barraVist = () => !!$('navModulos').querySelector('[data-modulo="vsInsp"]');
const moduloDaTelaVist = t => VIST_MODULOS.find(m => m.subs.some(s => s.telas.some(([x]) => x === t)))?.id;
export const ehTelaVist = nome => nome in ABA_VIST;
/* Telas do Vistorias que moram no SST (junção 09/12/2026). Anomalias e Antes e
   Depois ficam no Rastro, numa moldura própria (js/cronograma.js). */
const TELAS_VIST_SST = ['vsVistoria', 'vsChecklists', 'vsAberto', 'vsConfig', 'vsEx', 'vsExSem', 'vsExTri', 'vsExHist', 'vsKit', 'vsPainel', 'vsRelatorio'];

/* Quem entra em cada área. Pessoas: quem tem algum módulo de lá. Manutenções:
   administrador ou quem tem 'manutencoes' na lista de módulos (app_usuarios) —
   a mesma regra que o banco usa (manutencao.pode). */
function liberada(id) {
  if (id === 'pessoas') return modulosLiberados().length > 0;
  if (id === 'sst') return telasLiberadas('sst').length > 0;
  if (id === 'manutencoes') return acesso.admin || (acesso.modulos || []).includes('manutencoes');
  /* Certificação (13/10/2026): módulo 'cert' do acesso.js, com menu próprio. */
  if (id === 'certificacao') return telasLiberadas('cert').length > 0;
  /* Programação Campo (15/10/2026): administrador ou módulo 'programacao' —
     a mesma regra do banco (programacao.pode_usar). */
  if (id === 'programacao') return acesso.admin || (acesso.modulos || []).includes('programacao');
  /* Vistorias e Segurança (14/10/2026): administrador ou módulo 'vistorias' —
     a mesma regra do banco (vistorias.pode_usar). */
  if (id === 'vistorias') return acesso.admin || (acesso.modulos || []).includes('vistorias');
  /* Estoque (15/10/2026): administrador ou módulo 'estoque'. */
  if (id === 'estoque') return acesso.admin || (acesso.modulos || []).includes('estoque');
  /* Custo Base (20/10/2026): administrador ou módulo 'custobase'. */
  if (id === 'custobase') return acesso.admin || (acesso.modulos || []).includes('custobase');
  /* Colheita e Produção (20/10/2026): administrador ou módulo 'colheita'. */
  if (id === 'colheita') return acesso.admin || (acesso.modulos || []).includes('colheita');
  /* Outorga e Irrigação (12/11/2026): administrador ou módulo 'outorga'. */
  if (id === 'outorga') return acesso.admin || (acesso.modulos || []).includes('outorga');
  /* Projetos (PMBOK) (23/10/2026): administrador ou módulo 'projetos'. */
  if (id === 'projetos') return acesso.admin || (acesso.modulos || []).includes('projetos');
  /* Cronograma geral (28/10/2026): administrador ou módulo 'cronograma'. */
  if (id === 'cronograma') return acesso.admin || (acesso.modulos || []).includes('cronograma');
  /* Compras (10/11/2026): todo mundo que tem login no app. */
  if (id === 'compras') return !!acesso.email;
  /* Evento Cultura (11/11/2026): todo login, como Compras. */
  if (id === 'evento') return !!acesso.email;
  if (id === 'usuarios') return !!acesso.admin;
  return false;
}
/** A pessoa entra nesta área? (a Certificação usa para os atalhos ao Vistorias, 12/11/2026) */
export const podeArea = id => liberada(id);
/* O Vistorias (moldura) chama ao tocar em "Certificação · ver histórico" de um
   checklist de certificação: abre Certificação › CHECKS Digital › Vistorias já
   filtrado nele (js/cert-vistorias.js lê window.cvFiltroPedido). */
window.irCertVistorias = chave => {
  if (!liberada('certificacao')) { alert('O histórico fica na área Certificação, e você ainda não tem acesso a ela.'); return; }
  window.cvFiltroPedido = chave || '';
  entrarNaArea('certificacao', 'clVistorias');
};
/* Entregas de EPI → aba Devoluções (13/11/2026) */
window.irTelaSst = tela => entrarNaArea('sst', tela);
/* abrirModulo('sst'/'cert', tela) vindo de fora da área: entra na área antes. */
ligarAreaDoModulo((area, tela) => entrarNaArea(area, tela));
export const areasLiberadas = () => AREAS.filter(a => !a.emBreve && liberada(a.id));

let aoTrocar = () => {};
let areaAtual = null;
let vistPronta = false;           // a moldura do Vistorias já abriu o app lá dentro
let vistPendente = null;          // tela pedida antes da moldura ficar pronta
let vistTela = null;              // tela do topo aberta na moldura agora
let vistNums = {};                // números das abas (pendências) para a faixa
let molduraCarregada = false;
let molduraVistCarregada = false;
let molduraProgCarregada = false;
let molduraEstCarregada = false;
let molduraCBCarregada = false;
let molduraCPCarregada = false;
let molduraOTCarregada = false;
let molduraPJCarregada = false;

export const areaAberta = () => areaAtual;

/** Liga a tela das áreas ao resto do app (abrirAba vem do app.js). */
export function ligarAreas(callback) {
  aoTrocar = callback;
  // logo/nome do sistema: escolher a área. Etiqueta: início da área atual.
  $('bInicio').addEventListener('click', () => { if (!$('app').hidden) mostrarAreas(); });
  $('bArea').addEventListener('click', () => { if (areaAtual) entrarNaArea(areaAtual); });
  /* 09/11/2026: o LOP - Principal (Usuários - Acessos e Backup) é a engrenagem do topo. */
  $('btnPrincipal').addEventListener('click', () => { if (!$('app').hidden && liberada('usuarios')) entrarNaArea('usuarios'); });
  /* Menu do usuário: fecha ao escolher uma opção ou ao tocar fora. */
  const menu = $('usuMenu');
  menu.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { menu.open = false; }));
  document.addEventListener('click', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  addEventListener('resize', medirTopo);
  // A moldura pede o login por aqui.
  window.grCliente = estado.cliente;
  /* 22/10/2026: sem sinal, getSession() do cliente falha ou fica pendurado
     (token vencido, renovação não chega). As molduras perguntam então pela
     sessão que o LOP já usa — que inclui a guardada no aparelho. */
  window.grSessao = () => estado.sessao || null;
}

/* A moldura ocupa a tela inteira abaixo do topo. A altura do topo muda com a
   largura (os botões quebram linha no celular), então é medida de verdade. */
function medirTopo() {
  const topo = document.querySelector('#app .topo');
  if (topo) document.documentElement.style.setProperty('--topo-h', topo.offsetHeight + 'px');
}

/* "+ Tarefa" no canto (13/11/2026, pedido dele): em todas as áreas, menos no
   próprio Rastro, abre a janela de tarefa nova e lança direto no Rastro.
   Só para quem tem o Rastro. A área da tarefa vem da tela aberta. */
const AREA_TAREFA = { sst: 'sst', manutencoes: 'maq', certificacao: 'cert', vistorias: 'vist', programacao: 'prog', estoque: 'est',
  custobase: 'custo', colheita: 'colh', projetos: 'proj', compras: 'cmp' };
const MOD_TAREFA = { sst: 'sst', rh: 'rh', jornada: 'dp', reuniao: 'esc' };
function areaDaTarefa() {
  if (areaAtual === 'pessoas') return MOD_TAREFA[moduloAtual()] || 'cad';
  return AREA_TAREFA[areaAtual] || 'esc';
}
function pintarMaisTarefa() {
  const b = $('btnMaisTarefa'); if (!b) return;
  b.hidden = areaAtual === 'cronograma' || !liberada('cronograma');
  if (!b.dataset.ligado) {
    b.dataset.ligado = '1';
    b.addEventListener('click', () => import('./cronograma.js')
      .then(m => m.abrirNovaTarefaAtalho({ area: areaDaTarefa(), avisar: true })).catch(() => {}));
  }
}

function pintarEtiqueta() {
  pintarMaisTarefa();
  const a = AREAS.find(x => x.id === areaAtual);
  $('bArea').hidden = !a;
  if (!a) return;
  $('areaNome').textContent = a.nome;
  $('areaIcone').src = a.icone;
}

/* Recado do backup: o mesmo #avisoGlobal do resto do app, um pouco mais
   demorado porque a frase diz onde os arquivos foram parar. */
function avisarInicio(texto) {
  const a = $('avisoGlobal');
  if (!a) return;
  a.textContent = texto; a.className = 'aviso ok'; a.hidden = false;
  clearTimeout(avisarInicio.t);
  avisarInicio.t = setTimeout(() => { a.hidden = true; a.className = 'aviso info'; }, 9000);
}

/** A tela das áreas: todas aparecem; as sem acesso ficam em cinza (15/10/2026). */
export function mostrarAreas({ direto = false } = {}) {
  window.grCliente = estado.cliente;
  /* 15/10/2026, pedido dele: a tela das áreas aparece sempre, com TODAS as
     áreas do sistema — as que a pessoa não tem acesso ficam em cinza
     (fantasma) e não abrem, para todo mundo entender o que o LOP tem. Por
     isso não entra mais direto quando a pessoa tem uma área só. */

  areaAtual = null;
  pintarEtiqueta();
  $('navModulos').hidden = true;
  $('navTelas').hidden = true;
  $('navSub').hidden = true;

  const nome = (acesso.nome || '').split(' ')[0];
  const h = new Date().getHours();
  $('arOla').textContent = (h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite') + (nome ? ', ' + nome : '');

  /* Frase da semana (15/10/2026, pedido dele): ao lado do "Boa tarde, …",
     a frase que alguém do administrativo trouxe e o nome de quem trouxe. */
  try {
    const abrirReu = tela => { entrarNaArea('pessoas'); abrirModulo('reuniao', tela); };
    desenharAlertaAtividade($('arAlerta'), { abrir: abrirReu });
    desenharFraseInicio($('arFrase'), { abrir: abrirReu });
  } catch (e) { $('arFrase').hidden = true; }
  try {
    desenharAlertaEmprestimo($('arEmpAlerta'), { abrir: () => { entrarNaArea('pessoas'); abrirModulo('emprestimo', 'empRecibos'); } });
  } catch { $('arEmpAlerta').hidden = true; }

  /* 09/11/2026, pedido dele (opção A): as áreas em colunas por grupo, cada
     uma em linha com ícone, nome e o que tem dentro. O LOP - Principal saiu
     da grade e virou a engrenagem no topo (#btnPrincipal), só para admin.
     Dentro de cada coluna fica a ordem do grupo; sem acesso, em cinza. */
  const usados = new Set(GRUPOS.flatMap(g => g.ids));
  const sobra = AREAS.filter(a => !usados.has(a.id) && a.id !== 'usuarios' && !a.oculta).map(a => a.id);
  const grupos = sobra.length ? [...GRUPOS, { nome: 'Outras', cor: '#8A8C82', ids: sobra }] : GRUPOS;
  $('arGrade').innerHTML = grupos.map(g => {
    const itens = g.ids.map(id => AREAS.find(a => a.id === id)).filter(Boolean).map(a => {
      const ok = !a.emBreve && liberada(a.id);
      const fantasma = !ok && !a.emBreve;
      const rot = ROTULO[a.id] || a.nome;
      const curta = fantasma ? 'Sem acesso' : a.emBreve ? 'Em breve' : (CURTA[a.id] || '');
      return `<button type="button" class="ar-cartao ar-linha${a.emBreve ? ' ar-embreve' : ''}${fantasma ? ' ar-fantasma' : ''}" data-area="${a.id}"
          ${ok ? '' : 'disabled aria-disabled="true"'} title="${fantasma ? 'Você não tem acesso a esta área. Peça ao administrador.' : esc(a.desc)}">
        <img src="${a.icone}" alt="">
        <span class="ar-txt"><b>${esc(rot)}</b><small>${esc(curta)}</small></span>
        <span class="ar-seta" aria-hidden="true">›</span>
      </button>`;
    }).join('');
    return `<section class="ar-col" style="--ar-cor:${g.cor}"><h3>${esc(g.nome)}</h3>${itens}</section>`;
  }).join('');
  $('btnPrincipal').hidden = !liberada('usuarios');
  pintarUsuario();
  $('arGrade').querySelectorAll('[data-area]:not([disabled])').forEach(b =>
    b.addEventListener('click', () => entrarNaArea(b.dataset.area)));

  // "Configurações · quem entra e o que vê" virou o cartão Usuários - Acessos.
  /* Backup de todo o app (14/10/2026, pedido dele): faixa na tela inicial,
     só para administrador. Salva direto na pasta escolhida (js/backup.js). */
  /* 21/10/2026: o ícone do Backup foi para dentro de LOP - Principal. */
  $('arPe').innerHTML = '';

  aoTrocar('areas');
}

/** Abre uma área. `tela` = 'config' abre as Configurações; `extra` vai para a
 *  moldura (ex.: o link do relatório de check list mandado por WhatsApp). */
/* Área aberta com versão velha (13/11/2026, pedido dele "vamos melhorar isso"):
   a moldura (Estoque, Programação…) fica carregada desde a primeira vez que se
   entra na área e não recarregava depois de uma publicação — ele via o menu
   antigo ("Estoque Quebra Cocão", "EPIs") horas depois. Agora: cada moldura
   guarda quando carregou; se uma versão nova assumiu depois disso
   (window.grNovaVersaoEm, marcado em js/app.js), ela recarrega ao entrar. */
document.querySelectorAll('iframe[id^="moldura"]').forEach(m => m.addEventListener('load', () => { m.dataset.em = String(Date.now()); }));
/* 17/11/2026: a versão nova só assume pelo toque na faixa "Tem atualização",
   que recarrega a página inteira (e as molduras juntas). Então a moldura não
   recarrega mais sozinha ao entrar — não perde formulário pela metade. */
function molduraVelha(m) {
  const nova = Number(window.grNovaVersaoEm || 0);
  return !!nova && Number(m.dataset.em || 0) < nova;
}
export function entrarNaArea(id, tela, extra) {
  try { window.grConferirVersao?.(); } catch { /* sem service worker */ }
  if (!liberada(id)) return mostrarAreas();
  areaAtual = id;
  pintarEtiqueta();

  if (id === 'pessoas') {
    // a barra de módulos é de quem entrou por último: volta a ser a do Pessoas
    // a barra é de quem entrou por último (Vistorias, Certificação): volta a ser a do Pessoas
    if (!$('navModulos').querySelector('[data-modulo="pessoas"]')) montarMenu();
    $('navModulos').hidden = false;
    if (tela === 'config') {
      abrirModulo('config');
    } else {
      mostrarInicio();
    }
    return;
  }

  if (id === 'usuarios') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('config');
    desenharPrincipal();
    return;
  }

  if (id === 'sst') {
    pintarModulos([{ id: 'sst', nome: 'SST', icone: 'escudo' }]);
    $('navModulos').hidden = false;
    abrirModulo('sst', tela && tela !== 'config' ? tela : undefined);
    return;
  }

  if (id === 'certificacao') {
    /* 20/10/2026, pedido dele (mesmo jeito em todas as áreas): na barra de
       cima o módulo Certificação, com os submódulos ao lado e as telas do
       submódulo logo abaixo. É o único módulo da área: não fecha. */
    pintarModulos([{ id: 'cert', nome: 'Certificação', icone: 'check' }]);
    $('navModulos').hidden = false;
    abrirModulo('cert', tela && tela !== 'config' ? tela : undefined);
    return;
  }

  if (id === 'vistorias') {
    /* Junção (09/12/2026): não existe mais a barra própria. Abre pelo SST; o
       "extra" (ck=, vist= — vindos da Certificação) vai direto para a moldura. */
    if (liberada('sst')) {
      areaAtual = 'sst'; pintarEtiqueta();
      pintarModulos([{ id: 'sst', nome: 'SST', icone: 'escudo' }]);
      $('navModulos').hidden = false;
      if (extra) { molduraVistCarregada = true; vistPronta = false; $('molduraVist').src = 'vistorias/?v=' + VERSAO_VIST + '&' + extra; }
      abrirModulo('sst', ehTelaVist(tela) && TELAS_VIST_SST.includes(tela) ? tela : 'vsVistoria');
      if (extra) vistPendente = null;   // a moldura abre sozinha na tela do link
      return;
    }
    if (!barraVist())
      pintarModulos(VIST_MODULOS.map(m => ({ id: m.id, nome: m.nome, icone: m.icone, direita: m.direita })),
        { aoFechar: () => entrarNaArea('vistorias') });
    $('navModulos').hidden = false;
    desmarcarModulos();
    vistPendente = null;
    aoTrocar('vistorias');
    medirTopo();
    const moldura = $('molduraVist');
    if (!molduraVistCarregada || extra) {
      molduraVistCarregada = true;
      vistPronta = false;
      moldura.src = 'vistorias/?v=' + VERSAO_VIST + (extra ? '&' + extra : '');
    } else if (tela !== 'config') {
      try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    // vindo da tela principal: abre direto nas Configurações do Vistorias
    if (tela === 'config') abrirModulo('vsCfg', 'vsConfig');
    return;
  }

  if (id === 'programacao') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('programacao');
    medirTopo();
    const moldura = $('molduraProg');
    if (!molduraProgCarregada || extra) {
      molduraProgCarregada = true;
      moldura.src = 'programacao/?v=' + VERSAO_PROG + (extra ? '&' + extra : '');
    } else {
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'programacao/?v=' + VERSAO_PROG + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    return;
  }

  if (id === 'estoque') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('estoque');
    medirTopo();
    const moldura = $('molduraEst');
    if (!molduraEstCarregada || extra) {
      molduraEstCarregada = true;
      moldura.src = 'estoque/?v=' + VERSAO_EST + (extra ? '&' + extra : '');
    } else {
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'estoque/?v=' + VERSAO_EST + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    return;
  }

  if (id === 'custobase') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('custobase');
    medirTopo();
    const moldura = $('molduraCB');
    if (!molduraCBCarregada || extra) {
      molduraCBCarregada = true;
      moldura.src = 'custobase/?v=' + VERSAO_CB + (extra ? '&' + extra : '');
    } else {
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'custobase/?v=' + VERSAO_CB + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    return;
  }
  if (id === 'cronograma') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('cronograma');
    // atalho "+ Tarefa" da tela do celular (12/11/2026): já abre a tarefa nova
    if (/(^|&)nova=1/.test(extra || '')) setTimeout(() => import('./cronograma.js').then(m => m.abrirNovaTarefaAtalho()).catch(() => {}), 50);
    // aviso do lembrete (16/11/2026): tocar na notificação abre a tarefa
    const tk = new URLSearchParams(extra || '').get('tarefa');
    if (tk) setTimeout(() => import('./cronograma.js').then(m => m.abrirTarefaAtalho(tk)).catch(() => {}), 50);
    return;
  }
  if (id === 'compras') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('compras');
    return;
  }
  if (id === 'evento') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('evento');
    return;
  }
  if (id === 'projetos') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('projetos');
    medirTopo();
    const moldura = $('molduraPJ');
    if (!molduraPJCarregada || extra) {
      molduraPJCarregada = true;
      moldura.src = 'projetos/?v=' + VERSAO_PJ + (extra ? '&' + extra : '');
    } else {
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'projetos/?v=' + VERSAO_PJ + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    return;
  }
  if (id === 'outorga') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('outorga');
    medirTopo();
    const moldura = $('molduraOT');
    if (!molduraOTCarregada || extra) {
      molduraOTCarregada = true;
      moldura.src = 'outorga/?v=' + VERSAO_OT + (extra ? '&' + extra : '');
    } else {
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'outorga/?v=' + VERSAO_OT + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    return;
  }
  if (id === 'colheita') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('colheita');
    medirTopo();
    const moldura = $('molduraCP');
    if (!molduraCPCarregada || extra) {
      molduraCPCarregada = true;
      moldura.src = 'colheita/?v=' + VERSAO_CP + (extra ? '&' + extra : '');
    } else {
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'colheita/?v=' + VERSAO_CP + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
    return;
  }

  if (id === 'manutencoes') {
    $('navModulos').hidden = true;
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('manutencoes');
    medirTopo();
    const moldura = $('molduraManut');
    if (!molduraCarregada || extra) {
      molduraCarregada = true;
      // ?v= muda a cada publicação: o navegador guarda as páginas por alguns
      // minutos e, sem isto, abria a área com a versão anterior.
      moldura.src = 'manutencoes/?v=' + VERSAO_AREA + (extra ? '&' + extra : '');
    } else {
      // já aberta: volta para o início da área, sem recarregar a base.
      // Se a abertura anterior não terminou (ficou em "Baixando…"), recarrega.
      let pronta = false;
      try { pronta = !!moldura.contentWindow.areaPronta; } catch {}
      if (!pronta || molduraVelha(moldura)) moldura.src = 'manutencoes/?v=' + VERSAO_AREA + '&t=' + Date.now();
      else try { moldura.contentWindow.voltarAoInicioDaArea?.(); } catch {}
    }
  }
}

/* App já aberto e a pessoa toca no atalho "+ Tarefa": o launch_handler
   (focus-existing) só traz a janela para frente e entrega o endereço aqui. */
let logado = false;
try {
  window.launchQueue?.setConsumer(p => {
    if (!logado || !p?.targetURL) return;
    const u = new URL(p.targetURL);
    const area = u.searchParams.get('area');
    if (!area || !liberada(area)) return;
    u.searchParams.delete('area');
    entrarNaArea(area, null, u.searchParams.toString() || null);
  });
} catch {}

/* Toque na notificação do lembrete com o app já aberto (16/11/2026): o
   service worker manda o endereço para cá em vez de abrir outra janela. */
try {
  navigator.serviceWorker?.addEventListener('message', ev => {
    if (ev.data?.tipo !== 'gr-abrir' || !logado) return;
    const u = new URL(ev.data.url);
    const area = u.searchParams.get('area');
    if (!area || !liberada(area)) return;
    u.searchParams.delete('area');
    entrarNaArea(area, null, u.searchParams.toString() || null);
  });
} catch {}

/** Depois do login: a área pedida no endereço (?area=…), senão a escolha. */
export function abrirPrimeiraTela() {
  window.grCliente = estado.cliente;
  logado = true;
  const p = new URLSearchParams(location.search);
  const pedida = p.get('area');
  if (pedida && liberada(pedida)) {
    p.delete('area');
    const resto = p.toString();
    history.replaceState(null, '', location.pathname);
    return entrarNaArea(pedida, null, resto || null);
  }
  mostrarAreas({ direto: true });
}

/** Ao sair: esquece a área e descarrega a moldura (com a base de outro login). */
export function limparAreas() {
  logado = false;
  areaAtual = null;
  molduraCarregada = false;
  molduraVistCarregada = false;
  molduraProgCarregada = false;
  molduraEstCarregada = false;
  molduraCBCarregada = false;
  molduraCPCarregada = false;
  molduraOTCarregada = false;
  molduraPJCarregada = false;
  vistPronta = false; vistPendente = null; vistTela = null; vistNums = {};
  const m = $('molduraManut');
  if (m) m.src = 'about:blank';
  const mv = $('molduraVist');
  if (mv) mv.src = 'about:blank';
  const mp = $('molduraProg');
  if (mp) mp.src = 'about:blank';
  const me = $('molduraEst');
  if (me) me.src = 'about:blank';
  const mc = $('molduraCB');
  if (mc) mc.src = 'about:blank';
  const mcp = $('molduraCP');
  if (mcp) mcp.src = 'about:blank';
  const mot = $('molduraOT');
  if (mot) mot.src = 'about:blank';
  const mpj = $('molduraPJ');
  if (mpj) mpj.src = 'about:blank';
  pintarEtiqueta();
}

/* ─── Vistorias: o menu do topo manda na moldura e a moldura avisa o menu ─── */

/** Uma tela do menu do Vistorias: mostra a moldura e aperta a aba lá dentro. */
export function abrirTelaVist(tela) {
  aoTrocar('vistorias');
  medirTopo();
  const qual = ABA_VIST[tela];
  if (!molduraVistCarregada) {
    molduraVistCarregada = true;
    vistPronta = false;
    $('molduraVist').src = 'vistorias/?v=' + VERSAO_VIST;
  }
  if (!vistPronta) { vistPendente = tela; return; }
  if (vistTela === tela) return;    // já está nela (o aviso veio da própria moldura)
  irNaMoldura(tela);
}

function irNaMoldura(tela) {
  const qual = ABA_VIST[tela];
  try {
    const w = $('molduraVist').contentWindow;
    if (w.vsIr && w.vsIr(tela)) return;
    const b = w.document.getElementById('t-' + qual);
    if (b) b.click(); else w.aba?.(qual);
  } catch (e) { console.warn('vistorias: tela', tela, e); }
}

/* A moldura chama isto quando o app lá dentro terminou de abrir. */
window.vistMolduraPronta = () => {
  vistPronta = true;
  if (vistPendente) { const t = vistPendente; vistPendente = null; vistTela = null; irNaMoldura(t); }
};

/* A moldura chama isto a cada troca de aba — inclusive pelos atalhos da tela
   inicial dela —, e o menu do topo acompanha. */
window.vistAbaMudou = (qual, telaDeLa) => {
  if (vistPendente && qual === 'inicio') return;   // ainda abrindo: a tela pedida vem em seguida
  let tela = telaDeLa === undefined ? TELA_DA_ABA[qual] : telaDeLa;
  // null: a moldura não sabe dizer (ex.: editando um registro) — fica no submódulo do topo, se for do mesmo módulo
  if (tela === null) {
    const atual = telaNaFaixa();
    tela = atual && ABA_VIST[atual] === qual ? atual : TELA_DA_ABA[qual];
  }
  vistTela = tela || null;
  if (areaAtual === 'sst') {   // junção (09/12/2026): a moldura mora no SST
    if (tela && TELAS_VIST_SST.includes(tela) && telaNaFaixa() !== tela) abrirModulo('sst', tela);
    return;
  }
  if (areaAtual !== 'vistorias') return;
  if (!tela) { desmarcarModulos(); return; }        // início da área
  if (telaNaFaixa() === tela) return;
  abrirModulo(moduloDaTelaVist(tela), tela);        // pinta a faixa; abrirTelaVist vê que já está nela
};

/* Números das abas (em aberto, anomalias, extintores vencendo) na faixa. */
window.vistNumeros = nums => { vistNums = nums || {}; pintarNumerosVist(); };
function pintarNumerosVist() {
  const faixa = $('navTelas');
  if (!faixa || !(barraVist() || areaAtual === 'sst')) return;
  const porSub = { sstInsp: 'vsAberto', sstEquip: 'vsEx' };   // junção: submódulos do SST
  VIST_MODULOS.forEach(m => m.subs.forEach(s => s.telas.forEach(([t]) => { porSub[s.id] = t; })));
  document.querySelectorAll('#navTelas [data-tela], #navTelas [data-sub], #navModulos .mod-subs [data-sub]').forEach(b => {
    const t = b.dataset.tela || porSub[b.dataset.sub];
    const n = vistNums[t];
    let el = b.querySelector('.rb-num');
    if (!n) { el?.remove(); return; }
    if (!el) { el = document.createElement('b'); el.className = 'rb-num'; b.appendChild(el); }
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.toggle('rb-num-alerta', t === 'vsEx' || t === 'vsKit');
  });
}
aoPintarFaixa(pintarNumerosVist);

/* LOP - Principal (21/10/2026, pedido dele): ao entrar, dois ícones —
   Usuários - Acessos (abre a lista de quem acessa o quê, logo abaixo) e
   Backup (toca e faz o backup, como era na tela inicial, com "trocar pasta"). */
function desenharPrincipal() {
  const hub = $('cfHub'), conteudo = $('cfConteudo');
  if (!hub || !conteudo) return;
  conteudo.hidden = true;
  hub.innerHTML = `
    <button type="button" class="ar-cartao arb-tile" id="cfHubUsuarios" title="Quem acessa o quê · Senhas">
      <img src="icons/area-usuarios.v3.svg" alt="">
      <span class="ar-txt"><b>Usuários - Acessos</b></span>
    </button>
    <button type="button" class="ar-cartao arb-tile" id="cfHubMelhorias" title="Melhorias e anomalias enviadas pelo botão 💡">
      <img src="icons/area-melhorias.v1.svg" alt="">
      <span class="ar-txt"><b>Melhorias e anomalias</b></span>
    </button>
    <div id="cfHubBackup"></div>`;
  /* 16/12/2026: Melhorias e anomalias do LOP (js/melhorias.js) — painel abaixo dos ícones. */
  let painel = $('mlPainelPrincipal');
  if (!painel) { painel = document.createElement('div'); painel.id = 'mlPainelPrincipal'; hub.after(painel); }
  painel.hidden = true;
  $('cfHubMelhorias').addEventListener('click', () => {
    painel.hidden = !painel.hidden;
    $('cfHubMelhorias').classList.toggle('cf-hub-ativo', !painel.hidden);
    if (!painel.hidden) desenharPainelMelhorias(painel);
  });
  $('cfHubUsuarios').addEventListener('click', () => {
    conteudo.hidden = !conteudo.hidden;
    $('cfHubUsuarios').classList.toggle('cf-hub-ativo', !conteudo.hidden);
    if (!conteudo.hidden) dispatchEvent(new Event('gr:tela-config'));
  });
  desenharBackupInicio($('cfHubBackup'), avisarInicio).catch(e => {
    $('cfHubBackup').innerHTML = `<p class="dica">Backup indisponível: ${esc(e.message || e)}</p>`;
  });
}
