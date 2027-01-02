// cronograma.js — área Cronograma geral (28/10/2026, pedido do Guilherme)
//
// Um lugar só com as tarefas e os vencimentos de TODAS as áreas, por pessoa
// do escritório, com duas visões: Calendário (mês, com a lista do dia) e
// Kanban (colunas por situação ou por pessoa). Telas aprovadas por ele no
// artefato "Cronograma Geral LOP".
//
// De onde vêm os itens:
//   • automáticos — lidos das outras áreas a cada abertura: exames, treinamentos,
//     C.A de EPI e medidas de acidente (SST), tarefas de admissão/demissão e
//     prazo de férias (DP), ordens de serviço e check list (Máquinas),
//     extintores e anomalias (Vistorias), requisitos, auditorias e ações de
//     melhoria (Certificação), entregas e problemas dos projetos (Projetos),
//     planos do salário digno (RH) e as atividades da reunião semanal.
//     Cada fonte só aparece para quem tem acesso a ela — quem manda é o RLS
//     do banco; a fonte que não abre fica de fora sem barulho.
//   • tarefas lançadas à mão (cron_tarefas), que podem repetir toda semana ou
//     todo mês.
//
// Situação (a fazer / fazendo / feito) e responsável de item automático e de
// ocorrência de tarefa que repete ficam em cron_estado, pela chave do item.
// A chave leva a data: quando o vencimento muda (exame renovado), nasce um
// item novo e o antigo some.
//
// Pessoas = as do escritório (reu_pessoas, as mesmas da reunião semanal).
// Responsável do item automático, nesta ordem: o que foi escolhido no card
// (cron_estado) → o nome escrito na origem, quando bate com alguém do
// escritório → o responsável padrão da origem (cron_config 'responsaveis') →
// os responsáveis da área/unidade (cron_config 'responsaveis_area'; padrão
// RESP_AREA_PADRAO, definido pelo Guilherme em 28/10/2026).
//
// 07/11/2026 — reunião matinal de 15 minutos (pedido dele): três abas —
// Calendário (tudo que tem data), Foco do dia (o que a equipe escolheu fazer:
// A fazer → Em andamento → Concluído hoje) e Reunião (uma pessoa por vez, com
// cronômetro; dali se envia tarefa para o Foco do dia). A data de envio fica
// em foco_em; a tarefa fica no foco até concluir e, passado o dia, ganha a
// etiqueta "Não feito". Bloqueado (com "depende de") tira do foco.
//
// Offline (regra do app): tudo fica em cache; gravação sem rede entra numa
// fila e sobe sozinha quando a rede voltar.

import { linhasCronograma, textoFreq } from './epi-cronograma-dados.js';
import { estado, gravarLocal } from './store.js';
import { acesso, abrirModulo, moduloDe, podeTela } from './acesso.js';
import { entrarNaArea, areasLiberadas } from './areas.js';
import { resumoSemana, marcarAtividadeSemana, salvarFraseSemana, aoMudarReuniao, dadosFrases, carregarReuniao } from './reuniao.js';
import { abrirCompras, carregarCompras, pedidosAbertos, ehComprador, URG as URG_CMP, svgQr } from './compras.js';
import { imprimirEtiqueta } from './pacote-etiqueta.js';
import { imprimirAnomalias } from './etiquetas-anomalia.js';
import { painelAgendadas } from './claude-agendadas.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const limpo = s => String(s || '').trim();
const lerTar = l => (l || []).map(t => t.recorrencia === 'mensal' && Number(t.a_cada_meses) === 3 ? { ...t, recorrencia: 'trimestral' } : t);
const norm = s => limpo(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ler = (k, p) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : p; } catch { return p; } };

const CACHE = 'gr.cronograma';
const FILA = 'gr.cronograma.fila';

/* ---------------- datas ---------------- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dataDe = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const hoje = () => iso(new Date());
const addDias = (s, n) => { const d = dataDe(s); d.setDate(d.getDate() + n); return iso(d); };
const addMeses = (s, n) => {
  const [a, m, d] = s.split('-').map(Number);
  const alvo = new Date(a, m - 1 + n, 1);
  const ult = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
  alvo.setDate(Math.min(d, ult));
  return iso(alvo);
};
const diasAte = s => Math.round((dataDe(s) - dataDe(hoje())) / 864e5);
const brCurto = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '';
const br = s => s ? s.split('-').reverse().join('/') : '';
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/* Janela que se lê das fontes: atrasados de até 6 meses, futuro até 4 meses. */
const JANELA_ATRAS = 180, JANELA_FRENTE = 120;
/* Aba Semana (01/12/2026): com ela aberta, as vezes já passadas da semana
   mostrada continuam na lista (seg a sex inteira), não só a mais recente. */
let verSemana = null;
const naJanela = s => !!s && s >= addDias(hoje(), -JANELA_ATRAS) && s <= addDias(hoje(), JANELA_FRENTE);

/* ---------------- áreas (cor e nome) ---------------- */
export const AREAS_C = {
  dp:   { nome: 'DP', cor: '#2F6FB0' },
  sst:  { nome: 'SST', cor: '#D97000' },
  rh:   { nome: 'RH', cor: '#744F28' },
  maq:  { nome: 'Máquinas', cor: '#51534A' },
  vist: { nome: 'Vistorias', cor: '#13827A' },
  cert: { nome: 'Certificação', cor: '#5E8A00' },
  proj: { nome: 'Projetos', cor: '#7A4FB5' },
  esc:  { nome: 'Escritório', cor: '#C2185B' },
  cad:  { nome: 'Cadastros', cor: '#0E7490' },
  custo: { nome: 'Custo Base', cor: '#8A6D1F' },
  colh: { nome: 'Colheita e Produção', cor: '#C2410C' },
  prog: { nome: 'Programação Campo', cor: '#3F7D20' },
  est:  { nome: 'Estoque', cor: '#6B5B95' },
  cmp:  { nome: 'Compras', cor: '#B7791F' },   // pedidos de compra (10/11/2026)
};
const areaDe = k => AREAS_C[k] || AREAS_C.esc;

/* Responsável de cada área (28/10/2026, definido pelo Guilherme). Máquinas e
   DP se dividem por unidade: Matriz (Vinícius) e Quebra Cocão (Laís). Vale
   para os itens automáticos e para as tarefas lançadas sem responsável. O
   admin muda no botão "Responsáveis" (cron_config 'responsaveis_area'). */
const UNIDADES = ['Matriz', 'Quebra Cocão'];
const LINHAS_AREA = [
  ['custo'], ['colh'], ['maq', 'Matriz'], ['maq', 'Quebra Cocão'], ['cad'], ['rh'], ['sst'],
  ['dp', 'Matriz'], ['dp', 'Quebra Cocão'], ['vist'], ['cert'], ['proj'], ['prog'], ['est'], ['cmp'], ['esc'],
];
const RESP_AREA_PADRAO = {
  custo: ['reu-lincoln'], colh: ['reu-lincoln'],
  'maq@Matriz': ['reu-vinicius'], 'maq@Quebra Cocão': ['reu-lais'], maq: ['reu-vinicius', 'reu-lais'],
  cad: ['reu-lincoln', 'reu-vinicius'], rh: ['reu-guilherme'], sst: ['reu-vinicius'],
  'dp@Matriz': ['reu-vinicius'], 'dp@Quebra Cocão': ['reu-lais'], dp: ['reu-vinicius', 'reu-lais'],
};
/* Vínculos fixos (09/11/2026, pedido dele): toda tarefa de exames e de
   treinamentos é do Vinícius; toda de Gestão de jornada (boletim, lançamento
   de jornada, fechamento do DP) é do Lincoln. Vale para os vencimentos que
   vêm do app, para as avulsas que abrem essas telas e, nas avulsas sem
   responsável, pelo nome da tarefa. Só a troca feita à mão num item (cron_estado)
   passa por cima. */
const VINC_ORIGEM = { 'sst-exames': 'reu-vinicius', 'sst-trein': 'reu-vinicius', 'dp-emp': 'reu-guilherme' };
const VINC_TELA = { exVenc: 'reu-vinicius', trVenc: 'reu-vinicius', bdDia: 'reu-lincoln', jorLancar: 'reu-lincoln' };
const VINC_TEXTO = [
  [/\bexames?\b|\baso\b|treinament/, 'reu-vinicius'],
  [/boleti|gestao de jornada|\bjornada\b|lancar jornada|fechamento do dp/, 'reu-lincoln'],
];
/* Exceções por tarefa (09/11/2026, planilha "Atividades do app" revisada por
   ele): a origem tem o responsável padrão (cron_config 'responsaveis') e
   estas tarefas vão para outra pessoa — vale para as próximas vezes também. */
const VINC_REGRAS = [
  ['dp-tarefas', /lancar salario e ticket/, 'reu-guilherme'],
  ['cert-docs', /^an (77|10) /, 'reu-matheus'],
  ['cert-docs', /^an (58|115) /, 'reu-vinicius'],
  ['cert-melh', /caixa de reclama/, 'reu-vinicius'],
];
const vincRegra = a => VINC_REGRAS.find(([o, re]) => o === a.origem && re.test(norm(a.titulo)))?.[2] || null;
const vincTexto = t => VINC_TEXTO.find(([re]) => re.test(norm(t)))?.[1] || null;
const unidadeDeTexto = s => /quebra\s*coc/i.test(norm(s)) ? 'Quebra Cocão' : (s ? 'Matriz' : null);

/* Origens automáticas — a chave é a usada em cron_config 'responsaveis'. */
/* Origens automáticas — a chave é a usada em cron_config 'responsaveis'.
   ir: onde fica a origem, para o botão "Ir para" do card (29/10/2026, pedido
   dele). a = área (entrarNaArea), t = tela, x = parâmetro da moldura,
   m = módulo (Vistorias). Um item pode trazer o seu próprio "ir". */
const ORIGENS = {
  'sst-exames': { nome: 'SST › Exames', area: 'sst', ir: { a: 'pessoas', t: 'exVenc' } },
  'sst-trein':  { nome: 'SST › Treinamentos', area: 'sst', ir: { a: 'pessoas', t: 'trVenc' } },
  'sst-ca':     { nome: 'SST › EPI\'s (validade do C.A)', area: 'sst', ir: { a: 'pessoas', t: 'epis' } },
  'sst-epi':    { nome: 'SST › EPI\'s (troca de EPI)', area: 'sst', ir: { a: 'pessoas', t: 'epiCrono' } },
  'sst-acid':   { nome: 'SST › Acidentes', area: 'sst', ir: { a: 'pessoas', t: 'acLista' } },
  'sst-camp':   { nome: 'SST › Campanhas', area: 'sst', ir: { a: 'pessoas', t: 'camCal' } },
  'dp-tarefas': { nome: 'Cadastros › Admissão e demissão', area: 'cad', ir: { a: 'pessoas', t: 'tfPainel' } },
  'cad-aniv':   { nome: 'Cadastros › Aniversariantes', area: 'cad', ir: { a: 'pessoas', t: 'aniversarios' } },
  'dp-ferias':  { nome: 'DP › Férias (prazo de concessão)', area: 'dp', ir: { a: 'pessoas', t: 'ferPainel' } },
  'dp-gozo':    { nome: 'DP › Férias (gozo lançado)', area: 'dp', ir: { a: 'pessoas', t: 'ferPainel' } },
  'dp-afast':   { nome: 'DP › Afastamentos (retorno)', area: 'dp', ir: { a: 'pessoas', t: 'ferAfast' } },
  'dp-feriado': { nome: 'DP › Feriados', area: 'dp' },
  'dp-emp':     { nome: 'DP › Empréstimo (liberação acima do teto)', area: 'dp', ir: { a: 'pessoas', t: 'empRecibos' } },
  'maq-os':     { nome: 'Máquinas › Ordens de serviço', area: 'maq', ir: { a: 'manutencoes', x: 'acao=ordens' } },
  'maq-prev':   { nome: 'Máquinas › Preventivas', area: 'maq', ir: { a: 'manutencoes', x: 'acao=painel' } },
  'maq-ck':     { nome: 'Máquinas › Check list', area: 'maq', ir: { a: 'manutencoes', x: 'acao=checklist' } },
  'maq-gar':    { nome: 'Máquinas › Garantia', area: 'maq', ir: { a: 'manutencoes', x: 'acao=maquinas' } },
  // junção (09/12/2026): Inspeções e Equipamentos moram no SST
  'vist-ext':   { nome: 'SST › Extintores', area: 'vist', ir: { a: 'pessoas', t: 'vsEx' } },
  'vist-pend':  { nome: 'SST › Inspeções em aberto', area: 'vist', ir: { a: 'pessoas', t: 'vsAberto' } },
  'cert-req':   { nome: 'Certificação › Requisitos', area: 'cert', ir: { a: 'certificacao', t: 'ceRequisitos' } },
  'cert-aud':   { nome: 'Certificação › Auditorias e certificados', area: 'cert', ir: { a: 'certificacao', t: 'ceCertificacoes' } },
  'cert-acoes': { nome: 'Certificação › Ações de melhoria', area: 'cert', ir: { a: 'certificacao', t: 'mcMelhorias' } },
  'cert-docs':  { nome: 'Certificação › Documentos por fazenda (AN)', area: 'cert', ir: { a: 'certificacao', t: 'ceDocumentos' } },
  'cert-rev':   { nome: 'Certificação › Revisão de documentos', area: 'cert', ir: { a: 'certificacao', t: 'ceDocumentos' } },
  'cert-ev':    { nome: 'Certificação › Calendário', area: 'cert', ir: { a: 'certificacao', t: 'ceCalendario' } },
  'cert-forn':  { nome: 'Certificação › Fornecedores', area: 'cert', ir: { a: 'certificacao', t: 'foPainel' } },
  'cert-cad':   { nome: 'Certificação › Caderno de campo', area: 'cert', ir: { a: 'certificacao', t: 'ccPainel' } },
  'cert-melh':  { nome: 'Certificação › NC, melhorias e feedbacks', area: 'cert', ir: { a: 'certificacao', t: 'mcPainel' } },
  'proj':       { nome: 'Projetos (PMBOK)', area: 'proj', ir: { a: 'projetos' } },
  'rh-sd':      { nome: 'RH › Salário digno', area: 'rh', ir: { a: 'pessoas', t: 'sdPlanos' } },
  'rh-reaj':    { nome: 'RH › Reajuste anual', area: 'rh', ir: { a: 'pessoas', t: 'rhReajuste' } },
  'rh-prop':    { nome: 'RH › Propostas (início)', area: 'rh', ir: { a: 'pessoas', t: 'rhProposta' } },
  'reuniao':    { nome: 'Reunião semanal › Atividades do escritório', area: 'esc', ir: { a: 'pessoas', t: 'reuSemana' } },
  'prog-ativ':  { nome: 'Programação Campo › Atividades', area: 'prog', ir: { a: 'programacao', x: 'acao=atividades' } },
  'prog-reu':   { nome: 'Programação Campo › Reunião', area: 'prog', ir: { a: 'programacao' } },
  'est-pend':   { nome: 'Estoque › Saídas pendentes', area: 'est', ir: { a: 'estoque' } },
  'colh-pag':   { nome: 'Colheita › Pagamento de cargas', area: 'colh', ir: { a: 'colheita', t: 'cpCargas' } },
  'compras':    { nome: 'Compras › Pedidos de compra', area: 'cmp', ir: { a: 'compras' } },
};

/* Situações (07/11/2026, pedido dele para a reunião matinal de 15 minutos):
   A fazer → Em andamento → Concluído, mais Bloqueado quando a tarefa depende
   de algo. Bloqueado guarda "depende de", quem precisa agir (alguém do
   escritório ou ninguém = fora da equipe), quando cobrar de novo e desde
   quando está parado — em cron_tarefas (tarefa simples) ou cron_estado
   (automático e repetição), colunas bloq_*. Os valores no banco continuam
   afazer / fazendo / bloqueado / feito. */
const SIT = { afazer: 'A fazer', fazendo: 'Em andamento', bloqueado: 'Bloqueado', feito: 'Concluído' };
const COR_SIT = { atraso: '#B42318', afazer: '#888780', fazendo: '#2F6FB0', bloqueado: '#BA7517', feito: '#5E8A00' };
const sitCor = it => it.sit === 'afazer' && atrasado(it) ? 'atraso' : it.sit;

/* ---------------- dados ---------------- */
const dados = {
  pessoas: [], tarefas: [], estados: [], config: [], auto: [], numeros: {}, anom: [], vAnom: [],
  coment: [], foco: [], adm: { itens: [], lanc: [] }, hor: [], out: { itens: [], rec: [] },
  em: null, carregando: false, falhas: [],
};
(() => { const c = ler(CACHE, null); if (c) Object.assign(dados, c, { carregando: false, tarefas: lerTar(c.tarefas) }); })();
const salvarCache = () => gravarLocal(CACHE, {
  pessoas: dados.pessoas, tarefas: dados.tarefas, estados: dados.estados,
  config: dados.config, auto: dados.auto, numeros: dados.numeros, adm: dados.adm, hor: dados.hor, out: dados.out, em: dados.em, coment: dados.coment, foco: dados.foco, anom: dados.anom, vAnom: dados.vAnom,
});
/* Custo Base › Adm mensais (09/11/2026, pedido dele): a tarefa mensal
   "Adm - mensais" (ir = 'admMes') tem o checklist montado do cadastro do
   Custo Base (cb_adm_itens) e marcado pelo "Lançado" do mês (cb_adm_lanc).
   Quem não tem o Custo Base liberado não recebe as linhas (RLS) e vê o
   checklist guardado na tarefa. */
async function lerAdm(c) {
  const cm = await c.from('cron_comentarios').select('*').order('criado_em', { ascending: false }).limit(1000).then(x => x, e => ({ error: e }));
  if (!cm.error) dados.coment = cm.data || [];
  // ▶ Focar (08/12/2026): blocos de foco feitos; o que está na fila sem internet continua à mostra
  const fo = await c.from('cron_foco').select('id,chave,segundos,bloco,motivo,inicio').order('inicio', { ascending: false }).limit(1000).then(x => x, e => ({ error: e }));
  if (!fo.error) { const l = fo.data || [], tem = new Set(l.map(x => x.id)); dados.foco = [...ler(FILA, []).filter(x => x.tabela === 'cron_foco' && !tem.has(x.item.id)).map(x => x.item), ...l]; }
  const de = (() => { const d = new Date(); d.setMonth(d.getMonth() - 7); return iso(d).slice(0, 7); })();
  const [it, la] = await Promise.all([
    c.from('cb_adm_itens').select('id,nome,grupo,ordem,ativo,periodicidade,mes_anual,valor_padrao').eq('ativo', true),
    c.from('cb_adm_lanc').select('id,mes,item_id,valor,lancado').gte('mes', de).limit(5000),
  ].map(q => q.then(x => x, e => ({ error: e }))));
  if (!it.error && !la.error) dados.adm = { itens: it.data || [], lanc: la.data || [] };
  // Conferência de horímetros (09/11/2026): resumo de cada mês
  const hz = await c.from('cb_hor_conf').select('id,diferencas,corrigidas').then(x => x, e => ({ error: e }));
  if (!hz.error) dados.hor = hz.data || [];
  // Outorga e Irrigação (12/11/2026): itens do recolhimento e o que já chegou
  const de2 = (new Date().getFullYear() - 1) + '-01';   // aba Irrigação: ano atual e o anterior
  const [oi, orc, olo] = await Promise.all([
    c.from('out_itens').select('*').eq('ativo', true),
    c.from('out_recebidos').select('id,mes,item_id,recebido,recebido_em,recebido_por,obs,lancado,lancado_em,lancado_por,sem_leitura,sem_leitura_em,sem_leitura_por').gte('mes', de2).limit(5000),
    c.from('out_locais').select('id,nome,ordem,ativo'),
  ].map(q => q.then(x => x, e => ({ error: e }))));
  if (!oi.error && !orc.error) dados.out = { itens: oi.data || [], rec: orc.data || [], locais: olo.data || dados.out?.locais || [] };
}
/* Outorga e Irrigação › Recolhimento (12/11/2026, pedido dele): a tarefa
   mensal "Recolhimento" (ir = 'outRec', Vinícius, Semana 1) tem o checklist
   montado dos itens da área (out_itens), marcado pelo "Recebido" das fichas
   do mês anterior (a de 01/11 recolhe as fichas de outubro). Os itens que a
   tarefa guarda (ex.: enviar o relatório do que falta) continuam embaixo. */
const OUT_IR = 'outRec';
/* Duas etapas (07/12/2026, pedido dele): entregue → lançado. A tarefa
   "Irrigação - Lançado" do Lincoln (ir = 'outLanc') tem o checklist das fichas
   de irrigação, marcado pelo Lançado. */
const OUT_LANC = 'outLanc';
/* Responsável da ficha (07/12/2026, pedido dele: a Quebra Cocão é da Laís):
   out_itens.responsavel = quem recolhe E lança aquela ficha. Vazio = padrão:
   Vinícius recolhe tudo; Lincoln lança a irrigação e Vinícius a outorga.
   A ficha com responsável próprio sai das tarefas do padrão e entra na tarefa
   dessa pessoa (ir = 'outResp', com Entregue e Lançado). */
const OUT_RESP = 'outResp', OUT_RECOLHE = 'reu-vinicius', OUT_LANCA = { irrigacao: 'reu-lincoln', outorga: 'reu-vinicius' };
function ckOut(mes, t, e) {
  const semL = new Set((dados.out?.rec || []).filter(r => r.mes === mes && r.sem_leitura).map(r => r.item_id));
  const its = (dados.out?.itens || []).filter(i => (!i.desde || i.desde <= mes) && !semL.has(i.id)).sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
  if (!its.length) return null;
  const nomeL = i => i.nome + (i.produtor && !/\((sk|g8)\)/i.test(i.nome) ? ` (${i.produtor})` : '');
  const padrao = its.filter(i => !i.responsavel), meus = its.filter(i => i.responsavel && i.responsavel === t.responsavel_id);
  const ent = i => ({ t: i.nome, ir: OUT_IR, id: i.id, out: true }), lan = i => ({ t: nomeL(i), id: i.id, out: true, lanc: true });
  const grupos = (t.ir === OUT_RESP ? [['Entregue', meus.map(ent)], ['Lançado', meus.map(lan)]]
    : t.ir === OUT_LANC ? [['Lançar a irrigação', padrao.filter(i => i.tipo === 'irrigacao').map(lan)]]
    : [['Outorga', padrao.filter(i => i.tipo === 'outorga').map(ent)], ['Irrigação', padrao.filter(i => i.tipo === 'irrigacao').map(ent)]])
    .map(([g, i]) => ({ g, i })).filter(g => g.i.length);
  if (!grupos.length) return null;
  const proprios = (Array.isArray(t.checklist) ? t.checklist : []).filter(g => (g.i || []).length);
  const doMes = (dados.out.rec || []).filter(r => r.mes === mes), ok = new Set(doMes.filter(r => r.recebido).map(r => r.item_id)), okL = new Set(doMes.filter(r => r.lancado).map(r => r.item_id));
  const chavesProprias = new Set(proprios.flatMap(g => g.i.map(x => `${g.g}|${txtCk(x)}`)));
  const checks = [...grupos.flatMap(gr => gr.i.filter(x => (x.lanc ? okL : ok).has(x.id)).map(x => `${gr.g}|${x.t}`)),
    ...((e?.checks) || []).filter(k => chavesProprias.has(k))];
  return { checklist: [...grupos, ...proprios], checks };
}
/* Grava em out_recebidos só o que mudou. Sem internet ou com erro, avisa e não
   deixa marcado: a marca tem que valer para todo mundo. */
async function gravarOutReg(mes, itemId, campos) {
  if (!estado.cliente || !navigator.onLine) { alert('Sem internet agora. Não ficou gravado — marque de novo quando a conexão voltar.'); return false; }
  const id = mes + ':' + itemId, reg = { id, mes, item_id: itemId, ...campos };
  const { error } = await estado.cliente.from('out_recebidos').upsert(reg, { onConflict: 'id' }).then(x => x, e => ({ error: e }));
  if (error) { console.warn('[Rastro] não marquei na Outorga', error); alert('Não consegui gravar. Tente de novo.'); return false; }
  const r = (dados.out.rec || []).find(x => x.id === id);
  if (r) Object.assign(r, reg); else dados.out.rec.push(reg);
  salvarCache();
  return true;
}
const gravarLanc = (mes, itemId, sim) => {
  const r = (dados.out.rec || []).find(x => x.id === mes + ':' + itemId), eu2 = acesso.nome || acesso.email || null, ag = new Date().toISOString();
  // lançou = a ficha chegou: marca a entrega junto, se ainda não estava
  return gravarOutReg(mes, itemId, { lancado: !!sim, lancado_em: sim ? ag : null, lancado_por: sim ? eu2 : null,
    ...(sim && !r?.recebido ? { recebido: true, recebido_em: ag, recebido_por: eu2 } : {}) });
};
const gravarOut = (mes, itemId, sim) => gravarOutReg(mes, itemId, { recebido: !!sim, ...(sim ? {} : { lancado: false, lancado_em: null, lancado_por: null }),
  recebido_em: sim ? new Date().toISOString() : null, recebido_por: sim ? (acesso.nome || acesso.email || null) : null });
/* Vistorias (09/12/2026, pedido dele): marcar o item no checklist do cartão
   encerra a anomalia lá (sem foto); desmarcar reabre. Sem internet não grava. */
async function gravarVist(itemId, feito) {
  if (!estado.cliente || !navigator.onLine) { alert('Sem internet agora. Não ficou gravado em Vistorias — marque de novo quando a conexão voltar.'); return false; }
  const campos = feito
    ? { status: 'Concluído', encerrado_em: new Date().toISOString(), encerrado_obs: `Concluído pelo Rastro${acesso.nome ? ' — ' + acesso.nome : ''}` }
    : { status: 'Aberto', encerrado_em: null, encerrado_obs: null };
  const { error } = await estado.cliente.schema('vistorias').from('itens').update(campos).eq('id', itemId).then(x => x, e => ({ error: e }));
  if (error) { console.warn('[Rastro] não gravei em Vistorias', error); alert('Não consegui gravar em Vistorias. Tente de novo.'); return false; }
  return true;
}
/* Concluir o cartão inteiro: encerra todas as anomalias abertas dele. */
async function fecharVistTodos(it) {
  const ab = (it.checklist?.[0]?.i || []).filter(x => x.vist && !(it.checks || []).includes(`${it.checklist[0].g}|${x.t}`));
  for (const x of ab) if (!(await gravarVist(x.id, true))) return false;
  it.checks = it.checklist[0].i.map(x => `${it.checklist[0].g}|${x.t}`);
  return true;
}
/* Tarefa "Conferência de horímetros" (dia 10, ir = 'hzConf'): a do dia 10 de
   novembro confere o mês anterior (outubro). Com PDF importado → Em andamento;
   sem diferença pendente → Concluída. */
const HZ_IR = 'hzConf';
const mesAntes = d => { const [a, m] = d.split('-').map(Number); const x = new Date(a, m - 2, 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
const ADM_IR = 'admMes';
function ckAdm(mes) {
  const its = (dados.adm?.itens || []).filter(i => i.periodicidade !== 'anual' || Number(mes.slice(5, 7)) === Number(i.mes_anual || 1))
    .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  if (!its.length) return null;
  const g = new Map();
  for (const i of its) { const k = i.grupo || 'Outros'; if (!g.has(k)) g.set(k, []); g.get(k).push({ t: i.nome, ir: ADM_IR, id: i.id }); }
  const checklist = [...g.entries()].map(([gg, i]) => ({ g: gg, i }));
  const ok = new Set((dados.adm.lanc || []).filter(l => l.mes === mes && l.lancado).map(l => l.item_id));
  const checks = checklist.flatMap(gr => gr.i.filter(x => ok.has(x.id)).map(x => `${gr.g}|${x.t}`));
  return { checklist, checks };
}
async function gravarAdm(mes, itemId, lancado) {
  const i = (dados.adm?.itens || []).find(x => x.id === itemId);
  if (!i) return;
  const id = mes + ':' + itemId;
  const l = (dados.adm.lanc || []).find(x => x.id === id);
  const reg = { id, mes, item_id: itemId, valor: l?.valor ?? (lancado ? (i.valor_padrao ?? null) : null), lancado,
    lancado_em: lancado ? new Date().toISOString() : null, lancado_por: lancado ? (acesso.nome || acesso.email || null) : null };
  if (l) Object.assign(l, reg); else dados.adm.lanc.push(reg);
  salvarCache();
  if (!estado.cliente || !navigator.onLine) return;
  const { error } = await estado.cliente.from('cb_adm_lanc').upsert(reg, { onConflict: 'id' }).then(x => x, e => ({ error: e }));
  if (error) console.warn('[Rastro] não marquei no Custo Base', error);
}

const pessoasAtivas = () => dados.pessoas.filter(p => p.ativo !== false)
  .sort((a, b) => (a.ordem ?? 999) - (b.ordem ?? 999) || a.nome.localeCompare(b.nome, 'pt-BR'));
const pessoa = id => dados.pessoas.find(p => p.id === id) || null;
const iniciais = p => {
  if (!p) return '—';
  const partes = limpo(p.nome).split(/\s+/);
  return (partes.length > 1 ? partes[0][0] + partes[partes.length - 1][0] : partes[0].slice(0, 2)).toUpperCase();
};
/* Nome escrito na origem → pessoa do escritório (primeiro nome, sem acento). */
function pessoaPorTexto(txt) {
  const t = norm(txt);
  if (!t) return null;
  const prim = t.split(/[\s,;/]+/)[0];
  return pessoasAtivas().find(p => {
    const n = norm(p.nome);
    return n === t || n.split(/\s+/)[0] === prim;
  }) || null;
}
const eu = () => pessoaPorTexto(acesso.nome || '');
const responsaveisPadrao = () => dados.config.find(c => c.chave === 'responsaveis')?.valor || {};
/* Responsáveis da área (e da unidade, quando a área se divide por unidade). */
const respAreaCfg = () => dados.config.find(c => c.chave === 'responsaveis_area')?.valor || RESP_AREA_PADRAO;
function respsDaArea(area, unid) {
  const cfg = respAreaCfg();
  const ids = (unid && cfg[`${area}@${unid}`]) || cfg[area]
    || (cfg[`${area}@Matriz`] || cfg[`${area}@Quebra Cocão`]
      ? [...new Set([...(cfg[`${area}@Matriz`] || []), ...(cfg[`${area}@Quebra Cocão`] || [])])] : []);
  return ids.filter(id => pessoa(id) && pessoa(id).ativo !== false);
}
const nomesDe = ids => ids.map(id => pessoa(id)?.nome).filter(Boolean).join(' e ');
const estadoDe = chave => dados.estados.find(e => e.chave === chave) || null;

/* ---------------- fontes automáticas ---------------- */
const cli = () => estado.cliente;
const nomeFunc = id => estado.funcionarios.find(f => f.id === id)?.nome || '';
/* Unidade (DP) do funcionário: Quebra Cocão ou Matriz, pela fazenda do cadastro. */
const unidFunc = id => unidadeDeTexto(estado.funcionarios.find(f => f.id === id)?.fazenda || '') || 'Matriz';
const funcAtivo = id => {
  const f = estado.funcionarios.find(x => x.id === id);
  return !!f && !/inativ|deslig/i.test(f.situacao || '');
};
const resolvido = s => /conclu|resolv|cancel|encerr|fechad|finaliz|realizad|^feit/i.test(String(s || ''));
const pegar = async q => { const { data, error } = await q; if (error) throw error; return data || []; };

/* Exames e treinamentos: último lançamento de cada funcionário + tipo, agrupado
   por tipo e data de vencimento (3 ASOs no mesmo dia = 1 card com 3 nomes). */
async function deVencimentos(tabela, tabelaTipos, origem, rotulo) {
  const [lanc, tipos] = await Promise.all([
    pegar(cli().from(tabela).select('funcionario_id,tipo_id,realizado,vence')),
    pegar(cli().from(tabelaTipos).select('id,nome')),
  ]);
  const ultimo = new Map();
  for (const l of lanc) {
    const k = l.funcionario_id + '|' + l.tipo_id;
    const u = ultimo.get(k);
    if (!u || (l.realizado || '') > (u.realizado || '')) ultimo.set(k, l);
  }
  const grupos = new Map();
  for (const l of ultimo.values()) {
    if (!l.vence || !naJanela(l.vence) || !funcAtivo(l.funcionario_id)) continue;
    const k = l.tipo_id + '|' + l.vence;
    if (!grupos.has(k)) grupos.set(k, { tipo: l.tipo_id, vence: l.vence, nomes: [] });
    grupos.get(k).nomes.push(nomeFunc(l.funcionario_id));
  }
  const nomeTipo = id => tipos.find(t => t.id === id)?.nome || rotulo;
  return [...grupos.values()].map(g => ({
    chave: `${origem}:${g.tipo}:${g.vence}`, origem, data: g.vence,
    titulo: g.nomes.length > 1 ? `${nomeTipo(g.tipo)} vence — ${g.nomes.length} funcionários` : `${nomeTipo(g.tipo)} vence — ${g.nomes[0]}`,
    detalhes: g.nomes.sort((a, b) => a.localeCompare(b, 'pt-BR')),
  }));
}

/* Unidade do equipamento (Matriz / Quebra Cocão) pelo local do cadastro. */
async function unidadeEquip(eq) {
  let locais = [];
  try { locais = await pegar(cli().schema('manutencao').from('locais').select('id,nome')); } catch {}
  return id => {
    const e = eq.find(x => x.id === id);
    const l = e && locais.find(x => x.id === e.local_id);
    return l ? unidadeDeTexto(l.nome) : null;
  };
}

const FONTES = [
  ['sst-exames', () => deVencimentos('sst_exames', 'sst_tipos_exame', 'sst-exames', 'Exame')],
  ['sst-trein', () => deVencimentos('sst_treinamentos', 'sst_tipos_treinamento', 'sst-trein', 'Treinamento')],
  /* Troca de EPI (28/10/2026): próxima troca de cada tipo + para quem, do
     Cronograma de troca (SST › EPI's). Lê o cadastro local — vale offline. */
  ['sst-epi', async () => linhasCronograma(estado.epis, estado.epiEntregas)
    .filter(l => l.proxima && naJanela(l.proxima))
    .map(l => ({ chave: `sst-epi:${l.chave}:${l.proxima}`, origem: 'sst-epi', data: l.proxima,
      titulo: `Trocar ${l.tipo.nome}${l.para ? ' — ' + l.para : ''} (entregue ${l.ultima.split('-').reverse().join('/')}, ${textoFreq(l.tipo.qtd, l.tipo.unidade)})` }))],
  ['sst-ca', async () => (await pegar(cli().from('epis').select('id,descricao,ca,ca_validade,ativo')))
    .filter(e => e.ativo !== false && naJanela(e.ca_validade))
    .map(e => ({ chave: `sst-ca:${e.id}:${e.ca_validade}`, origem: 'sst-ca', data: e.ca_validade,
      titulo: `C.A ${e.ca || ''} vence — ${e.descricao}` }))],
  ['sst-acid', async () => (await pegar(cli().from('sst_acidentes').select('id,funcionario_id,data,medidas,medidas_responsavel,medidas_prazo,situacao')))
    .filter(a => naJanela(a.medidas_prazo) && !resolvido(a.situacao))
    .map(a => ({ chave: `sst-acid:${a.id}:${a.medidas_prazo}`, origem: 'sst-acid', data: a.medidas_prazo,
      titulo: `Medidas do acidente de ${br(a.data)} — ${nomeFunc(a.funcionario_id) || 'funcionário'}`,
      texto: a.medidas, respTexto: a.medidas_responsavel }))
    .concat((await pegar(cli().from('sst_acidentes').select('id,funcionario_id,data,retorno_previsto,retorno_em')))
      .filter(a => !a.retorno_em && naJanela(a.retorno_previsto))
      .map(a => ({ chave: `sst-acid:r:${a.id}:${a.retorno_previsto}`, origem: 'sst-acid', data: a.retorno_previsto,
        titulo: `Retorno previsto após acidente — ${nomeFunc(a.funcionario_id) || 'funcionário'}`, texto: `Acidente de ${br(a.data)}` })))],
  ['dp-tarefas', async () => (await pegar(cli().from('jor_tarefas').select('chave,funcionario_id,evento,titulo,prazo,situacao')))
    .filter(t => t.prazo && naJanela(t.prazo) && !resolvido(t.situacao) && t.situacao !== 'dispensada')
    .map(t => ({ chave: `dp-tarefas:${t.chave}:${t.prazo}`, origem: 'dp-tarefas', data: t.prazo,
      titulo: `${t.titulo} — ${nomeFunc(t.funcionario_id) || 'funcionário'}`, unid: unidFunc(t.funcionario_id),
      texto: t.evento ? `Tarefa de ${t.evento}` : '' }))],
  /* 09/11/2026: empréstimo acima do teto esperando o administrador — sai
     sozinho quando é liberado ou recusado. */
  ['dp-emp', async () => {
    if (!acesso.admin && !podeTela('empRecibos')) return [];
    const { emprestimosAguardando } = await import('./alerta-emprestimo.js');
    return (await emprestimosAguardando()).map(e => ({
      chave: `dp-emp:${e.id}`, origem: 'dp-emp', data: (e.data || hoje()).slice(0, 10), unid: unidFunc(e.funcionario_id),
      titulo: `Liberar ou recusar empréstimo acima do teto — ${nomeFunc(e.funcionario_id) || 'funcionário'}`,
      texto: `${Number(e.valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} em ${e.parcelas || 1}× · lançado por ${e.criado_por || '—'}` }));
  }],
  ['dp-ferias', async () => {
    const { podeTela } = await import('./acesso.js');
    if (!podeTela('ferPainel')) return [];
    const jd = await import('./jornada-dados.js');
    const fer = await import('./jornada-ferias.js');
    if (!jd.dados.vinculos?.length) await jd.carregar();
    await jd.carregarApoioFerias();
    return fer.concessao().abertas
      .filter(x => naJanela(x.p.limite))
      .map(x => ({ chave: `dp-ferias:${x.f.id}:${x.p.limite}`, origem: 'dp-ferias', data: x.p.limite,
        titulo: `Prazo para conceder férias — ${x.f.nome}`, unid: unidFunc(x.f.id),
        texto: `Período aquisitivo ${br(x.p.iniAq)} a ${br(x.p.fimAq)} · saldo de ${x.p.saldo} dias` }));
  }],
  ['maq-os', async () => {
    const sc = cli().schema('manutencao');
    const [os, eq] = await Promise.all([
      pegar(sc.from('ordens_servico').select('id,numero,equipamento_id,prazo,status,descricao,tipo')),
      pegar(sc.from('equipamentos').select('id,codigo,descricao,apelido,local_id')),
    ]);
    const unidEq = await unidadeEquip(eq);
    const nomeEq = id => { const e = eq.find(x => x.id === id); return e ? [e.codigo, e.apelido || e.descricao].filter(Boolean).join(' · ') : ''; };
    return os.filter(o => ['ABERTA', 'EM_EXECUCAO'].includes(o.status) && naJanela(o.prazo))
      .map(o => ({ chave: `maq-os:${o.id}:${o.prazo}`, origem: 'maq-os', data: o.prazo, semResp: o.tipo !== 'PREVENTIVA',
        titulo: `OS ${o.numero || ''}${o.tipo === 'PREVENTIVA' ? ' preventiva' : o.tipo === 'CORRETIVA' ? ' corretiva' : ''} — ${nomeEq(o.equipamento_id) || 'equipamento'}`, unid: unidEq(o.equipamento_id),
        texto: [o.status === 'EM_EXECUCAO' ? 'Em execução' : 'Aberta', o.descricao].filter(Boolean).join(' · ') }));
  }],
  /* Preventivas sem OS (02/12/2026). Desde 09/12/2026 (pedido do Guilherme:
     "está poluindo muito"): UM cartão por unidade (Matriz → Vinícius, QC → Laís)
     com as máquinas na lista de detalhes, só na QUARTA da semana. Chave muda a
     cada semana; o número cai sozinho quando a troca é registrada. */
  ['maq-prev', async () => {
    const sc = cli().schema('manutencao');
    const [pl, eq, tm] = await Promise.all([
      pegar(sc.from('planos_manutencao').select('equipamento_id,tipo_manutencao_id,periodicidade_horas,periodicidade_dias,ultima_troca_data,ultima_troca_leitura,ativo')),
      pegar(sc.from('equipamentos').select('id,codigo,descricao,apelido,ativo,status,local_id,leitura_atual')),
      pegar(sc.from('tipos_manutencao').select('id,nome,acompanha')),
    ]);
    const unidEq = await unidadeEquip(eq);
    const h = hoje(), lim = addDias(h, 7), porMaq = new Map();
    for (const p of pl) {
      if (p.ativo === false) continue;
      const t = tm.find(x => x.id === p.tipo_manutencao_id); if (!t || t.acompanha) continue;
      const e = eq.find(x => x.id === p.equipamento_id); if (!e || e.ativo === false || ['VENDIDO', 'BAIXADO'].includes(e.status)) continue;
      const porHora = p.periodicidade_horas != null && p.ultima_troca_leitura != null && e.leitura_atual != null && Number(e.leitura_atual) - Number(p.ultima_troca_leitura) >= Number(p.periodicidade_horas);
      const prox = p.periodicidade_dias != null && p.ultima_troca_data ? addDias(p.ultima_troca_data, Number(p.periodicidade_dias)) : null;
      if (!porHora && !(prox && prox <= lim)) continue;
      if (!porMaq.has(e.id)) porMaq.set(e.id, { e, itens: [], data: null, ref: null });
      const g = porMaq.get(e.id);
      g.itens.push(t.nome.charAt(0) + t.nome.slice(1).toLowerCase());
      const d = porHora ? (prox && prox < h ? prox : h) : prox;
      if (!g.data || d < g.data) g.data = d;
      if (!g.ref || (p.ultima_troca_data || '0') < g.ref) g.ref = p.ultima_troca_data || '0';
    }
    const dow = new Date(h + 'T12:00:00').getDay();
    const quarta = addDias(h, 3 - dow); // domingo → quarta seguinte; qui–sáb → quarta que passou
    const porUnid = new Map();
    for (const g of porMaq.values()) {
      const u = unidEq(g.e.id) || 'Matriz';
      if (!porUnid.has(u)) porUnid.set(u, []);
      porUnid.get(u).push(g);
    }
    return [...porUnid.entries()].map(([u, gs]) => {
      gs.sort((a, b) => (a.data || '').localeCompare(b.data || '') || String(a.e.codigo || '').localeCompare(String(b.e.codigo || ''), 'pt-BR', { numeric: true }));
      const maisAntiga = gs[0].data;
      return { chave: `maq-prev:${u}:${quarta}`, origem: 'maq-prev', data: quarta, unid: u,
        titulo: `Preventivas vencidas — ${u} · ${gs.length} máquina${gs.length === 1 ? '' : 's'}`,
        texto: `Mais antiga: ${maisAntiga ? maisAntiga.split('-').reverse().slice(0, 2).join('/') : '—'} · registrar as trocas em Manutenções › Preventivas`,
        detalhes: gs.map(g => `${[g.e.codigo, g.e.apelido || g.e.descricao].filter(Boolean).join(' · ')} — ${g.itens.join(', ')}`),
        detRot: ['máquina', 'máquinas'] };
    });
  }],
  ['maq-ck', async () => {
    const sc = cli().schema('manutencao');
    const [ck, eq] = await Promise.all([
      pegar(sc.from('checklists').select('equipamento_id,data_verificacao,proximo_vencimento')),
      pegar(sc.from('equipamentos').select('id,codigo,descricao,apelido,ativo,local_id')),
    ]);
    const unidEq = await unidadeEquip(eq);
    const ult = new Map();
    for (const c of ck) {
      const u = ult.get(c.equipamento_id);
      if (!u || (c.data_verificacao || '') > (u.data_verificacao || '')) ult.set(c.equipamento_id, c);
    }
    return [...ult.values()].filter(c => naJanela(c.proximo_vencimento)).map(c => {
      const e = eq.find(x => x.id === c.equipamento_id);
      if (e && e.ativo === false) return null;
      return { chave: `maq-ck:${c.equipamento_id}:${c.proximo_vencimento}`, origem: 'maq-ck', data: c.proximo_vencimento, unid: unidEq(c.equipamento_id), semResp: true,
        titulo: `Check list — ${e ? [e.codigo, e.apelido || e.descricao].filter(Boolean).join(' · ') : 'equipamento'}` };
    }).filter(Boolean);
  }],
  ['vist-ext', async () => {
    const ex = await pegar(cli().schema('vistorias').from('extintores').select('id,codigo,local,unidade,recarga_validade,teste_validade,ativo'));
    const out = [];
    for (const e of ex.filter(x => x.ativo !== false)) {
      const onde = [e.codigo, e.local || e.unidade].filter(Boolean).join(' · ');
      if (naJanela(e.recarga_validade)) out.push({ chave: `vist-ext:${e.id}:r:${e.recarga_validade}`, origem: 'vist-ext',
        data: e.recarga_validade, titulo: `Recarga do extintor — ${onde}` });
      if (naJanela(e.teste_validade)) out.push({ chave: `vist-ext:${e.id}:t:${e.teste_validade}`, origem: 'vist-ext',
        data: e.teste_validade, titulo: `Teste hidrostático do extintor — ${onde}` });
    }
    return out;
  }],
  /* Anomalias das vistorias. Desde 09/12/2026 (pedido do Guilherme): UM cartão
     por relatório (vistoria). Os itens viram CHECKLIST: marcar aqui encerra o
     item em Vistorias (status Concluído, sem foto — decisão dele), desmarcar
     reabre. Itens já encerrados do mesmo relatório entram marcados (progresso).
     Data = prazo mais antigo dos abertos; o cartão some quando não sobra aberto. */
  ['vist-pend', async () => {
    const todas = await pegar(cli().schema('vistorias').from('pendencias')
      .select('id,vistoria_id,vistoria_codigo,vistoria_motivo,ordem,titulo,local,unidade,status,prazo_data,responsavel,designado_nome,acao'));
    const porVist = new Map();
    for (const p of todas) {
      const k = p.vistoria_id || p.vistoria_codigo || p.id;
      if (!porVist.has(k)) porVist.set(k, []);
      porVist.get(k).push(p);
    }
    const out = [];
    for (const [k, l0] of porVist) {
      const abertas = l0.filter(p => !resolvido(p.status) && naJanela(p.prazo_data));
      if (!abertas.length) continue;
      abertas.sort((x, y) => (x.prazo_data || '').localeCompare(y.prazo_data || ''));
      const l = [...l0].sort((x, y) => (x.ordem || 0) - (y.ordem || 0) || String(x.titulo || '').localeCompare(String(y.titulo || ''), 'pt-BR', { numeric: true }));
      const p0 = abertas[0], data = p0.prazo_data;
      const onde = (p0.local || p0.unidade || '').trim();
      const resps = [...new Set(abertas.map(p => p.designado_nome || p.responsavel).filter(Boolean))];
      const titulo = abertas.length === 1
        ? `Anomalia: ${p0.titulo || 'sem título'}${onde ? ' — ' + onde : ''}`
        : `${p0.vistoria_codigo || 'Vistoria'}${p0.vistoria_motivo ? ' · ' + p0.vistoria_motivo : ''}${onde ? ' — ' + onde : ''} · ${abertas.length} anomalias`;
      const G = 'Anomalias', usados = new Map();
      const its = l.map(p => {   // texto único: dois itens com o mesmo nome não podem dividir a marca
        let t = p.titulo || 'sem título'; const n = (usados.get(t) || 0) + 1; usados.set(t, n);
        if (n > 1) t += ` (${n})`;
        return { t, id: p.id, vist: true, feito: resolvido(p.status) };
      });
      out.push({ chave: `vist-pend:${k}:${data}`, origem: 'vist-pend', data, titulo,
        texto: abertas.length === 1 ? (p0.acao || null) : null,
        respTexto: resps.length === 1 ? resps[0] : null,
        checklist: [{ g: G, i: its }], checks: its.filter(x => x.feito).map(x => `${G}|${x.t}`), ckVist: true });
    }
    return out;
  }],
  ['cert-req', async () => (await pegar(cli().from('cert_requisitos').select('id,titulo,status,responsavel,prazo')))
    .filter(r => naJanela(r.prazo) && !/conforme|n[aã]o se aplica/i.test(r.status || ''))
    .map(r => ({ chave: `cert-req:${r.id}:${r.prazo}`, origem: 'cert-req', data: r.prazo,
      titulo: `Requisito: ${r.titulo}`, respTexto: r.responsavel }))],
  ['cert-aud', async () => {
    const cs = await pegar(cli().from('cert_certificacoes').select('id,nome,ativa,validade,proxima_auditoria'));
    const out = [];
    for (const c of cs.filter(x => x.ativa !== false)) {
      if (naJanela(c.proxima_auditoria)) out.push({ chave: `cert-aud:${c.id}:a:${c.proxima_auditoria}`, origem: 'cert-aud',
        data: c.proxima_auditoria, titulo: `Auditoria — ${c.nome}` });
      if (naJanela(c.validade)) out.push({ chave: `cert-aud:${c.id}:v:${c.validade}`, origem: 'cert-aud',
        data: c.validade, titulo: `Certificado vence — ${c.nome}` });
    }
    return out;
  }],
  ['cert-acoes', async () => (await pegar(cli().from('cmc_acoes').select('id,oque,quem,quando,status')))
    .filter(a => naJanela(a.quando) && !resolvido(a.status))
    .map(a => ({ chave: `cert-acoes:${a.id}:${a.quando}`, origem: 'cert-acoes', data: a.quando,
      titulo: `Ação de melhoria: ${a.oque || ''}`, respTexto: a.quem }))],
  /* Documentos por fazenda (AN), 29/10/2026: vencimento de cada item (validade
     informada ou última data + periodicidade). AN 55 (devolução de embalagens):
     próxima devolução programada e, se a devolução já foi feita, o prazo de 7 dias
     para os documentos carimbados voltarem. Mesmo AN + mesma data = um card só. */
  ['cert-docs', async () => {
    const [its, docs, faz] = await Promise.all([
      pegar(cli().from('cert_doc_itens').select('id,documento_id,fazenda_id,local,periodicidade,ultima_data,validade,aguardando_data').eq('ativo', true)),
      pegar(cli().from('cert_documentos').select('id,codigo,nome,periodicidade')),
      pegar(cli().from('jor_fazendas').select('id,nome')).catch(() => []),
    ]);
    const MESES = { 'Mensal': 1, 'Trimestral': 3, 'Semestral': 6, 'Anual': 12, 'A cada 2 anos': 24, 'A cada 3 anos': 36 };
    const somaMeses = (s, m) => { const [a, mm, d] = s.split('-').map(Number); const ult = new Date(a, mm - 1 + m + 1, 0).getDate();
      const x = new Date(a, mm - 1 + m, Math.min(d, ult)); return iso(x); };
    const ondeDe = i => [faz.find(f => f.id === i.fazenda_id)?.nome, i.local].filter(Boolean).join(' · ') || 'Geral';
    const grupos = new Map();
    const junta = (d, tipo, data, titulo, onde) => {
      if (!naJanela(data)) return;
      const k = `${d.id}:${tipo}:${data}`;
      if (!grupos.has(k)) grupos.set(k, { k, data, titulo, onde: [] });
      grupos.get(k).onde.push(onde);
    };
    for (const i of its) {
      const d = docs.find(x => x.id === i.documento_id);
      if (!d) continue;
      const cod = d.codigo ? d.codigo + ' — ' : '';
      if (/devolu[cç][aã]o de embalage/i.test(d.nome || '')) {
        if (i.validade) junta(d, 'dev', i.validade, `${cod}Devolução de embalagens programada`, ondeDe(i));
        if (i.aguardando_data) junta(d, 'doc', addDias(i.aguardando_data, 7),
          `${cod}Receber documentos carimbados da devolução de ${br(i.aguardando_data)}`, ondeDe(i));
        continue;
      }
      const m = MESES[i.periodicidade || d.periodicidade];
      const v = i.validade || (m && i.ultima_data ? somaMeses(i.ultima_data, m) : null);
      if (v) junta(d, 'v', v, `${cod}${d.nome} vence`, ondeDe(i));
    }
    return [...grupos.values()].map(g => ({
      chave: `cert-docs:${g.k}`, origem: 'cert-docs', data: g.data,
      titulo: g.onde.length > 1 ? `${g.titulo} — ${g.onde.length} locais` : `${g.titulo} — ${g.onde[0]}`,
      detalhes: g.onde.sort((a, b) => a.localeCompare(b, 'pt-BR')), detRot: ['local', 'locais'],
    }));
  }],
  /* ---- 29/10/2026, pedido dele: "tudo que tiver data no app, entrar no
     cronograma". Prazos, vencimentos e programações de todas as áreas.
     Datas que só registram algo que já aconteceu não entram; as datas que
     só informam (feriado, aniversário, início de férias) entram já como
     feitas quando passam, para não encher o "Atrasado". ---- */
  ['sst-camp', async () => {
    const [cs, at] = await Promise.all([
      pegar(cli().from('sst_campanhas').select('id,nome,inicio,fim,situacao,responsavel')),
      pegar(cli().from('sst_campanha_atividades').select('id,campanha_id,data,hora,tipo,titulo,local,situacao')),
    ]);
    const out = [];
    for (const c of cs) {
      if (/cancel/i.test(c.situacao || '')) continue;
      if (naJanela(c.inicio)) out.push({ chave: `sst-camp:c:${c.id}:${c.inicio}`, origem: 'sst-camp', data: c.inicio,
        titulo: `Início da campanha: ${c.nome}`, respTexto: c.responsavel, feitoNaOrigem: c.inicio < hoje(),
        texto: c.fim ? `De ${br(c.inicio)} a ${br(c.fim)}` : '' });
    }
    for (const a of at) {
      if (!naJanela(a.data) || /cancel/i.test(a.situacao || '')) continue;
      const c = cs.find(x => x.id === a.campanha_id);
      if (c && /cancel/i.test(c.situacao || '')) continue;
      out.push({ chave: `sst-camp:a:${a.id}:${a.data}`, origem: 'sst-camp', data: a.data,
        titulo: `${a.titulo || a.tipo || 'Atividade'}${c ? ' — ' + c.nome : ''}`, respTexto: c?.responsavel,
        texto: [a.hora, a.local].filter(Boolean).join(' · '), feitoNaOrigem: resolvido(a.situacao) });
    }
    return out;
  }],
  ['cad-aniv', async () => {
    const out = [], ini = addDias(hoje(), -JANELA_ATRAS), fim = addDias(hoje(), JANELA_FRENTE);
    const grupos = new Map();
    for (const f of estado.funcionarios) {
      if (!f.nascimento || /inativ|deslig/i.test(f.situacao || '')) continue;
      const md = f.nascimento.slice(5);
      for (const ano of [+ini.slice(0, 4), +fim.slice(0, 4)]) {
        const d = md === '02-29' ? `${ano}-02-28` : `${ano}-${md}`;
        if (d < ini || d > fim) continue;
        if (!grupos.has(d)) grupos.set(d, []);
        if (!grupos.get(d).includes(f.nome)) grupos.get(d).push(f.nome);
      }
    }
    for (const [d, nomes] of grupos) out.push({ chave: `cad-aniv:${d}`, origem: 'cad-aniv', data: d,
      titulo: nomes.length > 1 ? `Aniversário — ${nomes.length} funcionários` : `Aniversário — ${nomes[0]}`,
      detalhes: nomes.sort((a, b) => a.localeCompare(b, 'pt-BR')), feitoNaOrigem: d < hoje() });
    return out;
  }],
  ['dp-gozo', async () => (await pegar(cli().from('jor_ferias_gozos').select('id,funcionario_id,data_ini,data_fim,dias,situacao')))
    .filter(g => naJanela(g.data_ini) && !/cancel/i.test(g.situacao || ''))
    .map(g => ({ chave: `dp-gozo:${g.id}:${g.data_ini}`, origem: 'dp-gozo', data: g.data_ini,
      titulo: `Férias — ${nomeFunc(g.funcionario_id) || 'funcionário'}`, unid: unidFunc(g.funcionario_id),
      texto: `De ${br(g.data_ini)} a ${br(g.data_fim)}${g.dias ? ` · ${g.dias} dias` : ''}`, feitoNaOrigem: g.data_ini < hoje() }))],
  ['dp-afast', async () => (await pegar(cli().from('jor_afastamentos').select('id,funcionario_id,tipo,data_ini,fim_previsto,fim_real,situacao')))
    .filter(a => !a.fim_real && naJanela(a.fim_previsto) && !/cancel/i.test(a.situacao || ''))
    .map(a => ({ chave: `dp-afast:${a.id}:${a.fim_previsto}`, origem: 'dp-afast', data: a.fim_previsto,
      titulo: `Retorno previsto do afastamento — ${nomeFunc(a.funcionario_id) || 'funcionário'}`, unid: unidFunc(a.funcionario_id),
      texto: [a.tipo, a.data_ini ? 'desde ' + br(a.data_ini) : ''].filter(Boolean).join(' · ') }))],
  ['dp-feriado', async () => {
    const fs = (await pegar(cli().from('jor_feriados').select('id,data,nome,abrangencia,municipio,ativo')))
      .filter(f => f.ativo !== false && naJanela(f.data));
    const g = new Map();
    for (const f of fs) {
      const k = f.data + '|' + norm(f.nome);
      if (!g.has(k)) g.set(k, { ...f, onde: new Set() });
      g.get(k).onde.add(f.abrangencia === 'municipal' ? (f.municipio || 'municipal') : (f.abrangencia || ''));
    }
    return [...g.values()].map(f => ({ chave: `dp-feriado:${f.data}:${norm(f.nome)}`, origem: 'dp-feriado', data: f.data,
      titulo: `Feriado: ${f.nome}`, texto: [...f.onde].filter(Boolean).join(', '), feitoNaOrigem: f.data < hoje() }));
  }],
  ['maq-gar', async () => (await pegar(cli().schema('manutencao').from('equipamentos').select('id,codigo,descricao,apelido,ativo,garantia_fim,local_id')))
    .filter(e => e.ativo !== false && naJanela(e.garantia_fim))
    .map(e => ({ chave: `maq-gar:${e.id}:${e.garantia_fim}`, origem: 'maq-gar', data: e.garantia_fim, semResp: true,
      titulo: `Garantia termina — ${[e.codigo, e.apelido || e.descricao].filter(Boolean).join(' · ')}` }))],
  ['cert-ev', async () => {
    const PASSO = { 'Mensal': 1, 'Trimestral': 3, 'Semestral': 6, 'Anual': 12 };
    const ini = addDias(hoje(), -JANELA_ATRAS), fim = addDias(hoje(), JANELA_FRENTE);
    const out = [];
    for (const ev of await pegar(cli().from('cert_eventos').select('id,data,data_fim,tipo,titulo,responsavel,repetir,feitos'))) {
      const passo = PASSO[ev.repetir];
      const datas = [];
      if (!passo) { if (ev.data >= ini && ev.data <= fim) datas.push(ev.data); }
      else for (let i = 0, d = ev.data; i < 600 && d <= fim; i++, d = addMeses(ev.data, i * passo)) if (d >= ini) datas.push(d);
      for (const d of datas) out.push({ chave: `cert-ev:${ev.id}:${d}`, origem: 'cert-ev', data: d,
        titulo: `${ev.tipo ? ev.tipo + ': ' : ''}${ev.titulo}`, respTexto: ev.responsavel,
        texto: !passo && ev.data_fim && ev.data_fim !== ev.data ? `Até ${br(ev.data_fim)}` : (passo ? `Repete: ${ev.repetir.toLowerCase()}` : ''),
        feitoNaOrigem: (ev.feitos || []).includes(d) });
    }
    return out;
  }],
  ['cert-rev', async () => {
    const MESES_P = { 'Mensal': 1, 'Trimestral': 3, 'Semestral': 6, 'Anual': 12, 'A cada 2 anos': 24, 'A cada 3 anos': 36 };
    const g = new Map();
    for (const d of await pegar(cli().from('cert_documentos').select('id,codigo,nome,periodicidade,situacao,data_revisao,responsavel'))) {
      const m = MESES_P[d.periodicidade];
      if (!m || !d.data_revisao || d.situacao === 'Obsoleto' || d.situacao === 'Inativo') continue;
      const p = addMeses(d.data_revisao, m);
      if (!naJanela(p)) continue;
      if (!g.has(p)) g.set(p, []);
      g.get(p).push(d);
    }
    return [...g.entries()].map(([p, ds]) => ({ chave: `cert-rev:${p}:${ds.map(d => d.id).sort().join('.')}`, origem: 'cert-rev', data: p,
      titulo: ds.length > 1 ? `Revisão de documentos — ${ds.length} documentos` : `Revisão: ${ds[0].codigo} · ${ds[0].nome}`,
      detalhes: ds.map(d => `${d.codigo} · ${d.nome}`).sort((a, b) => a.localeCompare(b, 'pt-BR')), detRot: ['documento', 'documentos'],
      respTexto: ds.length === 1 ? ds[0].responsavel : null }));
  }],
  ['cert-forn', async () => {
    const PER = { 'Mensal': 1, 'Bimestral': 2, 'Trimestral': 3, 'Semestral': 6, 'Anual': 12, 'A cada entrega': 0 };
    const [fs, av] = await Promise.all([
      pegar(cli().from('cfo_fornecedores').select('id,categoria,nome,periodicidade,cert_validade,ativo')),
      pegar(cli().from('cfo_avaliacoes').select('categoria,fornecedor,data')),
    ]);
    const out = [];
    for (const f of fs.filter(x => x.ativo !== false)) {
      const meses = PER[f.periodicidade] ?? 12;
      const ult = av.filter(a => a.categoria === f.categoria && norm(a.fornecedor) === norm(f.nome))
        .map(a => a.data).sort().pop();
      const prox = meses && ult ? addMeses(ult, meses) : null;
      if (naJanela(prox)) out.push({ chave: `cert-forn:a:${f.id}:${prox}`, origem: 'cert-forn', data: prox,
        titulo: `Avaliar fornecedor — ${f.nome}`, texto: `${f.categoria || ''} · última avaliação ${br(ult)}` });
      if (naJanela(f.cert_validade)) out.push({ chave: `cert-forn:c:${f.id}:${f.cert_validade}`, origem: 'cert-forn', data: f.cert_validade,
        titulo: `Certificado do fornecedor vence — ${f.nome}` });
    }
    return out;
  }],
  ['cert-cad', async () => {
    const [an, ca, rg, pl] = await Promise.all([
      pegar(cli().from('cc_analises').select('id,tipo,ponto,fazenda,vence')),
      pegar(cli().from('cc_calibracoes').select('id,equipamento,proxima,responsavel')),
      pegar(cli().from('cc_registros').select('id,tipo,situacao,dados,responsavel')),
      pegar(cli().from('cc_plantios').select('id,codigo,local,fazenda,cultura,variedade,status,previsao_colheita')),
    ]);
    const ir = t => ({ a: 'certificacao', t });
    const out = [];
    for (const a of an) if (naJanela(a.vence)) out.push({ chave: `cert-cad:an:${a.id}:${a.vence}`, origem: 'cert-cad', data: a.vence,
      titulo: `Análise vence: ${a.tipo} · ${a.ponto}${a.fazenda ? ' — ' + a.fazenda : ''}`, ir: ir('ccAnalises') });
    for (const c of ca) if (naJanela(c.proxima)) out.push({ chave: `cert-cad:ca:${c.id}:${c.proxima}`, origem: 'cert-cad', data: c.proxima,
      titulo: `Calibração: ${c.equipamento}`, respTexto: c.responsavel, ir: ir('ccCalibracoes') });
    for (const r of rg) {
      const pz = r.dados?.prazo;
      if (r.tipo !== 'ocorrencia' || r.situacao === 'Cancelado' || r.dados?.status === 'Encerrada' || !naJanela(pz)) continue;
      out.push({ chave: `cert-cad:nc:${r.id}:${pz}`, origem: 'cert-cad', data: pz,
        titulo: `Ação corretiva: ${r.dados.descricao || ''}`, respTexto: r.dados?.responsavel || r.responsavel, ir: ir('ccRegistros') });
    }
    for (const p of pl) if (p.status === 'Em campo' && naJanela(p.previsao_colheita))
      out.push({ chave: `cert-cad:pl:${p.id}:${p.previsao_colheita}`, origem: 'cert-cad', data: p.previsao_colheita,
        titulo: `Colheita prevista: ${[p.codigo, p.cultura, p.variedade, p.local || p.fazenda].filter(Boolean).join(' · ')}`, ir: ir('ccPlantios') });
    return out;
  }],
  ['cert-melh', async () => {
    const [cs, rg] = await Promise.all([
      pegar(cli().from('cmc_casos').select('id,natureza,tipo,titulo,responsavel,etapa,previsao,reavaliar_em,verif_data,verif_eficaz,data_encerramento')),
      pegar(cli().from('cmc_registros').select('id,status,tipo,descricao,local,previsao,resp_resolucao,data_fechamento')),
    ]);
    const out = [];
    for (const c of cs) {
      if (c.data_encerramento || /encerr|conclu|cancel/i.test(c.etapa || '')) continue;
      const nome = `${c.natureza ? c.natureza + ': ' : ''}${c.titulo || c.tipo || 'caso'}`;
      if (naJanela(c.previsao)) out.push({ chave: `cert-melh:p:${c.id}:${c.previsao}`, origem: 'cert-melh', data: c.previsao,
        titulo: `Previsão — ${nome}`, texto: c.etapa ? 'Etapa: ' + c.etapa.toLowerCase() : '', respTexto: c.responsavel });
      if (naJanela(c.reavaliar_em)) out.push({ chave: `cert-melh:r:${c.id}:${c.reavaliar_em}`, origem: 'cert-melh', data: c.reavaliar_em,
        titulo: `Reavaliar — ${nome}`, respTexto: c.responsavel });
      if (c.verif_eficaz == null && naJanela(c.verif_data)) out.push({ chave: `cert-melh:v:${c.id}:${c.verif_data}`, origem: 'cert-melh', data: c.verif_data,
        titulo: `Verificar eficácia — ${nome}`, respTexto: c.responsavel });
    }
    for (const r of rg) if (!r.data_fechamento && !resolvido(r.status) && naJanela(r.previsao))
      out.push({ chave: `cert-melh:f:${r.id}:${r.previsao}`, origem: 'cert-melh', data: r.previsao,
        titulo: `${r.tipo || 'Registro'}: ${r.descricao || ''}${r.local ? ' — ' + r.local : ''}`, respTexto: r.resp_resolucao });
    return out;
  }],
  ['rh-reaj', async () => (await pegar(cli().from('rh_reajustes').select('id,vigencia,pct,situacao,aplicado_em')))
    .filter(r => !r.aplicado_em && !/aplic|cancel/i.test(r.situacao || '') && naJanela(r.vigencia))
    .map(r => ({ chave: `rh-reaj:${r.id}:${r.vigencia}`, origem: 'rh-reaj', data: r.vigencia,
      titulo: `Reajuste anual vigora${r.pct != null ? ` (${String(r.pct).replace('.', ',')}%)` : ''}` }))],
  ['rh-prop', async () => (await pegar(cli().from('rh_propostas').select('id,tipo,funcionario_id,nome,cargo_nome,data_inicio')))
    .filter(p => naJanela(p.data_inicio))
    .map(p => ({ chave: `rh-prop:${p.id}:${p.data_inicio}`, origem: 'rh-prop', data: p.data_inicio,
      titulo: `Início — ${p.nome || nomeFunc(p.funcionario_id) || 'proposta'}${p.cargo_nome ? ' (' + p.cargo_nome + ')' : ''}`,
      texto: p.tipo ? 'Proposta: ' + p.tipo : '', feitoNaOrigem: p.data_inicio < hoje() }))],
  ['rh-sdrev', async () => (await pegar(cli().from('rh_sd_parametros').select('id,chave,proxima_revisao')))
    .filter(p => naJanela(p.proxima_revisao))
    .map(p => ({ chave: `rh-sdrev:${p.id}:${p.proxima_revisao}`, origem: 'rh-sd', data: p.proxima_revisao,
      titulo: `Salário digno: revisar o parâmetro ${p.chave}`, ir: { a: 'pessoas', t: 'sdConfig' } }))],
  ['prog-ativ', async () => {
    const sc = cli().schema('programacao');
    const [at, tp, lc, op, fz] = await Promise.all([
      pegar(sc.from('atividades').select('id,data,local_id,tipo_id,operador_id,status,concluida_em,plantio,prioridade,ativo')),
      pegar(sc.from('tipos_atividade').select('id,nome')),
      pegar(sc.from('locais').select('id,nome,fazenda_id')),
      pegar(sc.from('operadores').select('id,nome')).catch(() => []),
      pegar(sc.from('fazendas').select('id,nome')).catch(() => []),
    ]);
    const nome = (l, id) => l.find(x => x.id === id)?.nome || '';
    const g = new Map();
    for (const a of at) {
      if (a.ativo === false || a.concluida_em || /conclu|cancel/i.test(a.status || '') || !naJanela(a.data)) continue;
      const loc = lc.find(x => x.id === a.local_id);
      const faz = loc ? nome(fz, loc.fazenda_id) : '';
      const k = a.data + '|' + faz;
      if (!g.has(k)) g.set(k, { data: a.data, faz, l: [] });
      g.get(k).l.push([nome(tp, a.tipo_id) || 'Atividade', loc?.nome, a.plantio, nome(op, a.operador_id), a.prioridade ? 'prioridade ' + a.prioridade.toLowerCase() : ''].filter(Boolean).join(' · '));
    }
    return [...g.values()].map(x => ({ chave: `prog-ativ:${x.data}:${norm(x.faz)}`, origem: 'prog-ativ', data: x.data,
      unid: unidadeDeTexto(x.faz) || undefined,
      titulo: x.l.length > 1 ? `Programação Campo — ${x.l.length} atividades${x.faz ? ' · ' + x.faz : ''}` : `${x.l[0]}${x.faz ? ' — ' + x.faz : ''}`,
      detalhes: x.l.sort((a, b) => a.localeCompare(b, 'pt-BR')), detRot: ['atividade', 'atividades'] }));
  }],
  ['prog-reu', async () => {
    const sc = cli().schema('programacao');
    const [rs, fz] = await Promise.all([
      pegar(sc.from('reunioes').select('id,fazenda_id,data_reuniao,ativo')),
      pegar(sc.from('fazendas').select('id,nome')).catch(() => []),
    ]);
    return rs.filter(r => r.ativo !== false && naJanela(r.data_reuniao)).map(r => {
      const faz = fz.find(f => f.id === r.fazenda_id)?.nome || '';
      return { chave: `prog-reu:${r.id}:${r.data_reuniao}`, origem: 'prog-reu', data: r.data_reuniao,
        titulo: `Reunião da programação${faz ? ' — ' + faz : ''}`, feitoNaOrigem: r.data_reuniao < hoje() };
    });
  }],
  ['est-pend', async () => {
    const [mv, it] = await Promise.all([
      pegar(cli().from('est_movimentos').select('id,item_id,quantidade,tipo,pendente,pendente_desde,data,equipamento,funcionario,ativo').eq('pendente', true)),
      pegar(cli().from('est_itens').select('id,nome,unidade')),
    ]);
    return mv.filter(m => m.ativo !== false).map(m => {
      const i = it.find(x => x.id === m.item_id);
      const d = m.pendente_desde || m.data;
      return { chave: `est-pend:${m.id}`, origem: 'est-pend', data: d, unid: 'Quebra Cocão',
        titulo: `Saída pendente — ${i?.nome || 'item'} (${String(m.quantidade).replace('.', ',')}${i?.unidade ? ' ' + i.unidade : ''})${m.equipamento || m.funcionario ? ' → ' + (m.equipamento || m.funcionario) : ''}` };
    });
  }],
  ['colh-pag', async () => (await pegar(cli().from('cp_cargas').select('id,data,placa,nf,lote,situacao_pagto,data_pagto,ativo')))
    .filter(c => c.ativo !== false && naJanela(c.data_pagto) && !/pago|receb/i.test(c.situacao_pagto || ''))
    .map(c => ({ chave: `colh-pag:${c.id}:${c.data_pagto}`, origem: 'colh-pag', data: c.data_pagto,
      titulo: `Pagamento da carga de ${br(c.data)}${c.nf ? ' · NF ' + c.nf : ''}${c.placa ? ' · ' + c.placa : ''}` }))],
  ['proj', async () => {
    const [pjs, eap, oc] = await Promise.all([
      pegar(cli().from('pj_projetos').select('id,nome,codigo,fim_previsto,situacao,ativo')),
      pegar(cli().from('pj_eap').select('id,projeto_id,nome,responsavel,fim,fim_real,pct,ativo')),
      pegar(cli().from('pj_ocorrencias').select('id,projeto_id,descricao,responsavel,prazo,situacao,resolvida_em,ativo')),
    ]);
    const vivos = new Map(pjs.filter(p => p.ativo !== false && p.situacao === 'ativo').map(p => [p.id, p]));
    const nomeP = id => { const p = vivos.get(id); return p ? (p.codigo ? p.codigo + ' · ' : '') + p.nome : ''; };
    const out = [];
    for (const p of vivos.values()) if (naJanela(p.fim_previsto))
      out.push({ chave: `proj:p:${p.id}:${p.fim_previsto}`, origem: 'proj', data: p.fim_previsto, titulo: `Fim previsto do projeto — ${nomeP(p.id)}` });
    for (const e of eap) if (vivos.has(e.projeto_id) && e.ativo !== false && !e.fim_real && (e.pct ?? 0) < 100 && naJanela(e.fim))
      out.push({ chave: `proj:e:${e.id}:${e.fim}`, origem: 'proj', data: e.fim, titulo: `${e.nome} — ${nomeP(e.projeto_id)}`, respTexto: e.responsavel });
    const [rc, rn] = await Promise.all([
      pegar(cli().from('pj_riscos').select('id,projeto_id,descricao,dono,prazo,situacao,ativo')).catch(() => []),
      pegar(cli().from('pj_reunioes').select('id,projeto_id,data,titulo,ativo')).catch(() => []),
    ]);
    for (const r of rc) if (vivos.has(r.projeto_id) && r.ativo !== false && !resolvido(r.situacao) && !/fechad|ocorreu/i.test(r.situacao || '') && naJanela(r.prazo))
      out.push({ chave: `proj:r:${r.id}:${r.prazo}`, origem: 'proj', data: r.prazo, titulo: `Risco: ${r.descricao || ''} — ${nomeP(r.projeto_id)}`, respTexto: r.dono });
    for (const r of rn) if (vivos.has(r.projeto_id) && r.ativo !== false && naJanela(r.data))
      out.push({ chave: `proj:n:${r.id}:${r.data}`, origem: 'proj', data: r.data, titulo: `Reunião: ${r.titulo || 'do projeto'} — ${nomeP(r.projeto_id)}`, feitoNaOrigem: r.data < hoje() });
    for (const o of oc) if (vivos.has(o.projeto_id) && o.ativo !== false && !o.resolvida_em && !resolvido(o.situacao) && naJanela(o.prazo))
      out.push({ chave: `proj:o:${o.id}:${o.prazo}`, origem: 'proj', data: o.prazo, titulo: `Problema: ${o.descricao || ''} — ${nomeP(o.projeto_id)}`, respTexto: o.responsavel });
    return out;
  }],
  ['rh-sd', async () => (await pegar(cli().from('rh_sd_planos').select('id,descricao,tipo_acao,responsavel,prazo,situacao,concluido_em')))
    .filter(p => naJanela(p.prazo) && !p.concluido_em && !resolvido(p.situacao))
    .map(p => ({ chave: `rh-sd:${p.id}:${p.prazo}`, origem: 'rh-sd', data: p.prazo,
      titulo: `Salário digno: ${p.descricao || p.tipo_acao || 'plano de ação'}`, respTexto: p.responsavel }))],
  /* Compras (10/11/2026): cada pedido em aberto vira tarefa do comprador
     (responsável: "Responsáveis" › Compras). Só para quem é comprador — quem
     só pede acompanha em Compras › Meus pedidos. A chave leva a situação:
     quando o pedido anda, nasce o item da etapa seguinte. Entregue some. */
  ['compras', async () => {
    if (!ehComprador()) return [];
    await carregarCompras();
    const etapa = { solicitado: 'cotar', cotacao: 'fechar a compra', comprado: 'receber' };
    return pedidosAbertos().map(p => {
      const data = (p.situacao === 'comprado' && p.previsao) ? p.previsao : String(p.criado_em).slice(0, 10);
      const u = p.urgencia !== 'normal' ? (URG_CMP[p.urgencia]?.nome || '').toUpperCase() + ': ' : '';
      const qtd = [p.quantidade != null ? String(p.quantidade).replace('.', ',') : '', p.unidade || ''].filter(Boolean).join(' ');
      return { chave: `compras:${p.id}:${p.situacao}`, origem: 'compras', data,
        titulo: `${u}Compra #C-${String(p.numero).padStart(3, '0')} (${etapa[p.situacao]}): ${p.item}${qtd ? ' — ' + qtd : ''}${p.destino ? ' · ' + p.destino : ''}`,
        texto: [p.motivo, p.pedido_por_nome ? 'Pedido por ' + p.pedido_por_nome : ''].filter(Boolean).join('\n') };
    });
  }],
  ['reuniao', async () => {
    const reu = await import('./reuniao.js');
    await reu.carregarReuniao();
    const out = [];
    let s = reu.segundaDe();
    for (let k = 0; k < 5; k++, s = addDias(s, 7)) {
      for (const x of reu.escalaDaSemana(s)) {
        if (!x.pessoa) continue;
        out.push({ chave: `reuniao:${s}:${x.atividade.id}`, origem: 'reuniao', data: s,
          titulo: `${x.atividade.nome}`, texto: 'Atividade do escritório na semana',
          respId: x.pessoa.id, feitoNaOrigem: x.feito });
      }
    }
    return out;
  }],
];

/* ---------------- carregar ---------------- */
let ouvintes = new Set();
const avisar = () => ouvintes.forEach(fn => { try { fn(); } catch {} });

/* Anomalias (01/12/2026): cron_anomalias — as abertas e as resolvidas dos últimos 60 dias. */
const lerAnomalias = c => c.from('cron_anomalias').select('*').eq('ativo', true)
  .or(`situacao.neq.resolvida,resolvida_em.gte.${addDias(hoje(), -60)}`).order('numero', { ascending: false }).limit(500)
  .then(x => x, e => ({ error: e }));
export async function carregarCronograma() {
  if (!estado.cliente || !estado.sessao || dados.carregando) return;
  dados.carregando = true; avisar();
  try {
    await enviarFila();
    const c = estado.cliente;
    const [pes, tar, est, cfg, anm] = await Promise.all([
      c.from('reu_pessoas').select('*'),
      c.from('cron_tarefas').select('*').eq('ativo', true),
      c.from('cron_estado').select('*'),
      c.from('cron_config').select('*'),
      lerAnomalias(c),
    ]);
    if (anm && !anm.error) dados.anom = anm.data || [];
    // Quadro do Administrativo: anomalias do Vistorias (só quem tem o Vistorias)
    if (podeVist()) {
      const va = await c.schema('vistorias').from('anomalias_relatorios').select('id,codigo,local,responsavel,data,itens').order('data', { ascending: false }).limit(400).then(x => x, e => ({ error: e }));
      if (va && !va.error) dados.vAnom = va.data || [];
    }
    if (!pes.error) dados.pessoas = pes.data || [];
    if (!tar.error) dados.tarefas = lerTar(tar.data);
    if (!est.error) dados.estados = est.data || [];
    if (!cfg.error) dados.config = cfg.data || [];
    await lerAdm(c);
    dados.semTabelas = !!(tar.error && /does not exist|relation|schema cache/i.test(tar.error.message || ''));

    const rs = await Promise.allSettled(FONTES.map(([, fn]) => fn()));
    const auto = [], falhas = [];
    rs.forEach((r, i) => {
      if (r.status === 'fulfilled') auto.push(...r.value);
      else falhas.push(FONTES[i][0]);
    });
    dados.auto = auto; dados.falhas = falhas;
    dados.em = new Date().toISOString();
    salvarCache();
    // números do banco (os já dados) e os que faltam
    const nums = await c.from('cron_numeros').select('chave,numero').limit(20000).then(x => x, e => ({ error: e }));
    if (!nums.error) { dados.numeros = {}; for (const r of nums.data || []) dados.numeros[r.chave] = Number(r.numero); }
    dados.carregando = false;
    await garantirNumeros();
    agendarSincLembretes(3000);
  } catch (e) {
    console.warn('[Cronograma] não carregou tudo', e);
  } finally {
    dados.carregando = false; avisar();
  }
}

/* ---------------- atualização sozinha (09/11/2026) ----------------
   Bloqueio/conclusão feito por outra pessoa aparecia só depois de tocar em
   "Atualizar". Agora, com o Cronograma aberto, a cada 30 s (e ao voltar para
   a aba) relê só as tarefas, situações e números — leve. A cada 10 min, ou
   ao voltar depois de muito tempo, recarrega tudo (vencimentos das áreas). */
let relendo = false;
async function releituraLeve() {
  if (relendo || dados.carregando || !estado.cliente || !estado.sessao || !navigator.onLine) return;
  relendo = true;
  try {
    await enviarFila();
    const c = estado.cliente;
    const [tar, est2, nums, anm] = await Promise.all([
      c.from('cron_tarefas').select('*').eq('ativo', true),
      c.from('cron_estado').select('*'),
      c.from('cron_numeros').select('chave,numero').limit(20000).then(x => x, e => ({ error: e })),
      lerAnomalias(c),
    ]);
    if (anm && !anm.error && JSON.stringify(anm.data) !== JSON.stringify(dados.anom)) { dados.anom = anm.data || []; if (est.visao === 'anomalias' && !document.querySelector('dialog[open]')) avisar(); }
    const outAntes = JSON.stringify(dados.out), coAntes = JSON.stringify((dados.coment || []).map(x => x.id));
    await lerAdm(c);
    if (est.visao === 'irrigacao' && JSON.stringify(dados.out) !== outAntes && !document.querySelector('dialog[open]')) avisar();
    if (JSON.stringify(dados.coment.map(x => x.id)) !== coAntes && !document.querySelector('dialog[open]')) avisar();
    const antes = JSON.stringify([dados.tarefas, dados.estados, dados.numeros]);
    if (!tar.error) dados.tarefas = lerTar(tar.data);
    if (!est2.error) dados.estados = est2.data || [];
    if (nums && !nums.error) { const n = {}; for (const r of nums.data || []) n[r.chave] = Number(r.numero); dados.numeros = n; }
    // não redesenha no meio de um arrasto nem com uma tarefa aberta (fica para a próxima volta)
    const ocupado = alvo?.querySelector('.arrastando') || document.querySelector('dialog[open]');
    if (JSON.stringify([dados.tarefas, dados.estados, dados.numeros]) !== antes) { salvarCache(); if (!ocupado) avisar(); agendarSincLembretes(); }
    garantirNumeros();
  } catch {} finally { relendo = false; }
}
const visivel = () => alvo && !alvo.closest('[hidden]') && document.visibilityState === 'visible';
const velho = (min) => !dados.em || Date.now() - new Date(dados.em).getTime() > min * 60000;
setInterval(() => { if (visivel()) (velho(10) ? carregarCronograma() : releituraLeve()); }, 30000);
document.addEventListener('visibilitychange', () => { if (visivel()) (velho(10) ? carregarCronograma() : releituraLeve()); });

/* ---------------- número de cada tarefa ----------------
   09/11/2026 (pedido dele): cada tarefa ganha um número fixo (#123), dado
   pelo banco (cron_numeros, função cron_numerar) na ordem da data — o
   mesmo em todos os aparelhos. Serve para falar da tarefa na reunião e
   para achar na pesquisa. Tarefa nova recebe o próximo número. */
let numerando = null, semNumeracao = false;
export function garantirNumeros() {
  if (numerando || semNumeracao || !estado.cliente || !estado.sessao || !navigator.onLine) return numerando;
  const faltam = todosItens().filter(it => !dados.numeros[it.chave])
    .sort((a, b) => a.data.localeCompare(b.data) || a.titulo.localeCompare(b.titulo, 'pt-BR')).map(it => it.chave);
  if (!faltam.length) return null;
  numerando = (async () => {
    for (let i = 0; i < faltam.length; i += 500) {
      const { data, error } = await estado.cliente.rpc('cron_numerar', { p_chaves: faltam.slice(i, i + 500) }).then(x => x, e => ({ error: e }));
      if (error) { if (/function|does not exist|schema cache/i.test(error.message || '')) semNumeracao = true; break; }
      for (const r of data || []) dados.numeros[r.chave] = Number(r.numero);
    }
    salvarCache(); avisar();
  })().catch(() => {}).finally(() => { numerando = null; });
  return numerando;
}
const numDe = it => dados.numeros[it.chave] || null;
const seloNum = it => numDe(it) ? `<span class="cr-num">#${numDe(it)}</span>` : '';

/* ---------------- fila offline ---------------- */
let filaRodando = null;
export function enviarFila() {
  if (!filaRodando) filaRodando = (async () => {
    const fila = ler(FILA, []);
    if (!fila.length || !estado.cliente || !estado.sessao || !navigator.onLine) return;
    const resto = [];
    for (const p of fila) {
      const r = await estado.cliente.from(p.tabela).upsert(p.item, { onConflict: p.chave })
        .then(x => x, e => ({ error: e }));
      if (r.error && !/permission|policy|violates/i.test(r.error.message || '')) resto.push(p);
    }
    gravarLocal(FILA, [...resto, ...ler(FILA, []).slice(fila.length)]);
  })().finally(() => { filaRodando = null; });
  return filaRodando;
}
export const pendentesCronograma = () => ler(FILA, []).length;
window.addEventListener('online', () => { enviarFila().catch(() => {}); });

async function gravar(tabela, chaveCol, item) {
  item = { ...item, atualizado_em: new Date().toISOString(), atualizado_por: acesso.nome || acesso.email || null };
  cacheAgora = null;
  if (tabela === 'cron_config') delete item.atualizado_por;
  // vale na tela na hora
  const lista = tabela === 'cron_tarefas' ? dados.tarefas : tabela === 'cron_estado' ? dados.estados : dados.config;
  const i = lista.findIndex(x => x[chaveCol] === item[chaveCol]);
  if (i >= 0) lista[i] = { ...lista[i], ...item }; else lista.push(item);
  if (tabela === 'cron_tarefas' && item.ativo === false) dados.tarefas = dados.tarefas.filter(t => t.id !== item.id);
  salvarCache(); avisar();
  if (tabela === 'cron_tarefas') setTimeout(() => garantirNumeros(), 0);
  if (tabela === 'cron_tarefas' || tabela === 'cron_estado') agendarSincLembretes();
  const envio = tabela === 'cron_tarefas' ? paraBanco(item) : item;
  const enfileirar = () => {
    const f = ler(FILA, []).filter(x => !(x.tabela === tabela && x.item[chaveCol] === item[chaveCol]));
    f.push({ tabela, chave: chaveCol, item: envio }); gravarLocal(FILA, f);
  };
  if (!estado.cliente || !estado.sessao || !navigator.onLine) { enfileirar(); return 'fila'; }
  const { error } = await estado.cliente.from(tabela).upsert(envio, { onConflict: chaveCol }).then(x => x, e => ({ error: e }));
  if (error) {
    if (/permission|policy|violates/i.test(error.message || '')) return 'negado';
    enfileirar(); return 'fila';
  }
  return 'ok';
}

/* ---------------- montar a lista de itens ---------------- */
/* Rotina mensal que cai no sábado ou domingo passa para a segunda (07/11/2026:
   "Semana 1" é dia 1, "Semana 2" dia 8…). */
const diaUtil = s => { const w = dataDe(s).getDay(); return w === 6 ? addDias(s, 2) : w === 0 ? addDias(s, 1) : s; };
/* Toda semana com dias marcados (11/11/2026, pedido dele): dias_semana =
   [1,3,5] (0=dom..6=sáb). Vazio = o mesmo dia da semana da data inicial. */
const DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diasDe = t => (Array.isArray(t?.dias_semana) ? t.dias_semana.map(Number).filter(n => n >= 0 && n <= 6) : []);
const textoDias = t => { const ds = diasDe(t); return ds.length ? [1, 2, 3, 4, 5, 6, 0].filter(n => ds.includes(n)).map(n => DIAS_SEM[n]).join(', ') : ''; };
const seletorDias = (id, marcados) => `<div class="cr-dias" id="${id}" role="group" aria-label="Dias da semana">${[1, 2, 3, 4, 5, 6, 0].map(n =>
  `<label class="cr-dia${marcados.includes(n) ? ' on' : ''}"><input type="checkbox" value="${n}" ${marcados.includes(n) ? 'checked' : ''}>${DIAS_SEM[n]}</label>`).join('')}</div>`;
const lerDias = id => [...document.querySelectorAll(`#${id} input:checked`)].map(x => Number(x.value)).sort();
/* Frequências (12/11/2026, pedido dele, cores da legenda dele): Diário azul,
   Semanal verde, Mensal laranja, Semestral vermelho, Anual roxo. "Todo dia"
   = dias úteis (seg a sex) se nenhum dia for marcado. */
const DIAS_UTEIS = [1, 2, 3, 4, 5];
const MESES_REC = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
/* Trimestral (02/12/2026, pedido dele): no banco fica recorrencia 'mensal' +
   a_cada_meses = 3 (a regra do banco só aceita as repetições antigas); no app
   vira 'trimestral' ao ler e volta ao gravar. */
const paraBanco = t => t.recorrencia === 'trimestral' ? { ...t, recorrencia: 'mensal', a_cada_meses: 3 }
  : t.recorrencia ? { ...t, a_cada_meses: null } : t;
const FREQ = [
  { id: 'diaria', nome: 'Diárias', rot: 'Diário', txt: 'Todo dia', cor: '#5B93EE' },
  { id: 'semanal', nome: 'Semanais', rot: 'Semanal', txt: 'Toda semana', cor: '#4CC994' },
  { id: 'mensal', nome: 'Mensais', rot: 'Mensal', txt: 'Todo mês', cor: '#F9A602' },
  { id: 'trimestral', nome: 'Trimestrais', rot: 'Trimestral', txt: 'A cada 3 meses', cor: '#E66BA8' },
  { id: 'semestral', nome: 'Semestrais', rot: 'Semestral', txt: 'Todo semestre', cor: '#F2706A' },
  { id: 'anual', nome: 'Anuais', rot: 'Anual', txt: 'Todo ano', cor: '#C278F2' },
];
const freqDe = id => FREQ.find(f => f.id === id) || null;
const comDias = r => r === 'semanal' || r === 'diaria';
const diasPadrao = (r, t, data) => diasDe(t).length ? diasDe(t) : r === 'diaria' ? DIAS_UTEIS : [dataDe(data).getDay()];
const repTexto = t => { const f = freqDe(t?.recorrencia); if (!f) return 'Não repete';
  if (ordMensal(t)) return `${f.txt} · ${ordMensal(t)}`;
  return f.txt + (comDias(t.recorrencia) && textoDias(t) ? ' · ' + textoDias(t) : ''); };
const opcoesRep = t => `<option value="nenhuma" ${!t || !freqDe(t.recorrencia) ? 'selected' : ''}>Não repete</option>` +
  FREQ.map(f => `<option value="${f.id}" ${t?.recorrencia === f.id ? 'selected' : ''}>${f.txt}${f.id === 'diaria' ? ' (dias úteis)' : ''}</option>`).join('');
/* Mensal com dia da semana (23/12/2026, pedido dele: "na segunda quarta ele tem que
   verificar"): data = dia 8 + dias_semana [3] → a primeira quarta do dia 8 em diante,
   que é sempre a 2ª quarta do mês. Sem dia da semana, vale o dia do mês (dia útil). */
function diaMensal(t, d) {
  const w = t.recorrencia === 'mensal' ? diasDe(t)[0] : undefined;
  if (w === undefined) return diaUtil(d);
  while (dataDe(d).getDay() !== w) d = addDias(d, 1);
  return d;
}
const ordMensal = t => t?.recorrencia === 'mensal' && diasDe(t).length ? `${Math.ceil(Number(String(t.data).slice(8, 10)) / 7)}ª ${DIAS_SEM[diasDe(t)[0]]} do mês` : '';
/* Só no mapa (30/12/2026, pedido dele: "uma modalidade de mapeamento mesmo, só serve
   para o mapa"): cron_tarefas.so_mapa. Aparece só no Mapa por setor do Quadro do
   Administrativo, com frequência, código e POP. Não tem vez: não entra em Hoje,
   calendário, atrasadas, carga nem lembrete, e ninguém conclui. */
function ocorrencias(t, ini = addDias(hoje(), -JANELA_ATRAS), fim = null) {
  if (t.so_mapa) return [];
  if (t.recorrencia === 'nenhuma' || !t.recorrencia) return [t.data];
  // trimestral, semestral e anual: olha 1 ano à frente (faixa "No ano" do Hoje)
  if (!fim) fim = addDias(hoje(), (MESES_REC[t.recorrencia] || 0) >= 3 ? 370 : JANELA_FRENTE);
  const out = [];
  const ds = t.recorrencia === 'semanal' ? diasDe(t) : t.recorrencia === 'diaria' ? (diasDe(t).length ? diasDe(t) : DIAS_UTEIS) : [];
  if (ds.length) {
    let d = t.data > ini ? t.data : ini;
    for (let k = 0; k < 800 && d <= fim && (!t.ate || d <= t.ate); k++, d = addDias(d, 1))
      if (ds.includes(dataDe(d).getDay())) out.push(d);
    return out;
  }
  let d = t.data;
  for (let k = 0; k < 400 && d <= fim && (!t.ate || d <= t.ate); k++) {
    if (d >= ini) out.push(t.recorrencia === 'semanal' ? d : diaMensal(t, d));
    d = t.recorrencia === 'semanal' ? addDias(t.data, 7 * (k + 1)) : addMeses(t.data, (k + 1) * (MESES_REC[t.recorrencia] || 1));
  }
  return out;
}
/* Tarefa mensal com período (09/11/2026, pedido dele): começa no dia da
   vez (data) e tem prazo até o dia `prazo_dia` do mesmo mês (mês curto: o
   último dia). O item fica com data = prazo e comeca = início. */
function prazoDe(t, d) {
  if (!t.prazo_dia || t.recorrencia !== 'mensal') return null;
  const [a, m] = d.split('-').map(Number);
  const ult = new Date(a, m, 0).getDate();
  const f = `${a}-${String(m).padStart(2, '0')}-${String(Math.min(t.prazo_dia, ult)).padStart(2, '0')}`;
  return f < d ? d : f;
}
/* Rotina que repete: das vezes que já passaram, só a mais recente continua
   aparecendo (as anteriores somem quando chega a próxima), a não ser que
   tenham sido concluídas ou estejam no foco/bloqueadas. Evita a pilha de
   "segunda-feira atrasada" de semanas atrás. */
function vezesVisiveis(t) {
  const ds = ocorrencias(t);
  if (t.recorrencia === 'nenhuma' || !t.recorrencia) return ds;
  const passadas = ds.filter(d => d <= hoje());
  // rotina encerrada (até já passou, ex.: trocada por outra na reorganização):
  // a última vez não fica pendurada como atrasada para sempre (02/12/2026)
  const ultima = t.ate && t.ate < hoje() ? null : passadas[passadas.length - 1];
  return ds.filter(d => {
    if (d > hoje() || d === ultima) return true;
    if (verSemana && d >= verSemana[0] && d <= verSemana[1]) return true;
    const e = estadoDe(`t:${t.id}:${d}`);
    return !!e && (e.situacao === 'feito' || e.situacao === 'bloqueado' || !!e.foco_em);
  });
}

/* Acumula × Só a da vez (02/12/2026, pedido dele: "toda segunda lançar EPI;
   não lancei, na próxima tenho que lançar… no mesmo cartão, para não ficar
   vários cartões"). cron_tarefas.se_atrasar = 'acumula': as vezes passadas não
   feitas ficam somadas no cartão da vez mais recente ("2 semanas acumuladas");
   concluir fecha todas. 'vez' (padrão): como antes, a antiga some quando vem
   a nova. Só conta vezes com o mesmo dono de cartão (a própria rotina). */
const SE_ATRASAR = {
  acumula: { nome: 'Acumula', exp: 'se não fizer, soma no mesmo cartão até pôr em dia' },
  vez: { nome: 'Só a da vez', exp: 'se passar, some e vem a nova' },
};
const UNID_ACUM = { diaria: ['dia', 'dias'], semanal: ['semana', 'semanas'], mensal: ['mês', 'meses'], trimestral: ['trimestre', 'trimestres'], semestral: ['semestre', 'semestres'], anual: ['ano', 'anos'] };
function acumuladasDe(t) {
  if (t.se_atrasar !== 'acumula' || !t.recorrencia || t.recorrencia === 'nenhuma') return null;
  const passadas = ocorrencias(t).filter(d => (prazoDe(t, d) || d) <= hoje());
  if (!passadas.length) return null;
  const ultima = passadas[passadas.length - 1];
  const antes = passadas.slice(0, -1).filter(d => { const e = estadoDe(`t:${t.id}:${d}`); return !e || (e.situacao !== 'feito' && e.situacao !== 'bloqueado' && !e.foco_em); });
  return { ultima, antes };
}
const seloAcum = it => it.acumuladas?.length && it.sit !== 'feito'
  ? ` <span class="cr-acum" title="Faltou: ${esc(it.acumuladas.map(brCurto).join(', '))}">⧉ ${it.acumuladas.length + 1} ${(UNID_ACUM[it.tarefa?.recorrencia] || ['vez', 'vezes'])[1]} acumuladas</span>`
  : it.tarefa?.se_atrasar === 'acumula' && it.tarefa.recorrencia !== 'nenhuma' ? ' <span class="cr-acum leve">⧉ Acumula</span>' : '';

/* Mais de um responsável (07/12/2026, pedido dele, opção B: "cada um conclui a
   sua parte"). cron_tarefas.responsaveis (text[]) só com 2 ou mais pessoas;
   responsavel_id continua com a primeira. A parte de cada um é uma linha própria
   em cron_estado (chave p:<chave do item>:<pessoa>), para duas pessoas marcarem
   ao mesmo tempo sem uma apagar a outra. A tarefa fecha quando todos marcam. */
/* Suporte (23/12/2026, pedido dele: "dentro de cada cartão vai ter o responsável e vai
   ter o suporte"): cron_tarefas.suporte_id, uma pessoa que ajuda. Não entra na conta
   de quem conclui, nem no quadro, no foco ou no aviso: esses continuam do responsável. */
const suporteDe = t => pessoa(t?.suporte_id) || null;
const opcoesSuporte = v => `<option value="">Sem suporte</option>` + pessoasAtivas().map(p => `<option value="${esc(p.id)}" ${v === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('');
const variosDe = t => Array.isArray(t?.responsaveis) && t.responsaveis.length > 1 ? t.responsaveis : null;
const respsT = t => variosDe(t) || (t.responsavel_id ? [t.responsavel_id] : respsDaArea(t.area || 'esc', null));
const parteDe = (chave, pid) => { const e = estadoDe(`p:${chave}:${pid}`); return e?.situacao === 'feito' ? e.feita_em || hoje() : null; };
const primNome = id => (pessoa(id)?.nome || '').split(' ')[0];
const faltaParte = it => it.multi ? it.resps.filter(p => !it.partes[p]) : [];
/* O item visto por uma pessoa: quem já fez a sua parte vê como concluído. */
const paraPessoa = (it, pid) => it.multi && it.sit !== 'feito' && it.sit !== 'bloqueado' && it.partes[pid] ? { ...it, sit: 'feito', feitaEm: it.partes[pid], soMinha: true } : it;
const textoParte = it => { if (!it.multi) return ''; const f = faltaParte(it), n = it.resps.length;
  return (it.sit === 'feito' && !it.soMinha) || !f.length ? 'todos concluíram' : `${n - f.length} de ${n} · falta ${f.map(primNome).join(', ')}`; };
/* De quem é a parte marcada: a pessoa escolhida na tela; senão, quem está logado. */
const quemParte = it => it.resps.includes(est.pessoa) && est.filtro !== 'minhas' ? est.pessoa : it.resps.includes(eu()?.id) ? eu().id : null;
const gravarParte = (it, pid, sim) => gravar('cron_estado', 'chave', { chave: `p:${it.chave}:${pid}`, situacao: sim ? 'feito' : 'afazer', feita_em: sim ? hoje() : null, responsavel_id: pid });

/* Comentários no cartão, como no Trello (07/12/2026, pedido dele: "a pessoa não
   fez por algum motivo, ou teve dificuldade… fica salvo sempre"). Tabela
   cron_comentarios: só entra e só se lê, ninguém apaga nem edita. Na rotina o
   comentário é da tarefa (aparece em todas as vezes) e guarda de qual vez foi.
   Bloquear grava o motivo aqui também, porque liberar limpa o bloqueio. */
const coChave = it => !it.auto && it.tarefa ? 't:' + it.tarefa.id : it.chave;
const coDe = it => { const k = coChave(it); return (dados.coment || []).filter(c => c.chave === k); };
const seloCo = it => { const n = coDe(it).length; return n ? `<span class="cr-co-n" title="${n} comentário${n === 1 ? '' : 's'}">💬 ${n}</span>` : ''; };
const coQuando = d => { const x = new Date(d), dia = iso(x); return `${dia === hoje() ? 'hoje' : dia === addDias(hoje(), -1) ? 'ontem' : br(dia)} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
async function comentar(it, texto, tipo = 'comentario') {
  if (!estado.cliente || !navigator.onLine) return 'Sem internet agora. O texto continua aqui: envie quando a conexão voltar.';
  const rep = !it.auto && it.tarefa?.recorrencia && it.tarefa.recorrencia !== 'nenhuma';
  const { data, error } = await estado.cliente.from('cron_comentarios').insert({ chave: coChave(it), tarefa_id: it.auto ? null : it.tarefa.id, vez: rep ? it.comeca || it.data : null,
    titulo: it.titulo, texto, tipo, autor: acesso.nome || acesso.email || null }).select().single().then(x => x, e => ({ error: e }));
  if (error) { console.warn('[Rastro] comentário', error); return 'Não consegui salvar. Tente de novo.'; }
  if (!dados.coment.some(c => c.id === data.id)) dados.coment.unshift(data);
  salvarCache(); return '';
}
function blocoCo(it) {
  const l = coDe(it), ver = est.coTodos === coChave(it) ? l : l.slice(0, 3);
  return `<div class="cr-tk-rot">💬 Comentários${l.length ? ` (${l.length})` : ''}</div>
    <div class="cr-co-add"><textarea id="coTxt" rows="1" maxlength="1000" placeholder="Escreva um comentário… (ex.: não fiz porque…)" aria-label="Comentário">${esc(est.coRasc?.[coChave(it)] || '')}</textarea><button type="button" class="btn principal mini" id="coOk">Comentar</button></div>
    <p class="cr-erro" id="coErro" hidden></p>
    ${ver.map(c => `<div class="cr-co-c${c.tipo === 'bloqueio' ? ' bq' : ''}"><small><b>${esc(c.autor || '—')}</b> · ${esc(coQuando(c.criado_em))}${c.vez ? ` · vez de ${esc(brCurto(c.vez))}` : ''}</small><p>${c.tipo === 'bloqueio' ? '🔒 Bloqueou: ' : ''}${esc(c.texto)}</p></div>`).join('')}
    ${l.length > ver.length ? `<button type="button" class="cr-tk-link" id="coMais">Ver todos os ${l.length} comentários</button>` : ''}`;
}
function ligarCo(d, it) {
  const cx = d.querySelector('#tkCo'), k = coChave(it); if (!cx) return;
  const redes = () => { cx.innerHTML = blocoCo(it); ligarCo(d, it); };
  const t = $('coTxt'), alt = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 200) + 'px'; }; if (t.value) alt();
  t.oninput = () => { (est.coRasc ||= {})[k] = t.value; alt(); };
  if ($('coMais')) $('coMais').onclick = () => { est.coTodos = k; redes(); };
  $('coOk').onclick = async () => {
    const v = limpo(t.value); if (!v) return t.focus();
    $('coOk').disabled = true;
    const e = await comentar(it, v);
    if (!e) { if (est.coRasc) delete est.coRasc[k]; if (cx.isConnected) redes(); avisar(); return; }
    if (cx.isConnected) { $('coErro').textContent = e; $('coErro').hidden = false; $('coOk').disabled = false; }
  };
}

function todosItens() {
  const padrao = responsaveisPadrao();
  const itens = [];
  for (const a of dados.auto) {
    const o = ORIGENS[a.origem] || { nome: a.origem, area: 'esc' };
    const e = estadoDe(a.chave);
    const explicito = e?.responsavel_id || VINC_ORIGEM[a.origem] || vincRegra(a) || a.respId || pessoaPorTexto(a.respTexto)?.id || null;
    // semResp (02/12/2026, pedido dele): sem padrão da origem, fica sem
    // responsável em vez de cair no responsável da área (Manutenções: só as
    // preventivas ficam com o Vinícius/Laís; check list, corretiva e garantia não)
    const resps = explicito ? [explicito] : padrao[a.origem] ? [padrao[a.origem]] : a.semResp ? [] : respsDaArea(o.area, a.unid);
    let sit = e?.situacao || (a.feitoNaOrigem ? 'feito' : 'afazer');
    // vistoria: o cartão só existe com anomalia aberta — "feito" velho não esconde
    if (a.ckVist && sit === 'feito') sit = 'fazendo';
    itens.push({ ...a, ir: a.ir || o.ir || null, area: o.area, origemNome: o.nome + (a.unid ? ' · ' + a.unid : ''), auto: true,
      resp: resps[0] || null, resps, explicito, sit, feitaEm: e?.feita_em || null, ...bloqDe(e) });
  }
  for (const t of dados.tarefas) {
    if (t.ativo === false) continue;
    // privada de outra pessoa (sobra de cache num aparelho compartilhado): não mostra
    if (t.privada && String(t.dono_email || '').toLowerCase() !== meuEmail()) continue;
    const rep = t.recorrencia && t.recorrencia !== 'nenhuma';
    const acc = rep ? acumuladasDe(t) : null;
    const ocultas = new Set(acc ? acc.antes : []);
    for (const d of vezesVisiveis(t)) {
      if (ocultas.has(d)) continue;  // somada no cartão da vez mais recente
      const chave = rep ? `t:${t.id}:${d}` : `t:${t.id}`;
      const e = rep ? estadoDe(chave) : null;
      const v0 = variosDe(t), varios = v0 && (!e?.responsavel_id || v0.includes(e.responsavel_id)) ? v0 : null;
      const explicito = varios ? varios[0] : e?.responsavel_id || VINC_TELA[t.ir] || t.responsavel_id || vincTexto(t.titulo) || null;
      const resps = varios || (explicito ? [explicito] : respsDaArea(t.area || 'esc', null));
      const fim = prazoDe(t, d);
      itens.push({
        chave, tarefa: t, data: fim || d, comeca: fim ? d : null, titulo: t.titulo, texto: t.descricao, area: t.area || 'esc',
        ir: t.ir ? (IR_CK[t.ir] || null) : null,
        origemNome: rep ? 'Tarefa · ' + repTexto(t).toLowerCase().replace(' · ', ' (') + (comDias(t.recorrencia) && textoDias(t) ? ')' : '') : 'Tarefa',
        auto: false, resp: resps[0] || null, resps, explicito,
        sit: rep ? (e?.situacao || 'afazer') : (t.situacao || 'afazer'),
        feitaEm: rep ? e?.feita_em : t.feita_em,
        ...bloqDe(rep ? e : t),
        ...(rep && !e?.prioridade && t.prioridade ? { prio: t.prioridade } : {}),
        checklist: Array.isArray(t.checklist) && t.checklist.length ? t.checklist : null,
        checks: (rep ? e?.checks : t.checks) || [],
        privada: !!t.privada,
        acumuladas: acc && d === acc.ultima && acc.antes.length ? acc.antes : null,
      });
      if (varios) {
        const im = itens[itens.length - 1];
        im.multi = true; im.partes = Object.fromEntries(varios.map(p => [p, parteDe(chave, p)]).filter(x => x[1]));
        // os dois marcaram ao mesmo tempo, cada um no seu aparelho: fecha do mesmo jeito
        if (im.sit !== 'feito' && im.sit !== 'bloqueado' && !faltaParte(im).length) { im.sit = 'feito'; im.feitaEm = Object.values(im.partes).sort().pop(); }
      }
      // Adm - mensais: checklist e marcas vêm do Custo Base (lançado do mês)
      if (t.ir === ADM_IR) {
        // sempre os lançamentos do mês anterior (11/11/2026, pedido dele): a de 10/11 confere outubro
        const it = itens[itens.length - 1], mesRef = mesAntes(d), adm = ckAdm(mesRef);
        if (adm) {
          Object.assign(it, adm, { ckDoApp: true, mesAdm: mesRef });
          const tot = adm.checklist.reduce((n, g) => n + g.i.length, 0), f = adm.checks.length;
          if (f === tot && it.sit !== 'feito') { it.sit = 'feito'; it.feitaEm = it.feitaEm || hoje(); }
          else if (f && f < tot && it.sit === 'afazer') it.sit = 'fazendo';
        }
      }
      if (t.ir === OUT_IR || t.ir === OUT_LANC || t.ir === OUT_RESP) {
        const it = itens[itens.length - 1], mesRef = mesAntes(d), o = ckOut(mesRef, t, rep ? estadoDe(chave) : t);
        if (o) {
          Object.assign(it, o, { ckOut: true, mesOut: mesRef });
          const tot = o.checklist.reduce((n, g) => n + g.i.length, 0), f = o.checks.length;
          if (f === tot && it.sit !== 'feito') { it.sit = 'feito'; it.feitaEm = it.feitaEm || hoje(); }
          else if (f && f < tot && it.sit === 'afazer') it.sit = 'fazendo';
        }
      }
      if (t.ir === HZ_IR) {
        const it = itens[itens.length - 1], mc = mesAntes(d), c = (dados.hor || []).find(x => x.id === mc);
        it.texto = `Conferência de ${mc.slice(5, 7)}/${mc.slice(0, 4)}` + (c ? ` · ${c.corrigidas}/${c.diferencas} diferença(s) corrigida(s)` : ' · PDF ainda não importado') + (t.descricao ? '\n' + t.descricao : '');
        if (c && c.corrigidas >= c.diferencas && it.sit !== 'feito') { it.sit = 'feito'; it.feitaEm = it.feitaEm || hoje(); }
        else if (c && it.sit === 'afazer') it.sit = 'fazendo';
      }
    }
  }
  return itens;
}
/* Tarefa privada (09/11/2026, pedido dele): só quem criou vê — o banco nem
   entrega a linha para os outros (RLS em cron_tarefas). Aqui é só o selo. */
const SELO_PRIV = '<span class="cr-priv" title="Só você vê esta tarefa">\u{1F441} Só eu</span> ';
/* ⏰ 09:00 ao lado do nome quando a tarefa tem lembrete (16/11/2026). */
const seloPriv = it => (it?.privada ? SELO_PRIV : '') +
  (!it?.auto && it?.tarefa?.lembrete_hora ? `<span class="cr-lemb" title="Lembrete: ${esc(textoLemb(it.tarefa))}">⏰ ${esc(horaCurta(it.tarefa.lembrete_hora))}</span> ` : '');
const meuEmail = () => String(acesso.email || '').trim().toLowerCase();
/* Bloqueio e início vêm da linha que guarda a situação (tarefa ou estado). */
function bloqDe(r) {
  return {
    inicioEm: r?.inicio_em || null,
    focoEm: r?.foco_em || null,
    prio: r?.prioridade || null,
    bloq: r?.situacao === 'bloqueado'
      ? { motivo: r.bloq_motivo || '', quem: r.bloq_quem || null, cobrar: r.bloq_cobrar || null, desde: r.bloq_desde || null }
      : null,
  };
}
/* Atrasado = passou da data sem andar. Bloqueado não conta: ali o aviso é
   "parado há N dias", que diz mais na reunião. */
const atrasado = it => (it.sit === 'afazer' || it.sit === 'fazendo') && it.data < hoje();
/* Checklist (07/11/2026, rotinas do Trello): modelo em cron_tarefas.checklist
   [{g: grupo, i: [itens]}]; marcados em checks ["grupo|item"] — da tarefa ou,
   na rotina que repete, da ocorrência (cron_estado). */
const txtCk = x => typeof x === 'string' ? x : (x?.t || '');
const chaveCk = (g, i) => `${g}|${txtCk(i)}`;
const totalCk = it => (it.checklist || []).reduce((n, g) => n + (g.i || []).length, 0);
const feitosCk = it => { const set = new Set(it.checks || []); return (it.checklist || []).reduce((n, g) => n + (g.i || []).filter(x => set.has(chaveCk(g.g, x))).length, 0); };
/* Item do checklist ligado a uma tela do app (07/11/2026, pedido dele: "o que
   tem no Trello é a mesma coisa do app") — {t: texto, ir: destino}. */
const IR_CK = {
  exVenc: { a: 'pessoas', t: 'exVenc' }, trVenc: { a: 'pessoas', t: 'trVenc' },
  fichas: { a: 'pessoas', t: 'fichas' }, folhaPonto: { a: 'pessoas', t: 'folhaPonto' },
  bdDia: { a: 'pessoas', t: 'bdDia' }, jorLancar: { a: 'pessoas', t: 'jorLancar' }, jorBoletins: { a: 'pessoas', t: 'jorBoletins' }, dmMes: { a: 'pessoas', t: 'dmMes' },
  ordens: { a: 'manutencoes', x: 'acao=ordens' }, checklist: { a: 'manutencoes', x: 'acao=checklist' },
  horimetros: { a: 'manutencoes', x: 'acao=horimetros' }, atuHorimetros: { a: 'manutencoes', x: 'acao=atualizar_horimetros' }, patrimonio: { a: 'manutencoes', x: 'acao=patrimonio' },
  vistorias: { a: 'anomalias' },   // junção (09/12/2026): Anomalias do Vistorias dentro do Rastro
  qcSaida: { a: 'estoque', t: 'qcSaida' }, qcEntrada: { a: 'estoque', t: 'qcEntrada' }, ctNova: { a: 'estoque', t: 'ctNova' },
  acPainel: { a: 'estoque', t: 'acPainel' }, acSaldo: { a: 'estoque', t: 'acSaldo' },
  acTransf: { a: 'estoque', t: 'acTransferencias' }, acRelatorio: { a: 'estoque', t: 'acRelatorio' },
  outRec: { a: 'outorga', t: 'otRec' }, rtMes: { a: 'custobase', t: 'rtMes' }, hhMes: { a: 'custobase', t: 'hhMes' }, admMes: { a: 'custobase', t: 'amMes' }, hzConf: { a: 'custobase', t: 'hzConf' },
  colheita: { a: 'colheita', t: 'cpCargas' }, certDocs: { a: 'certificacao', t: 'ceDocumentos' },
  vencMaq: { a: 'manutencoes', x: 'acao=vencimentos' }, certAud: { a: 'certificacao', t: 'ceCertificacoes' },
  certAcoes: { a: 'certificacao', t: 'mcMelhorias' }, cadRel: { a: 'pessoas', t: 'cadRelatorios' },
  campanhas: { a: 'pessoas', t: 'camLista' }, reuniao: { a: 'pessoas', t: 'reuSemana' },
  anomalias: { a: 'anomalias' },
};
const irCk = x => typeof x === 'object' && x?.ir ? (IR_CK[x.ir] || null) : null;
const seloCk = it => it.checklist ? `<span class="cr-ck${feitosCk(it) === totalCk(it) ? ' ok' : ''}">☑ ${feitosCk(it)}/${totalCk(it)}</span>` : '';
const diasParado = it => it.bloq?.desde ? Math.max(0, -diasAte(it.bloq.desde)) : null;

/* ---------------- tela ---------------- */
const vis = ler('gr.cronograma.vis', null) || {};
const est = {
  // 23/12/2026 (pedido dele, "mais enxuto"): Tarefas da pessoa ('pessoa') e Mapa das
  // tarefas ('semanas'), e depois Hoje, Reunião, Calendário e Organizar, inativadas por enquanto — só saíram das abas; o código continua.
  // 02/12/2026: o Rastro abre no "Hoje" (o quadro do foco ficou em Organizar)
  // 23/12/2026 (pedido dele): "o rastro pode abrir já no quadro da semana" — sempre, ao abrir o app
  visao: 'quadrosem',
  qsPes: ler('gr.cronograma.qsPes', ''),
  qsModo: ler('gr.cronograma.qsModo', 'semana'),
  qsBusca: '',   // Quadro da semana: o que foi digitado em "Pesquisar" (não guarda)
  qsAnoF: ler('gr.cronograma.qsAnoF', 'todas'),   // Ano: todas | feitas | afazer | atrasadas
  qsDia: ler('gr.cronograma.qsDia', true),   // Quadro da semana: diárias à mostra
  tpMostra: 'ativas', smDia: false, smSem: false,
  hAbre: { atr: true, sem: true },
  anomSit: 'abertas',
  qMes: '', qSetor: '', qFiltro: '', qDia: '', qSem: '',   // Quadro do Administrativo
  colMob: 'afazer',                     // aba do quadro no celular
  colMobSit: 'atraso',                  // o mesmo, na aba Situação
  colunas: vis.colunas || 'situacao',   // situacao | pessoa
  filtro: vis.filtro || 'todos',        // todos | minhas
  pessoa: '', area: '', origem: '', busca: '', mostrar: 'abertas', prazo: vis.prazo || 'semana', abertos: new Set(ler('gr.cronograma.modAbertos', [])),
  periodo: vis.periodo || 30,
  mes: hoje().slice(0, 7), dia: hoje(),
  ano: Number(hoje().slice(0, 4)),
};
const guardarVis = () => gravarLocal('gr.cronograma.vis', { visao: est.visao, colunas: est.colunas, filtro: est.filtro, periodo: est.periodo, prazo: est.prazo });

let alvo = null;
let ligado = false;

export function abrirCronograma(el) {
  alvo = el;
  if (!ligado) { ligado = true; ouvintes.add(() => {
    if (!alvo || alvo.closest('[hidden]')) return;
    if (est.visao === 'frase' && fraseMexida()) return;   // não apaga a frase que está sendo escrita
    if (qsArr) return;   // arrastando um post-it no Quadro da semana
    if (est.visao === 'compras') return;   // a aba Compras se redesenha sozinha (js/compras.js) — não apaga o que está sendo digitado
    const id = ['crBusca', 'qsBusca'].find(k => document.activeElement?.id === k), pos = id && $(id).selectionStart;
    desenhar();
    if (id && $(id)) { $(id).focus(); try { $(id).setSelectionRange(pos, pos); } catch {} }
  }); }
  desenhar();
  carregarCronograma();
}

function filtrados() {
  const meu = eu();
  return todosItens().filter(it => {
    if (est.filtro === 'minhas' && (!meu || !it.resps.includes(meu.id))) return false;
    if (est.pessoa === '-' && it.resps.length) return false;
    if (est.pessoa && est.pessoa !== '-' && !it.resps.includes(est.pessoa)) return false;
    if (est.area && it.area !== est.area) return false;
    if (est.origem === 'app' && !it.auto) return false;
    if (est.origem === 'avulsa' && it.auto) return false;
    if (est.busca && !bate(it, est.busca)) return false;
    return true;
  }).map(it => paraPessoa(it, est.filtro === 'minhas' ? meu?.id : est.pessoa));
}
/* Por módulo (09/11/2026, pedido dele): todas as tarefas separadas pelos
   módulos do app — Pessoas (Cadastros, SST, RH, DP), Certificação, Máquinas…
   — e dentro de cada um pela tela de origem. Cada linha tem "Foco do dia →".
   Mostra as abertas (atrasadas primeiro); "Com concluídas" traz as feitas. */
const MODULOS = [
  { id: 'pessoas', nome: 'Pessoas', areas: ['cad', 'sst', 'rh', 'dp'] },
  { id: 'cert', nome: 'Certificação', areas: ['cert'] },
  { id: 'maq', nome: 'Máquinas e Patrimônio', areas: ['maq'] },
  { id: 'vist', nome: 'Vistorias', areas: ['vist'] },
  { id: 'custo', nome: 'Custo Base', areas: ['custo'] },
  { id: 'colh', nome: 'Colheita e Produção', areas: ['colh'] },
  { id: 'prog', nome: 'Programação Campo', areas: ['prog'] },
  { id: 'est', nome: 'Estoque', areas: ['est'] },
  { id: 'proj', nome: 'Projetos', areas: ['proj'] },
  { id: 'esc', nome: 'Escritório e avulsas gerais', areas: ['esc'] },
];
/* 09/11/2026 (pedido dele): Por módulo virou quadro estilo Kanban — uma
   coluna por módulo, cartões agrupados pela tela de origem — com o prazo
   Hoje (vence até hoje, atrasadas incluídas) / Semana (até domingo) / Tudo. */
const fimSemana = () => addDias(hoje(), 6 - dataDe(hoje()).getDay());
function noPrazo(it) {
  if (est.prazo === 'tudo') return true;
  if (it.sit === 'feito') return (it.feitaEm || it.data) >= (est.prazo === 'hoje' ? hoje() : addDias(hoje(), -dataDe(hoje()).getDay()));
  return (it.comeca || it.data) <= (est.prazo === 'hoje' ? hoje() : fimSemana());
}
function modulos() {
  const conhecidas = new Set(MODULOS.flatMap(m => m.areas));
  const itens = filtrados().filter(it => (est.mostrar === 'todas' || it.sit !== 'feito') && noPrazo(it));
  const cols = MODULOS.map(m => {
    const l = itens.filter(it => m.areas.includes(it.area) || (m.id === 'esc' && !conhecidas.has(it.area)));
    if (!l.length) return '';
    const grupos = new Map();
    for (const it of l) {
      const g = it.auto ? (ORIGENS[it.origem]?.nome || it.origemNome) : `${areaDe(it.area).nome} › Tarefas avulsas`;
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(it);
    }
    const atr = l.filter(it => it.sit !== 'feito' && atrasado(it)).length;
    const ab = l.filter(it => it.sit !== 'feito').length;
    return `<section class="cr-col cr-mod-col" data-col="mod-${m.id}">
      <header class="cr-col-cab"><span class="cr-pt" style="background:${areaDe(m.areas[0]).cor}"></span><b>${esc(m.nome)}</b>
        <span class="cr-cont">${ab}${atr ? ` · <span class="cr-at">${atr} atrasada${atr > 1 ? 's' : ''}</span>` : ''}</span></header>
      <div class="cr-col-corpo">${[...grupos.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(g =>
        `<h4 class="cr-mod-sub">${esc(g)} <span>${grupos.get(g).length}</span></h4>` +
        grupos.get(g).sort((a, b) => (a.sit === 'feito') - (b.sit === 'feito') || ordemQuadro(a, b)).map(it => card(it, { comSit: true })).join('')).join('')}</div>
    </section>`;
  }).join('');
  const nomeP = { hoje: 'para hoje', semana: 'para esta semana', tudo: '' }[est.prazo];
  return cols ? `<div class="cr-quadro cr-mods">${cols}</div>`
    : `<div class="cr-foco-vazio"><b>Nenhuma tarefa ${est.mostrar === 'todas' ? '' : 'aberta '}${nomeP} nos filtros atuais.</b><p>Troque o prazo para Semana ou Tudo, ou confira os filtros.</p></div>`;
}

/* Faixa "No foco hoje" (23/11/2026, pedido dele): o alto da Situação mostra o
   que a equipe já escolheu para hoje, deitado e na mesma ordem do Foco do dia
   (prioridade primeiro). Os cartões são os mesmos, com a etiqueta da cor e as
   ações de sempre; o botão da ponta abre a aba Foco do dia. Vazia, ela explica
   como mandar a primeira — é o retrato da reunião antes de começar. */
function faixaFoco(itens) {
  const nf = itens.filter(naoFeito).length;
  const conta = itens.length
    ? `${itens.length} ${itens.length === 1 ? 'tarefa' : 'tarefas'}${nf ? ` · <span class="cr-at">${nf} não feita${nf > 1 ? 's' : ''}</span>` : ''}`
    : 'ninguém escolheu ainda';
  return `<div class="cr-foco-faixa" id="crSit-foco">
    <div class="cr-foco-faixa-cab"><span class="cr-pt" style="background:var(--verde)"></span>
      <b>🎯 No foco hoje</b><small>${conta}</small>
      <button type="button" class="cr-ac foco" data-visao="foco">Abrir o Foco do dia →</button></div>
    ${itens.length
      ? `<div class="cr-foco-tira">${itens.map(i => card(i, { comSit: true })).join('')}</div>`
      : '<p class="cr-faixa-vazia">Na reunião da manhã, toque na cor de um cartão de baixo — <b>Agora</b>, <b>Em seguida</b>, <b>Rápido</b> ou <b>Por último</b> — e a tarefa sobe para cá.</p>'}
  </div>`;
}

/* Situação (23/11/2026, pedido dele: "quero uma forma de saber o que está
   atrasado"). Aba sem calendário: no alto os números do momento e, embaixo,
   as listas lado a lado (correção dele no mesmo dia: "faça como lista lado a
   lado") — Atrasadas, Em andamento, A fazer (separada em Hoje / Amanhã /
   Ainda nesta semana / Mais para a frente) e Bloqueadas. No celular cada
   lista vira uma aba, como no Foco do dia. Os filtros e a pesquisa de cima
   valem aqui também; tocar num número vai para a lista dele. Concluídas não
   entram. Arrastar cartão não muda nada aqui: "atrasada" não é situação, é a
   data que passou — quem muda é o botão do cartão. */
function situacao() {
  const abertas = filtrados().filter(it => it.sit !== 'feito');
  if (!abertas.length) return `<div class="cr-foco-vazio"><b>Nada em aberto nos filtros atuais.</b>
    <p>Não há tarefa atrasada nem a fazer para o que está filtrado em cima. Troque a pessoa, a área ou a origem para ver o resto.</p></div>`;

  /* Liga com o Foco do dia (23/11/2026, pedido dele: "uma forma de ligar essa
     parte com o foco do dia"). O que já está no foco sobe para a faixa do alto
     e sai das quatro listas: assim cada tarefa aparece num lugar só — antes a
     mesma tarefa contava como atrasada e estava no foco ao mesmo tempo — e as
     listas de baixo viram "o que ainda não entrou no foco". A bloqueada fica
     na lista dela, porque bloquear tira do foco. */
  const noFoco = abertas.filter(it => it.focoEm && it.sit !== 'bloqueado').sort((a, b) => ordemFoco(a, b));
  const kFoco = new Set(noFoco.map(it => it.chave));
  const fora = abertas.filter(it => !kFoco.has(it.chave));

  const porTitulo = (a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR');
  const atrasadas = fora.filter(atrasado).sort((a, b) => a.data.localeCompare(b.data) || porTitulo(a, b));
  const andamento = fora.filter(it => it.sit === 'fazendo' && !atrasado(it)).sort(ordemItens);
  const afazer = fora.filter(it => it.sit === 'afazer' && !atrasado(it)).sort(ordemItens);
  const bloqueadas = fora.filter(it => it.sit === 'bloqueado')
    .sort((a, b) => (diasParado(b) || 0) - (diasParado(a) || 0) || a.data.localeCompare(b.data) || porTitulo(a, b));

  const amanha = addDias(hoje(), 1), sabado = fimSemana();
  const vencemHoje = fora.filter(it => it.sit !== 'bloqueado' && it.data === hoje()).length;
  const naSemana = fora.filter(it => it.sit !== 'bloqueado' && it.data > hoje() && it.data <= sabado).length;

  const grupos = [
    ['Hoje', afazer.filter(it => it.data === hoje())],
    ['Amanhã', afazer.filter(it => it.data === amanha)],
    ['Ainda nesta semana', afazer.filter(it => it.data > amanha && it.data <= sabado)],
    ['Mais para a frente', afazer.filter(it => it.data > sabado)],
  ].filter(([, l]) => l.length);

  const cols = [
    { id: 'atraso', nome: 'Atrasadas', cor: COR_SIT.atraso, itens: atrasadas, vazio: noFoco.some(atrasado) ? 'Nada atrasado fora do foco — as atrasadas já estão na faixa de cima.' : 'Nada atrasado nos filtros atuais.' },
    { id: 'fazendo', nome: 'Em andamento', cor: COR_SIT.fazendo, itens: andamento, vazio: 'Nenhuma tarefa começada fora do foco.' },
    { id: 'afazer', nome: 'A fazer', cor: COR_SIT.afazer, itens: afazer, vazio: 'Nada a fazer dentro do prazo.', grupos },
    { id: 'bloqueado', nome: 'Bloqueadas', cor: COR_SIT.bloqueado, itens: bloqueadas, vazio: 'Nenhuma tarefa bloqueada.' },
  ];
  if (!cols.some(c => c.id === est.colMobSit)) est.colMobSit = 'atraso';

  const numero = (cls, n, rot, ir) => `<button type="button" class="cr-nm${cls ? ' ' + cls : ''}" data-sit-ir="${ir}"><b>${n}</b><small>${rot}</small></button>`;
  const corpo = c => c.grupos
    ? (c.grupos.length ? c.grupos.map(([n, l]) => `<h4 class="cr-mod-sub">${n} <span>${l.length}</span></h4>${l.map(i => card(i)).join('')}`).join('')
      : `<p class="cr-vazio">${c.vazio}</p>`)
    : (c.itens.length ? c.itens.map(i => card(i)).join('') : `<p class="cr-vazio">${c.vazio}</p>`);

  return `<div class="cr-situacao">
    <div class="cr-sit-resumo">
      ${numero('atraso', atrasadas.length, atrasadas.length === 1 ? 'atrasada' : 'atrasadas', 'atraso')}
      ${numero('hoje', vencemHoje, vencemHoje === 1 ? 'vence hoje' : 'vencem hoje', 'afazer')}
      ${numero('', naSemana, 'ainda nesta semana', 'afazer')}
      ${numero('bloq', bloqueadas.length, bloqueadas.length === 1 ? 'bloqueada' : 'bloqueadas', 'bloqueado')}
      ${numero('foco', noFoco.length, 'no foco hoje', 'foco')}
    </div>
    ${faixaFoco(noFoco)}
    <div class="cr-abas" role="tablist">${cols.map(c => `<button type="button" role="tab" data-colmobsit="${c.id}" aria-selected="${est.colMobSit === c.id}">${c.nome} <span>${c.itens.length}</span></button>`).join('')}</div>
    <div class="cr-quadro sit">${cols.map(c => `<section class="cr-col col-${c.id}${est.colMobSit === c.id ? ' ativa' : ''}" id="crSit-${c.id}" data-col="sit-${c.id}">
      <header class="cr-col-cab"><span class="cr-pt" style="background:${c.cor}"></span><b>${esc(c.nome)}</b><span class="cr-cont">${c.itens.length}</span></header>
      <div class="cr-col-corpo">${corpo(c)}</div>
    </section>`).join('')}</div>
  </div>`;
}

/* Rotinas (12/11/2026, pedido dele): aba com as tarefas que repetem,
   separadas por frequência — Diárias, Semanais, Mensais, Semestrais e
   Anuais — nas cores da legenda dele. "Toda semana" com 5 dias ou mais
   marcados conta como diária. Tocar na linha abre a vez atual da tarefa. */
const SEM_LONGO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
function freqDaTarefa(t) {
  if (t.recorrencia === 'semanal' && diasDe(t).length >= 5) return 'diaria';
  return freqDe(t.recorrencia) ? t.recorrencia : null;
}
function quandoRotina(t, f) {
  const dia = Number(String(t.data).slice(8, 10)), dm = br(t.data).slice(0, 5);
  if (f === 'diaria') { const ds = diasPadrao('diaria', t, t.data); return ds.length === 5 && DIAS_UTEIS.every(n => ds.includes(n)) ? 'seg a sex' : textoDias({ dias_semana: ds }); }
  if (f === 'semanal') return textoDias(t) || SEM_LONGO[dataDe(t.data).getDay()];
  if (f === 'mensal') {
    if (ordMensal(t)) return ordMensal(t);
    const sem = (t.descricao || '').match(/semana\s*(\d)/i);
    return (sem ? `semana ${sem[1]}` : `dia ${dia}`) + (t.prazo_dia ? ` · até dia ${t.prazo_dia}` : '');
  }
  if (f === 'semestral') return `${dm} e ${br(addMeses(t.data, 6)).slice(0, 5)}`;
  if (f === 'trimestral') return [0, 3, 6, 9].map(k => br(addMeses(t.data, k)).slice(0, 5)).join(', ');
  return dm;
}
/* A vez que vale agora: a aberta atrasada mais antiga, senão a próxima. */
function vezDe(its) {
  its = its.slice().sort((a, b) => (a.data < b.data ? -1 : 1));
  return its.find(x => x.sit !== 'feito' && x.data < hoje()) || its.find(x => x.sit !== 'feito' && x.data >= hoje())
    || its.filter(x => x.data <= hoje()).pop() || its[0] || null;
}
const vezAtual = t => vezDe(todosItens().filter(x => x.tarefa?.id === t.id))?.chave || null;
/* Data na linha da rotina (12/11/2026, pedido dele): a próxima vez, ou a atrasada. */
function dataRotina(it) {
  if (!it) return '<span class="cr-rot-data">—</span>';
  const n = diasAte(it.data), dd = `${DIAS_SEM[dataDe(it.data).getDay()]} ${brCurto(it.data)}`;
  const ini = it.comeca && it.comeca !== it.data && hoje() < it.comeca ? `${brCurto(it.comeca)} a ` : '';
  if (it.sit === 'feito') return `<span class="cr-rot-data ok" title="Vez de ${esc(br(it.data))} concluída">✓ ${esc(dd)}</span>`;
  if (n < 0) return `<span class="cr-rot-data atraso" title="Vez atrasada">${esc(dd)} · atrasada</span>`;
  if (n === 0) return `<span class="cr-rot-data hoje">hoje · ${esc(brCurto(it.data))}</span>`;
  return `<span class="cr-rot-data">${esc(ini)}${esc(dd)}</span>`;
}
function rotinas() {
  const meu = eu();
  const lista = dados.tarefas.filter(t => t.ativo !== false && !t.so_mapa && freqDaTarefa(t) && !(t.ate && t.ate < hoje())
    && (!t.privada || String(t.dono_email || '').toLowerCase() === meuEmail()))
    .map(t => { const resps = respsT(t); return { t, f: freqDaTarefa(t), resps }; })
    .filter(({ t, resps }) => {
      if (est.filtro === 'minhas' && (!meu || !resps.includes(meu.id))) return false;
      if (est.pessoa === '-' && resps.length) return false;
      if (est.pessoa && est.pessoa !== '-' && !resps.includes(est.pessoa)) return false;
      if (est.area && (t.area || 'esc') !== est.area) return false;
      if (est.origem === 'app') return false;
      if (est.busca) { const txt = norm([t.titulo, t.descricao, ...(Array.isArray(t.checklist) ? t.checklist.flatMap(g => [g.g, ...(g.i || []).map(x => typeof x === 'object' ? x.t : x)]) : [])].join(' '));
        if (!norm(est.busca).split(/\s+/).filter(Boolean).every(p => txt.includes(p))) return false; }
      return true;
    });
  const ordemDia = t => { const ds = diasDe(t); return ds.length ? Math.min(...ds.map(n => (n + 6) % 7)) : (dataDe(t.data).getDay() + 6) % 7; };
  const semDe = t => Number(((t.descricao || '').match(/semana\s*(\d)/i) || [])[1] || 0);
  const nomeP = id => pessoa(id)?.nome || 'ZZZ';
  const porT = new Map();
  for (const it of todosItens()) if (it.tarefa) { if (!porT.has(it.tarefa.id)) porT.set(it.tarefa.id, []); porT.get(it.tarefa.id).push(paraPessoa(it, est.pessoa)); }
  const secoes = FREQ.map(f => {
    const l = lista.filter(x => x.f === f.id).sort((a, b) => nomeP(a.resps[0]).localeCompare(nomeP(b.resps[0]), 'pt-BR')
      || (f.id === 'semanal' ? ordemDia(a.t) - ordemDia(b.t) : f.id === 'mensal' ? (semDe(a.t) - semDe(b.t)) || (a.t.data < b.t.data ? -1 : a.t.data > b.t.data ? 1 : 0) : a.t.data < b.t.data ? -1 : a.t.data > b.t.data ? 1 : 0)
      || a.t.titulo.localeCompare(b.t.titulo, 'pt-BR'));
    const linhas = l.map(({ t, resps }) => {
      const vez = vezDe(porT.get(t.id) || []);
      const ck = Array.isArray(t.checklist) ? t.checklist.reduce((n, g) => n + (g.i || []).length, 0) : 0;
      return `<div class="cr-rot-lin" role="button" tabindex="0" data-rot="${esc(t.id)}" style="--fc:${f.cor}">
        <span class="cr-rot-quando">${esc(quandoRotina(t, f.id))}</span>
        ${dataRotina(vez)}
        <span class="cr-rot-tit">${t.privada ? '🔒 ' : ''}${esc(t.titulo)}${ck ? ` <small>☑ ${ck}</small>` : ''}${botaoFocoRot(vez)}</span>
        ${tagArea(t.area || 'esc')}
        <span class="cr-rot-resp">${resps.length ? resps.map(id => avatar(id)).join('') : avatar(null)} <small>${esc(resps.map(id => (pessoa(id)?.nome || '').split(' ')[0]).filter(Boolean).join(', ') || 'Sem responsável')}</small></span>
      </div>`;
    }).join('');
    return `<section class="cr-rot-sec" style="--fc:${f.cor}">
      <header class="cr-rot-cab"><i></i><b>${f.nome}</b><span>${l.length}</span></header>
      ${linhas || `<p class="cr-rot-vazio">Nenhuma tarefa ${f.nome.toLowerCase().replace(/s$/, '')} ainda. Para criar, use <b>+ Tarefa</b> e escolha "${f.txt}" em Repete.</p>`}
    </section>`;
  }).join('');
  return `<div class="cr-rotinas">${secoes}</div>`;
}
/* Botão "Foco do dia" depois do nome (12/11/2026, pedido dele): manda a vez
   da data mostrada para o Foco do dia de hoje. */
function botaoFocoRot(it) {
  if (!it || it.sit === 'feito') return '';
  // ✓ Concluir também na aba Rotinas (02/12/2026, pedido dele)
  const ok = (it.comeca || it.data) > hoje() ? '' : ` <button type="button" class="cr-rot-foco ok" data-rotok="${esc(it.chave)}" title="Concluir esta vez (${esc(brCurto(it.data))})">✓ Concluir</button>`;
  if (it.sit === 'bloqueado') return ok + ' <span class="cr-rot-foco no">⛔ Bloqueada</span>';
  if (it.focoEm) return ok + ' <span class="cr-rot-foco no">🎯 No foco</span>';
  return ok + ` <button type="button" class="cr-rot-foco" data-rotfoco="${esc(it.chave)}" title="Enviar esta vez (${esc(brCurto(it.data))}) para o Foco do dia">🎯 Enviar para o Foco do dia</button>`;
}
const legendaFreq = () => FREQ.map(f => `<span><i style="background:${f.cor}"></i>${f.rot}</span>`).join('');

/* Pesquisa (09/11/2026, pedido dele): pelo número (#123 ou 123) ou por
   qualquer palavra do nome, dos detalhes, do checklist, da origem ou da pessoa. */
function bate(it, q) {
  const n = limpo(q).replace(/^#/, '');
  if (/^\d+$/.test(n)) return String(numDe(it) || '') === n || norm(it.titulo).includes(n);
  const txt = norm([it.titulo, it.texto, it.origemNome, (it.detalhes || []).join(' '),
    ...(it.checklist || []).flatMap(g => [g.g, ...(g.i || []).map(x => typeof x === 'object' ? x.t : x)]),
    ...it.resps.map(id => pessoa(id)?.nome || '')].join(' '));
  return norm(q).split(/\s+/).filter(Boolean).every(p => txt.includes(p));
}
function resultados() {
  const itens = filtrados().sort((a, b) => (a.sit === 'feito') - (b.sit === 'feito') || (numDe(a) || 1e9) - (numDe(b) || 1e9));
  if (!itens.length) return `<div class="cr-foco-vazio"><b>Nenhuma tarefa encontrada para "${esc(est.busca)}".</b><p>Confira o número ou tente outra palavra. Os filtros de pessoa, área e origem também valem na pesquisa.</p></div>`;
  return `<p class="cr-sub">${itens.length} ${itens.length === 1 ? 'tarefa encontrada' : 'tarefas encontradas'}</p><div class="cr-lista cr-busca-res">${itens.map(linha).join('')}</div>`;
}

const tagArea = a => `<span class="cr-tag" style="background:${areaDe(a).cor}">${esc(areaDe(a).nome)}</span>`;
/* Origem (07/11/2026, aprovado por ele): "Do app" = nasce e some sozinha
   conforme a área de origem (etiqueta cheia na cor da área, com a origem);
   "Avulsa" = lançada à mão, inclusive as importadas do Trello (etiqueta só
   contornada, com quem criou). */
function quemCriou(t) {
  const c = limpo(t?.criado_por);
  if (!c || /importa/i.test(c)) return '';
  const m = c.match(/pedido d[oa]\s+([^)]+)/i);
  return limpo(m ? m[1] : c).split(/\s+/)[0];
}
const tagOrigem = it => it.auto
  ? `<span class="cr-tag" style="background:${areaDe(it.area).cor}" title="Vem sozinha de ${esc(it.origemNome)}">Do app · ${esc((ORIGENS[it.origem]?.nome || areaDe(it.area).nome))}</span>`
  : /^rotina · /i.test(it.tarefa?.descricao || '')
    ? `<span class="cr-tag rotina" title="Rotina que repete">${esc(it.tarefa.descricao.split('\n')[0].replace(/ do mês$/, ''))}</span>`
    : `<span class="cr-tag avulsa" title="Tarefa lançada à mão">Avulsa${quemCriou(it.tarefa) ? ' · ' + esc(quemCriou(it.tarefa)) : ''}</span>`;
const avatar = (id, grande) => {
  const p = pessoa(id);
  return `<span class="cr-av${grande ? ' g' : ''}${p ? '' : ' cr-ninguem'}" title="${esc(p ? p.nome : 'Sem responsável')}">${esc(iniciais(p))}</span>`;
};
const avatares = it => it.resps.length > 1
  ? `<span class="cr-avs">${it.resps.map(id => avatar(id)).join('')}</span>` : avatar(it.resp);
function rotuloData(it) {
  if (it.sit === 'feito') return { txt: it.feitaEm ? 'feito ' + brCurto(it.feitaEm) : brCurto(it.data), cls: 'ok' };
  const n = diasAte(it.data);
  if (it.comeca && n >= 0) return hoje() < it.comeca
    ? { txt: `de ${brCurto(it.comeca)} a ${brCurto(it.data)}`, cls: '' }
    : { txt: n === 0 ? 'prazo hoje' : `prazo ${brCurto(it.data)} · faltam ${n} ${n === 1 ? 'dia' : 'dias'}`, cls: n === 0 ? 'hoje' : '' };
  if (n < 0) return { txt: n === -1 ? 'venceu ontem' : `${-n} dias atrasado`, cls: 'atraso' };
  if (n === 0) return { txt: 'hoje', cls: 'hoje' };
  if (n === 1) return { txt: 'amanhã', cls: '' };
  return { txt: `${SEMANA[dataDe(it.data).getDay()].toLowerCase()} ${brCurto(it.data)}`, cls: '' };
}

function desenhar() {
  if (!alvo) return;
  cacheAgora = null;
  if (est.visao === 'semana') { diaUtilSemana(); const sg = segDe(est.dia); verSemana = [sg, addDias(sg, 4)]; } else if (est.visao === 'reuniao') verSemana = r7Janela(); else if (est.visao === 'quadrosem') { const P = qsPer(); verSemana = P.m === 'ano' ? null : [P.ini, P.fim]; } else verSemana = null;
  const meu = eu();
  const pessoas = pessoasAtivas();
  const ultima = dados.em ? new Date(dados.em) : null;
  const status = dados.carregando ? 'Atualizando…'
    : ultima ? `Atualizado às ${String(ultima.getHours()).padStart(2, '0')}:${String(ultima.getMinutes()).padStart(2, '0')}${navigator.onLine ? '' : ' · sem conexão, mostrando o último retrato'}`
    : (navigator.onLine ? 'Carregando…' : 'Sem conexão e nada guardado neste aparelho ainda.');

  alvo.innerHTML = `
  <div class="cr">
    <div class="cr-cab">
      <div>
        <h2>Rastro <small class="cr-marca">Gestão de tarefas e prazos</small></h2>
        <p class="cr-sub">Tarefas e vencimentos de todas as áreas, por pessoa · <span id="crStatus">${esc(status)}</span></p>
      </div>
      <div class="cr-acoes">
        ${acesso.admin ? '<button type="button" class="btn" id="crResp">Responsáveis</button>' : ''}
        <button type="button" class="btn" data-visao="compras">🛒 Compras</button>
        <button type="button" class="btn" id="crAtualizar" ${dados.carregando ? 'disabled' : ''}>Atualizar</button>
        <button type="button" class="btn" id="crPacote" title="Novo pacote de boletins">📦 Pacote boletim</button>
        ${eu() ? '<button type="button" class="btn cr-fo-livre" id="crFocoLivre" title="Foco de 25 min sem escolher tarefa">🎯 Focar</button>' : ''}
        <button type="button" class="btn principal" id="crNova">+ Tarefa</button>
      </div>
    </div>
    ${dados.semTabelas ? '<div class="aviso erro">O banco ainda não tem as tabelas do Cronograma. As tarefas lançadas à mão e a mudança de situação só funcionam depois disso — os vencimentos das áreas já aparecem.</div>' : ''}
    <div class="cr-seg" role="tablist">
      <button type="button" role="tab" data-visao="quadrosem" aria-selected="${est.visao === 'quadrosem'}">📌 Quadro da semana</button>
      <button type="button" role="tab" data-visao="quadroadm" aria-selected="${est.visao === 'quadroadm'}">🗂 Quadro do Administrativo</button>
      <button type="button" role="tab" data-visao="pacotes" aria-selected="${est.visao === 'pacotes'}">📦 Boletins</button>
      <button type="button" role="tab" data-visao="irrigacao" aria-selected="${est.visao === 'irrigacao'}">💧 Irrigação</button>
      <button type="button" role="tab" data-visao="agendadas" aria-selected="${est.visao === 'agendadas'}">⏰ Tarefas agendadas Claude</button>
      <button type="button" role="tab" data-visao="agroclaude" aria-selected="${est.visao === 'agroclaude'}">🤖 Lançamentos Agro</button>
      <button type="button" role="tab" data-visao="kmclaude" aria-selected="${est.visao === 'kmclaude'}">🚗 KM veículos</button>
      <button type="button" role="tab" data-visao="nfclaude" aria-selected="${est.visao === 'nfclaude'}">🧾 NF Coopadap</button>
      <button type="button" role="tab" data-visao="nffutura" aria-selected="${est.visao === 'nffutura'}">📑 Entrega futura</button>
      <button type="button" role="tab" data-visao="frase" aria-selected="${est.visao === 'frase'}">💬 Frase da semana</button>
      ${podeVist() ? `<button type="button" role="tab" data-visao="anomalias" aria-selected="${est.visao === 'anomalias'}">⚠ Anomalias</button>
      <button type="button" role="tab" data-visao="antesdepois" aria-selected="${est.visao === 'antesdepois'}">🖼 Antes e Depois</button>` : ''}
    </div>
    ${VIS_TODAS.includes(est.visao) || est.visao === 'foco' ? `<div class="cr-sub-seg">Ver:
      <button type="button" class="cr-chip" data-visao="foco" aria-pressed="${est.visao === 'foco'}">Quadro do dia</button>
      <button type="button" class="cr-chip" data-visao="situacao" aria-pressed="${est.visao === 'situacao'}">Por situação</button>
      <button type="button" class="cr-chip" data-visao="modulos" aria-pressed="${est.visao === 'modulos'}">Por módulo</button>
      <button type="button" class="cr-chip" data-visao="rotinas" aria-pressed="${est.visao === 'rotinas'}">Rotinas</button></div>` : ''}
    ${est.visao === 'compras' ? `<div class="cr-volta"><button type="button" class="btn mini" data-visao="quadrosem">‹ Voltar ao Rastro</button> <b>Compras</b></div>` : ''}
    ${est.visao === 'compras' ? '<div id="crCorpo"><div id="crCmp"></div></div>' : est.visao === 'reuniao' ? `<div id="crCorpo">${reuniao7()}</div>` : VIS_VIST[est.visao] ? `<div id="crCorpo">${chipsVist()}</div>` : est.visao === 'hoje' ? `<div id="crCorpo">${telaHoje()}</div>` : est.visao === 'pessoa' ? `<div id="crCorpo">${tarefasPessoa()}</div>` : est.visao === 'quadrosem' ? `<div id="crCorpo">${painelSemana()}</div>` : est.visao === 'quadroadm' ? `<div id="crCorpo">${painelQuadro()}</div>` : est.visao === 'semanas' ? `<div id="crCorpo">${semanasMes()}</div>` : est.visao === 'pacotes' ? `<div id="crCorpo">${painelPacotes()}</div>` : est.visao === 'irrigacao' ? `<div id="crCorpo">${painelIrrigacao()}</div>` : est.visao === 'agendadas' ? `<div id="crCorpo">${painelAgendadas(dados.config.find(c => c.chave === 'claude_agendadas')?.valor, { carregando: dados.carregando })}</div>` : est.visao === 'agroclaude' ? `<div id="crCorpo">${painelAgroClaude()}</div>` : est.visao === 'nfclaude' ? `<div id="crCorpo">${painelNfClaude()}</div>` : est.visao === 'kmclaude' ? `<div id="crCorpo">${painelKmClaude()}</div>` : est.visao === 'nffutura' ? `<div id="crCorpo">${painelNfFutura()}</div>` : est.visao === 'frase' ? `<div id="crCorpo">${painelFrase()}</div>` : `
    <div class="cr-filtros" ${est.visao === 'semana' || est.visao === 'ano' ? 'hidden' : ''}>
      <input type="search" id="crBusca" class="cr-busca" placeholder="Pesquisar nº ou nome da tarefa" value="${esc(est.busca)}" aria-label="Pesquisar tarefa" autocomplete="off">
      <button type="button" class="cr-chip" data-filtro="todos" aria-pressed="${est.filtro === 'todos'}">Todos</button>
      <button type="button" class="cr-chip" data-filtro="minhas" aria-pressed="${est.filtro === 'minhas'}" ${meu ? '' : 'disabled title="Seu nome não está entre as pessoas do escritório (Reunião semanal › Responsáveis)."'}>Só as minhas</button>
      <select id="crPessoa" aria-label="Pessoa">
        <option value="">Todas as pessoas</option>
        ${pessoas.map(p => `<option value="${p.id}" ${est.pessoa === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}
        <option value="-" ${est.pessoa === '-' ? 'selected' : ''}>Sem responsável</option>
      </select>
      <select id="crArea" aria-label="Área">
        <option value="">Todas as áreas</option>
        ${Object.entries(AREAS_C).map(([k, a]) => `<option value="${k}" ${est.area === k ? 'selected' : ''}>${esc(a.nome)}</option>`).join('')}
      </select>
      <select id="crOrigem" aria-label="Origem">
        <option value="">Origem: todas</option>
        <option value="app" ${est.origem === 'app' ? 'selected' : ''}>Do app</option>
        <option value="avulsa" ${est.origem === 'avulsa' ? 'selected' : ''}>Avulsas</option>
      </select>
      ${est.visao === 'modulos' ? `
        <span class="cr-sep">Prazo:</span>
        <button type="button" class="cr-chip" data-prazo="hoje" aria-pressed="${est.prazo === 'hoje'}">Hoje</button>
        <button type="button" class="cr-chip" data-prazo="semana" aria-pressed="${est.prazo === 'semana'}">Semana</button>
        <button type="button" class="cr-chip" data-prazo="tudo" aria-pressed="${est.prazo === 'tudo'}">Tudo</button>
        <span class="cr-sep">Mostrar:</span>
        <button type="button" class="cr-chip" data-mostrar="abertas" aria-pressed="${est.mostrar !== 'todas'}">Abertas</button>
        <button type="button" class="cr-chip" data-mostrar="todas" aria-pressed="${est.mostrar === 'todas'}">Com concluídas</button>` : ''}
      ${est.visao === 'foco' ? `
        <span class="cr-sep">Colunas por:</span>
        <button type="button" class="cr-chip" data-colunas="situacao" aria-pressed="${est.colunas === 'situacao'}">Situação</button>
        <button type="button" class="cr-chip" data-colunas="pessoa" aria-pressed="${est.colunas === 'pessoa'}">Pessoa</button>` : ''}
    </div>
    ${est.visao === 'foco' && !est.busca && !est.pessoa && est.filtro !== 'minhas' ? painelEquipe() : ''}
    <div id="crCorpo">${est.visao === 'semana' && !est.busca ? semana() : est.visao === 'ano' && !est.busca ? ano() : est.visao === 'rotinas' ? rotinas() : est.busca ? resultados() : est.visao === 'situacao' ? situacao() : est.visao === 'foco' ? foco() : est.visao === 'modulos' ? modulos() : calendario()}</div>
    <div class="cr-legenda">${est.visao === 'rotinas' ? legendaFreq() : est.visao === 'ano' ? legendaAno() : est.visao === 'semana' ? legendaFreq() + legendaSit() : (est.visao === 'calendario' || est.visao === 'situacao') ? legendaSit() : Object.values(AREAS_C).map(a => `<span><i style="background:${a.cor}"></i>${esc(a.nome)}</span>`).join('')}
      <span class="cr-auto-leg"><span class="cr-tag" style="background:#51534A">Do app</span> vem sozinha de outra área · <span class="cr-tag avulsa">Avulsa</span> lançada à mão</span></div>`}
  </div>`;
  ligarTela();
  if (est.visao === 'reuniao') ligarReuniao7();
  if (est.visao === 'compras') abrirCompras($('crCmp'), { rastro: true });
  mostrarMoldVist();
  if ($('pcNovo')) $('pcNovo').onclick = () => abrirPacote();
  if ($('pcAnom')) $('pcAnom').onclick = () => imprimirAnomalias();
  document.querySelectorAll('[data-pcetq]').forEach(b => b.onclick = ev => {
    ev.stopPropagation();
    const t = dados.tarefas.find(x => x.id === b.dataset.pcetq); if (t) etiquetaPacote(t);
  });
  if (est.visao === 'quadrosem') ligarSemana();
  if (est.visao === 'quadroadm') ligarQuadro();
  if (est.visao === 'irrigacao') ligarIrrigacao();
  if (est.visao === 'agroclaude') document.querySelectorAll('[data-clmes]').forEach(b => b.onclick = () => { est.clMes = b.dataset.clmes; desenhar(); });
  if (est.visao === 'kmclaude') document.querySelectorAll('[data-kmmes]').forEach(b => b.onclick = () => { est.kmMes = b.dataset.kmmes; desenhar(); });
  if (est.visao === 'frase') ligarFrase(); else fraseLida = false;
}

/* ---------------- Quadro da semana (23/12/2026, pedido do Guilherme com foto da parede) ----------------
   "Temos uma tela simples dessa forma no Rastro?" Pessoa × seg a sex + Bloqueado
   + Feito, com post-its que se arrastam. Só lê as tarefas que já existem:
   - soltar noutro dia muda a data (só tarefa que não repete); noutra pessoa,
     passa para ela; em Feito conclui; em Bloqueado abre a janela do motivo;
   - "Diárias" dá para esconder; as "do app" só aparecem se marcar; atrasadas de outras
     semanas viram um número ao lado do nome (tocar abre a lista);
   - os lançamentos do Claude (NF, Agro, KM) viram um post-it só, que abre a aba deles.
   Cor do post-it = periodicidade (pedido dele, 23/12/2026: uma para as diárias, semanais,
   mensais e avulsas); o código fica em destaque e tocar abre a tarefa com data,
   repetição e POP.
   Começa com os três da parede; dá para ver todos ou uma pessoa só. Privadas ficam fora. */
const QS_PAREDE = ['reu-vinicius', 'reu-lincoln', 'reu-guilherme'];
const QS_CLAUDE = { 'nf-coopadap': ['🧾 NF Coopadap', 'nfclaude', 'nota'], 'agro-custo': ['🤖 Lançamentos Agro', 'agroclaude', 'lançamento'], 'agro-km': ['🚗 KM veículos', 'kmclaude', 'lançamento'], 'nf-futura': ['📑 Entrega futura', 'nffutura', 'nota'] };
let qsArr = null;   // {chave, pid} enquanto arrasta: a tela não se redesenha no meio
const qsRep = it => !!(it.tarefa?.recorrencia && it.tarefa.recorrencia !== 'nenhuma');
/* Semana, Mês e Ano (23/12/2026, pedido dele: "uma versão para puxar o do mês ou do
   ano, com a mesma visualização"). Mês = Semana 1 a 4 (1–7, 8–14, 15–21, 22 em diante,
   como no Quadro do Administrativo); Ano = os 12 meses, sem diárias nem semanais.
   No mês, diárias e semanais só aparecem se marcar, e a mesma rotina vira um post-it
   por semana. est.qsRef = um dia qualquer dentro do período mostrado. */
const qsModo = () => ['mes', 'mesd', 'ano'].includes(est.qsModo) ? est.qsModo : 'semana';
const qsRef = () => est.qsRef || hoje();
const qsSeg = () => segDe(est.qsRef || ([0, 6].includes(dataDe(hoje()).getDay()) ? addDias(hoje(), 2) : hoje()));
function qsPer() {
  const m = qsModo(), a = Number(qsRef().slice(0, 4)), me = Number(qsRef().slice(5, 7));
  const fimM = (y, k) => iso(new Date(y, k, 0));
  if (m === 'mes' || m === 'mesd') {
    const b = `${a}-${String(me).padStart(2, '0')}-`, ult = fimM(a, me);
    return { m, ini: b + '01', fim: ult, nome: `${MESES[me - 1]} de ${a}`, cols: [['01', b + '07'], ['08', b + '14'], ['15', b + '21'], ['22', ult]].map(([x, f], i) => ({ ini: b + x, fim: f, nome: `SEMANA ${i + 1}`, sub: `${brCurto(b + x)} a ${brCurto(f)}` })) };
  }
  if (m === 'ano') return { m, ini: `${a}-01-01`, fim: `${a}-12-31`, nome: String(a), cols: MESES.map((n, i) => ({ ini: `${a}-${String(i + 1).padStart(2, '0')}-01`, fim: fimM(a, i + 1), nome: n.slice(0, 3).toUpperCase(), sub: '' })) };
  const seg = qsSeg(), sex = addDias(seg, 4);
  // sábado e domingo ficam na sexta
  return { m, ini: seg, fim: addDias(seg, 6), nome: `${brCurto(seg)} a ${brCurto(sex)}`, cols: [0, 1, 2, 3, 4].map(i => { const d = addDias(seg, i); return { ini: d, fim: i === 4 ? addDias(seg, 6) : d, nome: SEMANA[i + 1].slice(0, 3).toUpperCase(), sub: brCurto(d) }; }) };
}
/* Coluna do post-it: pelo prazo; mensal com período que passa do fim fica na coluna
   em que começa (ou na primeira) com "até dd/mm". */
function qsCol(it, P) {
  const ini = it.comeca || it.data;
  if (it.data < P.ini || ini > P.fim) return -1;
  const d = qsDiaDe(it, P);
  return P.cols.findIndex(c => d >= c.ini && d <= c.fim);
}
const qsDiaDe = (it, P) => { const ini = it.comeca || it.data; return it.data <= P.fim ? it.data : ini > P.ini ? ini : P.ini; };
/* As vezes futuras das rotinas além da janela normal do Rastro (só no mês e no ano). */
function qsFuturas(P, tem) {
  const out = [];
  for (const t of dados.tarefas) {
    if (t.ativo === false || t.privada || !t.recorrencia || t.recorrencia === 'nenhuma') continue;
    const f = freqDaTarefa(t); if (P.m === 'ano' && (f === 'diaria' || f === 'semanal')) continue;
    for (const d of ocorrencias(t, P.ini, P.fim)) {
      const chave = `t:${t.id}:${d}`; if (d <= hoje() || tem.has(chave)) continue;
      const fim = prazoDe(t, d); out.push({ chave, tarefa: t, data: fim || d, comeca: fim ? d : null, titulo: t.titulo, sit: 'afazer', resps: respsT(t), futura: true });
    }
  }
  return out;
}
/* Filtro do Ano (23/12/2026, pedido dele: "todas, concluídas, a fazer, atrasadas").
   Cada post-it cai em um só, e as três somam o Todas; bloqueada conta em A fazer. */
const QS_ANOF = [['todas', 'Todas'], ['feitas', 'Concluídas'], ['afazer', 'A fazer'], ['atrasadas', 'Atrasadas']];
const qsAnoTipo = i => i.sit === 'feito' ? 'feitas' : atrasado(i) ? 'atrasadas' : 'afazer';
/* Pesquisa do quadro (28/12/2026, pedido dele: "um filtro para digitar o nome da
   tarefa"): só pelo que se lê no post-it — nome, nº ou código —, sem ligar para
   acento nem maiúscula. Vale para o período e as pessoas que estão na tela. */
function qsBate(it, q) {
  const n = limpo(q).replace(/^#/, '');
  if (/^\d+$/.test(n) && String(numDe(it) || '') === n) return true;
  const txt = norm([it.titulo, it.tarefa?.codigo, QS_CLAUDE[it.tarefa?.claude?.tipo]?.[0]].filter(Boolean).join(' '));
  return norm(n).split(/\s+/).every(p => txt.includes(p));
}
function painelSemana() {
  const q = limpo(est.qsBusca); let achou = 0;
  const P = qsPer(), sem = P.m === 'semana', ano = P.m === 'ano', H = hoje(), atual = H >= P.ini && H <= P.fim;
  const nCol = P.cols.length + (ano ? 0 : 2);
  const todos = todosItens(), base = todos.filter(i => !i.privada);
  if (!sem) base.push(...qsFuturas(P, new Set(todos.map(i => i.chave))));
  const fer = c => sem ? todos.find(i => i.origem === 'dp-feriado' && i.data === c.ini) : null;
  const passa = it => {
    if (it.origem === 'dp-feriado' || (it.auto && !est.qsApp)) return false;
    const f = it.tarefa ? freqDaTarefa(it.tarefa) : null;
    if (ano) return f !== 'diaria' && f !== 'semanal';
    return f === 'diaria' ? (sem ? est.qsDia : est.qsMDia) : f === 'semanal' ? sem || est.qsMSem : true;
  };
  /* Quem aparece (23/12/2026, pedido dele: "talvez eu quero que apareça só uma"):
     '' = os três da parede · 'todos' = a equipe · id = só aquela pessoa. */
  const equipe = pessoasAtivas().slice().sort((a, b) => (QS_PAREDE.indexOf(a.id) + 1 || 9) - (QS_PAREDE.indexOf(b.id) + 1 || 9));
  const so = equipe.find(p => p.id === est.qsPes), pes = so ? [so] : est.qsPes === 'todos' ? equipe : equipe.filter(p => QS_PAREDE.includes(p.id));
  const dd = d => (sem ? SEMANA[dataDe(d).getDay()].slice(0, 3).toLowerCase() + ' ' : '') + brCurto(d);
  const nota = (it, pid, vezes = 1) => {
    const n = numDe(it), rep = qsRep(it), atr = atrasado(it), cod = it.tarefa?.codigo, st = setorDe(it.tarefa?.setor), pac = it.tarefa?.pacote?.etapa === 'conferir';
    const topo = cod || n || temPop(it.tarefa) ? `<span class="qs-cod">${cod ? `<i style="background:${st?.cor || '#51534A'};color:${st?.tx || '#fff'}">${esc(cod)}</i>` : ''}${n && !ano ? `<em>#${n}</em>` : ''}${temPop(it.tarefa) ? '<span class="qs-pop" title="Tem POP">📘 POP</span>' : ''}</span>` : '';
    const pe = vezes > 1 ? `${it.sit === 'feito' ? '✓ ' : ''}${vezes} vezes`
      : it.sit === 'feito' ? '✓ ' + (it.feitaEm ? dd(it.feitaEm) : 'feito')
      : it.sit === 'bloqueado' ? '🔒 ' + esc(it.bloq?.motivo || 'sem motivo') + (it.bloq?.quem ? ` · aguarda ${esc(primNome(it.bloq.quem))}` : '')
      : [it.sit === 'fazendo' ? '▶ em andamento' : '', atr ? 'venceu ' + brCurto(it.data) : it.data > P.fim ? 'até ' + brCurto(it.data) : ano || P.m === 'mes' || (sem && it.data > addDias(P.ini, 4)) ? dd(it.data) : '', it.acumuladas?.length ? `⧉ ${it.acumuladas.length + 1} acumuladas` : ''].filter(Boolean).join(' · ');
    /* Caixinha no canto conclui (desmarcar reabre) e o cadeado pequeno bloqueia
       (23/12/2026, pedido dele: "cria só o checkbox para concluir"). */
    const feito = it.sit === 'feito', bq = it.sit === 'bloqueado';
    const acs = it.futura || vezes > 1 ? '' : `<span class="qs-acs"><button type="button" class="qs-ck${feito ? ' on' : ''}" role="checkbox" aria-checked="${feito}" data-qsac="${feito ? 'abrir' : 'feito'}" title="${feito ? 'Desmarcar: volta para a fazer' : pac ? 'Conferido: passa para o Lincoln lançar' : 'Concluir: vai para Feito'}" aria-label="${feito ? 'Reabrir' : 'Concluir'} ${esc(it.titulo)}">${feito ? '✓' : ''}</button>${feito ? '' : `<button type="button" class="qs-bq" data-qsac="${bq ? 'abrir' : 'bloquear'}" title="${bq ? 'Liberar: tirar de Bloqueado' : 'Bloquear: pergunta o motivo'}" aria-label="${bq ? 'Liberar' : 'Bloquear'} ${esc(it.titulo)}">${bq ? '🔓' : '🔒'}</button>`}</span>`;
    return `<div class="qs-n f-${it.auto ? 'app' : rep ? freqDaTarefa(it.tarefa) || 'mensal' : 'avulsa'}${atr ? ' atr' : ''}${it.sit === 'feito' ? ' ok' : ''}" ${it.futura || vezes > 1 ? `data-rot="${esc(it.tarefa.id)}"` : `draggable="true" data-item="${esc(it.chave)}" data-qspid="${esc(pid)}"`} role="button" tabindex="0" title="${esc(it.titulo)}">${acs}${topo}<b>${esc(it.titulo)}</b>${!ano && suporteDe(it.tarefa) ? `<small class="qs-sup">🤝 Suporte: ${esc(primNome(it.tarefa.suporte_id))}</small>` : ''}${pe ? `<small>${pe}</small>` : ''}</div>`;
  };
  const pilha = (l, pid, junta = !sem) => {
    const g = new Map(), rt = new Map(), out = [];
    for (const it of l) {
      const k = it.tarefa?.claude?.tipo; if (QS_CLAUDE[k]) { g.set(k, (g.get(k) || 0) + 1); continue; }
      const f = junta && qsRep(it) && it.sit !== 'bloqueado' ? freqDaTarefa(it.tarefa) : '';
      if (f === 'diaria' || f === 'semanal') { const x = rt.get(it.tarefa.id); if (x) { x.v++; continue; } const o = { it, v: 1 }; rt.set(it.tarefa.id, o); out.push(o); } else out.push({ it, v: 1 });
    }
    return [...g].map(([k, n]) => `<div class="qs-n f-avulsa" role="button" tabindex="0" data-visao="${QS_CLAUDE[k][1]}" title="Abrir a aba"><b>${QS_CLAUDE[k][0]}</b><small>${n} ${QS_CLAUDE[k][2]}${n > 1 ? 's' : ''} ›</small></div>`).join('')
      + out.map(o => nota(o.it, pid, o.v)).join('');
  };
  const ord = (a, b) => ((a.sit === 'feito') - (b.sit === 'feito')) || (atrasado(b) - atrasado(a)) || (sem ? 0 : a.data.localeCompare(b.data)) || (a.tarefa?.lembrete_hora || '99').localeCompare(b.tarefa?.lembrete_hora || '99') || a.titulo.localeCompare(b.titulo, 'pt-BR');
  // a que acabou de ser concluída fica em cima no Feito
  const quandoFez = (i, pid) => String((estadoDe(`p:${i.chave}:${pid}`) || estadoDe(i.chave) || (qsRep(i) ? null : i.tarefa))?.atualizado_em || '');
  /* Mês detalhado (23/12/2026, pedido dele: "deixa esse da semana 1, 2, 3 e 4 e cria
     por mês detalhado", com os dias): dentro de cada
     semana, uma faixa por dia; o fim de semana só aparece se tiver tarefa. */
  const porDia = (its, c, p) => {
    const out = [];
    for (let d = c.ini; d <= c.fim; d = addDias(d, 1)) {
      const w = dataDe(d).getDay(), l = its.filter(i => qsDiaDe(i, P) === d), f = todos.find(i => i.origem === 'dp-feriado' && i.data === d);
      if ((w === 0 || w === 6) && !l.length) continue;
      out.push(`<div class="qs-dd${d === H ? ' hj' : ''}${l.length ? '' : ' vz'}" data-qsdia="${d}"><div class="qs-dt"><b>${SEMANA[w].slice(0, 3).toUpperCase()} ${d.slice(8, 10)}</b>${f ? `<em>${esc(f.titulo.replace(/^Feriado:\s*/, ''))}</em>` : d === H ? '<em>hoje</em>' : ''}<button type="button" class="qs-mais" data-qsnova="${d}" data-pid="${esc(p.id)}" title="Nova tarefa neste dia" aria-label="Nova tarefa para ${esc(p.nome)} em ${brCurto(d)}">+</button></div>${pilha(l, p.id, false)}</div>`);
    }
    return out.join('');
  };
  const anoF = ano && QS_ANOF.some(([k]) => k === est.qsAnoF) ? est.qsAnoF : 'todas', anoN = { todas: 0, feitas: 0, afazer: 0, atrasadas: 0 };
  const linhas = pes.map(p => {
    const l = unicos(base.filter(i => i.resps.includes(p.id)).map(i => i.futura ? i : paraPessoa(i, p.id))).filter(i => passa(i) && (!q || qsBate(i, q)));
    const ab = l.filter(i => (ano || i.sit !== 'bloqueado') && i.sit !== 'feito');
    const velhas = atual ? ab.filter(i => i.data < P.ini && i.sit !== 'bloqueado').sort((a, b) => a.data.localeCompare(b.data)) : [];
    const aberta = (q || est.qsAtr === p.id) && velhas.length;   // pesquisando, as atrasadas já vêm abertas
    const bloq = l.filter(i => i.sit === 'bloqueado'), feitas = l.filter(i => i.sit === 'feito');
    const ok = feitas.filter(i => (i.feitaEm || '') >= P.ini && (i.feitaEm || '') <= P.fim).sort((a, b) => b.feitaEm.localeCompare(a.feitaEm) || quandoFez(b, p.id).localeCompare(quandoFez(a, p.id)));
    const doAno = ano ? [...ab, ...feitas].filter(x => qsCol(x, P) >= 0) : [];
    for (const x of doAno) { anoN.todas++; anoN[qsAnoTipo(x)]++; }
    const naCol = i => (ano ? doAno.filter(x => anoF === 'todas' || qsAnoTipo(x) === anoF) : ab).filter(x => qsCol(x, P) === i).sort(ord);
    const corta = (lst, k, txt) => { const id = `${p.id}|${k}`, tudo = !!q || est.qsOk === id; return pilha(tudo ? lst : lst.slice(0, 5), p.id) + (!q && lst.length > 5 ? `<button type="button" class="qs-okm" data-qsok="${esc(id)}">${tudo ? 'Mostrar menos' : `+ ${lst.length - 5} ${txt}`}</button>` : ''); };
    if (q) {
      const n = velhas.length + (ano ? 0 : bloq.length + ok.length) + P.cols.reduce((t, c, i) => t + naCol(i).length, 0);
      achou += n; if (!n) return '';   // quem não tem nada com esse nome sai do quadro
    }
    return `<tr><td class="qs-p"><b>${esc((p.nome || '').split(' ')[0])}</b>${velhas.length ? `<button type="button" class="qs-atr" data-qsatr="${esc(p.id)}" aria-expanded="${!!aberta}">${velhas.length} atrasada${velhas.length > 1 ? 's' : ''} ${aberta ? '▴' : '▾'}</button>` : ''}</td>
      ${P.cols.map((c, i) => { const it = naCol(i), dn = H >= c.ini && H <= c.fim ? H : c.ini; return `<td class="qs-c${H >= c.ini && H <= c.fim ? ' hj' : ''}${fer(c) ? ' fer' : ''}" data-qsc="${i}" data-qsp="${esc(p.id)}">${P.m === 'mesd' ? porDia(it, c, p) : `${ano ? corta(it, i, 'tarefas') : pilha(it, p.id)}<button type="button" class="qs-mais" data-qsnova="${dn}" data-pid="${esc(p.id)}" title="Nova tarefa aqui" aria-label="Nova tarefa para ${esc(p.nome)} em ${esc(c.nome)}">+</button>`}</td>`; }).join('')}
      ${ano ? '' : `<td class="qs-c bq" data-qsc="bloqueado" data-qsp="${esc(p.id)}">${pilha(bloq, p.id)}</td><td class="qs-c ft" data-qsc="feito" data-qsp="${esc(p.id)}">${corta(ok, 'ok', 'feitas')}</td>`}</tr>
      ${aberta ? `<tr class="qs-velhas"><td colspan="${nCol + 1}"><small>Atrasadas de antes · arraste para quando vai ser feita, ou conclua</small><div>${pilha(velhas, p.id)}</div></td></tr>` : ''}`;
  }).join('');
  const sw = (k, txt) => `<button type="button" class="cr-chip" data-smt="${k}" aria-pressed="${!!est[k]}">${est[k] ? '☑' : '☐'} ${txt}</button>`;
  return `<div class="qs m-${P.m}">
    <div class="qs-top"><span class="qs-modo" role="group" aria-label="Período">${[['semana', 'Semana'], ['mes', 'Mês'], ['mesd', 'Mês detalhado'], ['ano', 'Ano']].map(([k, n]) => `<button type="button" data-qsmodo="${k}" aria-pressed="${P.m === k}">${n}</button>`).join('')}</span>
      <button type="button" class="btn mini" data-qsnav="-1" aria-label="Período anterior">‹</button><b>${P.nome}</b><button type="button" class="btn mini" data-qsnav="1" aria-label="Próximo período">›</button>
      ${atual ? '' : `<button type="button" class="btn mini" data-qsnav="0">Voltar para hoje</button>`}<span class="qs-esp"></span>${ano ? '' : sem ? sw('qsDia', 'Diárias') : sw('qsMDia', 'Diárias') + sw('qsMSem', 'Semanais')}${sw('qsApp', 'Do app')}</div>
    <div class="qs-top qs-quem" role="group" aria-label="Quem aparece">${[['', 'Quadro da parede'], ['todos', 'Todos'], ...equipe.map(p => [p.id, (p.nome || '').split(' ')[0]])].map(([k, n]) => `<button type="button" class="cr-chip" data-qspes="${esc(k)}" aria-pressed="${(so ? so.id : est.qsPes === 'todos' ? 'todos' : '') === k}">${esc(n)}</button>`).join('')}<span class="qs-esp"></span>${q ? `<span class="qs-achou" role="status">${achou} encontrada${achou === 1 ? '' : 's'}</span>` : ''}<input type="search" id="qsBusca" class="cr-busca" placeholder="🔍 Digite o nome da tarefa" value="${esc(est.qsBusca)}" aria-label="Pesquisar tarefa pelo nome, número ou código" autocomplete="off"></div>
    ${ano ? `<div class="qs-top qs-anof" role="group" aria-label="Mostrar no ano">${QS_ANOF.map(([k, n]) => `<button type="button" class="cr-chip an-${k}" data-qsanof="${k}" aria-pressed="${anoF === k}">${n} <b>${anoN[k]}</b></button>`).join('')}</div>` : ''}
    <div class="qs-rol"><table class="qs-t"><thead><tr><th class="qs-p"></th>${P.cols.map(c => { const hj = H >= c.ini && H <= c.fim, f = fer(c); return `<th class="${hj ? 'hj' : ''}">${c.nome}<small>${[c.sub, hj ? (sem ? 'hoje' : 'agora') : '', f ? esc(f.titulo.replace(/^Feriado:\s*/, '')) : ''].filter(Boolean).join(' · ')}</small></th>`; }).join('')}${ano ? '' : '<th class="bq">BLOQUEADO</th><th class="ft">FEITO</th>'}</tr></thead><tbody>${linhas || (q ? `<tr><td class="qs-nada" colspan="${nCol + 1}"><b>Nenhuma tarefa com "${esc(q)}" aqui.</b><br>Tente outra palavra, toque em Todos ou troque para Mês ou Ano.</td></tr>` : '')}</tbody></table></div>
    <p class="cr-sub">${[['diaria', 'Diária'], ['semanal', 'Semanal'], ['mensal', 'Mensal'], ['avulsa', 'Avulsa (não repete)'], ['outras', 'Trimestral, semestral, anual'], ...(est.qsApp ? [['app', 'Do app']] : [])].filter(([k]) => !ano || (k !== 'diaria' && k !== 'semanal')).map(([k, t]) => `<span class="qs-l f-${k}"></span> ${t}`).join(' ')} <span class="qs-l atr"></span> Borda vermelha: atrasada</p>
    <p class="cr-sub">${ano ? 'Diárias e semanais não aparecem no ano. ' : ''}Marque a caixinha para concluir; o 🔒 bloqueia e pergunta o motivo. Toque no post-it para abrir a tarefa; no computador, arraste para mudar a data ou a pessoa.</p>
  </div>`;
}
/* 🔒 do post-it (23/12/2026, pedido dele): só pergunta o motivo e já vai para Bloqueado. */
function qsBloquear(it) {
  const d = dialogo();
  d.innerHTML = `<form method="dialog" id="qsBqForm"><h3>🔒 Por que está bloqueada?</h3><p class="cr-dlg-orig">${esc(it.titulo)}</p>
    <div class="grade"><label class="campo plena">Motivo<input type="text" id="qsBqMot" maxlength="200" autocomplete="off" placeholder="Ex.: aguardando a oficina devolver as motos"></label>
    <label class="campo plena">Aguardando alguém da equipe? (opcional)<select id="qsBqQuem"><option value="">Não</option>${pessoasAtivas().map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('')}</select></label></div>
    <p class="cr-erro" id="qsBqErro" hidden>Escreva o motivo.</p>
    <div class="barra entre"><button type="button" class="btn" id="qsBqNao">Cancelar</button><button type="submit" class="btn principal">🔒 Bloquear</button></div></form>`;
  d.showModal(); $('qsBqMot').focus();
  $('qsBqNao').onclick = () => d.close();
  $('qsBqForm').onsubmit = async ev => {
    ev.preventDefault();
    const motivo = limpo($('qsBqMot').value), quem = $('qsBqQuem').value || null;
    if (!motivo) { $('qsBqErro').hidden = false; $('qsBqMot').focus(); return; }
    d.close();
    comentar(it, motivo, 'bloqueio').then(e => { if (e) console.warn('[Rastro] motivo do bloqueio não foi para os comentários', e); else avisar(); });
    await mudar(it, { sit: 'bloqueado', bloq: { motivo, quem, cobrar: addDias(hoje(), 3) } });
    desenhar();
  };
}
async function qsSoltar(chave, de, col, para, dia = null) {
  const it0 = todosItens().find(x => x.chave === chave); if (!it0) return;
  const it = paraPessoa(it0, de), t = it0.tarefa, avulsa = !it0.auto && !qsRep(it0);
  const parte = it0.multi ? { parte: de } : {}, P = qsPer();
  if (para !== de) {
    if (!avulsa || it0.multi) return alert('Só dá para passar para outra pessoa, por aqui, a tarefa que não repete e tem um responsável só. Nas outras, abra a tarefa e troque o responsável.');
    if (!confirm(`Passar "${it0.titulo}" de ${primNome(de)} para ${primNome(para)}?`)) return;
  }
  const resp = para !== de ? { resp: para } : {};
  if (col === 'bloqueado') {
    if (it.sit === 'bloqueado') return para !== de ? mudar(it0, resp) : undefined;
    if (para !== de) await mudar(it0, resp);
    const novo = todosItens().find(x => x.chave === chave); return novo && qsBloquear(novo);
  }
  if (col === 'feito') {
    if (it.sit === 'feito') return para !== de ? mudar(it0, resp) : undefined;
    if (t?.pacote?.etapa === 'conferir') return pacotePronto(it0);   // pacote da Laís: conferido passa para o Lincoln
    return mudar(it0, { sit: 'feito', foco: true, ...parte, ...resp });
  }
  const volta = it.sit === 'feito' || it.sit === 'bloqueado';
  if (!avulsa) {
    if (volta) return mudar(it0, { sit: 'afazer', ...parte });
    if (qsCol(it, P) !== Number(col)) alert(it0.auto ? 'Esta vem sozinha de outra área do app: a data muda lá.' : 'Esta é uma rotina: o dia dela muda abrindo a tarefa.');
    return;
  }
  /* Mesma coluna: a data fica. Semana do mês: mantém o dia da semana; mês: o mesmo dia. */
  const c = P.cols[col], fica = t.data >= c.ini && t.data <= c.fim;
  let nova = c.ini;
  if (dia) nova = dia;
  else if (fica) nova = t.data;
  else if (P.m === 'mes' || P.m === 'mesd') { while (dataDe(nova).getDay() !== (dataDe(t.data).getDay() || 1) && nova < c.fim) nova = addDias(nova, 1); nova = diaUtil(nova) <= c.fim ? diaUtil(nova) : c.fim; }
  else if (P.m === 'ano') { const x = c.ini.slice(0, 8) + t.data.slice(8); nova = x > c.fim ? c.fim : x; if (diaUtil(nova) <= c.fim) nova = diaUtil(nova); }
  if (nova === t.data && !volta && para === de) return;
  if (volta || para !== de) await mudar(it0, { ...(volta ? { sit: 'afazer' } : {}), ...(volta ? parte : {}), ...resp });
  const at = dados.tarefas.find(x => x.id === t.id) || t;
  if (at.data !== nova) recado(await gravar('cron_tarefas', 'id', { ...at, data: nova, ...(nova > hoje() && at.foco_em ? { foco_em: null } : {}) }));
}
function ligarSemana() {
  const r = alvo.querySelector('.qs'); if (!r) return;
  /* Ano: abre no mês atual e guarda a rolagem (a tela se redesenha a cada 30 s). */
  const rol = r.querySelector('.qs-rol'), P0 = qsPer(), kSx = P0.m + P0.ini;
  if (est.qsSx?.k !== kSx) { const hj = r.querySelector('th.hj'), pp = r.querySelector('th.qs-p'); est.qsSx = { k: kSx, x: P0.m === 'ano' && hj ? Math.max(0, hj.offsetLeft - pp.offsetWidth - 2 * hj.offsetWidth) : 0 }; }
  rol.scrollLeft = est.qsSx.x; rol.onscroll = () => { est.qsSx.x = rol.scrollLeft; };
  r.querySelectorAll('[data-qsnav]').forEach(b => b.onclick = () => {
    const n = +b.dataset.qsnav, m = qsModo();
    est.qsRef = !n ? '' : m === 'semana' ? addDias(qsSeg(), 7 * n) : m === 'mes' || m === 'mesd' ? addMeses(qsRef().slice(0, 8) + '01', n) : `${Number(qsRef().slice(0, 4)) + n}-01-01`;
    desenhar();
  });
  const bu = $('qsBusca'); let tmBu = null;
  if (bu) {
    const vai = () => { clearTimeout(tmBu); tmBu = setTimeout(() => {
      if (!bu.isConnected) return;   // a tela já se redesenhou com o que foi digitado
      const pos = bu.selectionStart, foco = document.activeElement === bu; desenhar();
      const b = $('qsBusca'); if (b && foco) { b.focus(); try { b.setSelectionRange(pos, pos); } catch {} }
    }, 250); };
    bu.oninput = e => { est.qsBusca = bu.value; if (!e.isComposing) vai(); };
    bu.addEventListener('compositionend', () => { est.qsBusca = bu.value; vai(); });   // acento no celular
  }
  r.querySelectorAll('[data-qspes]').forEach(b => b.onclick = () => { est.qsPes = b.dataset.qspes; est.qsAtr = est.qsOk = ''; gravarLocal('gr.cronograma.qsPes', est.qsPes); desenhar(); });
  r.querySelectorAll('[data-qsanof]').forEach(b => b.onclick = () => { est.qsAnoF = b.dataset.qsanof; est.qsOk = ''; gravarLocal('gr.cronograma.qsAnoF', est.qsAnoF); desenhar(); });
  r.querySelectorAll('[data-qsmodo]').forEach(b => b.onclick = () => {
    // volta para o hoje se ele está dentro do período que estava na tela
    const P = qsPer(); if (hoje() >= P.ini && hoje() <= P.fim) est.qsRef = '';
    est.qsModo = b.dataset.qsmodo; est.qsAtr = est.qsOk = ''; gravarLocal('gr.cronograma.qsModo', est.qsModo); desenhar();
  });
  r.querySelectorAll('[data-qsac]').forEach(b => b.onclick = ev => {
    ev.preventDefault(); ev.stopPropagation();
    const n = b.closest('.qs-n'), it = todosItens().find(x => x.chave === n.dataset.item), pid = n.dataset.qspid, ac = b.dataset.qsac;
    if (!it) return;
    if (ac === 'bloquear') return qsBloquear(it);
    r.querySelectorAll('[data-qsac]').forEach(x => { x.disabled = true; });
    if (ac === 'feito') return qsSoltar(it.chave, pid, 'feito', pid).finally(() => desenhar());
    return mudar(it, { sit: 'afazer', ...(it.multi ? { parte: pid } : {}) }).finally(() => desenhar());
  });
  gravarLocal('gr.cronograma.qsDia', !!est.qsDia);
  r.querySelectorAll('[data-qsok]').forEach(b => b.onclick = () => { est.qsOk = est.qsOk === b.dataset.qsok ? '' : b.dataset.qsok; desenhar(); });
  r.querySelectorAll('[data-qsatr]').forEach(b => b.onclick = () => { est.qsAtr = est.qsAtr === b.dataset.qsatr ? '' : b.dataset.qsatr; desenhar(); });
  r.querySelectorAll('[data-qsnova]').forEach(b => b.onclick = () => {
    est.dia = b.dataset.qsnova; abrirItem(null);
    const s = $('crRespSel'); if (s && [...s.options].some(o => o.value === b.dataset.pid)) s.value = b.dataset.pid;
    $('crTit')?.focus();
  });
  r.querySelectorAll('.qs-n').forEach(n => n.onkeydown = ev => { if (ev.target !== n) return; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); n.click(); } });
  r.querySelectorAll('.qs-n[draggable]').forEach(n => {
    n.addEventListener('dragstart', ev => { qsArr = { chave: n.dataset.item, pid: n.dataset.qspid }; n.classList.add('arrastando'); ev.dataTransfer.setData('text/plain', n.dataset.item); ev.dataTransfer.effectAllowed = 'move'; });
    n.addEventListener('dragend', () => { qsArr = null; n.classList.remove('arrastando'); r.querySelectorAll('.qs .alvo, .alvo').forEach(x => x.classList.remove('alvo')); });
  });
  r.querySelectorAll('.qs-dd').forEach(c => {
    c.addEventListener('dragover', ev => { if (!qsArr) return; ev.preventDefault(); ev.stopPropagation(); c.classList.add('alvo'); });
    c.addEventListener('dragleave', ev => { if (!c.contains(ev.relatedTarget)) c.classList.remove('alvo'); });
    c.addEventListener('drop', ev => { ev.preventDefault(); ev.stopPropagation(); const a = qsArr, td = c.closest('.qs-c'); qsArr = null; if (a) qsSoltar(a.chave, a.pid, td.dataset.qsc, td.dataset.qsp, c.dataset.qsdia).finally(() => desenhar()); });
  });
  r.querySelectorAll('.qs-c').forEach(c => {
    c.addEventListener('dragover', ev => { if (!qsArr) return; ev.preventDefault(); c.classList.add('alvo'); });
    c.addEventListener('dragleave', ev => { if (!c.contains(ev.relatedTarget)) c.classList.remove('alvo'); });
    c.addEventListener('drop', ev => { ev.preventDefault(); c.classList.remove('alvo'); const a = qsArr; qsArr = null; if (a) qsSoltar(a.chave, a.pid, c.dataset.qsc, c.dataset.qsp).finally(() => desenhar()); });
  });
}
/* Itens de um dia do calendário (o vencimento, o "Começa:" e o "Cobrar:"). */
function itensDoDia(dia) {
  const l = [];
  for (const it of filtrados()) {
    if (it.data === dia) l.push(it);
    if (it.comeca && it.comeca !== it.data && it.sit !== 'feito' && it.comeca === dia) l.push({ ...it, inicio: true });
    if (it.sit === 'bloqueado' && it.bloq?.cobrar && it.bloq.cobrar !== it.data && it.bloq.cobrar === dia) l.push({ ...it, cobrar: true });
  }
  return l.sort(ordemItens);
}
const livreFoco = it => it.sit !== 'feito' && it.sit !== 'bloqueado' && !it.focoEm;

/* Atalho "+N tarefas" (12/11/2026, pedido dele): tocar no "+9 tarefas" do
   calendário abre a lista do dia já com os botões do Foco do dia — um toque
   em Agora / Em seguida / Rápido / Por último manda a tarefa para o foco,
   sem abrir tarefa por tarefa. "Mandar todas" envia as que faltam como
   "Por último". A janela fica aberta e vai marcando o que já foi. */
function abrirAtalhoDia(dia) {
  const d = dialogo();
  const desenharAt = () => {
    const l = itensDoDia(dia);
    const vistos = new Set();
    const abertas = l.filter(it => it.sit !== 'feito' && !vistos.has(it.chave) && vistos.add(it.chave));
    const feitas = l.filter(it => it.sit === 'feito').length;
    const livres = abertas.filter(livreFoco);
    const linhaAt = it => {
      const r = rotuloData(it);
      const dir = it.sit === 'bloqueado' ? '<span class="cr-nofoco" style="color:#BA7517">🔒 bloqueada</span>'
        : it.focoEm ? `<span class="cr-nofoco">🎯 no foco</span><span class="cr-ac" role="button" tabindex="0" data-at="tirar" data-alvo="${esc(it.chave)}">Tirar</span>`
        : botoesFoco(it).replace(/data-acao=/g, 'data-at=');
      return `<div class="cr-at-lin${it.focoEm ? ' ok' : ''}">
        <span class="cr-barra" style="background:${areaDe(it.area).cor}"></span>
        <span class="cr-at-txt" role="button" tabindex="0" data-abrir="${esc(it.chave)}" title="Abrir a tarefa"><b>${numDe(it) ? `<span class="cr-num">#${numDe(it)}</span> ` : ''}${it.cobrar ? 'Cobrar: ' : ''}${it.inicio ? 'Começa: ' : ''}${seloPriv(it)}${esc(it.titulo)}</b>
          <small>${tagOrigem(it)} · ${esc(nomesDe(it.resps) || 'sem responsável')} · <span class="cr-data ${r.cls}">${esc(r.txt)}</span></small></span>
        <span class="cr-at-dir">${dir}</span></div>`;
    };
    d.innerHTML = `<form method="dialog" class="cr-at">
      <h3 style="margin:0 0 2px">🎯 Mandar para o Foco do dia</h3>
      <p class="cr-dlg-orig">${SEMANA[dataDe(dia).getDay()]}, ${brCurto(dia)} · ${abertas.length} ${abertas.length === 1 ? 'tarefa aberta' : 'tarefas abertas'}${feitas ? ` · ${feitas} concluída${feitas === 1 ? '' : 's'}` : ''}</p>
      <p class="dc-sem" style="margin:0 0 8px">Um toque na cor manda a tarefa para o foco: <b>Agora</b> importante e urgente (até 2) · <b>Em seguida</b> importante · <b>Rápido</b> simples · <b>Por último</b> o resto.</p>
      ${livres.length > 1 ? `<div class="barra" style="margin-bottom:8px"><button type="button" class="btn" id="crAtTodas">🎯 Mandar as ${livres.length} como "Por último"</button></div>` : ''}
      <div class="cr-at-lista">${abertas.length ? abertas.map(linhaAt).join('') : '<p class="cr-vazio">Nada aberto neste dia.</p>'}</div>
      <div class="barra entre" style="margin-top:10px"><span class="dc-sem">Toque no nome para abrir a tarefa.</span><button class="btn principal" value="ok">Fechar</button></div>
    </form>`;
    d.querySelectorAll('[data-at]').forEach(b => {
      const ir = async ev => {
        ev.preventDefault(); ev.stopPropagation();
        const ac = b.dataset.at;
        if (ac === 'cheio') return alert('As 2 vagas de "Fazer agora" já estão ocupadas. Conclua uma ou escolha outra cor.');
        const it = todosItens().find(x => x.chave === b.dataset.alvo);
        if (!it) return;
        const p = ac === 'tirar' ? mudar(it, { foco: false })
          : mudar(it, { sit: it.sit === 'feito' ? 'afazer' : it.sit, foco: true, prio: ac.slice(5) });
        desenharAt(); await p; if (d.open) desenharAt();
      };
      b.onclick = ir;
      b.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') ir(ev); };
    });
    d.querySelectorAll('[data-abrir]').forEach(b => {
      b.onclick = () => abrirTarefa(b.dataset.abrir);
      b.onkeydown = ev => { if (ev.key === 'Enter') abrirTarefa(b.dataset.abrir); };
    });
    if ($('crAtTodas')) $('crAtTodas').onclick = async () => {
      const ps = livres.map(x => todosItens().find(y => y.chave === x.chave)).filter(Boolean)
        .map(it => mudar(it, { sit: it.sit, foco: true, prio: 'ultimo' }));
      desenharAt(); await Promise.all(ps); if (d.open) desenharAt();
    };
  };
  desenharAt();
  if (!d.open) d.showModal();
}


/* ---------------- Anomalias (01/12/2026, pedido dele) ----------------
   "Retire a Reunião e crie uma de anomalias aonde iremos registrar e depois
   trabalhar em cima." Anomalia é tudo que atrapalha ou dificulta o trabalho.
   Registrar: o que aconteceu + área + local (quem e quando entram sozinhos);
   também pelo QR code sem login (anomalia.html → cron_anomalia_publica).
   Trabalhar: "Criar ação" lança uma tarefa no Rastro (responsável, prazo e,
   se quiser, já no Foco do dia) e a anomalia fica "Tratando"; quando a ação
   é concluída, o cartão pede para confirmar "Resolvida". Bloquear uma tarefa
   pode registrar a anomalia junto. Banco: cron_anomalias (supabase/anomalias.sql). */
/* ---------------- Junção com o Vistorias (09/12/2026) ----------------
   Pedido dele: "vamos fazer uma junção e eliminar um módulo". A área Vistorias
   e Segurança saiu da tela inicial; Anomalias e Antes e Depois vieram para o
   Rastro e ficou "somente o anomalias do vistoria" (a aba Anomalias antiga,
   cron_anomalias, e o QR sem login saíram; as 4 que havia foram copiadas para
   vistorias.anomalias_relatorios). As telas são as do Vistorias, numa moldura
   própria (vistorias/?emb=rastro) que fica FORA do que o Rastro redesenha —
   senão cada atualização recarregaria a moldura e perderia o que se digitou. */
const podeVist = () => acesso.admin || (acesso.modulos || []).includes('vistorias');
const VIS_VIST = {
  anomalias: { aba: 'an', ini: 'vsAnAberto', chips: [['vsAnAberto', 'Em aberto'], ['vsAnNovo', '+ Novo apontamento'], ['vsAnHist', 'Histórico']] },
  antesdepois: { aba: 'ad', ini: 'vsAdAberto', chips: [['vsAdAberto', 'Em aberto'], ['vsAdNovo', '+ Novo registro'], ['vsAdFechados', 'Fechados'], ['vsAdHist', 'Histórico']] },
};
const vsTela = { anomalias: null, antesdepois: null };
let vsMold = null;
const vsProntas = { anomalias: null, antesdepois: null }, vsPend = {};
function chipsVist() {
  const v = VIS_VIST[est.visao]; if (!v) return '';
  if (!podeVist()) return '<p class="dica">Esta aba é do Vistorias. Peça ao administrador a liberação "Vistorias".</p>';
  const atual = vsTela[est.visao] || v.ini;
  return `<div class="cr-sub-seg">${v.chips.map(([t, n]) => `<button type="button" class="cr-chip" data-vstela="${t}" aria-pressed="${t === atual}">${esc(n)}</button>`).join('')}</div>`;
}
function irVist(qual, tela) {
  vsTela[qual] = tela;
  const w = vsProntas[qual];
  if (w) { try { w.vsIr && w.vsIr(tela); } catch (e) { console.warn('[Rastro] vistorias', e); } }
  else vsPend[qual] = tela;
}
window.vistEmbPronta = (emb, w) => {
  const qual = Object.keys(VIS_VIST).find(k => vsMold?.querySelector(`[data-vsmold="${k}"]`)?.contentWindow === w);
  if (!qual) return;
  vsProntas[qual] = w;
  irVist(qual, vsPend[qual] || vsTela[qual] || VIS_VIST[qual].ini);
};
function mostrarMoldVist() {
  const v = VIS_VIST[est.visao];
  if (!v || !podeVist()) { if (vsMold) vsMold.hidden = true; return; }
  if (!vsMold) {
    vsMold = document.createElement('div');
    vsMold.className = 'cr-vs-mold';
    vsMold.innerHTML = Object.keys(VIS_VIST).map(k => `<iframe data-vsmold="${k}" title="${k === 'anomalias' ? 'Anomalias' : 'Antes e Depois'}" hidden></iframe>`).join('');
    alvo.after(vsMold);
  }
  vsMold.hidden = false;
  vsMold.querySelectorAll('iframe').forEach(f => {
    const on = f.dataset.vsmold === est.visao;
    f.hidden = !on;
    if (on && !f.getAttribute('src')) f.src = `vistorias/?v=${VERSAO_VIST_RASTRO}&aba=${v.aba}&emb=rastro`;
  });
  document.querySelectorAll('[data-vstela]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-vstela]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    irVist(est.visao, b.dataset.vstela);
  });
}
/* Mesma versão da moldura do SST (js/areas.js, VERSAO_VIST). */
const VERSAO_VIST_RASTRO = '25';
/* Bloquear tarefa → "Registrar também como anomalia": um relatório de 1 item
   no Vistorias (ANOM-xxx), prazo de 7 dias. */
async function registrarAnomVist({ problema, responsavel }) {
  if (!estado.cliente || !navigator.onLine) { alert('Sem internet agora. A anomalia não foi registrada — registre pela aba Anomalias quando a conexão voltar.'); return null; }
  const sc = estado.cliente.schema('vistorias');
  const { data: cods } = await sc.from('anomalias_relatorios').select('codigo').like('codigo', 'ANOM-%').then(x => x, e => ({ error: e }));
  const maior = (cods || []).reduce((m, x) => { const k = /^ANOM-(\d+)$/.exec(x.codigo || ''); return k ? Math.max(m, +k[1]) : m; }, 0);
  const uid = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  const linha = { codigo: 'ANOM-' + String(maior + 1).padStart(3, '0'), local: 'Escritório', responsavel: acesso.nome || acesso.email || '',
    data: hoje(), observacoes: 'Registrada pelo Rastro ao bloquear a tarefa.',
    itens: [{ uid, foto: '', plano: '', prazo: addDias(hoje(), 7), status: 'Aberta', fim_obs: '', fim_data: '', fim_foto: '', problema, responsavel: responsavel || '' }] };
  const { error } = await sc.from('anomalias_relatorios').insert(linha).then(x => x, e => ({ error: e }));
  if (error) { alert('Não deu para registrar a anomalia no Vistorias: ' + (error.message || 'erro')); return null; }
  return linha;
}
const VIS_TODAS = ['situacao', 'modulos', 'rotinas'];
const LOCAIS_AN = ['Lote 35 PADAP', 'Faz. Faca', 'Faz. Morro Branco', 'Faz. Três Riachos', 'Faz. Quebra Cocão', 'Escritório', 'Oficina'];
const LINK_QR_AN = 'https://sakuma-agro.github.io/gestao-rapida-pessoas/anomalia.html?k=';
const SIT_AN = {
  aberta: { nome: 'Aberta', cor: '#E24B4A', fundo: '#FCEBEB', tx: '#791F1F' },
  tratando: { nome: 'Tratando', cor: '#EF9F27', fundo: '#FAEEDA', tx: '#633806' },
  resolvida: { nome: 'Resolvida', cor: '#639922', fundo: '#EAF3DE', tx: '#27500A' },
};
const numAn = a => '#A' + String(a.numero || '').padStart(2, '0');
const tarefaDaAnom = a => a.tarefa_id ? dados.tarefas.find(t => t.id === a.tarefa_id) || null : null;
const nAnomAbertas = () => (dados.anom || []).filter(a => a.situacao === 'aberta').length;
const diasDesde = ts => Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 86400000));
async function registrarAnomalia(campos) {
  if (!estado.cliente || !navigator.onLine) { alert('Sem internet agora. Registre a anomalia quando a conexão voltar.'); return null; }
  const linha = { area: 'esc', situacao: 'aberta', origem: 'app', registrado_por_nome: acesso.nome || acesso.email || null,
    registrado_por_email: meuEmail() || null, atualizado_por: acesso.nome || acesso.email || null, ...campos };
  const { data, error } = await estado.cliente.from('cron_anomalias').insert(linha).select().single().then(x => x, e => ({ error: e }));
  if (error) { alert('Não deu para registrar a anomalia: ' + (error.message || 'erro')); return null; }
  dados.anom = [data, ...(dados.anom || [])]; salvarCache(); avisar();
  return data;
}
async function mudarAnomalia(a, campos) {
  const novo = { ...campos, atualizado_em: new Date().toISOString(), atualizado_por: acesso.nome || acesso.email || null };
  const { error } = await estado.cliente.from('cron_anomalias').update(novo).eq('id', a.id).then(x => x, e => ({ error: e }));
  if (error) { alert('Não deu para gravar: ' + (error.message || 'erro')); return false; }
  Object.assign(a, novo); salvarCache(); avisar();
  return true;
}
function anomalias() {
  const todas = dados.anom || [];
  const cont = k => todas.filter(a => a.situacao === k).length;
  const q = norm(est.busca || '');
  const l = todas.filter(a => (est.anomSit === 'todas' || (est.anomSit === 'abertas' ? a.situacao !== 'resolvida' : a.situacao === 'resolvida'))
    && (!est.area || a.area === est.area) && (!q || norm([a.descricao, a.local, a.registrado_por_nome, numAn(a)].join(' ')).includes(q)))
    .sort((x, y) => (x.situacao === 'resolvida') - (y.situacao === 'resolvida') || (x.situacao === 'tratando') - (y.situacao === 'tratando') || y.numero - x.numero);
  const cartao = a => {
    const s = SIT_AN[a.situacao] || SIT_AN.aberta, t = tarefaDaAnom(a);
    const quem = a.origem === 'qr' ? `${esc(a.registrado_por_nome || '')} <span class="cr-an-qr">via QR</span>` : esc((a.registrado_por_nome || '').split(' ')[0] || 'Escritório');
    const acao = t ? `<div class="cr-an-acao"><span>Ação:</span> ${esc(t.titulo)} · <b>${esc(nomesDe(variosDe(t) || (t.responsavel_id ? [t.responsavel_id] : [])) || 'sem responsável')}</b> · até ${esc(brCurto(t.data))}
        ${t.situacao === 'feito' ? '<span class="cr-an-ok">✓ ação concluída</span>' : t.foco_em ? ' <span class="cr-an-foco">🎯 no foco</span>' : ''}</div>` : '';
    const bts = a.situacao === 'resolvida'
      ? `<button type="button" class="btn mini" data-anreab="${a.id}">Reabrir</button>`
      : `${a.situacao === 'aberta' || (t && t.situacao === 'feito') ? `<button type="button" class="btn mini" data-anacao="${a.id}">${t ? '+ Outra ação' : '→ Criar ação'}</button>` : ''}
         <button type="button" class="btn mini${t && t.situacao === 'feito' ? ' principal' : ''}" data-anres="${a.id}">✓ Resolvida</button>`;
    return `<div class="cr-an-card" style="--ac:${s.cor}">
      <div class="cr-an-top"><b>${numAn(a)} ${esc(a.descricao)}</b></div>
      <div class="cr-an-meta">${quem} · ${esc(brCurto(String(a.criado_em).slice(0, 10)))} · ${tagArea(a.area)}${a.local ? ' · ' + esc(a.local) : ''}${a.situacao !== 'resolvida' ? ` · há ${diasDesde(a.criado_em)} ${diasDesde(a.criado_em) === 1 ? 'dia' : 'dias'}` : ''}</div>
      ${acao}
      ${a.situacao === 'resolvida' && a.solucao ? `<div class="cr-an-acao"><span>Solução:</span> ${esc(a.solucao)}</div>` : ''}
      <div class="cr-an-pe"><span class="cr-an-sit" style="background:${s.fundo};color:${s.tx}">${s.nome}${a.situacao === 'resolvida' && a.resolvida_em ? ' ' + esc(brCurto(a.resolvida_em)) : ''}</span><span class="cr-an-bts">${bts}</span></div>
    </div>`;
  };
  return `<div class="cr-anom">
    <p class="cr-anomalia">⚠ ${esc(ANOMALIA)}</p>
    <div class="cr-an-nums">
      <button type="button" data-ansit="abertas" class="a${est.anomSit === 'abertas' ? ' on' : ''}"><b>${cont('aberta')}</b>Abertas</button>
      <button type="button" data-ansit="abertas" class="t${est.anomSit === 'abertas' ? ' on' : ''}"><b>${cont('tratando')}</b>Tratando</button>
      <button type="button" data-ansit="resolvidas" class="r${est.anomSit === 'resolvidas' ? ' on' : ''}"><b>${cont('resolvida')}</b>Resolvidas <small>60 dias</small></button>
    </div>
    <form class="cr-an-nova" id="crAnForm" autocomplete="off">
      <b>+ Registrar anomalia</b>
      <textarea id="crAnTxt" rows="2" maxlength="600" placeholder="O que aconteceu? Ex.: boletins chegaram sem assinatura"></textarea>
      <div class="cr-an-linha">
        <select id="crAnArea" aria-label="Área">${Object.entries(AREAS_C).map(([k, x]) => `<option value="${k}" ${k === 'esc' ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select>
        <select id="crAnLocal" aria-label="Local"><option value="">Local (opcional)</option>${LOCAIS_AN.map(x => `<option>${esc(x)}</option>`).join('')}</select>
        <button type="submit" class="btn principal">Registrar</button>
      </div>
      <p class="cr-erro" id="crAnErro" hidden>Escreva o que aconteceu.</p>
    </form>
    <div class="cr-an-filtro">
      <button type="button" class="cr-chip" data-ansit="abertas" aria-pressed="${est.anomSit === 'abertas'}">Em aberto</button>
      <button type="button" class="cr-chip" data-ansit="resolvidas" aria-pressed="${est.anomSit === 'resolvidas'}">Resolvidas</button>
      <button type="button" class="cr-chip" data-ansit="todas" aria-pressed="${est.anomSit === 'todas'}">Todas</button>
      <input type="search" id="crAnBusca" class="cr-busca" placeholder="Pesquisar" value="${esc(est.busca)}" aria-label="Pesquisar anomalia">
      <span class="cr-cresce"></span>
      <button type="button" class="btn mini" id="crAnQr">QR code para a parede</button>
    </div>
    <div class="cr-an-lista">${l.length ? l.map(cartao).join('') : `<p class="cr-vazio">${est.anomSit === 'resolvidas' ? 'Nenhuma resolvida nos últimos 60 dias.' : 'Nenhuma anomalia em aberto. 👍'}</p>`}</div>
  </div>`;
}
function ligarAnomalias() {
  const r = alvo;
  r.querySelectorAll('[data-ansit]').forEach(b => b.onclick = () => { est.anomSit = b.dataset.ansit; desenhar(); });
  const f = $('crAnForm');
  if (f) {
    $('crAnTxt').oninput = () => { $('crAnErro').hidden = true; };
    f.onsubmit = async ev => {
      ev.preventDefault();
      const descricao = limpo($('crAnTxt').value);
      if (descricao.length < 2) { $('crAnErro').hidden = false; $('crAnTxt').focus(); return; }
      const bt = f.querySelector('button[type=submit]'); bt.disabled = true; bt.textContent = 'Registrando…';
      const a = await registrarAnomalia({ descricao, area: $('crAnArea').value, local: $('crAnLocal').value || null });
      bt.disabled = false; bt.textContent = 'Registrar';
      if (a) { est.anomSit = 'abertas'; desenhar(); }
    };
  }
  if ($('crAnBusca')) { let tm; $('crAnBusca').oninput = e => { clearTimeout(tm); tm = setTimeout(() => { est.busca = e.target.value; desenhar(); const b = $('crAnBusca'); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 300); }; }
  const acha = id => (dados.anom || []).find(a => a.id === id);
  r.querySelectorAll('[data-anacao]').forEach(b => b.onclick = () => { const a = acha(b.dataset.anacao); if (a) abrirAcaoAnomalia(a); });
  r.querySelectorAll('[data-anres]').forEach(b => b.onclick = () => { const a = acha(b.dataset.anres); if (a) abrirResolverAnomalia(a); });
  r.querySelectorAll('[data-anreab]').forEach(b => b.onclick = async () => { const a = acha(b.dataset.anreab);
    if (a && confirm('Reabrir esta anomalia?')) await mudarAnomalia(a, { situacao: tarefaDaAnom(a) && tarefaDaAnom(a).situacao !== 'feito' ? 'tratando' : 'aberta', resolvida_em: null }); });
  if ($('crAnQr')) $('crAnQr').onclick = mostrarQrAnomalia;
}
/* Criar ação: tarefa avulsa no Rastro ligada à anomalia (ir = 'anomalias'). */
function abrirAcaoAnomalia(a) {
  const d = dialogo();
  d.innerHTML = `<form method="dialog" id="crAnAcForm">
    <h3>→ Criar ação</h3>
    <p class="cr-dlg-orig">${numAn(a)} ${esc(a.descricao)}</p>
    <div class="grade">
      <label class="campo plena">O que vai ser feito<input id="crAcTit" required maxlength="160" placeholder="Ex.: chamar o técnico da impressora"></label>
      <label class="campo">Quem faz<select id="crAcResp"><option value="">Escolha</option>${pessoasAtivas().map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select></label>
      <label class="campo">Até quando<input type="date" id="crAcData" value="${addDias(hoje(), 2)}"></label>
      <label class="campo plena"><span><input type="checkbox" id="crAcFoco"> 🎯 Já mandar para o Foco do dia de hoje (Fazer em seguida)</span></label>
    </div>
    <p class="cr-erro" id="crAcErro" hidden>Escreva o que vai ser feito e escolha quem faz.</p>
    <div class="barra entre"><span class="dc-sem">A tarefa aparece na Semana e no Calendário de quem faz.</span><span class="barra">
      <button class="btn" value="cancelar" formnovalidate>Cancelar</button>
      <button type="button" class="btn principal" id="crAcOk">Criar ação</button></span></div>
  </form>`;
  d.showModal();
  $('crAcTit').focus();
  $('crAcOk').onclick = async () => {
    const titulo = limpo($('crAcTit').value), resp = $('crAcResp').value, data = $('crAcData').value || hoje();
    if (!titulo || !resp) { $('crAcErro').hidden = false; return; }
    const foco = $('crAcFoco').checked;
    if (foco && data > hoje()) { /* foco é de hoje: vale mesmo com prazo depois */ }
    const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    const base = { id, titulo, descricao: `Anomalia ${numAn(a)}: ${a.descricao}`, data, area: a.area || 'esc', recorrencia: 'nenhuma', ate: null,
      ativo: true, dias_semana: null, responsavel_id: resp, situacao: 'afazer', feita_em: null,
      criado_por: acesso.nome || acesso.email || null, privada: false, dono_email: meuEmail() || null, ir: 'anomalias', checklist: null,
      ...(foco ? { foco_em: hoje(), prioridade: 'seguida' } : {}) };
    d.close();
    const r = await gravar('cron_tarefas', 'id', base);
    recado(r);
    if (r === 'ok') await mudarAnomalia(a, { situacao: 'tratando', tarefa_id: id });
  };
}
function abrirResolverAnomalia(a) {
  const d = dialogo(), t = tarefaDaAnom(a);
  d.innerHTML = `<form method="dialog">
    <h3>✓ Anomalia resolvida</h3>
    <p class="cr-dlg-orig">${numAn(a)} ${esc(a.descricao)}</p>
    <label class="campo plena">Como foi resolvida <small class="dica">(opcional)</small><input id="crAnSol" maxlength="300" value="${esc(t && t.situacao === 'feito' ? t.titulo : '')}"></label>
    ${t && t.situacao !== 'feito' ? '<p class="dc-sem">A ação ligada a ela ainda está aberta e será marcada como concluída.</p>' : ''}
    <div class="barra entre" style="margin-top:10px"><span></span><span class="barra">
      <button class="btn" value="cancelar" formnovalidate>Cancelar</button>
      <button type="button" class="btn principal" id="crAnSolOk">Marcar resolvida</button></span></div>
  </form>`;
  d.showModal();
  $('crAnSolOk').onclick = async () => {
    const solucao = limpo($('crAnSol').value) || null;
    d.close();
    if (t && t.situacao !== 'feito') { const it = todosItens().find(x => x.tarefa?.id === t.id); if (it) await mudar(it, { sit: 'feito', todos: true }); }
    await mudarAnomalia(a, { situacao: 'resolvida', resolvida_em: hoje(), solucao });
  };
}
async function mostrarQrAnomalia() {
  let link;
  try {
    const { data: chave, error } = await estado.cliente.rpc('cron_anom_chave_qr');
    if (error || !chave) throw new Error('chave');
    link = LINK_QR_AN + chave;
  } catch { alert('Não deu para montar o QR agora. Tente de novo com internet.'); return; }
  const svg = await svgQr(link).catch(() => '');
  const d = dialogo();
  d.innerHTML = `<form method="dialog" class="cr-an-qrdlg">
    <h3>QR code de anomalias</h3>
    <p class="dc-sem">Quem apontar a câmera registra uma anomalia sem login: nome, local e o que aconteceu. Ela cai aqui como "Aberta".</p>
    <div class="cr-an-qrimg">${svg}</div>
    <p class="cr-an-link">${esc(link)}</p>
    <div class="barra entre"><span class="barra">
      <button type="button" class="btn" id="crAnQrPrint">Imprimir placa</button>
      <button type="button" class="btn" id="crAnQrZap">Enviar pelo WhatsApp</button>
      ${acesso.admin ? '<button type="button" class="btn" id="crAnQrTroca" title="O QR antigo para de funcionar">Trocar código</button>' : ''}</span>
      <button class="btn principal" value="ok">Fechar</button></div>
  </form>`;
  d.showModal();
  $('crAnQrZap').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(`*Anomalias — SAKUMA*\nAlgo atrapalhou ou dificultou o seu trabalho? Toque no link, escreva seu nome e o que aconteceu. Não precisa de login.\n${link}`), '_blank', 'noopener');
  $('crAnQrPrint').onclick = () => {
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Placa — Anomalias</title><style>
      @page{size:A4 portrait;margin:14mm}body{font-family:Arial,sans-serif;color:#1B232B;text-align:center;margin:0}
      h1{font-size:34pt;margin:8mm 0 2mm}p{font-size:16pt;margin:2mm 0;color:#51534A}.qr{width:120mm;margin:8mm auto}.qr svg{width:100%;height:auto}
      .faixa{background:#84BD00;color:#fff;font-weight:700;font-size:18pt;padding:4mm;border-radius:3mm;margin:6mm 10mm}
      .pe{margin-top:8mm}.pe img{height:14mm}</style></head><body>
      <h1>TEVE UMA ANOMALIA?</h1><p>Anomalia é tudo que atrapalha ou dificulta o seu trabalho.</p>
      <div class="qr">${svg}</div><div class="faixa">Aponte a câmera, escreva o que aconteceu e envie</div><p>Não precisa de login.</p>
      <div class="pe"><img src="${location.origin}${location.pathname.replace(/[^/]*$/, '')}img/lop-marca.png" alt="LOP"></div>
      <script>window.onload=()=>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
  };
  if ($('crAnQrTroca')) $('crAnQrTroca').onclick = async () => {
    if (!confirm('Trocar o código do QR? As placas impressas até agora PARAM de funcionar.')) return;
    const { error } = await estado.cliente.rpc('cron_anom_trocar_chave_qr').then(x => x, e => ({ error: e }));
    if (error) { alert('Não deu para trocar: ' + error.message); return; }
    d.close(); mostrarQrAnomalia();
  };
}


/* ---------------- Hoje (02/12/2026, pedido dele) ----------------
   "Tem que ser fácil. Eles precisam ver o que tem que ser feito no dia, sem
   dúvida." Não é um app de reunião: a conversa é "isso está atrasado, vamos
   fazer hoje", e um toque em "→ Hoje" põe a tarefa no bloco verde. O bloco
   "Hoje eu tenho que fazer" é o Foco do dia: na ordem da prioridade, com o
   quadradinho para marcar feito. Embaixo, fechadas ou abertas: Atrasadas,
   Próximos 7 dias, Próximos 30 dias e Bloqueadas. */
const H_LIM = 40;
/* Rotina do dia entra sozinha no Hoje (02/12/2026, pedido dele: "a rotina é o
   combinado"): vez de hoje das rotinas diárias e semanais, sem precisar do
   "→ Hoje". A reunião cuida só da exceção (atrasadas, avulsas, anomalias). */
const doHojeVale = i => i.sit !== 'bloqueado' && (i.sit !== 'feito' || (i.feitaEm || hoje()) >= hoje());
const rotinaDoDia = i => !i.auto && ['diaria', 'semanal'].includes(i.tarefa?.recorrencia) && i.data === hoje() && doHojeVale(i);
const entraHoje = i => (i.focoEm && doHojeVale(i)) || rotinaDoDia(i);
const horaDe = i => (!i.auto && i.tarefa?.lembrete_hora) ? horaCurta(i.tarefa.lembrete_hora) : '99';
/* Ordem do bloco "Hoje eu tenho que fazer" (07/12/2026, pedido dele: "quero
   poder movimentar as tarefas de hoje para cima e para baixo" e, depois,
   "coloque por horário, mas deixe maleável para alterar a ordem").
   1) O horário do lembrete manda: 07:00, 07:15, 07:30… Sem horário fica no fim,
      por prioridade e data. "Fazer agora" não pula mais para o topo — é só
      desempate entre tarefas do mesmo horário.
   2) O que ele move com as setinhas ▲▼ fica onde ele deixou, mesmo contra o
      horário. Essa ordem fica em cron_estado na chave 'ordem:hoje' (lista de
      chaves em checks), separada da ordem do Foco do dia.
   3) Tarefa que ainda não foi movida entra no lugar do horário dela no meio da
      lista montada à mão, em vez de cair no fim: a das 07:15 entra entre a das
      07:00 e a das 07:30. */
const ORDEM_HOJE = 'ordem:hoje';
const posHoje = () => { const l = estadoDe(ORDEM_HOJE)?.checks || []; return new Map(l.map((k, i) => [k, i])); };
function ordenarHoje(itens, pos = posHoje()) {
  const pf = posFoco();
  // quem já foi movido à mão, na ordem em que ficou
  const fixos = itens.filter(i => pos.has(i.chave)).sort((a, b) => pos.get(a.chave) - pos.get(b.chave));
  const lugar = i => {
    const n = fixos.findIndex(x => x.chave === i.chave);
    if (n >= 0) return n;
    // ainda não movida: encaixa antes da primeira movida com horário maior
    const j = fixos.findIndex(x => horaDe(x) > horaDe(i));
    return j < 0 ? fixos.length : j - 0.5;
  };
  return itens.map(i => ({ i, k: lugar(i) }))
    .sort((a, b) => a.k - b.k || horaDe(a.i).localeCompare(horaDe(b.i)) || rankPrio(a.i) - rankPrio(b.i) || ordemFoco(a.i, b.i, pf))
    .map(x => x.i);
}
/* ---------------- Pacote boletim (02/12/2026, pedido dele) ----------------
   Seg/qua/sex recolhem os boletins diários dos operadores. Matriz: o Lincoln
   faz tudo (recolhe, vê anomalias, lança e conclui). Quebra Cocão: a Laís
   recolhe, cria o pacote e confere as anomalias; ao tocar em "Conferido" o
   cartão passa para o Lincoln, que lança e conclui (indicador dele).
   Substitui o cartão do Trello "#nº PACOTE BOLETIM (data) (I, N)". */
const PAC_LANCA = 'reu-lincoln', PAC_QC = 'reu-lais';
const PAC_QUEM = ['Sebastião', 'Matheus', 'Daniel', 'Lincoln', 'Laís', 'Outro'];
const pacotes = () => dados.tarefas.filter(t => t.ativo !== false && t.pacote && t.situacao !== 'feito');
async function pacotePronto(it) {
  const t = it.tarefa; if (!t?.pacote) return;
  const r = await gravar('cron_tarefas', 'id', { ...t, responsavel_id: PAC_LANCA, ...(t.responsaveis ? { responsaveis: null } : {}), foco_em: hoje(), prioridade: t.prioridade || 'seguida',
    situacao: t.situacao === 'bloqueado' ? 'afazer' : t.situacao,
    pacote: { ...t.pacote, etapa: 'lancar', montou: t.pacote.montou || t.responsavel_id, conferido_em: hoje() } });
  recado(r);
}
/* Um pacote pronto para gravar. */
function montarPacote({ faz, rec, n, i, nome, semGils }) {
  const qc = faz === 'qc', id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2, 6);
  // "Ver painel no Gestão de jornada" virou passo padrão de todo pacote (04/12/2026, pedido dele; substitui a rotina ter/qui/sex do Lincoln)
  const grupos = [{ g: 'Lincoln', i: [`Lançar os ${n + i} boletins (N ${n} · I ${i})`, 'VER PAINEL NO GESTÃO DE JORNADA'] }];
  return { id, titulo: `Pacote boletim ${brCurto(rec)} · ${qc ? 'Quebra Cocão' : 'Matriz'}${nome ? ' · ' + nome : ''} (I${i}, N${n})`,
    descricao: `Recolhido em ${br(rec)} · ${n + i} boletins (N ${n} normais · I ${i} com insumos)`,
    data: hoje(), area: 'esc', recorrencia: 'nenhuma', ate: null, ativo: true, dias_semana: null,
    responsavel_id: qc ? PAC_QC : PAC_LANCA, situacao: 'afazer', feita_em: null, foco_em: hoje(), prioridade: 'seguida',
    criado_por: acesso.nome || acesso.email || null, privada: false, dono_email: meuEmail() || null, ir: null,
    checklist: grupos, checks: [],
    pacote: { faz, rec, n, i, nome: nome || null, etapa: qc ? 'conferir' : 'lancar', montou: qc ? PAC_QC : (eu()?.id || PAC_LANCA), conferido_em: qc ? null : hoje(),
      ...(semGils ? { sem_gilsonio: true } : {}) } };
}
/* Tela nova (22/12/2026, pedido dele): as três origens na mesma tela. Matriz e
   Gilsônio saem juntos, um pacote para cada (o do Gilsônio era digitado na
   observação e ficava esquecido) — sem quantidade do Gilsônio, tem de marcar
   "Não veio boletim". A quantidade da Quebra Cocão é a Laís que coloca: para
   ela a tela abre só com esse bloco; para os outros ele mostra o que ela pôs. */
function abrirPacote() {
  const d = dialogo();
  let modoQc = eu()?.id === PAC_QC;
  const ab = pacotes(), conf = ab.filter(t => t.pacote.etapa === 'conferir'), lan = ab.filter(t => t.pacote.etapa !== 'conferir');
  const somaB = l => l.reduce((n, t) => n + (Number(t.pacote.n) || 0) + (Number(t.pacote.i) || 0), 0);
  const num = id => Math.max(0, Math.round(Number($(id)?.value) || 0));
  const doDia = rec => {
    const l = dados.tarefas.filter(t => t.ativo !== false && t.pacote && t.pacote.rec === rec), g = t => /gils/.test(norm(t.pacote.nome));
    return { matriz: l.filter(t => t.pacote.faz !== 'qc' && !g(t)), gils: l.filter(t => t.pacote.faz !== 'qc' && g(t)), qc: l.filter(t => t.pacote.faz === 'qc') };
  };
  const jaTem = l => l.map(t => `✓ Já criado${dados.numeros['t:' + t.id] ? ' #' + dados.numeros['t:' + t.id] : ''} · ${somaB([t])} boletins`).join('<br>');
  const campos = p => `<div class="grade"><label class="campo">Normais (N)<input type="number" id="${p}N" min="0" step="1" inputmode="numeric" placeholder="0"></label>
      <label class="campo">Com insumos (I)<input type="number" id="${p}I" min="0" step="1" inputmode="numeric" placeholder="0"></label></div>`;
  const bloco = (nome, id, corpo) => `<fieldset class="cr-pac-bl"><legend>${nome}</legend><p class="cr-pac-ja" id="${id}Ja" hidden></p>${corpo}</fieldset>`;
  const desenha = rec0 => {
    d.innerHTML = `<form method="dialog" id="crPacForm" class="cr-pac-form">
    <h3>📦 Novo pacote de boletins</h3>
    <p class="cr-dlg-orig">Em aberto: <b>${lan.length}</b> para o Lincoln lançar (${somaB(lan)} boletins)${conf.length ? ` · <b>${conf.length}</b> esperando conferência da Laís` : ''}</p>
    <label class="campo">Recolhido em<input type="date" id="pcRec" value="${rec0}"></label>
    ${modoQc ? bloco('Quebra Cocão', 'pcQ', campos('pcQ')) : `
    ${bloco('1º Matriz', 'pcM', campos('pcM') + '<label class="campo">Observação (opcional)<input type="text" id="pcNome" maxlength="60" placeholder="Ex.: kit 2, só pivô…"></label>')}
    ${bloco('2º Gilsônio', 'pcG', campos('pcG') + '<label class="cr-pac-nao"><input type="checkbox" id="pcGNao"> Não veio boletim do Gilsônio</label>')}
    ${bloco('3º Quebra Cocão', 'pcQ', '<p class="cr-sub" id="pcQTxt">A quantidade é a Laís que coloca.</p>')}`}
    <p class="cr-sub" id="pcTot"></p>
    <p class="cr-erro" id="pcErro" hidden></p>
    <p class="cr-sub">${modoQc ? 'Fica com a Laís para conferir; ao tocar em "Conferido" passa para o Lincoln lançar.' : 'Vai direto para o Hoje do Lincoln, um pacote para cada.'} As anomalias são lançadas depois, dentro do pacote.
      <button type="button" class="cr-tk-link" id="pcTroca">${modoQc ? 'Lançar Matriz e Gilsônio' : 'Lançar a Quebra Cocão no lugar da Laís'}</button></p>
    <div class="barra entre"><span></span><span class="barra">
      <button class="btn" value="cancelar" formnovalidate>Cancelar</button>
      <button type="button" class="btn principal" id="pcOk">Criar pacote</button></span></div>
  </form>`;
    const atual = () => {
      const dia = doDia($('pcRec').value || hoje());
      const ja = (id, l) => { $(id + 'Ja').hidden = !l.length; $(id + 'Ja').innerHTML = jaTem(l); };
      ja('pcQ', dia.qc);
      if (!modoQc) {
        ja('pcM', dia.matriz); ja('pcG', dia.gils);
        $('pcQTxt').textContent = dia.qc.length ? 'Os boletins estão no OneDrive.' : 'A Laís ainda não colocou a quantidade deste dia.';
        const nao = $('pcGNao').checked; $('pcGN').disabled = $('pcGI').disabled = nao;
        if (nao) $('pcGN').value = $('pcGI').value = '';
      }
      const m = num('pcMN') + num('pcMI'), g = num('pcGN') + num('pcGI'), q = modoQc ? num('pcQN') + num('pcQI') : 0;
      $('pcTot').innerHTML = `Total: <b>${m + g + q} boletins</b>${m && g ? ` (Matriz ${m} + Gilsônio ${g})` : ''}`;
      $('pcOk').textContent = m && g ? 'Criar os 2 pacotes' : 'Criar pacote';
    };
    d.querySelectorAll('input').forEach(x => x.oninput = x.onchange = () => { $('pcErro').hidden = true; atual(); });
    $('pcTroca').onclick = () => { modoQc = !modoQc; desenha($('pcRec').value || hoje()); };
    atual();
    const erro = (txt, foco) => { $('pcErro').textContent = txt; $('pcErro').hidden = false; $(foco)?.focus(); };
    $('pcOk').onclick = async () => {
      const rec = $('pcRec').value || hoje(), dia = doDia(rec), novos = [];
      let mudar = null;
      if (modoQc) {
        if (!(num('pcQN') + num('pcQI'))) return erro('Coloque a quantidade de boletins da Quebra Cocão.', 'pcQN');
        novos.push(montarPacote({ faz: 'qc', rec, n: num('pcQN'), i: num('pcQI') }));
      } else {
        const m = num('pcMN') + num('pcMI'), g = num('pcGN') + num('pcGI'), nao = $('pcGNao').checked;
        if (!m && !dia.matriz.length) return erro('Coloque a quantidade de boletins da Matriz.', 'pcMN');
        if (!g && !nao && !dia.gils.length) return erro('Falta o Gilsônio: coloque a quantidade ou marque "Não veio boletim".', 'pcGN');
        if (!m && !g && !nao) return erro('Coloque a quantidade de boletins.', 'pcMN');
        if (m) novos.push(montarPacote({ faz: 'matriz', rec, n: num('pcMN'), i: num('pcMI'), nome: limpo($('pcNome').value), semGils: nao }));
        else if (nao) mudar = { ...dia.matriz[0], pacote: { ...dia.matriz[0].pacote, sem_gilsonio: true } };
        if (g) novos.push(montarPacote({ faz: 'matriz', rec, n: num('pcGN'), i: num('pcGI'), nome: 'Gilsônio' }));
      }
      $('pcOk').disabled = true; d.close();
      const rs = [];
      for (const x of mudar ? [mudar] : novos) rs.push(await gravar('cron_tarefas', 'id', x));
      recado(rs.find(r => r === 'negado') || rs.find(r => r !== 'ok') || rs[0]);
      await garantirNumeros();
      const nros = novos.map(x => dados.numeros['t:' + x.id]).filter(Boolean).map(x => '#' + x);
      const a = $('avisoGlobal');
      if (a && nros.length && rs.every(r => r === 'ok')) { a.textContent = `📦 ${nros.length > 1 ? 'Pacotes' : 'Pacote'} ${nros.join(' e ')} ${nros.length > 1 ? 'criados' : 'criado'}${modoQc ? '.' : ' — imprima a etiqueta na aba Boletins.'}`; a.className = 'aviso info'; a.hidden = false;
        clearTimeout(recado.t); recado.t = setTimeout(() => { a.hidden = true; }, 9000); }
    };
  };
  desenha(hoje());
  if (!d.open) d.showModal();
  $(modoQc ? 'pcQN' : 'pcMN').focus();
}
/* Painel Pacotes (02/12/2026, pedido dele): só os pacotes de boletins, em
   colunas — A conferir (Laís) · A lançar (Lincoln) · Em andamento · Bloqueado
   com anomalia · Concluídos no mês. Os cartões antigos digitados à mão
   ("#1414 PACOTE BOLETIM (30/10/2026) (I7, N43)") entram lendo o nome. */
/* Etiqueta A4 da pasta (22/12/2026): sai do pacote da Matriz com todos os do mesmo dia; o da Quebra Cocão sai sozinho, para a Laís. */
const etiquetaPacote = t => imprimirEtiqueta(dados.tarefas, t, { numero: x => dados.numeros['t:' + x.id], svgQr });
const RX_PAC = /pacotes?\s+(semanal\s+)?boletin|pacotes?\s+boletim|#\d+\s+boletim\s*\(/i;
function infoPacote(it) {
  const t = it.tarefa, p = t?.pacote;
  if (p) return { faz: p.faz, rec: p.rec || t.data, n: Number(p.n) || 0, i: Number(p.i) || 0, nome: p.nome || '', etapa: p.etapa, novo: true, conferido: p.conferido_em };
  const tit = t?.titulo || '';
  const dms = [...tit.matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)], dm = dms[dms.length - 1], ii = tit.match(/\bI\s*(\d+)/), nn = tit.match(/\bN\s*(\d+)/);
  return { faz: /\bQC\b|quebra/i.test(tit) ? 'qc' : 'matriz', rec: dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : t?.data, n: nn ? +nn[1] : 0, i: ii ? +ii[1] : 0, etapa: 'lancar', novo: false };
}
function anomAbertas(it) {
  const ck = it.checklist || [], feitos = new Set(it.checks || []), l = [];
  for (const g of ck) for (const x0 of g.i || []) {
    const x = txtCk(x0);
    // o passo padrão "Ver painel…" não é anomalia (22/12/2026)
    if (/^lançar os \d+ boletins/i.test(x) || /^ver painel no gest/i.test(x) || feitos.has(chaveCk(g.g, x0))) continue;
    l.push({ quem: String(g.g || '').replace(/^verificar\s+/i, '').replace(/\s*\(.*\)$/, ''), x });
  }
  return l;
}
function painelPacotes() {
  const mesIni = addDias(hoje(), -30);
  // rotina não é pacote: a GC-02 ("… - pacotes boletins", diária) entrava uma vez por dia (23/12/2026)
  const todos = todosItens().filter(i => !i.auto && i.tarefa && (i.tarefa.pacote || (RX_PAC.test(i.tarefa.titulo || '') && !qsRep(i))));
  const col = { conf: [], lan: [], and: [], bq: [], ok: [] };
  for (const it of todos) {
    const inf = infoPacote(it);
    if (it.sit === 'feito') { if ((it.feitaEm || '') >= mesIni) col.ok.push([it, inf]); continue; }
    if (it.sit === 'bloqueado') col.bq.push([it, inf]);
    else if (inf.etapa === 'conferir') col.conf.push([it, inf]);
    else if (it.sit === 'fazendo') col.and.push([it, inf]);
    else col.lan.push([it, inf]);
  }
  const porRec = (a, b) => (a[1].rec || '').localeCompare(b[1].rec || '');
  Object.values(col).forEach(l => l.sort(porRec));
  col.ok.sort((a, b) => (b[0].feitaEm || '').localeCompare(a[0].feitaEm || ''));
  const bol = l => l.reduce((n, [, f]) => n + f.n + f.i, 0);
  const aLancar = [...col.lan, ...col.and];
  const dias = d => { const n = Math.round((dataDe(hoje()) - dataDe(d)) / 864e5); return n <= 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`; };
  const cartao = ([it, f], fim) => {
    const ab = fim ? [] : anomAbertas(it), nro = numDe(it);
    return `<div class="cr-pc-c" data-item="${esc(it.chave)}" role="button" tabindex="0">
      <div class="cr-pc-t">${nro ? `<span class="cr-pac">#${nro}</span> ` : ''}${f.rec ? esc(brCurto(f.rec)) : '—'} · ${f.faz === 'qc' ? 'Quebra Cocão' : 'Matriz'}${f.nome ? ` · <span class="cr-pc-nome">${esc(f.nome)}</span>` : ''}</div>
      <div class="cr-pc-m">${f.n + f.i ? `N ${f.n} · I ${f.i} · ${f.n + f.i} boletins` : 'quantidade não informada'}${fim ? ` · ✓ ${esc(brCurto(it.feitaEm || ''))}` : ` · ${dias(f.rec || hoje())}`}${!fim && it.checklist ? ' · ' + seloCk(it) : ''}</div>
      ${it.bloq?.motivo ? `<div class="cr-pc-a">🔒 ${esc(it.bloq.motivo)}${it.bloq.quem ? ` <small>(${esc((pessoa(it.bloq.quem)?.nome || it.bloq.quem).split(" ")[0])})</small>` : ''}</div>` : ''}
      ${ab.slice(0, 3).map(a => `<div class="cr-pc-a"><span class="cr-pac-q">${esc(a.quem || '—')}</span> ${esc(a.x)}</div>`).join('')}
      ${ab.length > 3 ? `<div class="cr-pc-a">+ ${ab.length - 3} anomalia${ab.length - 3 > 1 ? 's' : ''}</div>` : ''}
      ${f.conferido ? `<div class="cr-pc-m">conferido ${esc(brCurto(f.conferido))}</div>` : ''}${f.novo ? '' : '<span class="cr-pc-old">antigo</span>'}
      ${f.novo && !fim ? `<button type="button" class="btn mini" data-pcetq="${esc(it.tarefa.id)}">🖨 Etiqueta</button>` : ''}
    </div>`;
  };
  const coluna = (id, nome, dica, cor, l, fim) => `<section class="cr-pc-col" style="--pcc:${cor}">
    <h3>${nome}<small>${dica ? dica + ' · ' : ''}${l.length}</small></h3>
    ${l.length ? l.slice(0, fim ? 6 : 99).map(x => cartao(x, fim)).join('') : '<p class="cr-vazio">Nenhum.</p>'}
    ${fim && l.length > 6 ? `<p class="cr-sub">+ ${l.length - 6} pacotes concluídos</p>` : ''}</section>`;
  const comAnom = todos.filter(i => i.sit !== 'feito' && (i.sit === 'bloqueado' || anomAbertas(i).length)).length;
  return `<div class="cr-pc">
    <div class="cr-pc-cab"><button type="button" class="btn principal" id="pcNovo">+ Novo pacote</button>
      <button type="button" class="btn" id="pcAnom" title="As 3 folhas das pastas de anomalias">🖨 Etiquetas de anomalias</button>
      <div class="cr-pc-kpis">
        <div><small>A lançar</small><b>${aLancar.length} · ${bol(aLancar)} boletins</b></div>
        <div class="r"><small>Com anomalia</small><b>${comAnom} pacote${comAnom === 1 ? '' : 's'}</b></div>
        <div><small>Concluídos · 30 dias</small><b>${col.ok.length} · ${bol(col.ok)} bol.</b></div>
      </div></div>
    <div class="cr-pc-board">
      ${coluna('conf', 'A conferir', 'Laís', '#7F77DD', col.conf)}
      ${coluna('lan', 'A lançar', 'Lincoln', '#1D9E75', col.lan)}
      ${coluna('and', 'Em andamento', '', '#EF9F27', col.and)}
      ${coluna('bq', 'Bloqueado com anomalia', '', '#E24B4A', col.bq)}
      ${coluna('ok', 'Concluídos · 30 dias', '', '#888780', col.ok, true)}
    </div></div>`;
}
/* ---------------- Painéis do Claude (21/12/2026, pedido do Guilherme) ----------------
   As rotinas agendadas do Claude gravam no Rastro o que fizeram no Agro, numa
   tarefa com responsáveis Guilherme e Lincoln e o detalhe em cron_tarefas.claude:
   ① 🤖 Lançamentos Agro — tipo 'agro-custo': os lançamentos mensais CMA/CMB
      tirados do Exalt (2ª quarta do mês). Cartão = um lançamento; vocês conferem e concluem.
   ② 🧾 NF Coopadap — tipo 'nf-coopadap': entradas de nota da Coopadap.
      Divergência (ex.: criar defensivo novo) fica aberta com vocês; quando um
      dos dois conclui, a rotina do dia seguinte lê aqui e dá entrada na nota.
   Tocar no cartão abre a tarefa (comentários, concluir). */
const reaisCl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const itensCl = tipo => todosItens().filter(i => !i.auto && i.tarefa?.claude?.tipo === tipo);
/* Com dois responsáveis basta um concluir (a divergência foi resolvida). */
const concluidoCl = it => it.sit === 'feito' || (it.multi && Object.keys(it.partes || {}).length > 0);
const quemConcluiuCl = it => it.multi ? Object.keys(it.partes || {}).map(primNome).join(', ') : primNome(it.tarefa?.responsavel_id);
const MES_CL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMesCl = m => m ? `${MES_CL[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}` : '—';

function painelAgroClaude() {
  const l = itensCl('agro-custo');
  if (!l.length) return `<p class="cr-vazio">${dados.carregando ? 'Carregando…' : 'Nenhum lançamento registrado ainda. A rotina do Claude grava aqui na 2ª quarta-feira de cada mês.'}</p>`;
  const meses = [...new Set(l.map(i => i.tarefa.claude.mes || ''))].sort().reverse();
  const m = meses.includes(est.clMes) ? est.clMes : meses[0];
  const doMes = l.filter(i => (i.tarefa.claude.mes || '') === m)
    .sort((a, b) => (a.tarefa.claude.grupo || '').localeCompare(b.tarefa.claude.grupo || '') || (a.tarefa.claude.faz === 'qc') - (b.tarefa.claude.faz === 'qc'));
  const soma = k => doMes.reduce((s, i) => s + Number(i.tarefa.claude[k] || 0), 0);
  const conf = doMes.filter(concluidoCl).length, alertas = doMes.reduce((n, i) => n + (i.tarefa.claude.itens || []).filter(x => x.alerta).length, 0);
  const cartao = it => {
    const c = it.tarefa.claude, ok = Math.abs(Number(c.total_exalt || 0) - Number(c.total_agro || 0)) < 0.005, nro = numDe(it), fe = concluidoCl(it);
    return `<div class="cr-pc-c" data-item="${esc(it.chave)}" role="button" tabindex="0">
      <div class="cr-pc-t">${nro ? `<span class="cr-pac">#${nro}</span> ` : ''}<b>${esc((c.grupo || '').toUpperCase())}</b> · ${c.faz === 'qc' ? 'Quebra Cocão' : 'Demais fazendas'}</div>
      <div class="cr-pc-m">Doc. ${esc(c.doc || '—')} · ${esc(c.direcionador || '—')}</div>
      <div class="cr-pc-m">Exalt <b>${reaisCl(c.total_exalt)}</b> · Agro <b>${reaisCl(c.total_agro)}</b> ${ok ? '✅' : '❌ não bate'}</div>
      <div class="cr-pc-m">${c.salvo ? `✓ salvo no Agro${c.salvo_em ? ' ' + esc(brCurto(c.salvo_em)) : ''}` : '⏳ preenchido, aguardando ok para salvar'} · ${(c.itens || []).length} itens</div>
      ${(c.itens || []).filter(x => x.alerta).map(x => `<div class="cr-pc-a">⚠ ${esc(x.exalt)} → ${esc(x.tipo)}${x.alerta !== true ? ` <small>(${esc(x.alerta)})</small>` : ''}</div>`).join('')}
      <div class="cr-pc-m">${fe ? `☑ conferido${quemConcluiuCl(it) ? ' · ' + esc(quemConcluiuCl(it)) : ''}` : `☐ conferir · ${esc(textoParte(it) || 'Guilherme, Lincoln')}`}</div>
    </div>`;
  };
  const coluna = (nome, cor, lst) => `<section class="cr-pc-col" style="--pcc:${cor}"><h3>${nome}<small>${lst.length}</small></h3>
    ${lst.length ? lst.map(cartao).join('') : '<p class="cr-vazio">Nenhum.</p>'}</section>`;
  return `<div class="cr-pc">
    <div class="cr-irr-meses">${meses.slice(0, 12).map(x => `<button type="button" class="cr-irr-mes ${itensCl('agro-custo').filter(i => i.tarefa.claude.mes === x).every(concluidoCl) ? 'ok' : 'falta'}" data-clmes="${esc(x)}" aria-pressed="${x === m}"><b>${esc(MES_CL[Number(x.slice(5, 7)) - 1].slice(0, 3))}/${esc(x.slice(2, 4))}</b></button>`).join('')}</div>
    <div class="cr-pc-cab"><h3 class="cr-irr-tit">Custos de ${esc(nomeMesCl(m))} (Exalt → Agro)</h3>
      <div class="cr-pc-kpis">
        <div><small>Total Exalt</small><b>${reaisCl(soma('total_exalt'))}</b></div>
        <div><small>Total Agro</small><b>${reaisCl(soma('total_agro'))}</b></div>
        <div class="${conf < doMes.length ? 'am' : ''}"><small>Conferidos</small><b>${conf} de ${doMes.length}</b></div>
        ${alertas ? `<div class="r"><small>Itens para olhar</small><b>⚠ ${alertas}</b></div>` : ''}
      </div></div>
    <div class="cr-pc-board cr-cl2">
      ${coluna('CMA · Custo Mensal Administrativo', '#1D9E75', doMes.filter(i => i.tarefa.claude.grupo === 'cma'))}
      ${coluna('CMB · Custo Mensal Benfeitoria', '#7F77DD', doMes.filter(i => i.tarefa.claude.grupo === 'cmb'))}
    </div></div>`;
}

/* ③ 🚗 KM veículos (21/12/2026, pedido do Guilherme) — tipo 'agro-km': o KM
   mensal dos veículos lançado no Agro como Operações Mecanizadas (atividade
   299, doc 01MMAAAAkm). Dois cartões por mês: Matriz (Distância Odo do SATX,
   Início 0) e Quebra Cocão (leitura do mostrador digitada no app, Início = Fim
   do mês anterior). A rotina roda na 2ª quarta do mês. */
const kmFmt = v => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
function painelKmClaude() {
  const l = itensCl('agro-km');
  if (!l.length) return `<p class="cr-vazio">${dados.carregando ? 'Carregando…' : 'Nenhum lançamento de KM registrado ainda. A rotina do Claude grava aqui na 2ª quarta-feira de cada mês.'}</p>`;
  const meses = [...new Set(l.map(i => i.tarefa.claude.mes || ''))].sort().reverse();
  const m = meses.includes(est.kmMes) ? est.kmMes : meses[0];
  const doMes = l.filter(i => (i.tarefa.claude.mes || '') === m);
  const soma = k => doMes.reduce((s, i) => s + Number(i.tarefa.claude[k] || 0), 0);
  const conf = doMes.filter(concluidoCl).length, alertas = doMes.reduce((n, i) => n + (i.tarefa.claude.itens || []).filter(x => x.alerta).length, 0);
  const cartao = it => {
    const c = it.tarefa.claude, nro = numDe(it), fe = concluidoCl(it);
    return `<div class="cr-pc-c" data-item="${esc(it.chave)}" role="button" tabindex="0">
      <div class="cr-pc-t">${nro ? `<span class="cr-pac">#${nro}</span> ` : ''}<b>${kmFmt(c.total_km)} km</b>${c.total_agro ? ` · ${reaisCl(c.total_agro)}` : ''}</div>
      <div class="cr-pc-m">Doc. ${esc(c.doc || '—')} · ${esc(c.direcionador || '—')}</div>
      <table class="cr-km-t"><thead><tr><th>Veículo</th><th>Início</th><th>Fim</th><th>km</th></tr></thead><tbody>
        ${(c.itens || []).map(x => `<tr${x.alerta ? ' class="al"' : ''}><td>${esc(x.bem || '')}${x.alerta ? ` ⚠ <small>${esc(x.alerta === true ? '' : x.alerta)}</small>` : ''}</td><td>${kmFmt(x.inicio)}</td><td>${kmFmt(x.fim)}</td><td><b>${kmFmt(x.km)}</b></td></tr>`).join('')}
      </tbody></table>
      <div class="cr-pc-m">${c.salvo ? `✓ salvo no Agro${c.salvo_em ? ' ' + esc(brCurto(c.salvo_em)) : ''}` : '⏳ números prontos, falta lançar/salvar no Agro'} · ${(c.itens || []).length} veículos</div>
      <div class="cr-pc-m">${fe ? `☑ conferido${quemConcluiuCl(it) ? ' · ' + esc(quemConcluiuCl(it)) : ''}` : `☐ conferir · ${esc(textoParte(it) || 'Guilherme, Lincoln')}`}</div>
    </div>`;
  };
  const coluna = (nome, cor, lst) => `<section class="cr-pc-col" style="--pcc:${cor}"><h3>${nome}<small>${lst.length}</small></h3>
    ${lst.length ? lst.map(cartao).join('') : '<p class="cr-vazio">Nenhum.</p>'}</section>`;
  return `<div class="cr-pc">
    <div class="cr-irr-meses">${meses.slice(0, 12).map(x => `<button type="button" class="cr-irr-mes ${l.filter(i => i.tarefa.claude.mes === x).every(concluidoCl) ? 'ok' : 'falta'}" data-kmmes="${esc(x)}" aria-pressed="${x === m}"><b>${esc(MES_CL[Number(x.slice(5, 7)) - 1].slice(0, 3))}/${esc(x.slice(2, 4))}</b></button>`).join('')}</div>
    <div class="cr-pc-cab"><h3 class="cr-irr-tit">KM dos veículos · ${esc(nomeMesCl(m))}</h3>
      <div class="cr-pc-kpis">
        <div><small>KM total</small><b>${kmFmt(soma('total_km'))}</b></div>
        <div><small>Custo no Agro</small><b>${reaisCl(soma('total_agro'))}</b></div>
        <div class="${conf < doMes.length ? 'am' : ''}"><small>Conferidos</small><b>${conf} de ${doMes.length}</b></div>
        ${alertas ? `<div class="r"><small>Veículos para olhar</small><b>⚠ ${alertas}</b></div>` : ''}
      </div></div>
    <p class="cr-sub">Matriz (Rateio do mês): carros pela Distância (Odo) do SATX, com Início 0, e as motos V.25 a V.28 pela leitura digitada no app. Quebra Cocão: leitura do mostrador digitada no app (Máquinas), Início = Fim do mês anterior. Fora: IVECO, MB1313 e Ford F600. A rotina do Claude roda na 2ª quarta-feira do mês, às 11h30.</p>
    <div class="cr-pc-board cr-cl2">
      ${coluna('Matriz · Rateio do mês (SATX + motos)', '#1D9E75', doMes.filter(i => i.tarefa.claude.faz !== 'qc'))}
      ${coluna('Quebra Cocão (leituras do app)', '#EF9F27', doMes.filter(i => i.tarefa.claude.faz === 'qc'))}
    </div></div>`;
}

/* ④ 📑 Entrega futura (22/12/2026, pedido do Guilherme) — tipo 'nf-futura': nota
   da Coopadap só de faturamento, com o produto ainda por chegar. Não entra no
   Agro: o que vale para o estoque é a nota da entrega. O cartão fica aberto até
   o produto chegar; concluir = entregue. */
const numNf = n => String(n || '').replace(/^(QC\s+)?0+/i, '$1');
function painelNfFutura() {
  const l = itensCl('nf-futura').sort((a, b) => (a.tarefa.claude.emissao || '').localeCompare(b.tarefa.claude.emissao || ''));
  const ab = l.filter(i => !concluidoCl(i)), ok = l.filter(concluidoCl).reverse();
  const soma = x => x.reduce((s, i) => s + Number(i.tarefa.claude.valor || 0), 0);
  const cartao = it => {
    const c = it.tarefa.claude, nro = numDe(it);
    return `<div class="cr-pc-c" data-item="${esc(it.chave)}" role="button" tabindex="0">
      <div class="cr-pc-t">${nro ? `<span class="cr-pac">#${nro}</span> ` : ''}NF <b>${esc(numNf(c.nf) || '—')}</b> · ${esc(c.faz || '—')}</div>
      <div class="cr-pc-m">Emissão ${esc(c.emissao ? brCurto(c.emissao) : '—')} · <b>${reaisCl(c.valor)}</b></div>
      <table class="cr-km-t"><thead><tr><th>Produto</th><th>Qtd.</th><th>Valor</th></tr></thead><tbody>
        ${(c.produtos || []).map(x => `<tr><td>${esc(x.nome || '')}</td><td>${kmFmt(x.qtd)}${x.un ? ' ' + esc(x.un) : ''}</td><td>${reaisCl(x.valor)}</td></tr>`).join('')}
      </tbody></table>
      ${concluidoCl(it) ? `<div class="cr-pc-m">✓ entregue${c.nf_entrega ? ` · NF ${esc(numNf(c.nf_entrega))}` : ''}${it.feitaEm ? ' · ' + esc(brCurto(it.feitaEm)) : ''}</div>` : ''}
    </div>`;
  };
  const coluna = (nome, dica, cor, lst) => `<section class="cr-pc-col" style="--pcc:${cor}"><h3>${nome}<small>${dica ? dica + ' · ' : ''}${lst.length}</small></h3>
    ${lst.length ? lst.map(cartao).join('') : `<p class="cr-vazio">${dados.carregando ? 'Carregando…' : 'Nenhuma.'}</p>`}</section>`;
  return `<div class="cr-pc">
    <div class="cr-pc-cab"><h3 class="cr-irr-tit">Notas de entrega futura · Coopadap</h3>
      <div class="cr-pc-kpis">
        <div class="${ab.length ? 'am' : ''}"><small>Aguardando entrega</small><b>${ab.length}</b></div>
        <div><small>Valor a receber em produto</small><b>${reaisCl(soma(ab))}</b></div>
        <div><small>Entregues</small><b>${ok.length}</b></div>
      </div></div>
    <p class="cr-sub">Nota só de faturamento: não entra no estoque do Agro. O que vale é a nota da entrega. Quando o produto chegar, conclua o cartão.</p>
    <div class="cr-pc-board cr-cl2">
      ${coluna('Aguardando entrega', '', '#EF9F27', ab)}
      ${coluna('Entregues', '', '#1D9E75', ok)}
    </div></div>`;
}

function painelNfClaude() {
  const l = itensCl('nf-coopadap'), mesIni = addDias(hoje(), -30);
  const col = { div: [], res: [], lan: [], ok: [] };
  for (const it of l) {
    const c = it.tarefa.claude, fe = concluidoCl(it);
    if (c.etapa === 'divergencia') (fe ? col.res : col.div).push(it);
    else if (!fe) col.lan.push(it);
    else if ((it.feitaEm || c.lancada_em || '') >= mesIni) col.ok.push(it);
  }
  const porEmi = (a, b) => (a.tarefa.claude.emissao || '').localeCompare(b.tarefa.claude.emissao || '');
  Object.values(col).forEach(x => x.sort(porEmi));
  col.ok.reverse();
  const cartao = (it, fim) => {
    const c = it.tarefa.claude, nro = numDe(it);
    return `<div class="cr-pc-c" data-item="${esc(it.chave)}" role="button" tabindex="0">
      <div class="cr-pc-t">${nro ? `<span class="cr-pac">#${nro}</span> ` : ''}NF <b>${esc(String(c.nf || '').replace(/^(QC\s+)?0+/i, '$1') || '—')}</b> · ${esc(c.faz || '—')}</div>
      <div class="cr-pc-m">Emissão ${esc(c.emissao ? brCurto(c.emissao) : '—')}${c.valor ? ` · ${reaisCl(c.valor)}` : ''}${c.itens ? ` · ${c.itens} ite${c.itens === 1 ? 'm' : 'ns'}` : ''}</div>
      ${c.etapa === 'divergencia' ? `<div class="cr-pc-a">🔒 ${esc(c.motivo || 'Divergência')}</div>` : ''}
      ${c.etapa === 'divergencia' && concluidoCl(it) ? `<div class="cr-pc-m">resolvido por ${esc(quemConcluiuCl(it) || '—')} · entra no Agro na próxima rotina</div>` : ''}
      ${c.etapa === 'lancada' ? `<div class="cr-pc-m">✓ lançada ${esc(c.lancada_em ? brCurto(c.lancada_em) : '')} como Pendente${fim ? ` · concluída ${esc(brCurto(it.feitaEm || ''))}` : ' · conferir e Concluir no Agro'}</div>` : ''}
    </div>`;
  };
  const coluna = (nome, dica, cor, lst, fim) => `<section class="cr-pc-col" style="--pcc:${cor}"><h3>${nome}<small>${dica ? dica + ' · ' : ''}${lst.length}</small></h3>
    ${lst.length ? lst.slice(0, fim ? 8 : 99).map(x => cartao(x, fim)).join('') : '<p class="cr-vazio">Nenhuma.</p>'}
    ${fim && lst.length > 8 ? `<p class="cr-sub">+ ${lst.length - 8} notas</p>` : ''}</section>`;
  return `<div class="cr-pc">
    <div class="cr-pc-cab"><h3 class="cr-irr-tit">ENTRADAS NF COOPADAP - CLAUDE</h3>
      <div class="cr-pc-kpis">
        <div class="${col.div.length ? 'r' : ''}"><small>Divergências abertas</small><b>${col.div.length}</b></div>
        <div><small>Resolvidas, a lançar</small><b>${col.res.length}</b></div>
        <div class="${col.lan.length ? 'am' : ''}"><small>Pendentes no Agro</small><b>${col.lan.length}</b></div>
        <div><small>Concluídas · 30 dias</small><b>${col.ok.length}</b></div>
      </div></div>
    <p class="cr-sub">A rotina do Claude roda todo dia às 11h33. Nota com divergência fica aqui até o Guilherme ou o Lincoln resolverem e concluírem o cartão; no dia seguinte o Claude dá entrada.</p>
    <div class="cr-pc-board cr-cl4">
      ${coluna('Divergência', 'aguardando vocês', '#E24B4A', col.div)}
      ${coluna('Resolvida', 'Claude lança na próxima rotina', '#EF9F27', col.res)}
      ${coluna('Lançada · Pendente', 'conferir e Concluir no Agro', '#1D9E75', col.lan)}
      ${coluna('Concluídas · 30 dias', '', '#888780', col.ok, true)}
    </div></div>`;
}
/* Aba Irrigação (07/12/2026, pedido dele): as fichas de irrigação e outorga
   entregues por mês, uma coluna por fazenda, com caixinha. É o mesmo controle
   da área Outorga e Irrigação (out_itens / out_recebidos): marcar aqui marca lá
   e na tarefa mensal do Vinícius. O mês é o DA FICHA. O controle no app começou
   nas fichas de outubro/2026: antes disso não há registro (não é "falta"). */
const IRR_INICIO = '2026-10';
const MES_IRR = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const nomeMesIrr = m => `${MES_IRR[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
const recIrr = (m, id) => (dados.out?.rec || []).find(r => r.mes === m && r.item_id === id);
/* Com mês: só as fichas que já existiam nele (out_itens.desde = 'AAAA-MM'). */
const itensIrr = m => (dados.out?.itens || []).filter(i => !m || !i.desde || i.desde <= m).sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
/* "Não teve leitura" no mês (09/12/2026, pedido dele: a bomba não rodou, não
   houve marcação): a ficha continua aparecendo, mas não conta em lugar nenhum. */
const semLeit = (m, id) => !!recIrr(m, id)?.sem_leitura;
const itensConta = m => itensIrr(m).filter(i => !semLeit(m, i.id));
const fazIrr = i => (dados.out?.locais || []).find(l => l.id === i.local_id)?.nome || 'Sem fazenda';
/* A coluna já diz a fazenda e o grupo já diz o tipo: "Outorga - Faz. Faca B1" → "B1" */
function nomeIrr(i) {
  if (i.tipo === 'irrigacao' && i.produtor && itensIrr().some(x => x !== i && x.tipo === i.tipo && x.local_id === i.local_id && x.produtor !== i.produtor)) { const c = i.nome.split(' - ')[1]; return c ? `${c} · ${i.produtor}` : i.produtor; }
  const faz = fazIrr(i).replace(/^faz\.\s*/i, '').replace(/\s*padap$/i, '');
  let n = i.nome.replace(/^(outorga|irrigação)\s*-?\s*/i, '').replace(/^faz\.\s*/i, '');
  if (n.toLowerCase().startsWith(faz.toLowerCase())) n = n.slice(faz.length).replace(/^[\s-]+/, '');
  return n ? n[0].toUpperCase() + n.slice(1) : (i.tipo === 'irrigacao' ? 'Irrigação' : 'Outorga');
}
function painelIrrigacao() {
  const atual = hoje().slice(0, 7), venc = mesAntes(hoje());
  if (!itensIrr().length) return `<p class="cr-vazio">${dados.carregando ? 'Carregando…' : 'Nada para mostrar. Peça ao Guilherme para liberar a área Outorga e Irrigação para você.'}</p>`;
  const m = est.irrMes || (est.irrMes = venc), l = itensIrr(m), lc = itensConta(m), anoI = m.slice(0, 4), tot = x => itensConta(x).length, n = x => itensConta(x).filter(i => recIrr(x, i.id)?.recebido).length, nl = x => itensConta(x).filter(i => recIrr(x, i.id)?.lancado).length;
  const meses = Array.from({ length: 12 }, (_, k) => `${anoI}-${String(k + 1).padStart(2, '0')}`);
  const chip = x => {
    const q = n(x), sem = x < IRR_INICIO && !q, fut = x > atual;
    const cls = sem || fut || (x === atual && !q) ? 'nada' : nl(x) === tot(x) ? 'ok' : 'falta';
    return `<button type="button" class="cr-irr-mes ${cls}" data-irmes="${x}" aria-pressed="${x === m}" ${fut ? 'disabled' : ''}><b>${MES_IRR[Number(x.slice(5, 7)) - 1].slice(0, 3)}</b><small>${fut || sem ? '—' : nl(x) === tot(x) ? '✓ completo' : `${q} entregue${q === 1 ? '' : 's'}</small><small>${nl(x)} lançada${nl(x) === 1 ? '' : 's'}`}</small></button>`;
  };
  const quando = (d, p) => `${esc(brCurto(iso(new Date(d || Date.now()))))}${p ? ' · ' + esc(p.split(' ')[0]) : ''}`;
  const linha = i => {
    const r = recIrr(m, i.id), sl = !!r?.sem_leitura, ok = !sl && !!r?.recebido, la = ok && !!r.lancado, nm = esc(i.nome);
    const st = sl ? `— não teve leitura${r.sem_leitura_por ? ' · ' + esc(r.sem_leitura_por.split(' ')[0]) : ''}`
      : la ? `✓ lançado ${quando(r.lancado_em, r.lancado_por)}` : ok ? `falta lançar · ${esc(primNome(i.responsavel || OUT_LANCA[i.tipo]))}` : `não entregue${i.responsavel ? ' · ' + esc(primNome(i.responsavel)) : ''}`;
    return `<div class="cr-irr-l${sl ? ' nao' : la ? ' ok' : ok ? ' ent' : ''}"><span class="cr-irr-n"${ok ? ` title="Entregue ${quando(r.recebido_em, r.recebido_por)}"` : ''}>${esc(nomeIrr(i))}<small>${st}</small></span>
      <label title="${sl ? 'Não teve leitura neste mês' : 'Entregue'}"><input type="checkbox" data-irck="${esc(i.id)}" ${ok ? 'checked' : ''} ${sl ? 'disabled' : ''} aria-label="${nm}: entregue"></label>
      <label title="${sl ? 'Não teve leitura neste mês' : ok ? 'Lançado' : 'Marque Entregue primeiro'}"><input type="checkbox" data-irla="${esc(i.id)}" ${la ? 'checked' : ''} ${ok ? '' : 'disabled'} aria-label="${nm}: lançado"></label>
      <button type="button" class="cr-irr-ob" data-irobs="${esc(i.id)}" title="Responsável e observação" aria-label="Responsável e observação de ${nm}">✎</button>${r?.obs ? `<p>${esc(r.obs)}</p>` : ''}</div>`;
  };
  const coluna = f => {
    const li = l.filter(i => fazIrr(i) === f), lcf = li.filter(i => !semLeit(m, i.id));
    const q = lcf.filter(i => recIrr(m, i.id)?.recebido).length, p = lcf.filter(i => recIrr(m, i.id)?.lancado).length;
    return `<section class="cr-pc-col" style="--pcc:${p === lcf.length ? '#639922' : q ? '#EF9F27' : '#E24B4A'}"><h3>${esc(f)}<small>${p} de ${lcf.length} pronta${lcf.length === 1 ? '' : 's'}</small></h3>
      ${[['irrigacao', '💧 Irrigação'], ['outorga', '📄 Outorga']].map(([t, nm]) => { const g = li.filter(i => i.tipo === t); return g.length ? `<div class="cr-irr-g"><b>${nm}</b><span>Entregue</span><span>Lançado</span></div>${g.map(linha).join('')}` : ''; }).join('')}</section>`;
  };
  const fazs = [...new Set(l.map(fazIrr))], q = n(m), la = nl(m);
  return `<div class="cr-irr">
    <div class="cr-irr-ano"><button type="button" class="btn mini" data-irano="-1" aria-label="Ano anterior" ${Number(anoI) < Number(atual.slice(0, 4)) ? 'disabled' : ''}>‹</button><b>${anoI}</b><button type="button" class="btn mini" data-irano="1" aria-label="Ano seguinte" ${anoI >= atual.slice(0, 4) ? 'disabled' : ''}>›</button></div>
    <div class="cr-irr-meses">${meses.map(chip).join('')}</div>
    <div class="cr-pc-cab"><h3 class="cr-irr-tit">Fichas de ${esc(nomeMesIrr(m).toLowerCase())}</h3>
      <div class="cr-pc-kpis"><div><small>Entregues</small><b>${q} de ${lc.length}</b></div><div><small>Lançadas</small><b>${la} de ${lc.length}</b></div><div class="${lc.length - q ? 'r' : ''}"><small>Falta entregar</small><b>${lc.length - q}</b></div><div class="${q - la ? 'am' : ''}"><small>Falta lançar</small><b>${q - la}</b></div>${l.length - lc.length ? `<div class="cz"><small>Sem leitura</small><b>${l.length - lc.length}</b></div>` : ''}</div>
      <button type="button" class="btn" id="irZap" ${q === lc.length ? 'disabled' : ''}>Cobrar o que falta (WhatsApp)</button>
      <button type="button" class="btn principal" id="irNova">+ Ficha</button></div>
    <div class="cr-pc-board cr-irr-board">${fazs.map(coluna).join('')}</div></div>`;
}
/* "+ Ficha" (07/12/2026, pedido dele: "mais uma bomba na Faca a partir de
   novembro" e "mais uma fazenda"): cria o item a partir de um mês, sem mudar a
   conta dos meses anteriores. Fazenda nova entra no cadastro da Outorga. */
function abrirNovaFicha() {
  const d = dialogo(), ls = (dados.out.locais || []).filter(l => l.ativo !== false).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const prods = [...new Set(['SAKUMA', 'G8', ...itensIrr().map(i => i.produtor).filter(Boolean)])];
  d.innerHTML = `<form method="dialog" id="nfForm"><h3>💧 Nova ficha para controlar</h3>
    <div class="grade">
      <label class="campo">Fazenda<select id="nfFaz">${ls.map(l => `<option value="${esc(l.id)}">${esc(l.nome)}</option>`).join('')}<option value="+">+ Nova fazenda…</option></select></label>
      <label class="campo" id="nfFazNovaC" hidden>Nome da fazenda<input type="text" id="nfFazNova" maxlength="60" placeholder="Ex.: Faz. Santa Rita"></label>
      <label class="campo">Tipo<select id="nfTipo"><option value="outorga">Outorga</option><option value="irrigacao">Irrigação</option></select></label>
      <label class="campo" id="nfProdC" hidden>Produtor<select id="nfProd">${prods.map(p => `<option>${esc(p)}</option>`).join('')}</select></label>
      <label class="campo">Nome da ficha<input type="text" id="nfNome" maxlength="60" placeholder="Ex.: B3, Poço 4, Pivô 3"></label>
      <label class="campo">A partir das fichas de<input type="month" id="nfDesde" value="${esc(est.irrMes)}" required></label>
    </div>
    <p class="dc-sem">Os meses anteriores não mudam.</p><p class="cr-erro" id="nfErro" hidden></p>
    <div class="barra fim"><button class="btn" value="x" formnovalidate>Cancelar</button><button type="button" class="btn principal" id="nfOk">Criar ficha</button></div></form>`;
  const erro = t => { $('nfErro').textContent = t; $('nfErro').hidden = !t; };
  $('nfFaz').onchange = () => { $('nfFazNovaC').hidden = $('nfFaz').value !== '+'; };
  $('nfTipo').onchange = () => { $('nfProdC').hidden = $('nfTipo').value !== 'irrigacao'; };
  $('nfOk').onclick = async () => {
    const tipo = $('nfTipo').value, nome = limpo($('nfNome').value), desde = $('nfDesde').value, nova = $('nfFaz').value === '+', c = estado.cliente;
    const fazNome = nova ? limpo($('nfFazNova').value) : ls.find(l => l.id === $('nfFaz').value)?.nome;
    if (!fazNome) return erro('Escreva o nome da fazenda.');
    if (!nome) return erro('Escreva o nome da ficha.');
    if (!/^\d{4}-\d{2}$/.test(desde)) return erro('Escolha o mês de início.');
    if (nova && ls.some(l => norm(l.nome) === norm(fazNome))) return erro('Essa fazenda já está na lista.');
    const prod = tipo === 'irrigacao' ? $('nfProd').value : null;
    const completo = tipo === 'irrigacao' ? `Irrigação ${fazNome.replace(/^faz\.\s*/i, '')} - ${nome}` : `Outorga - ${fazNome} ${nome}`;
    if (itensIrr().some(i => norm(i.nome) === norm(completo) && (i.produtor || null) === prod)) return erro('Essa ficha já existe.');
    if (!c || !navigator.onLine) return erro('Sem internet agora. Tente quando a conexão voltar.');
    $('nfOk').disabled = true; erro('');
    const falhou = e => { console.warn('[Rastro] nova ficha', e); $('nfOk').disabled = false; erro('Não consegui criar. Tente de novo.'); };
    let lid = $('nfFaz').value;
    if (nova) {
      const r = await c.from('out_locais').insert({ nome: fazNome, tipo: 'Fazenda', cabecalho: 'FAZ: ' + fazNome.replace(/^faz\.\s*/i, '').toUpperCase(), ordem: Math.max(0, ...ls.map(l => l.ordem || 0)) + 1 }).select('id,nome,ordem,ativo').single().then(x => x, e => ({ error: e }));
      if (r.error) return falhou(r.error);
      dados.out.locais.push(r.data); lid = r.data.id;
    }
    const mesmas = itensIrr().filter(i => i.local_id === lid && i.tipo === tipo), todas = itensIrr();
    const daFaz = itensIrr().filter(i => i.local_id === lid), respFaz = daFaz.length && daFaz.every(i => i.responsavel === daFaz[0].responsavel) ? daFaz[0].responsavel : null; // fazenda toda de uma pessoa: a nova também
    const ordem = mesmas.length ? mesmas[mesmas.length - 1].ordem : Math.max(0, ...todas.map(i => i.ordem || 0)) + 10;
    const r = await c.from('out_itens').insert({ nome: completo, tipo, local_id: lid, produtor: prod, ordem, desde, ...(respFaz ? { responsavel: respFaz } : {}) }).select('*').single().then(x => x, e => ({ error: e }));
    if (r.error) return falhou(r.error);
    dados.out.itens.push(r.data); salvarCache(); d.close();
    if (est.irrMes < desde && desde <= hoje().slice(0, 7)) est.irrMes = desde;
    desenhar();
  };
  $('nfForm').onsubmit = ev => { if (ev.submitter?.value !== 'x') { ev.preventDefault(); $('nfOk').click(); } };
  d.showModal();
}
/* O caminho de volta do nomeIrr: o nome curto que ele digita vira o nome
   guardado, com o tipo e a fazenda na frente — o mesmo padrão do "+ Ficha". */
const nomeCheioIrr = (i, curto) => {
  // "Padap" o nomeIrr tira da fazenda: deixar no nome faria sobrar na tela
  if (i.tipo !== 'irrigacao') return `Outorga - ${fazIrr(i).replace(/\s*padap$/i, '')} ${curto}`;
  const faz = fazIrr(i).replace(/^faz\.\s*/i, '').replace(/\s*padap$/i, '');
  // o produtor a tela já mostra sozinho: "Irrigação Faca (G8)" vira só "G8"
  return i.produtor && norm(curto) === norm(i.produtor) ? `Irrigação ${faz} (${i.produtor})` : `Irrigação ${faz} - ${curto}`;
};
/* ✎ da ficha: o nome, quem é o responsável (da ficha ou da fazenda toda), se
   não teve leitura no mês e a observação. */
function abrirFichaIrr(id) {
  const d = dialogo(), i = itensIrr().find(x => x.id === id), m = est.irrMes, r0 = recIrr(m, id), o = r0?.obs || '', sl0 = !!r0?.sem_leitura; if (!i) return;
  const irmas = itensIrr().filter(x => x.local_id === i.local_id), pad = i.tipo === 'irrigacao' ? 'Vinícius recolhe, Lincoln lança' : 'Vinícius recolhe e lança';
  const curto0 = nomeIrr(i);
  d.innerHTML = `<form method="dialog" id="fiForm"><h3>✎ ${esc(fazIrr(i))} · ${esc(nomeIrr(i))}</h3>
    <label class="campo">Nome da ficha<input type="text" id="fiNome" maxlength="60" value="${esc(curto0)}"></label>
    <p class="dc-sem" id="fiNomeDica" style="margin:-8px 0 12px">Guardado como “${esc(i.nome)}”.</p>
    <label class="campo">Responsável (recolhe e lança)<select id="fiResp"><option value="">Padrão — ${pad}</option>${pessoasAtivas().map(p => `<option value="${esc(p.id)}" ${p.id === i.responsavel ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
    ${irmas.length > 1 ? `<label class="cr-fi-t"><input type="checkbox" id="fiTodas"> Usar para as ${irmas.length} fichas da ${esc(fazIrr(i))}</label>` : ''}
    <label class="cr-fi-t cr-fi-sem"><input type="checkbox" id="fiSem" ${sl0 ? 'checked' : ''}><span>Não teve leitura em ${esc(nomeMesIrr(m).toLowerCase())}<small>A ficha sai da conta do mês, da cobrança no WhatsApp e das tarefas do Rastro.</small></span></label>
    <label class="campo">Motivo / observação<input type="text" id="fiObs" maxlength="200" value="${esc(o)}" placeholder="Ex.: a bomba não rodou no mês"></label>
    <div class="barra fim"><button class="btn" value="x">Cancelar</button><button type="button" class="btn principal" id="fiOk">Salvar</button></div></form>`;
  $('fiNome').oninput = () => { const c = limpo($('fiNome').value); $('fiNomeDica').textContent = !c ? 'Escreva o nome da ficha.' : `Guardado como “${c === curto0 ? i.nome : nomeCheioIrr(i, c)}”.`; };
  $('fiOk').onclick = async () => {
    const resp = $('fiResp').value || null, obs = limpo($('fiObs').value) || null, alvos = ($('fiTodas')?.checked ? irmas : [i]).filter(x => (x.responsavel || null) !== resp);
    const sl = !!$('fiSem').checked, curto = limpo($('fiNome').value), mudouNome = curto !== curto0, nomeNovo = mudouNome ? nomeCheioIrr(i, curto) : i.nome;
    if (!curto) { alert('Escreva o nome da ficha.'); $('fiNome').focus(); return; }
    if (mudouNome && itensIrr().some(x => x !== i && norm(x.nome) === norm(nomeNovo) && (x.produtor || null) === (i.produtor || null))) { alert('Já existe uma ficha com esse nome.'); return; }
    if (sl && !sl0 && (r0?.recebido || r0?.lancado) && !confirm('Esta ficha está marcada como entregue. Marcar "não teve leitura" vai desmarcar a entrega e o lançamento.')) return;
    $('fiOk').disabled = true;
    if (mudouNome) {
      const semRede = !estado.cliente || !navigator.onLine;
      const { error } = semRede ? { error: 'sem internet' } : await estado.cliente.from('out_itens').update({ nome: nomeNovo }).eq('id', i.id).then(x => x, e => ({ error: e }));
      if (error) { console.warn('[Rastro] nome da ficha', error); alert(semRede ? 'Sem internet agora. Tente quando a conexão voltar.' : 'Não consegui salvar o nome. Tente de novo.'); $('fiOk').disabled = false; return; }
      i.nome = nomeNovo; salvarCache();
    }
    if (alvos.length) {
      const semRede = !estado.cliente || !navigator.onLine;
      const { error } = semRede ? { error: 'sem internet' } : await estado.cliente.from('out_itens').update({ responsavel: resp }).in('id', alvos.map(x => x.id)).then(x => x, e => ({ error: e }));
      if (error) { console.warn('[Rastro] responsável da ficha', error); alert(semRede ? 'Sem internet agora. Tente quando a conexão voltar.' : 'Não consegui salvar. Tente de novo.'); $('fiOk').disabled = false; return; }
      alvos.forEach(x => { x.responsavel = resp; }); salvarCache();
    }
    if (sl !== sl0) {
      const ag = new Date().toISOString(), eu = acesso.nome || acesso.email || null;
      const campos = sl ? { sem_leitura: true, sem_leitura_em: ag, sem_leitura_por: eu, recebido: false, recebido_em: null, recebido_por: null, lancado: false, lancado_em: null, lancado_por: null }
        : { sem_leitura: false, sem_leitura_em: null, sem_leitura_por: null };
      if (obs !== (o || null)) campos.obs = obs;
      if (!await gravarOutReg(m, id, campos)) { $('fiOk').disabled = false; return; }
    } else if (obs !== (o || null) && !await gravarOutReg(m, id, { obs })) { $('fiOk').disabled = false; return; }
    d.close(); desenhar();
  };
  $('fiForm').onsubmit = ev => { if (ev.submitter?.value !== 'x') { ev.preventDefault(); $('fiOk').click(); } };
  d.showModal();
}
function ligarIrrigacao() {
  const r = alvo;
  if ($('irNova')) $('irNova').onclick = abrirNovaFicha;
  r.querySelectorAll('[data-irmes]').forEach(b => b.onclick = () => { est.irrMes = b.dataset.irmes; desenhar(); });
  r.querySelectorAll('[data-irano]').forEach(b => b.onclick = () => {
    const x = `${Number(est.irrMes.slice(0, 4)) + Number(b.dataset.irano)}${est.irrMes.slice(4)}`, at = hoje().slice(0, 7);
    est.irrMes = x > at ? at : x; desenhar();
  });
  r.querySelectorAll('[data-irla]').forEach(c => c.onchange = async () => { c.disabled = true; await gravarLanc(est.irrMes, c.dataset.irla, c.checked); desenhar(); });
  r.querySelectorAll('[data-irck]').forEach(c => c.onchange = async () => {
    if (!c.checked && recIrr(est.irrMes, c.dataset.irck)?.lancado && !confirm('Esta ficha já está como lançada. Desmarcar a entrega e o lançamento?')) { c.checked = true; return; }
    c.disabled = true; await gravarOut(est.irrMes, c.dataset.irck, c.checked); desenhar(); });
  r.querySelectorAll('[data-irobs]').forEach(b => b.onclick = () => abrirFichaIrr(b.dataset.irobs));
  if ($('irZap')) $('irZap').onclick = () => {
    const f = itensConta(est.irrMes).filter(i => !recIrr(est.irrMes, i.id)?.recebido);
    const t = `*Fichas de irrigação e outorga — ${nomeMesIrr(est.irrMes)}*\nAinda faltam ${f.length}:` +
      [...new Set(f.map(fazIrr))].map(z => `\n\n*${z}*\n` + f.filter(i => fazIrr(i) === z).map(i => `• ${i.nome}`).join('\n')).join('');
    window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank', 'noopener');
  };
}
/* Aba Frase da semana (07/12/2026, pedido dele): o lugar de cadastrar a frase
   tinha sumido (Reunião semanal fora do menu em 13/11, aba Reunião fora do
   Rastro em 01/12). Aqui se escreve a frase da semana (aparece na tela inicial
   para todos), se marca as atividades do escritório e se vê as frases antigas. */
let fraseLida = false, fraseOuvindo = false;
const semAspas = f => limpo(f).replace(/^["“”]+|["“”]+$/g, '');
const fraseMexida = () => { const t = $('fsTxt'); return !!t && (t.value !== t.defaultValue || $('fsQuem').value !== $('fsQuem').dataset.de || document.activeElement === t); };
function painelFrase() {
  const w = resumoSemana(), f = dadosFrases();
  const ed = w.podeFrase ? `<textarea id="fsTxt" rows="3" maxlength="300" placeholder="Escreva a frase da semana">${esc(semAspas(w.frase))}</textarea>
      <div class="cr-fs-ac"><label>Quem trouxe <select id="fsQuem" data-de="${esc(f.autorId)}">${f.pessoas.map(p => `<option value="${esc(p.id)}" ${p.id === f.autorId ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
        <button type="button" class="btn principal" id="fsSalvar">Salvar frase</button></div>`
    : `<blockquote>${w.frase ? `“${esc(semAspas(w.frase))}”` : 'Ainda sem frase nesta semana.'}</blockquote>${w.frase ? `<p class="cr-sub">— ${esc(w.autor)}</p>` : ''}`;
  return `<div class="cr-fs">
    <section class="cr-fs-c p"><h3>💬 Frase desta semana <small>${esc(w.faixa)}</small></h3>
      <p class="cr-fs-st ${w.frase ? 'ok' : ''}">${w.frase ? '✓ Já está na tela inicial de todos' : `Falta a frase · a vez é de <b>${esc(w.resp?.nome || '—')}</b>`}</p>${ed}</section>
    <section class="cr-fs-c"><h3>🧹 Atividades do escritório</h3>${w.escala.map(e => `<label class="cr-fs-a${e.feito ? ' ok' : ''}"><input type="checkbox" data-fsatv="${esc(e.atividade.id)}" ${e.feito ? 'checked' : ''}><span>${esc(e.atividade.nome)}<small>${esc(e.pessoa.nome)}</small></span></label>`).join('') || '<p class="cr-vazio">Nenhuma.</p>'}</section>
    <section class="cr-fs-c"><h3>📅 Próximos a trazer a frase</h3>${f.proximas.map(x => `<div class="cr-fs-l"><span>${esc(x.faixa)}</span><b>${esc(x.nome)}</b></div>`).join('')}</section>
    <section class="cr-fs-c p"><h3>Frases anteriores <small>${f.antigas.length}</small></h3>${f.antigas.map(x => `<div class="cr-fs-v"><small>${esc(x.faixa)}</small><span>“${esc(semAspas(x.frase))}” <b>— ${esc(x.autor)}</b></span></div>`).join('') || '<p class="cr-vazio">Nenhuma ainda.</p>'}</section>
  </div>`;
}
function ligarFrase() {
  if (!fraseOuvindo) { fraseOuvindo = true; aoMudarReuniao(() => { if (est.visao === 'frase' && alvo && !alvo.closest('[hidden]') && !fraseMexida()) desenhar(); }); }
  if (!fraseLida) { fraseLida = true; carregarReuniao().catch(() => {}); }
  const s = resumoSemana().semana, ok = $('fsSalvar');
  if (ok) ok.onclick = async () => {
    const v = semAspas($('fsTxt').value); if (!v) return $('fsTxt').focus();
    const q = $('fsQuem').value; ok.disabled = true; ok.textContent = 'Salvando…';
    try { recado(await salvarFraseSemana(s, v, q)); desenhar(); }
    catch (e) { alert(e.message); ok.disabled = false; ok.textContent = 'Salvar frase'; }
  };
  alvo.querySelectorAll('[data-fsatv]').forEach(c => c.onchange = async () => { recado(await marcarAtividadeSemana(s, c.dataset.fsatv, c.checked)); if (!fraseMexida()) desenhar(); });
}
function linhaHoje(it, { lista = false, n = null } = {}) {
  const feito = it.sit === 'feito', p = prioDe(it);
  const meta = [];
  if (!it.auto && it.tarefa?.lembrete_hora) meta.push(`<span class="hora">⏰ ${esc(horaCurta(it.tarefa.lembrete_hora))}</span>`);
  if (!feito && naoFeito(it)) meta.push(`<span class="ruim">de ${brCurto(it.focoEm)}</span>`);
  if (!feito && atrasado(it)) meta.push(`<span class="ruim">venceu ${brCurto(it.data)}</span>`);
  else if (lista && !feito) meta.push(diasAte(it.data) === 1 ? 'amanhã' : `${SEMANA[dataDe(it.data).getDay()].slice(0, 3).toLowerCase()} ${brCurto(it.data)}`);
  if (!lista && !it.focoEm && rotinaDoDia(it)) meta.push('<span class="rot">rotina do dia</span>');
  if (it.sit === 'fazendo') meta.push('em andamento');
  if (it.sit === 'bloqueado') meta.push(`<span class="bloq">depende de: ${esc(it.bloq?.motivo || 'a definir')}</span>`);
  const pac = !it.auto && it.tarefa?.pacote;
  if (pac) meta.unshift(`<span class="cr-pac">${numDe(it) ? '#' + numDe(it) + ' · ' : ''}${pac.etapa === 'conferir' && !feito ? 'conferir → Lincoln' : (pac.n || 0) + (pac.i || 0) + ' boletins'}</span>`);
  // etiqueta da frequência em toda tarefa que repete (04/12/2026, pedido dele:
  // "crie uma etiqueta aqui se é semanal ou mensal"), nas cores da legenda
  const fq = !it.auto && it.tarefa ? freqDe(freqDaTarefa(it.tarefa)) : null;
  if (fq) meta.unshift(`<span class="cr-freq" style="--fc:${fq.cor}">${fq.rot}</span>`);
  if (it.multi) meta.push(`<span class="cr-h-vp ${feito && !it.soMinha ? '' : 'ruim'}">${esc(textoParte(it))}</span>`);
  if (it.checklist) meta.push(seloCk(it));
  if (coDe(it).length) meta.push(seloCo(it));
  if (seloFoco(it)) meta.push(seloFoco(it));
  if (it.acumuladas?.length && !feito) meta.push(`<span class="ruim">${it.acumuladas.length + 1} acumuladas</span>`);
  // nome escrito em vez das iniciais (02/12/2026, pedido dele)
  const nomes = it.resps.map(id => (pessoa(id)?.nome || '').split(' ')[0]).filter(Boolean);
  const quem = !est.pessoa || est.filtro === 'minhas' ? `<span class="cr-h-quem${nomes.length ? '' : ' sem'}">${esc(nomes.join(', ') || 'Sem responsável')}</span>` : '';
  return `<div class="cr-h-lin${feito ? ' feito' : ''}" style="--pc:${it.prio || it.focoEm ? p.cor : 'transparent'}" data-item="${esc(it.chave)}" role="button" tabindex="0">
    <span class="cr-h-ck${pac && pac.etapa === 'conferir' && !feito ? ' pac' : ''}" role="button" tabindex="0" aria-label="${feito ? 'Desmarcar' : pac && pac.etapa === 'conferir' ? 'Conferido: passar para o Lincoln lançar' : 'Marcar como feito'}" title="${pac && pac.etapa === 'conferir' && !feito ? 'Conferido → passa para o Lincoln lançar' : ''}" data-acao="${feito ? 'afazer' : pac && pac.etapa === 'conferir' ? 'pacpronto' : 'feito'}" data-alvo="${esc(it.chave)}">${feito ? '✓' : ''}</span>
    <span class="cr-h-tit">${n ? `<i class="cr-h-n">${n}º</i>` : ''}${esc(it.titulo)}${meta.length ? `<small>${meta.join(' · ')}</small>` : ''}</span>
    ${botaoIr(it)}${quem}
    ${focavel(it) && !focando(focoAgora()) ? `<span class="cr-fo-ir" role="button" tabindex="0" title="25 minutos só nesta tarefa" data-acao="focar" data-alvo="${esc(it.chave)}">▶ Focar</span>` : ''}
    ${lista && !feito ? `<span class="cr-h-ir" role="button" tabindex="0" data-acao="hoje" data-alvo="${esc(it.chave)}">→ Hoje</span>` : ''}
    ${!feito ? (it.sit === 'bloqueado' ? `<span class="cr-h-bq" role="button" tabindex="0" title="Liberar (voltar para A fazer)" data-acao="liberar" data-alvo="${esc(it.chave)}">🔓 Liberar</span>`
      : `<span class="cr-h-bq" role="button" tabindex="0" title="Bloquear: depende de alguém ou de algo" data-acao="bloquear" data-alvo="${esc(it.chave)}">🔒 Bloquear</span>`) : ''}
    ${!lista && !feito && it.focoEm ? `<span class="cr-h-tira" role="button" tabindex="0" title="Tirar de hoje" data-acao="tirar" data-alvo="${esc(it.chave)}">↩</span>` : ''}
    ${!lista && !feito ? `<span class="cr-mover"><span class="cr-mv" role="button" tabindex="0" data-acao="hsubir" data-alvo="${esc(it.chave)}" title="Subir">▲</span><span class="cr-mv" role="button" tabindex="0" data-acao="hdescer" data-alvo="${esc(it.chave)}" title="Descer">▼</span></span>` : ''}
  </div>`;
}
/* "Minha rotina de seg a sex" (02/12/2026, pedido dele: "o Vinícius senta,
   abre o computador e vê: de segunda a sexta é isso que eu tenho que fazer,
   esses são os horários"). Rotinas diárias e semanais da pessoa, por dia,
   com o horário; as mensais vêm embaixo com o período. */
function rotinaSemana(pid) {
  const minhas = dados.tarefas.filter(t => t.ativo !== false && !t.so_mapa && t.recorrencia && t.recorrencia !== 'nenhuma' && (!t.ate || t.ate >= hoje())
    && (!t.privada || String(t.dono_email || '').toLowerCase() === meuEmail())
    && respsT(t).includes(pid));
  if (!minhas.length) return '';
  const diasT = t => t.recorrencia === 'diaria' ? (diasDe(t).length ? diasDe(t) : [1, 2, 3, 4, 5]) : t.recorrencia === 'semanal' ? (diasDe(t).length ? diasDe(t) : [dataDe(t.data).getDay()]) : [];
  const hora = t => t.lembrete_hora ? horaCurta(t.lembrete_hora) : '';
  const ord = (a, b) => (hora(a) || '99').localeCompare(hora(b) || '99') || a.titulo.localeCompare(b.titulo, 'pt-BR');
  const hojeW = dataDe(hoje()).getDay();
  const cols = [1, 2, 3, 4, 5].map(w => {
    const l = minhas.filter(t => diasT(t).includes(w)).sort(ord);
    return `<div class="cr-rs-dia${w === hojeW ? ' hoje' : ''}"><b>${SEMANA[w]}<button type="button" class="cr-rs-mais" data-rsnova="${w}" data-rspid="${esc(pid)}" title="Acrescentar uma atividade toda ${SEMANA[w].toLowerCase()}" aria-label="Acrescentar atividade na ${SEMANA[w].toLowerCase()}">+</button></b>${l.map(t => `<span class="cr-rs-t" data-rot="${esc(t.id)}" role="button" tabindex="0">${hora(t) ? `<i>${hora(t)}</i>` : ''}${esc(t.titulo)}</span>`).join('') || '<small>—</small>'}</div>`;
  }).join('');
  /* Mensal (02/12/2026, pedido dele): "um calendário de um mês normal, do
     dia 1 ao 31 — toda atividade que é do dia 20 aparece no dia 20". O dia é
     o da data de início da rotina mensal; com prazo, mostra "até dia X". */
  const mens = minhas.filter(t => t.recorrencia === 'mensal');
  const outras = minhas.filter(t => ['trimestral', 'semestral', 'anual'].includes(t.recorrencia));
  const celMes = Array.from({ length: 31 }, (_, i) => i + 1).map(n => {
    const l = mens.filter(t => Number(t.data.slice(8)) === n).sort(ord);
    return `<div class="cr-rs-dia m${n === Number(hoje().slice(8)) ? ' hoje' : ''}${l.length ? '' : ' vazio'}"><b>${n}<button type="button" class="cr-rs-mais" data-rsmes="${n}" data-rspid="${esc(pid)}" title="Acrescentar uma atividade todo dia ${n}" aria-label="Acrescentar atividade no dia ${n}">+</button></b>${l.map(t => `<span class="cr-rs-t" data-rot="${esc(t.id)}" role="button" tabindex="0">${hora(t) ? `<i>${hora(t)}</i>` : ''}${esc(t.titulo)}${t.prazo_dia ? `<small> · até dia ${t.prazo_dia}</small>` : ''}</span>`).join('')}</div>`;
  }).join('');
  const aba = est.rsAba === 'mes' ? 'mes' : 'sem';
  return `<details class="cr-h-sec rot" data-hsec="rot" ${est.hAbre.rot ? 'open' : ''}>
    <summary><b>Minha rotina</b><small>o que se repete, com o horário</small></summary>
    <div class="cr-rs-abas" role="tablist">
      <button type="button" role="tab" data-rsaba="sem" aria-selected="${aba === 'sem'}">Toda semana · seg a sex</button>
      <button type="button" role="tab" data-rsaba="mes" aria-selected="${aba === 'mes'}">Todo mês · dia 1 a 31${mens.length ? ` <span>${mens.length}</span>` : ''}</button>
    </div>
    ${aba === 'sem' ? `<div class="cr-rs-grade">${cols}</div>` : `<div class="cr-rs-grade mes">${celMes}</div>
      <p class="cr-sub">Mês curto: o que é do dia 29, 30 ou 31 cai no último dia; sábado e domingo passam para a segunda.</p>`}
    ${outras.length ? `<div class="cr-rs-mes"><b>Semestral e anual</b>${outras.map(t => `<span class="cr-rs-t" data-rot="${esc(t.id)}" role="button" tabindex="0"><i>${brCurto(t.data)}</i>${esc(t.titulo)}</span>`).join('')}</div>` : ''}
  </details>`;
}
/* "+" em cima de cada dia da rotina (02/12/2026, pedido dele): abre a tarefa
   nova já como "Toda semana" naquele dia, para a pessoa escolhida. */
function novaNaRotina(w, pid) {
  let d = hoje();
  while (dataDe(d).getDay() !== w) d = addDias(d, 1);
  est.dia = d;
  abrirItem(null);
  const rep = $('crRep');
  if (rep) { rep.value = 'semanal'; rep.dispatchEvent(new Event('change')); }
  document.querySelectorAll('#crDias input').forEach(x => { x.checked = Number(x.value) === w; x.closest('.cr-dia')?.classList.toggle('on', x.checked); });
  const r = $('crRespSel'); if (r && [...r.options].some(o => o.value === pid)) r.value = pid;
  $('crTit')?.focus();
}
function novaNoMes(n, pid) {
  // próxima data com esse dia do mês (mês curto: pula para o seguinte que tenha)
  let d = hoje();
  for (let i = 0; i < 70 && Number(d.slice(8)) !== n; i++) d = addDias(d, 1);
  est.dia = d;
  abrirItem(null);
  const rep = $('crRep');
  if (rep) { rep.value = 'mensal'; rep.dispatchEvent(new Event('change')); }
  const r = $('crRespSel'); if (r && [...r.options].some(o => o.value === pid)) r.value = pid;
  $('crTit')?.focus();
}
function telaHoje() {
  // quem não é gerente abre já no próprio nome (uma vez; depois vale o que escolher)
  if (!est.pessoa && est.filtro !== 'minhas' && !acesso.admin && eu() && !est.hAuto) { est.hAuto = true; est.pessoa = eu().id; }
  const pos = posHoje(), base = filtrados(), d7 = addDias(hoje(), 7), d30 = addDias(hoje(), 30);
  const doDia = base.filter(entraHoje);
  const abertos = ordenarHoje(doDia.filter(i => i.sit !== 'feito'), pos);
  const feitos = doDia.filter(i => i.sit === 'feito');
  const noHoje = new Set(doDia.map(i => i.chave));
  const fora = base.filter(i => !i.focoEm && i.sit !== 'feito' && !noHoje.has(i.chave));
  const porPrio = (a, b) => (a.prio ? rankPrio(a) : 9) - (b.prio ? rankPrio(b) : 9) || a.data.localeCompare(b.data);
  const atr = fora.filter(i => i.sit !== 'bloqueado' && atrasado(i)).sort(porPrio);
  const sem = fora.filter(i => i.sit !== 'bloqueado' && !atrasado(i) && i.data <= d7).sort((a, b) => a.data.localeCompare(b.data) || porPrio(a, b));
  const mes = fora.filter(i => i.sit !== 'bloqueado' && i.data > d7 && i.data <= d30).sort((a, b) => a.data.localeCompare(b.data));
  // "No ano" (02/12/2026, pedido dele): a próxima vez de cada tarefa trimestral, semestral e anual depois dos 30 dias
  const LONGAS = ['trimestral', 'semestral', 'anual'], jaNoAno = new Set();
  const anoL = fora.filter(i => i.sit !== 'bloqueado' && i.data > d30 && i.data <= addDias(hoje(), 370) && LONGAS.includes(i.tarefa?.recorrencia))
    .sort((a, b) => a.data.localeCompare(b.data)).filter(i => !jaNoAno.has(i.tarefa.id) && jaNoAno.add(i.tarefa.id));
  const bq = base.filter(i => i.sit === 'bloqueado').sort((a, b) => (a.bloq?.desde || '9').localeCompare(b.bloq?.desde || '9'));
  const tot = doDia.length, ok = feitos.length, pct = tot ? Math.round(ok * 100 / tot) : 0;
  const nomeP = est.filtro === 'minhas' ? 'Eu' : est.pessoa && est.pessoa !== '-' ? (pessoa(est.pessoa)?.nome || '').split(' ')[0] : 'Todos';
  const secao = (id, nome, cls, l, dica) => `<details class="cr-h-sec ${cls}" data-hsec="${id}" ${est.hAbre[id] ? 'open' : ''}>
    <summary><b>${nome}</b><span class="cr-h-q">${l.length}</span>${dica ? `<small>${dica}</small>` : ''}</summary>
    ${l.length ? l.slice(0, H_LIM).map(i => linhaHoje(i, { lista: true })).join('') + (l.length > H_LIM ? `<p class="cr-sub">+ ${l.length - H_LIM} — escolha uma pessoa ou veja no Calendário.</p>` : '') : '<p class="cr-vazio">Nada aqui.</p>'}
  </details>`;
  const caixa = `<input type="search" id="crHBusca" class="cr-busca cr-h-busca" placeholder="Pesquisar nº ou nome da tarefa" value="${esc(est.busca || '')}" aria-label="Pesquisar tarefa" autocomplete="off">`;
  // Pesquisa no Hoje (02/12/2026): procura em todas as tarefas da pessoa escolhida
  if (est.busca) {
    // rotina aparece uma vez só: a próxima vez em aberto (ou a última feita)
    const uma = new Map();
    [...base].sort((a, b) => (a.sit === 'feito') - (b.sit === 'feito') || a.data.localeCompare(b.data)).forEach(i => {
      const k = !i.auto && i.tarefa?.id ? 't:' + i.tarefa.id : i.chave;
      if (!uma.has(k)) uma.set(k, i);
    });
    const achou = [...uma.values()].sort((a, b) => (a.sit === 'feito') - (b.sit === 'feito') || (atrasado(b) - atrasado(a)) || a.data.localeCompare(b.data));
    return `<div class="cr-hoje">${escolhaPessoa()}${caixa}
      ${achou.length ? `<p class="cr-sub">${achou.length} ${achou.length === 1 ? 'tarefa encontrada' : 'tarefas encontradas'}</p>${achou.slice(0, 60).map(i => linhaHoje(i, { lista: true })).join('')}${achou.length > 60 ? '<p class="cr-sub">Mostrando as 60 primeiras — escreva mais uma palavra.</p>' : ''}`
        : `<div class="cr-foco-vazio"><b>Nenhuma tarefa encontrada para "${esc(est.busca)}".</b><p>Confira o número ou tente outra palavra. Se escolheu uma pessoa, toque em Todos para pesquisar em todas.</p></div>`}</div>`;
  }
  return `<div class="cr-hoje">
    ${escolhaPessoa()}${caixa}
    ${!est.pessoa && est.filtro !== 'minhas' && acesso.admin ? painelEquipe() : ''}
    <section class="cr-h-bloco">
      <header><b>${nomeP === 'Eu' || est.pessoa ? 'Hoje eu tenho que fazer' : 'Hoje a equipe tem que fazer'}</b><span>${SEMANA[dataDe(hoje()).getDay()].slice(0, 3).toLowerCase()} ${brCurto(hoje())}${tot ? ` · <b>${ok} de ${tot}</b>` : ''}</span></header>
      ${tot ? `<div class="cr-h-barra"><i style="width:${pct}%"></i></div>` : ''}
      <div class="cr-h-corpo">
        ${abertos.map((it, i) => linhaHoje(it, { n: est.pessoa && est.pessoa !== '-' ? i + 1 : null })).join('')}
        ${!tot ? `<p class="cr-h-vazio">Nada combinado para hoje ainda. Toque em <b>→ Hoje</b> nas atrasadas ou nos próximos dias.</p>` : !abertos.length ? '<p class="cr-h-vazio ok">Tudo feito hoje ✓</p>' : ''}
        ${feitos.map(it => linhaHoje(it)).join('')}
      </div>
    </section>
    ${secao('atr', 'Atrasadas', 'ruim', atr, 'por prioridade')}
    ${secao('sem', 'Próximos 7 dias', '', sem, `até ${brCurto(d7)}`)}
    ${secao('mes', 'Próximos 30 dias', '', mes, `até ${brCurto(d30)}`)}
    ${secao('ano', 'No ano', 'ano', anoL, 'trimestral, semestral e anual · próximos 12 meses')}
    ${secao('bq', 'Bloqueadas', 'bloq', bq, 'dependem de alguém')}
    ${est.pessoa && est.pessoa !== '-' ? rotinaSemana(est.pessoa) : ''}
  </div>`;
}

/* ---------------- Semana e Ano (01/12/2026, pedido dele) ----------------
   "Gestão de tarefa para o Vinícius dividida de segunda a sexta" e "um
   calendário com todos os meses no Rastro". Semana: abas seg a sex com a
   lista do dia da pessoa escolhida (as mesmas linhas do Calendário, com o
   envio ao Foco do dia e o "Ir para"). Ano: os 12 meses, cada dia com as
   bolinhas nas cores da legenda dele (Diário azul, Semanal verde, Mensal
   laranja, Semestral vermelho, Anual roxo) + Única e Do app; tocar no dia
   abre o Calendário naquele dia. */
const segDe = s => addDias(s, -((dataDe(s).getDay() + 6) % 7));
function diaUtilSemana() {
  const w = dataDe(est.dia).getDay();
  if (w === 6) est.dia = addDias(est.dia, 2); else if (w === 0) est.dia = addDias(est.dia, 1);
  est.mes = est.dia.slice(0, 7);
}
const unicos = l => { const v = new Set(); return l.filter(it => !v.has(it.chave) && v.add(it.chave)); };
/* Tarefas da pessoa (04/12/2026, pedido dele: "minha dor hoje é ver todas as
   tarefas que um funcionário tem, geral"). Substitui a aba Semana. Uma linha
   por tarefa cadastrada (não por dia): rotinas por frequência e as avulsas,
   com a vez que vale agora (atrasada, hoje, próxima ou ✓ feita).
   Ativas = rotinas em vigor + avulsas não concluídas; Encerradas = rotinas
   com "até" passado ou desativadas + avulsas concluídas. */
function tarefasPessoa() {
  if (!est.pessoa && est.filtro !== 'minhas' && !acesso.admin && eu() && !est.hAuto) { est.hAuto = true; est.pessoa = eu().id; }
  const meu = eu(), mostra = est.tpMostra || 'ativas';
  const porT = new Map();
  for (const it of todosItens()) if (it.tarefa) { if (!porT.has(it.tarefa.id)) porT.set(it.tarefa.id, []); porT.get(it.tarefa.id).push(paraPessoa(it, est.pessoa)); }
  const lista = dados.tarefas.filter(t => !t.so_mapa && (!t.privada || String(t.dono_email || '').toLowerCase() === meuEmail()))
    .map(t => {
      const resps = respsT(t);
      const f = freqDaTarefa(t), its = porT.get(t.id) || [], vez = vezDe(its);
      const encerrada = t.ativo === false || (t.ate && t.ate < hoje()) || (!f && (!its.length || its.every(x => x.sit === 'feito')));
      return { t, f, resps, vez, encerrada };
    })
    .filter(({ t, resps, encerrada }) => {
      if (mostra === 'ativas' && encerrada) return false;
      if (mostra === 'encerradas' && !encerrada) return false;
      if (est.filtro === 'minhas' && (!meu || !resps.includes(meu.id))) return false;
      if (est.pessoa === '-' && resps.length) return false;
      if (est.pessoa && est.pessoa !== '-' && !resps.includes(est.pessoa)) return false;
      if (est.busca) { const txt = norm([t.titulo, t.descricao].join(' '));
        if (!norm(est.busca).split(/\s+/).filter(Boolean).every(p => txt.includes(p))) return false; }
      return true;
    });
  const nomeP = id => pessoa(id)?.nome || 'ZZZ';
  const ordemDia = t => { const ds = diasDe(t); return ds.length ? Math.min(...ds.map(n => (n + 6) % 7)) : (dataDe(t.data).getDay() + 6) % 7; };
  const umaPessoa = est.pessoa && est.pessoa !== '-' || est.filtro === 'minhas';
  const hora = t => t.lembrete_hora ? `<span class="cr-tp-hora">⏰ ${esc(horaCurta(t.lembrete_hora))}</span>` : '<span class="cr-tp-hora sem">—</span>';
  const linha = ({ t, f, resps, vez, encerrada }, cor, rot, quando) => `<div class="cr-rot-lin cr-tp-lin${encerrada ? ' enc' : ''}" role="button" tabindex="0" data-rot="${esc(t.id)}" style="--fc:${cor}">
      <span class="cr-tp-q"><span class="cr-freq" style="--fc:${cor}">${rot}</span> <span class="cr-rot-quando">${esc(quando)}</span></span>
      ${encerrada && f ? `<span class="cr-rot-data">encerrada${t.ate ? ' ' + esc(brCurto(t.ate)) : ''}</span>` : dataRotina(vez)}
      <span class="cr-rot-tit">${t.privada ? '🔒 ' : ''}${esc(t.titulo)}${encerrada ? '' : botaoFocoRot(vez)}</span>
      ${hora(t)}${tagArea(t.area || 'esc')}
      ${umaPessoa ? '' : `<span class="cr-rot-resp">${resps.length ? resps.map(id => avatar(id)).join('') : avatar(null)} <small>${esc(resps.map(id => (pessoa(id)?.nome || '').split(' ')[0]).filter(Boolean).join(', ') || 'Sem responsável')}</small></span>`}
    </div>`;
  const ordRot = fid => (a, b) => (umaPessoa ? 0 : nomeP(a.resps[0]).localeCompare(nomeP(b.resps[0]), 'pt-BR'))
    || (fid === 'semanal' || fid === 'diaria' ? ordemDia(a.t) - ordemDia(b.t) : Number(String(a.t.data).slice(8, 10)) - Number(String(b.t.data).slice(8, 10)))
    || (a.t.lembrete_hora || '99').localeCompare(b.t.lembrete_hora || '99') || a.t.titulo.localeCompare(b.t.titulo, 'pt-BR');
  // Números do resumo viram filtro (04/12/2026, pedido dele: "selecionar os pacotes… colocar nos números")
  const ehAtr = x => !x.encerrada && x.vez && x.vez.sit !== 'feito' && x.vez.data < hoje();
  const LONG = ['trimestral', 'semestral', 'anual'], sel = est.tpSel || '';
  // número "pacotes" (04/12/2026, pedido dele): só os pacotes de boletim
  const ehPac = x => !!(x.t.pacote || RX_PAC.test(x.t.titulo || ''));
  const passa = x => !sel || (sel === 'pacotes' ? ehPac(x) : sel === 'atrasadas' ? ehAtr(x) : sel === 'longas' ? LONG.includes(x.f) : sel === 'avulsa' ? !x.f : x.f === sel);
  const cont = {};
  for (const x of lista) { const kf = x.f || 'avulsa'; cont[kf] = (cont[kf] || 0) + 1; }
  const secoes = FREQ.map(f => {
    const l = lista.filter(x => x.f === f.id && passa(x)).sort(ordRot(f.id));
    if (!l.length) return '';
    return `<section class="cr-rot-sec" style="--fc:${f.cor}"><header class="cr-rot-cab"><i></i><b>${f.nome}</b><span>${l.length}</span></header>
      ${l.map(x => linha(x, f.cor, f.rot, quandoRotina(x.t, f.id))).join('')}</section>`;
  }).join('');
  const AV = '#8A8D85';
  const peso = x => !x.vez ? 3 : x.vez.sit === 'feito' ? 2 : x.vez.data < hoje() ? 0 : 1;
  const av = lista.filter(x => !x.f && passa(x)).sort((a, b) => peso(a) - peso(b) || (peso(a) === 2 ? String(b.vez?.data || '').localeCompare(String(a.vez?.data || '')) : String(a.vez?.data || a.t.data).localeCompare(String(b.vez?.data || b.t.data))));
  const secAv = av.length ? `<section class="cr-rot-sec" style="--fc:${AV}"><header class="cr-rot-cab"><i></i><b>Avulsas (não repetem)</b><span>${av.length}</span></header>
      ${av.map(x => linha(x, AV, 'Avulsa', x.vez?.sit === 'bloqueado' ? 'bloqueada' : '')).join('')}</section>` : '';
  const atr = lista.filter(ehAtr).length, nPac = lista.filter(ehPac).length;
  const nome = est.filtro === 'minhas' ? (meu?.nome || 'Eu') : est.pessoa === '-' ? 'Sem responsável' : est.pessoa ? (pessoa(est.pessoa)?.nome || '') : 'Toda a equipe';
  const k = (n, rot, cor, id) => `<button type="button" class="cr-tp-k${sel === id ? ' on' : ''}" data-tpsel="${id}" style="--kc:${cor || '#1B232B'}" aria-pressed="${sel === id}" title="${id ? 'Mostrar só ' + rot : 'Mostrar todas'}"><b>${n}</b><span>${rot}</span></button>`;
  const chip = (id, txt) => `<button type="button" class="cr-chip" data-tpm="${id}" aria-pressed="${mostra === id}">${txt}</button>`;
  const fc = id => freqDe(id).cor;
  return `<div class="cr-hoje cr-tp">
    ${escolhaPessoa()}
    <div class="cr-tp-res"><div class="cr-tp-nome"><b>${esc(nome)}</b><small>${mostra === 'ativas' ? 'tudo o que está no nome, em vigor' : mostra === 'encerradas' ? 'rotinas encerradas e avulsas já feitas' : 'tudo, inclusive encerradas'}</small></div>
      ${k(lista.length, 'tarefas', '', '')}${['diaria', 'semanal', 'mensal'].map(id => k(cont[id] || 0, FREQ.find(f => f.id === id).nome.toLowerCase(), fc(id), id)).join('')}
      ${(cont.trimestral || 0) + (cont.semestral || 0) + (cont.anual || 0) ? k((cont.trimestral || 0) + (cont.semestral || 0) + (cont.anual || 0), 'trim./sem./anuais', fc('semestral'), 'longas') : ''}
      ${k(cont.avulsa || 0, 'avulsas', AV, 'avulsa')}${nPac ? k(nPac, '📦 pacotes', '#1D9E75', 'pacotes') : ''}${atr ? k(atr, 'atrasadas', '#C0392B', 'atrasadas') : ''}</div>
    ${sel ? `<p class="cr-tp-sel">Mostrando só: <b>${sel === 'pacotes' ? 'pacotes de boletim' : sel === 'atrasadas' ? 'atrasadas' : sel === 'longas' ? 'trimestrais, semestrais e anuais' : sel === 'avulsa' ? 'avulsas' : freqDe(sel).nome.toLowerCase()}</b> <button type="button" class="btn mini" data-tpsel="">Mostrar todas</button></p>` : ''}
    <div class="cr-tp-fil"><input type="search" id="crHBusca" class="cr-busca cr-h-busca" placeholder="Pesquisar tarefa" value="${esc(est.busca || '')}" aria-label="Pesquisar tarefa" autocomplete="off">
      ${chip('ativas', 'Ativas')}${chip('encerradas', 'Encerradas')}${chip('todas', 'Todas')}</div>
    ${secoes + secAv || `<div class="cr-foco-vazio"><b>Nenhuma tarefa aqui.</b><p>${est.busca ? 'Tente outra palavra.' : 'Escolha outra pessoa ou troque o filtro.'}</p></div>`}
  </div>`;
}
/* Semanas do mês (04/12/2026, pedido dele com foto do quadro da parede):
   linha por pessoa × colunas Semana 1–4 com as mensais (e trim./sem./anuais);
   botões para mostrar também as diárias e as semanais (colunas Todo dia e
   Toda semana antes da Semana 1). Semana: "semana N" escrito na descrição,
   senão pelo dia da data (1–7 = S1, 8–14 = S2, 15–21 = S3, 22+ = S4). */
function semanaDoMes(t) {
  const m = (t.descricao || '').match(/semana\s*(\d)/i);
  if (m && +m[1] >= 1 && +m[1] <= 4) return +m[1];
  const d = Number(String(t.data).slice(8, 10));
  return d <= 7 ? 1 : d <= 14 ? 2 : d <= 21 ? 3 : 4;
}
function semanasMes() {
  const meu = eu();
  const porT = new Map();
  for (const it of todosItens()) if (it.tarefa) { if (!porT.has(it.tarefa.id)) porT.set(it.tarefa.id, []); porT.get(it.tarefa.id).push(paraPessoa(it, est.pessoa)); }
  const ok = t => t.ativo !== false && !t.so_mapa && !(t.ate && t.ate < hoje()) && (!t.privada || String(t.dono_email || '').toLowerCase() === meuEmail());
  const lista = dados.tarefas.filter(ok).map(t => ({ t, f: freqDaTarefa(t), resps: respsT(t), vez: vezDe(porT.get(t.id) || []) }))
    .filter(x => x.f && (est.smDia || x.f !== 'diaria') && (est.smSem || x.f !== 'semanal'))
    .filter(x => !est.busca || norm([x.t.titulo, x.t.descricao].join(' ')).includes(norm(est.busca)));
  let pes = pessoasAtivas().filter(p => lista.some(x => x.resps.includes(p.id)));
  if (est.filtro === 'minhas') pes = pes.filter(p => meu && p.id === meu.id);
  else if (est.pessoa && est.pessoa !== '-') pes = pes.filter(p => p.id === est.pessoa);
  const semDono = (!est.pessoa || est.pessoa === '-') && est.filtro !== 'minhas' ? lista.filter(x => !x.resps.length) : [];
  // Diárias e semanais aparecem DENTRO de cada semana (04/12/2026, pedido dele):
  // o funcionário vê a carga da semana antes de colocar mais uma mensal nela.
  const cols = [1, 2, 3, 4].map(n => ({ id: n, nome: `Semana ${n}` }));
  const ORD_F = { diaria: 0, semanal: 1 };
  const naSemana = (x, n) => x.f === 'diaria' || x.f === 'semanal' || semanaDoMes(x.t) === n;
  const nota = x => {
    const c = freqDe(x.f).cor;
    const st = ''; // painel de planejamento: sem feita/atrasada (04/12/2026, pedido dele)
    const q = x.f === 'mensal' ? (x.t.prazo_dia ? `até dia ${x.t.prazo_dia}` : `dia ${Number(String(x.t.data).slice(8, 10))}`) : quandoRotina(x.t, x.f);
    return `<div class="cr-sm-nota f-${x.f} ${st}" role="button" tabindex="0" data-rot="${esc(x.t.id)}" style="--fc:${c}" title="${esc(x.t.titulo)}">
      <b>${x.t.privada ? '🔒 ' : ''}${esc(x.t.titulo)}</b>
      <small>${x.f === 'diaria' || x.f === 'semanal' ? diasEtq(x, c) : `${x.f !== 'mensal' ? `<span class="cr-freq" style="--fc:${c}">${freqDe(x.f).rot}</span> ` : ''}${esc(q)}`}${x.t.lembrete_hora ? (x.f === 'diaria' || x.f === 'semanal' ? ' <span class="cr-sm-hora">⏰ ' : ' · ⏰ ') + esc(horaCurta(x.t.lembrete_hora)) + (x.f === 'diaria' || x.f === 'semanal' ? '</span>' : '') : ''}${st === 'ok' ? ' · ✓ feita' : st === 'atr' ? ' · atrasada' : ''}</small></div>`;
  };
  // etiqueta por dia (SEG, QUA, SEX) nas diárias e semanais (04/12/2026, pedido dele)
  const diasEtq = (x, c) => {
    const ds = x.f === 'diaria' ? diasPadrao('diaria', x.t, x.t.data) : (diasDe(x.t).length ? diasDe(x.t) : [dataDe(x.t.data).getDay()]);
    return `<span class="cr-sm-dias">${[1, 2, 3, 4, 5, 6, 0].filter(n => ds.includes(n)).map(n => `<i style="--fc:${c}">${DIAS_SEM[n].toUpperCase()}</i>`).join('')}</span>`;
  };
  const ord = (a, b) => Number(String(a.t.data).slice(8, 10)) - Number(String(b.t.data).slice(8, 10)) || (a.t.lembrete_hora || '99').localeCompare(b.t.lembrete_hora || '99') || a.t.titulo.localeCompare(b.t.titulo, 'pt-BR');
  const CORES = ['#FF8A9A', '#5FD3B8', '#FFD54F', '#B39DDB', '#81D4FA', '#FFAB91'];
  const linha = (nome, cor, its) => `<div class="cr-sm-pes"><span class="cr-sm-post" style="background:${cor}">${esc(nome)}</span><small>${its.length}</small></div>
    ${cols.map(c => { const l = its.filter(x => naSemana(x, c.id)).sort((a, b) => (ORD_F[a.f] ?? 2) - (ORD_F[b.f] ?? 2) || ord(a, b));
      const nd = l.filter(x => x.f === 'diaria').length, ns = l.filter(x => x.f === 'semanal').length, nm = l.length - nd - ns;
      const conta = [nd ? `<i style="--fc:${freqDe('diaria').cor}">${nd} diária${nd > 1 ? 's' : ''}</i>` : '', ns ? `<i style="--fc:${freqDe('semanal').cor}">${ns} semana${ns > 1 ? 'is' : 'l'}</i>` : '', nm ? `<i style="--fc:${freqDe('mensal').cor}">${nm} mensa${nm > 1 ? 'is' : 'l'}</i>` : ''].filter(Boolean).join('');
      return `<div class="cr-sm-cel">${l.length && (nd || ns) ? `<div class="cr-sm-conta">${conta}</div>` : ''}${l.map(nota).join('') || '<span class="cr-sm-vazio">—</span>'}</div>`; }).join('')}`;
  const linhas = pes.map((p, k) => linha((p.nome || '').split(' ')[0], CORES[k % CORES.length], lista.filter(x => x.resps.includes(p.id)))).join('')
    + (semDono.length ? linha('Sem responsável', '#CFD2C9', semDono) : '');
  const sw = (k, txt, cor) => `<button type="button" class="cr-chip cr-sm-sw" data-smt="${k}" aria-pressed="${!!est[k]}" style="--fc:${cor}">${est[k] ? '☑' : '☐'} ${txt}</button>`;
  return `<div class="cr-hoje cr-sm">
    ${escolhaPessoa()}
    <div class="cr-tp-fil"><input type="search" id="crHBusca" class="cr-busca cr-h-busca" placeholder="Pesquisar tarefa" value="${esc(est.busca || '')}" aria-label="Pesquisar tarefa" autocomplete="off">
      <span class="cr-sm-mostra">Mostrar também:</span>${sw('smDia', 'Diárias', freqDe('diaria').cor)}${sw('smSem', 'Semanais', freqDe('semanal').cor)}</div>
    <p class="cr-sm-dica">Mensais pela semana do mês (1–7, 8–14, 15–21, 22 em diante, ou a semana escrita na descrição). Ligue Diárias e Semanais para ver a carga de cada semana antes de colocar mais uma mensal nela. Toque no papelzinho para abrir a tarefa.</p>
    ${linhas ? `<div class="cr-sm-grade" style="--nc:${cols.length}">
      <div></div>${cols.map(c => `<div class="cr-sm-col">${c.nome.replace(/(\d)$/, '<b>$1</b>')}</div>`).join('')}
      ${linhas}</div>` : '<div class="cr-foco-vazio"><b>Nenhuma rotina aqui.</b><p>Escolha outra pessoa ou ligue as diárias/semanais.</p></div>'}
  </div>`;
}
/* ---------------- Quadro do Administrativo (16/12/2026, pedido do Guilherme) ----------------
   O quadro da parede dentro do Rastro, tudo numa tela: ① Mapa por setor
   (setor × frequência, só o que repete), ② Carga do mês por pessoa (Diárias,
   Semanais e Semana 1 a 5 do mês escolhido) e ③ Anomalias (as do Vistorias,
   por pessoa: do campo × do administrativo; sem dono do escritório = Novas).
   Setor e código ficam na tarefa (cron_tarefas.setor / .codigo); o POP fica
   em cron_tarefas.pop. "Avulsa" aqui = tarefa que não repete (uma vez só):
   entra na carga da semana com borda tracejada e tem contagem própria.
   Semana do mês: 1–7 = S1, 8–14 = S2, 15–21 = S3, 22 até o fim do mês = S4 (o quadro só tem Semana 1 a 4; 17/12/2026). */
const SETORES = [
  { id: 'GC', nome: 'Gestão de Custo', cor: '#C5D82E', tx: '#51534A' },
  { id: 'GE', nome: 'Gestão de Estoque', cor: '#8FD3B6', tx: '#51534A' },
  { id: 'CP', nome: 'Compras', cor: '#FFE14D', tx: '#51534A' },
  { id: 'SST', nome: 'Segurança do Trabalho', cor: '#FF8A1F', tx: '#fff' },
  { id: 'FIN', nome: 'Financeiro', cor: '#2F7FD8', tx: '#fff' },
  { id: 'RH', nome: 'Recursos Humanos', cor: '#A98BDB', tx: '#fff' },
  { id: 'AMB', nome: 'Ambiental', cor: '#F88A7A', tx: '#fff' },
  { id: 'CERT', nome: 'Certificação', cor: '#3EC6D9', tx: '#fff' },
  { id: 'DP', nome: 'Departamento Pessoal', cor: '#F0418C', tx: '#fff' },
  { id: 'MAN', nome: 'Manutenção', cor: '#111111', tx: '#fff' },   // 17/12/2026
];
const setorDe = id => SETORES.find(s => s.id === id) || null;
const opcoesSetor = sel => `<option value="">Sem setor</option>` + SETORES.map(s => `<option value="${s.id}" ${sel === s.id ? 'selected' : ''}>${s.id} · ${esc(s.nome)}</option>`).join('');
const COLS_MAPA = [
  { id: 'diaria', nome: 'Diárias' }, { id: 'semanal', nome: 'Semanais' }, { id: 'mensal', nome: 'Mensais' },
  { id: 'trisem', nome: 'Trimestral / Semestral' }, { id: 'anual', nome: 'Anuais' }, { id: 'quando', nome: 'Quando necessário' }, { id: 'fluxo', nome: 'Fluxos' },
];
/* Coluna do mapa: pela frequência; código "F-…" = fluxo; tarefa com código que
   não repete = "quando necessário" (rotina sem data fixa). Sem código e sem
   repetição = avulsa (não vai para o mapa). */
function colMapa(t) {
  if (/^F-/i.test(t.codigo || '')) return 'fluxo';
  const f = freqDaTarefa(t);
  if (!f) return t.codigo ? 'quando' : null;
  return f === 'trimestral' || f === 'semestral' ? 'trisem' : f;
}
const semQ = d => { const n = Number(String(d).slice(8, 10)); return n <= 7 ? 1 : n <= 14 ? 2 : n <= 21 ? 3 : 4; };
const ehAvulsa = t => !t.recorrencia || t.recorrencia === 'nenhuma';
const temPop = t => !!(t?.pop && ((t.pop.passos || []).length || limpo(t.pop.objetivo)));
const okVer = t => t.ativo !== false && (!t.privada || String(t.dono_email || '').toLowerCase() === meuEmail());
const feitaVez = (t, d) => ehAvulsa(t) ? t.situacao === 'feito' : estadoDe(`t:${t.id}:${d}`)?.situacao === 'feito';
/* Anomalias do Vistorias, item por item, ainda abertas. Escritório = do administrativo. */
function anomQuadro() {
  const out = [];
  for (const r of dados.vAnom || []) {
    const adm = /escrit/i.test(r.local || '');
    (Array.isArray(r.itens) ? r.itens : []).forEach((i, k) => {
      if (resolvido(i.status)) return;
      const quem = i.responsavel != null ? i.responsavel : r.responsavel;   // item sem dono = Novas
      const p = pessoaPorTexto(quem || '');
      out.push({ id: `${r.id}:${k}`, cod: r.codigo, lado: adm ? 'adm' : 'campo', pid: p?.id || null, quem: quem || '',
        txt: limpo(i.problema) || 'sem descrição', local: r.local || '', prazo: i.prazo || null, data: r.data || null });
    });
  }
  return out;
}
function painelQuadro() {
  const mes = est.qMes || hoje().slice(0, 7);
  const ini = mes + '-01', fim = iso(new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0));
  const nSem = 4;
  const semAgora = hoje().slice(0, 7) === mes ? semQ(hoje()) : 0;
  const tarefas = dados.tarefas.filter(okVer).filter(t => !(t.ate && t.ate < ini));
  const passaS = t => !est.qSetor || (est.qSetor === '-' ? !t.setor : t.setor === est.qSetor);
  const passaP = rs => !est.pessoa || (est.pessoa === '-' ? !rs.length : rs.includes(est.pessoa));
  const ini2 = p => p ? iniciais(p) : '—';
  const nomeCurto = s => { s = String(s || ''); return s.length > 34 ? s.slice(0, 32) + '…' : s; };

  /* ① mapa */
  const noMapa = tarefas.filter(t => colMapa(t) && passaS(t) && passaP(respsT(t)));
  const cartao = t => {
    const rs = respsT(t), s = setorDe(t.setor);
    return `<div class="qa-pi${t.so_mapa ? ' so-mapa' : ''}" role="button" tabindex="0" data-rot="${esc(t.id)}" title="${esc(t.titulo)}${t.so_mapa ? ' · só no mapa, ninguém conclui' : ''}">
      <b>${esc(t.codigo || '—')}</b> ${esc(nomeCurto(t.titulo))}
      <span class="qa-who">${rs.length ? rs.map(id => esc(ini2(pessoa(id)))).join(' ') : '—'}</span>${temPop(t) ? '<i class="qa-popi" title="Tem POP">📘</i>' : ''}</div>`;
  };
  const linhaSetor = (s, l) => `<tr><td class="qa-dep">${s ? `<div class="qa-dl"><b style="background:${s.cor};color:${s.tx}">${s.id}</b><small>${esc(s.nome)}</small></div>` : '<div class="qa-dl sem"><b>Sem setor</b><small>toque no cartão e escolha o setor</small></div>'}</td>
    ${COLS_MAPA.map(c => `<td>${l.filter(t => colMapa(t) === c.id).sort((a, b) => String(a.codigo || '~').localeCompare(String(b.codigo || '~'), 'pt-BR', { numeric: true }) || a.titulo.localeCompare(b.titulo, 'pt-BR')).map(cartao).join('')}</td>`).join('')}</tr>`;
  const setoresVer = SETORES.filter(s => !est.qSetor || est.qSetor === s.id);
  const semSetor = noMapa.filter(t => !t.setor);
  const mapa = `<table class="qa-mp"><thead><tr><th class="qa-dep">Departamento</th>${COLS_MAPA.map(c => `<th${c.id === 'fluxo' ? ' class="fl"' : ''}>${c.nome}</th>`).join('')}</tr></thead><tbody>
    ${setoresVer.map(s => linhaSetor(s, noMapa.filter(t => t.setor === s.id))).join('')}
    ${(!est.qSetor || est.qSetor === '-') && semSetor.length ? linhaSetor(null, semSetor) : ''}</tbody></table>`;

  /* ③ anomalias (colunas no fim da linha de cada pessoa, como no quadro da parede) */
  const vAn = podeVist(), todasAn = vAn ? anomQuadro() : [];
  const nAn = todasAn.length, nAtr = todasAn.filter(a => a.prazo && a.prazo < hoje()).length;
  const cardAn = (a, extra = '') => `<div class="qa-af${a.prazo && a.prazo < hoje() ? ' atr' : ''}" role="button" tabindex="0" data-visao="anomalias" title="${esc(a.cod)} · ${esc(a.txt)}">
      <b>${esc(nomeCurto(a.txt))}</b><span>${esc(a.cod)}${a.local ? ' · ' + esc(a.local) : ''}${a.prazo ? ' · até ' + esc(brCurto(a.prazo)) : ''}${a.prazo && a.prazo < hoje() ? ' · atrasada' : ''}${extra}</span></div>`;
  const novasAn = todasAn.filter(a => !a.pid);
  /* ② carga do mês por pessoa */
  let pes = pessoasAtivas();
  if (est.filtro === 'minhas') pes = pes.filter(p => p.id === eu()?.id);
  else if (est.pessoa && est.pessoa !== '-') pes = pes.filter(p => p.id === est.pessoa);
  const cols = [{ id: 'd', nome: 'Diárias' }, { id: 's', nome: 'Semanais' }, ...Array.from({ length: nSem }, (_, k) => ({ id: k + 1, nome: `Semana ${k + 1}` }))];
  const vezesMes = t => ocorrencias(t, ini, fim).filter(d => d >= ini && d <= fim);
  /* Filtros (16/12/2026, pedido dele): Todas · Atrasadas · Concluídas · Avulsas.
     Atrasada = vez com data antes de hoje e não concluída. Nas colunas Diárias e
     Semanais conta a semana atual até ontem (ex.: "2/3" = 2 das 3 vezes feitas). */
  const fil = est.qFiltro || '';
  const segH = segDe(hoje()), ontem = addDias(hoje(), -1);
  const vezesSemana = t => ontem < segH ? [] : ocorrencias(t, segH, ontem).filter(d => d >= segH && d <= ontem);
  const celulas = new Map();   // pid|col → [{t,d,av,ok,atr,sem}]
  const por = (pid, c, x) => { const k = pid + '|' + c; if (!celulas.has(k)) celulas.set(k, []); celulas.get(k).push(x); };
  const naEquipe = pid => pes.some(p => p.id === pid);
  let nAv = 0, nAvSem = 0, nAtrQ = 0, nOkQ = 0;
  for (const t of tarefas) {
    if (t.so_mapa || !passaS(t)) continue;
    const rs = respsT(t), f = freqDaTarefa(t);
    if (!rs.length) continue;
    if (f === 'diaria' || f === 'semanal') {
      const vs = vezesSemana(t), feitas = vs.filter(d => feitaVez(t, d)).length, falta = vs.length - feitas;
      for (const pid of rs) if (naEquipe(pid)) { nAtrQ += falta; nOkQ += feitas; }
      if (fil === 'av' || (fil === 'atr' && !falta) || (fil === 'ok' && !feitas)) continue;
      for (const pid of rs) por(pid, f === 'diaria' ? 'd' : 's', { t, sem: vs.length ? `${feitas}/${vs.length}` : '', atr: falta > 0 });
      continue;
    }
    for (const d of vezesMes(t)) {
      const av = ehAvulsa(t) && !t.codigo, ok = feitaVez(t, d), atr = !ok && d < hoje();
      for (const pid of rs) if (naEquipe(pid)) {
        if (av) { nAv++; if (semQ(d) === semAgora) nAvSem++; }
        if (atr) nAtrQ++; if (ok) nOkQ++;
      }
      if ((fil === 'av' && !av) || (fil === 'atr' && !atr) || (fil === 'ok' && !ok)) continue;
      for (const pid of rs) por(pid, semQ(d), { t, d, av, ok, atr });
    }
  }
  const chip = x => {
    const s = setorDe(x.t.setor);
    const rot = x.t.codigo || (s ? s.id : '');
    return `<span class="qa-mi${x.av ? ' av' : ''}${x.ok ? ' ok' : ''}${x.atr ? ' atr' : ''}" role="button" tabindex="0" data-rot="${esc(x.t.id)}" style="${s ? `background:${s.cor};color:${s.tx}` : ''}" title="${esc(x.t.titulo)}${x.d ? ' · ' + esc(brCurto(x.d)) : ''}${x.av ? ' · avulsa' : ''}${x.atr ? ' · atrasada' : x.ok ? ' · feita' : ''}">${rot ? `<b>${esc(rot)}</b> ` : ''}${esc(nomeCurto(x.t.titulo).slice(0, 18))}${x.sem ? ` <i class="qa-semf">${x.sem}</i>` : ''}${x.ok ? ' ✓' : ''}${x.atr && x.d ? ' !' : ''}</span>`;
  };
  const anCols = pid => vAn ? ['campo', 'adm'].map(l => `<td class="qa-ant">${todasAn.filter(a => a.pid === pid && a.lado === l).map(x => cardAn(x)).join('')}</td>`).join('') : '';
  const anHead = vAn ? '<th class="qa-anh">Do campo</th><th class="qa-anh">Do administrativo</th>' : '';
  let pior = null, carga;
  if (est.qDia) {
    /* Dia escolhido (botões SEG a SEX): tudo que era daquele dia, por pessoa. */
    const dia = est.qDia, passou = dia < hoje();
    const doDia = pid => tarefas.filter(t => passaS(t) && respsT(t).includes(pid)).flatMap(t => ocorrencias(t, dia, dia).filter(d => d === dia)
      .map(d => { const ok = feitaVez(t, d); return { t, d, av: ehAvulsa(t) && !t.codigo, ok, atr: !ok && passou }; }))
      .filter(x => (fil !== 'av' || x.av) && (fil !== 'atr' || x.atr) && (fil !== 'ok' || x.ok));
    carga = `<table class="qa-cg qa-dia"><thead><tr><th class="qa-ps">Pessoa</th><th class="qa-fx">✓ Feito</th><th class="qa-sw">${passou ? '✗ Não feito' : dia === hoje() ? 'Ainda não feito' : 'A fazer'}</th>${anHead}</tr></thead><tbody>${pes.map(p => {
      const l = doDia(p.id).sort((a, b) => String(a.t.codigo || '~').localeCompare(String(b.t.codigo || '~'))), ok = l.filter(x => x.ok), nao = l.filter(x => !x.ok);
      return `<tr><td class="qa-ps"><b>${esc((p.nome || '').split(' ')[0])}</b><small class="${nao.length && passou ? 'r' : ''}">${l.length ? `${ok.length} de ${l.length}` : '—'}</small></td><td>${ok.map(chip).join('')}</td><td class="${nao.length && passou ? 'pesada' : ''}">${nao.map(chip).join('')}</td>${anCols(p.id)}</tr>`;
    }).join('')}</tbody></table>`;
  } else {
    const linhasCarga = pes.map(p => {
      const avP = cols.filter(c => typeof c.id === 'number').reduce((n, c) => n + (celulas.get(p.id + '|' + c.id) || []).filter(x => x.av).length, 0);
      return `<tr><td class="qa-ps"><b>${esc((p.nome || '').split(' ')[0])}</b>${avP ? `<small>${avP} avulsa${avP > 1 ? 's' : ''}</small>` : ''}</td>${cols.map(c => {
        const l = (celulas.get(p.id + '|' + c.id) || []).sort((a, b) => (a.d || '').localeCompare(b.d || '') || String(a.t.codigo || '~').localeCompare(String(b.t.codigo || '~')));
        const pesada = !fil && typeof c.id === 'number' && l.length >= 6;
        if (!fil && typeof c.id === 'number' && (!pior || l.length > pior.n)) pior = { n: l.length, p, s: c.id };
        return `<td class="${pesada ? 'pesada ' : ''}${c.id === semAgora ? 'atual' : ''}"><div class="qa-cnt">${l.length || ''}${pesada ? ' ⚠' : ''}</div>${l.map(chip).join('')}</td>`;
      }).join('')}${anCols(p.id)}</tr>`;
    }).join('');
    carga = `<table class="qa-cg"><thead><tr><th class="qa-ps">Pessoa</th>${cols.map(c => `<th class="${typeof c.id === 'number' ? 'qa-sw' : 'qa-fx'}${c.id === semAgora ? ' atual' : ''}">${c.nome}${c.id === semAgora ? ' · agora' : ''}</th>`).join('')}${anHead}</tr></thead><tbody>${linhasCarga}</tbody></table>`;
  }
  const segV = est.qSem || segH;
  const botoesDia = [0, 1, 2, 3, 4].map(i => { const d = addDias(segV, i); return `<button type="button" class="qa-db${est.qDia === d ? ' on' : ''}${d === hoje() ? ' hoje' : ''}" data-qdia="${d}">${SEMANA[i + 1].toUpperCase()}<small>${brCurto(d)}</small></button>`; }).join('');
  const nPop = noMapa.filter(temPop).length;
  const [a0, m0] = mes.split('-').map(Number);
  const mesNav = n => { const d = new Date(a0, m0 - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  return `<div class="qa">
    <div class="qa-fil">
      <button type="button" class="btn mini" data-qmes="${mesNav(-1)}" aria-label="Mês anterior">‹</button><b class="qa-mes">${MESES[m0 - 1]}/${a0}</b><button type="button" class="btn mini" data-qmes="${mesNav(1)}" aria-label="Próximo mês">›</button>
      <select id="qaSetor" aria-label="Setor"><option value="">Todos os setores</option>${SETORES.map(s => `<option value="${s.id}" ${est.qSetor === s.id ? 'selected' : ''}>${s.id} · ${esc(s.nome)}</option>`).join('')}<option value="-" ${est.qSetor === '-' ? 'selected' : ''}>Sem setor</option></select>
      <select id="qaPessoa" aria-label="Pessoa"><option value="">Todas as pessoas</option>${pessoasAtivas().map(p => `<option value="${p.id}" ${est.pessoa === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>
      <span class="qa-fs">${[['', 'Todas'], ['atr', 'Atrasadas'], ['ok', 'Concluídas'], ['av', 'Avulsas']].map(([k, n]) => `<button type="button" class="cr-chip${k === 'atr' ? ' r' : ''}" data-qfil="${k}" aria-pressed="${fil === k}">${n}</button>`).join('')}</span>
      <span class="qa-dias"><button type="button" class="btn mini" data-qsem="-7" aria-label="Semana anterior">‹</button>${botoesDia}<button type="button" class="btn mini" data-qsem="7" aria-label="Próxima semana">›</button>${est.qDia ? '<button type="button" class="btn mini" data-qdia="">Mês ›</button>' : ''}</span>
      <button type="button" class="btn mini" id="qaImprimir">🖨 Imprimir</button>
      <span class="qa-leg"><span>📘 tem POP</span><span><span class="qa-mi ok" style="background:#C5D82E">GC ✓</span> feita</span><span><span class="qa-mi av">avulsa</span> uma vez só</span><span><span class="qa-pi so-mapa leg">mapa</span> só no mapa</span><span class="r">⚠ 6+ = semana pesada</span></span>
    </div>
    <div class="qa-res">
      <div class="qa-rb${nAtrQ ? ' r' : ''}${fil === 'atr' ? ' on' : ''}" role="button" tabindex="0" data-qfil="atr"><b>${nAtrQ}</b>atrasadas no mês</div>
      <div class="qa-rb${fil === 'ok' ? ' on' : ''}" role="button" tabindex="0" data-qfil="ok"><b>${nOkQ}</b>concluídas no mês</div>
      <div class="qa-rb${nAv ? ' av' : ''}${fil === 'av' ? ' on' : ''}" role="button" tabindex="0" data-qfil="av"><b>${nAv}</b>avulsas no mês${semAgora ? ` · ${nAvSem} nesta semana` : ''}</div>
      <div class="${pior && pior.n >= 6 ? 'r' : ''}"><b>${pior && pior.n ? `${esc((pior.p.nome || '').split(' ')[0])} · semana ${pior.s}` : '—'}</b>semana mais cheia${pior && pior.n ? ` (${pior.n})` : ''}</div>
      <div class="${nAtr ? 'r' : ''}"><b>${vAn ? `${nAn} abertas${nAtr ? ' · ' + nAtr + ' atrasadas' : ''}` : '—'}</b>anomalias</div>
      <div><b>${noMapa.length ? Math.round(nPop * 100 / noMapa.length) : 0}%</b>do mapa com POP</div>
    </div>
    <div class="qa-grid">
      <section class="qa-pn"><header style="background:#84BD00">Mapa por setor <small>o que repete e os cartões só do mapa · toque no cartão para abrir a tarefa e o POP</small></header><div class="qa-rol">${mapa}</div></section>
      <section class="qa-pn"><header class="qa-hd2"><span style="background:#744F28">${est.qDia ? `Tarefas do dia · ${SEMANA[dataDe(est.qDia).getDay()]} ${brCurto(est.qDia)}` : 'Carga do mês por pessoa'} <small>${fil === 'atr' ? 'mostrando só as atrasadas' : fil === 'ok' ? 'mostrando só as concluídas' : fil === 'av' ? 'mostrando só as avulsas' : est.qDia ? 'diárias, semanais e o que tinha data neste dia' : 'monta sozinha pela data de cada tarefa'}</small></span>${vAn ? `<span class="an" style="background:#C0392B">Anomalias <small>${nAn} em aberto</small></span>` : ''}</header>
        <div class="qa-rol">${carga}</div>
        ${vAn ? `<div class="qa-novas"><b>NOVAS — ainda sem dono (${novasAn.length})</b><div class="qa-nv-l">${novasAn.slice(0, 12).map(a => cardAn(a, ' · ' + esc(a.quem || 'sem responsável'))).join('')}</div>${novasAn.length > 12 ? `<small>+ ${novasAn.length - 12} na aba Anomalias</small>` : ''}
          <div class="qa-an-bts"><button type="button" class="btn mini" id="qaAnNova">+ Anomalia</button> <button type="button" class="btn mini" data-visao="anomalias">Abrir Anomalias ›</button></div></div>` : '<p class="dica" style="padding:8px 12px">As anomalias vêm do Vistorias. Peça ao administrador a liberação "Vistorias" para vê-las aqui.</p>'}</section>
    </div>
  </div>`;
}
function ligarQuadro() {
  const r = alvo; if (!r) return;
  r.querySelectorAll('[data-qmes]').forEach(b => b.onclick = () => { est.qMes = b.dataset.qmes; desenhar(); });
  if ($('qaSetor')) $('qaSetor').onchange = e => { est.qSetor = e.target.value; desenhar(); };
  if ($('qaPessoa')) $('qaPessoa').onchange = e => { est.pessoa = e.target.value; desenhar(); };
  r.querySelectorAll('[data-qfil]').forEach(b => b.onclick = () => { const k = b.dataset.qfil; est.qFiltro = est.qFiltro === k ? '' : k; desenhar(); });
  r.querySelectorAll('[data-qdia]').forEach(b => b.onclick = () => { const d = b.dataset.qdia; est.qDia = est.qDia === d ? '' : d; if (d) est.qMes = d.slice(0, 7); desenhar(); });
  r.querySelectorAll('[data-qsem]').forEach(b => b.onclick = () => { est.qSem = addDias(est.qSem || segDe(hoje()), +b.dataset.qsem); if (est.qDia) est.qDia = ''; desenhar(); });
  if ($('qaImprimir')) $('qaImprimir').onclick = () => { document.body.classList.add('qa-imprimindo'); window.print(); setTimeout(() => document.body.classList.remove('qa-imprimindo'), 500); };
  if ($('qaAnNova')) $('qaAnNova').onclick = abrirAnomQuadro;
}
/* + Anomalia no quadro: grava no Vistorias (mesmo lugar das outras). Do administrativo = local Escritório. */
function abrirAnomQuadro() {
  const d = dialogo();
  d.innerHTML = `<form method="dialog" id="qaAnForm"><h3>⚠ Nova anomalia</h3>
    <div class="grade">
      <label class="campo plena">O que aconteceu<textarea id="qaAnTxt" rows="2" maxlength="300" required placeholder="Ex.: pacote de boletins da Faca não chegou"></textarea></label>
      <div class="campo plena">De onde veio<span class="cr-sits"><label><input type="radio" name="qaLado" value="campo" checked> Do campo</label><label><input type="radio" name="qaLado" value="adm"> Do administrativo</label></span></div>
      <label class="campo" id="qaLocCampo">Local<select id="qaAnLocal">${LOCAIS_AN.filter(x => x !== 'Escritório').map(x => `<option>${esc(x)}</option>`).join('')}</select></label>
      <label class="campo">Quem resolve<select id="qaAnResp"><option value="">Ainda sem dono (Novas)</option>${pessoasAtivas().map(p => `<option value="${esc(p.nome)}">${esc(p.nome)}</option>`).join('')}</select></label>
      <label class="campo">Prazo<input type="date" id="qaAnPrazo" value="${addDias(hoje(), 3)}"></label>
    </div>
    <p class="cr-erro" id="qaAnErro" hidden>Escreva o que aconteceu.</p>
    <div class="barra entre"><span></span><span class="barra"><button class="btn" value="cancelar" formnovalidate>Fechar</button><button type="button" class="btn principal" id="qaAnSalvar">Registrar</button></span></div></form>`;
  d.showModal();
  d.querySelectorAll('input[name=qaLado]').forEach(x => x.onchange = () => { $('qaLocCampo').hidden = d.querySelector('input[name=qaLado]:checked').value === 'adm'; });
  $('qaAnSalvar').onclick = async () => {
    const txt = limpo($('qaAnTxt').value);
    if (!txt) { $('qaAnErro').hidden = false; $('qaAnTxt').focus(); return; }
    if (!estado.cliente || !navigator.onLine) return alert('Sem internet agora. Registre quando a conexão voltar.');
    const adm = d.querySelector('input[name=qaLado]:checked').value === 'adm';
    const sc = estado.cliente.schema('vistorias');
    const { data: cods } = await sc.from('anomalias_relatorios').select('codigo').like('codigo', 'ANOM-%').then(x => x, e => ({ error: e }));
    const maior = (cods || []).reduce((m, x) => { const k = /^ANOM-(\d+)$/.exec(x.codigo || ''); return k ? Math.max(m, +k[1]) : m; }, 0);
    const resp = $('qaAnResp').value || '';
    const linha = { codigo: 'ANOM-' + String(maior + 1).padStart(3, '0'), local: adm ? 'Escritório' : $('qaAnLocal').value, responsavel: resp || (acesso.nome || acesso.email || ''),
      data: hoje(), observacoes: 'Registrada pelo Quadro do Administrativo (Rastro).',
      itens: [{ uid: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), foto: '', plano: '', prazo: $('qaAnPrazo').value || addDias(hoje(), 3), status: 'Aberta', fim_obs: '', fim_data: '', fim_foto: '', problema: txt, responsavel: resp }] };
    const { data, error } = await sc.from('anomalias_relatorios').insert(linha).select('id,codigo,local,responsavel,data,itens').single().then(x => x, e => ({ error: e }));
    if (error) return alert('Não deu para registrar a anomalia: ' + (error.message || 'erro'));
    dados.vAnom = [data, ...(dados.vAnom || [])]; salvarCache();
    d.close(); avisar();
  };
}
/* ---------------- POP dentro do cartão (16/12/2026, pedido do Guilherme) ----------------
   "Dentro do cartão da tarefa já ter o POP, como fazer, com print." Quem faz a
   tarefa escreve: objetivo, passos (texto + print colado com Ctrl+V ou foto),
   "se der problema", links e o que precisa. O gestor (admin) aprova. Fica em
   cron_tarefas.pop (jsonb). O print é reduzido (até 1000 px, JPEG) e guardado
   junto — vai no backup diário como o resto da tarefa. */
const POP_MAX_PX = 1000;
function reduzirImg(arq) {
  return new Promise((ok, falha) => {
    const fr = new FileReader();
    fr.onerror = () => falha(new Error('não li a imagem'));
    fr.onload = () => {
      const im = new Image();
      im.onerror = () => falha(new Error('imagem inválida'));
      im.onload = () => {
        const k = Math.min(1, POP_MAX_PX / Math.max(im.width, im.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
        const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(im, 0, 0, cv.width, cv.height);
        ok(cv.toDataURL('image/jpeg', 0.72));
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(arq);
  });
}
/* Cartão "só no mapa": informação e POP, sem concluir. Os campos se mudam voltando para tarefa normal. */
function abrirSoMapa(t) {
  const d = dialogo(), s = setorDe(t.setor), ds = textoDias(t);
  d.innerHTML = `<form method="dialog" class="cr-sm-dlg"><div class="qa-pop-cab">
      <div class="qa-pop-cod" style="${s ? `background:${s.cor};color:${s.tx}` : ''}"><b>${esc(t.codigo || (s ? s.id : '—'))}</b><small>${esc(s ? s.nome : 'sem setor')}</small></div>
      <div><h3>${esc(t.titulo)}</h3><div class="qa-pop-tags"><span class="mapa">🗂 Só no mapa</span><span>${esc(repTexto(t))}${ds && !repTexto(t).includes(ds) ? ' · ' + esc(ds) : ''}</span><span>${esc(nomesDe(respsT(t)) || 'sem responsável')}</span>${suporteDe(t) ? `<span>🤝 Suporte: ${esc(suporteDe(t).nome)}</span>` : ''}</div></div>
      <button class="cr-tk-x" value="fechar" aria-label="Fechar">×</button></div>
    ${t.descricao ? `<p class="cr-sm-desc">${esc(t.descricao)}</p>` : ''}
    <p class="dica">Este cartão só mostra que a tarefa existe. Não entra no Quadro da semana, não atrasa e ninguém precisa concluir.</p>
    <div class="cr-tk-pe"><button type="button" class="btn" id="smPop">📘 ${temPop(t) ? 'Ver o POP' : 'Sem POP ainda'}</button><span class="barra">
      ${acesso.admin ? '<button type="button" class="btn" id="smNormal">Voltar a ser tarefa normal</button>' : ''}<button class="btn principal" value="fechar">Fechar</button></span></div></form>`;
  if (!d.open) d.showModal();
  $('smPop').onclick = () => abrirPop(t, null);
  if ($('smNormal')) $('smNormal').onclick = async () => { $('smNormal').disabled = true; recado(await gravar('cron_tarefas', 'id', { ...t, so_mapa: false })); d.close(); };
}
function abrirPop(t, chave, editar = false) {
  const d = dialogo();
  const pode = !!t && (acesso.admin || respsT(t).includes(eu()?.id) || String(t.dono_email || '').toLowerCase() === meuEmail());
  const pop = JSON.parse(JSON.stringify(t.pop || {}));
  pop.passos = Array.isArray(pop.passos) ? pop.passos : [];
  pop.links = Array.isArray(pop.links) ? pop.links : [];
  const s = setorDe(t.setor);
  const voltar = () => { if (t.so_mapa) abrirSoMapa(t); else if (chave) abrirTarefa(chave); else d.close(); };
  const cab = `<div class="qa-pop-cab">
      <div class="qa-pop-cod" style="${s ? `background:${s.cor};color:${s.tx}` : ''}"><b>${esc(t.codigo || (s ? s.id : 'POP'))}</b><small>${esc(s ? s.nome : 'sem setor')}</small></div>
      <div><h3>${esc(t.titulo)}</h3><div class="qa-pop-tags"><span>${esc(repTexto(t))}</span><span>${esc(nomesDe(respsT(t)) || 'sem responsável')}</span>${suporteDe(t) ? `<span>🤝 Suporte: ${esc(suporteDe(t).nome)}</span>` : ''}${pop.aprovado_em ? `<span class="ok">POP aprovado ✓ ${esc(brCurto(pop.aprovado_em))}</span>` : temPop(t) ? '<span class="pend">aguardando aprovação</span>' : ''}</div></div>
      <button type="button" class="cr-tk-x" id="popFechar" aria-label="Fechar">×</button></div>`;
  if (!editar) {
    const vazio = !temPop(t);
    d.innerHTML = `<form method="dialog" class="qa-pop">${cab}
      ${vazio ? `<div class="qa-pop-vazio"><b>Esta tarefa ainda não tem POP.</b><p>O POP é o passo a passo de como fazer, com print de cada tela. Quem faz a tarefa é quem escreve.</p></div>` : `
      <div class="qa-pop-corpo"><div class="qa-pop-esq">
        ${pop.objetivo ? `<div class="qa-pop-bl"><h4>Objetivo</h4><p>${esc(pop.objetivo)}</p></div>` : ''}
        ${pop.passos.map((p, k) => `<div class="qa-pop-passo"><span class="n">${k + 1}</span><div class="tx"><b>${esc(p.titulo || '')}</b><p>${esc(p.texto || '')}</p></div>${p.img ? `<a href="${p.img}" target="_blank" rel="noopener" class="im" title="Abrir o print grande"><img src="${p.img}" alt="Print do passo ${k + 1}"></a>` : ''}</div>`).join('')}
        ${pop.problema ? `<div class="qa-pop-prob"><h4>⚠ Se der problema</h4><p>${esc(pop.problema)}</p></div>` : ''}
      </div><aside class="qa-pop-lado">
        ${pop.links.length ? `<div class="qa-pop-bl"><h4>Links</h4>${pop.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">🔗 ${esc(l.rot || l.url)}</a>`).join('')}</div>` : ''}
        ${pop.precisa ? `<div class="qa-pop-bl"><h4>O que precisa</h4><p>${esc(pop.precisa)}</p></div>` : ''}
        ${pop.tempo ? `<div class="qa-pop-bl"><h4>Tempo médio</h4><p>${esc(pop.tempo)}</p></div>` : ''}
        <div class="qa-pop-bl ver"><h4>Versão</h4><p>${pop.escrito_por ? `Escrito por <b>${esc(pop.escrito_por)}</b> · ${esc(brCurto(pop.escrito_em || ''))}` : ''}${pop.aprovado_por ? `<br>Aprovado por ${esc(pop.aprovado_por)} ✓` : '<br>Ainda não aprovado'}<br>Revisar a cada 6 meses</p></div>
      </aside></div>`}
      <div class="cr-tk-pe"><button type="button" class="btn" id="popVoltar">‹ Voltar à tarefa</button><span class="barra">
        ${!vazio && acesso.admin && !pop.aprovado_em ? '<button type="button" class="btn" id="popAprovar">✓ Aprovar POP</button>' : ''}
        ${!vazio ? '<button type="button" class="btn" id="popImprimir">🖨 Imprimir</button>' : ''}
        ${pode ? `<button type="button" class="btn principal" id="popEditar">✏️ ${vazio ? 'Escrever o POP' : 'Editar POP'}</button>` : ''}</span></div>
    </form>`;
    if (!d.open) d.showModal();
    $('popFechar').onclick = () => d.close();
    $('popVoltar').onclick = voltar;
    if ($('popEditar')) $('popEditar').onclick = () => abrirPop(t, chave, true);
    if ($('popImprimir')) $('popImprimir').onclick = () => { document.body.classList.add('qa-imprimindo-pop'); window.print(); setTimeout(() => document.body.classList.remove('qa-imprimindo-pop'), 500); };
    if ($('popAprovar')) $('popAprovar').onclick = async () => {
      const novo = { ...pop, aprovado_por: acesso.nome || acesso.email || '', aprovado_em: hoje() };
      const r = await gravar('cron_tarefas', 'id', { ...t, pop: novo }); t.pop = novo; recado(r); abrirPop(t, chave);
    };
    return;
  }
  // ---- edição ----
  const passoHtml = (p, k) => `<div class="qa-pe-passo" data-k="${k}"><span class="n">${k + 1}</span>
      <div class="tx"><input class="qa-pe-tit" maxlength="90" value="${esc(p.titulo || '')}" placeholder="Nome do passo (ex.: Abrir a tela de lançamento)">
      <textarea class="qa-pe-txt" rows="2" maxlength="600" placeholder="Explique em uma ou duas linhas">${esc(p.texto || '')}</textarea>
      <span class="qa-pe-bts"><button type="button" class="cr-tk-link" data-sobe="${k}" ${k ? '' : 'disabled'}>↑</button><button type="button" class="cr-tk-link" data-desce="${k}">↓</button><button type="button" class="cr-tk-link perigo" data-tira="${k}">tirar passo</button></span></div>
      <label class="qa-pe-img${p.img ? ' tem' : ''}" tabindex="0" data-img="${k}" title="Clique e cole o print (Ctrl+V) ou toque para escolher foto">${p.img ? `<img src="${p.img}" alt="">` : '<span>📋 Clique aqui e cole o print (Ctrl+V)<br>ou toque para tirar foto</span>'}<input type="file" accept="image/*" capture="environment" hidden></label></div>`;
  const desenharEd = () => {
    d.innerHTML = `<form method="dialog" class="qa-pop ed">${cab}
      <div class="qa-pe">
        <label class="campo plena">Objetivo — para que serve esta tarefa<textarea id="peObj" rows="2" maxlength="400">${esc(pop.objetivo || '')}</textarea></label>
        <div id="pePassos">${pop.passos.map(passoHtml).join('')}</div>
        <button type="button" class="qa-pe-add" id="peAdd">＋ Adicionar passo</button>
        <label class="campo plena">⚠ Se der problema — o que fazer<textarea id="peProb" rows="3" maxlength="800" placeholder="Ex.: boletim sem assinatura → não lance, coloque na baia Anomalia e registre a anomalia">${esc(pop.problema || '')}</textarea></label>
        <div class="grade">
          <label class="campo">O que precisa<input id="pePrec" maxlength="200" value="${esc(pop.precisa || '')}" placeholder="Acesso ao sistema, pacote…"></label>
          <label class="campo">Tempo médio<input id="peTempo" maxlength="60" value="${esc(pop.tempo || '')}" placeholder="40 min"></label>
        </div>
        <div class="campo plena">Links (pasta do Drive, tela do sistema, fluxo)<div id="peLinks">${pop.links.map((l, k) => `<div class="qa-pe-link"><input data-lr="${k}" maxlength="60" value="${esc(l.rot || '')}" placeholder="Nome"><input data-lu="${k}" maxlength="400" value="${esc(l.url || '')}" placeholder="https://…"><button type="button" class="cr-tk-link perigo" data-ltira="${k}">×</button></div>`).join('')}</div><button type="button" class="cr-tk-link" id="peLinkAdd">+ link</button></div>
        <p class="dica">Os prints ficam guardados junto com a tarefa. Ao salvar, o POP volta para "aguardando aprovação".</p>
      </div>
      <div class="cr-tk-pe"><button type="button" class="btn" id="peCancelar">Cancelar</button><button type="button" class="btn principal" id="peSalvar">Salvar POP</button></div></form>`;
    if (!d.open) d.showModal();
    $('popFechar').onclick = () => d.close();
    $('peCancelar').onclick = () => abrirPop(t, chave);
    const lerCampos = () => {
      pop.objetivo = limpo($('peObj').value); pop.problema = limpo($('peProb').value);
      pop.precisa = limpo($('pePrec').value); pop.tempo = limpo($('peTempo').value);
      d.querySelectorAll('.qa-pe-passo').forEach(el => { const k = +el.dataset.k; pop.passos[k].titulo = limpo(el.querySelector('.qa-pe-tit').value); pop.passos[k].texto = limpo(el.querySelector('.qa-pe-txt').value); });
      d.querySelectorAll('[data-lr]').forEach(el => { pop.links[+el.dataset.lr].rot = limpo(el.value); });
      d.querySelectorAll('[data-lu]').forEach(el => { pop.links[+el.dataset.lu].url = limpo(el.value); });
    };
    $('peAdd').onclick = () => { lerCampos(); pop.passos.push({ titulo: '', texto: '', img: '' }); desenharEd(); d.querySelector('.qa-pe-passo:last-child .qa-pe-tit')?.focus(); };
    $('peLinkAdd').onclick = () => { lerCampos(); pop.links.push({ rot: '', url: '' }); desenharEd(); };
    d.querySelectorAll('[data-ltira]').forEach(b => b.onclick = () => { lerCampos(); pop.links.splice(+b.dataset.ltira, 1); desenharEd(); });
    d.querySelectorAll('[data-tira]').forEach(b => b.onclick = () => { lerCampos(); if (confirm('Tirar este passo?')) { pop.passos.splice(+b.dataset.tira, 1); desenharEd(); } });
    d.querySelectorAll('[data-sobe]').forEach(b => b.onclick = () => { lerCampos(); const k = +b.dataset.sobe; if (k) { [pop.passos[k - 1], pop.passos[k]] = [pop.passos[k], pop.passos[k - 1]]; desenharEd(); } });
    d.querySelectorAll('[data-desce]').forEach(b => b.onclick = () => { lerCampos(); const k = +b.dataset.desce; if (k < pop.passos.length - 1) { [pop.passos[k + 1], pop.passos[k]] = [pop.passos[k], pop.passos[k + 1]]; desenharEd(); } });
    const porImg = async (k, arq) => {
      if (!arq || !/^image\//.test(arq.type)) return;
      try { lerCampos(); pop.passos[k].img = await reduzirImg(arq); desenharEd(); } catch (e) { alert('Não deu para usar essa imagem: ' + e.message); }
    };
    d.querySelectorAll('[data-img]').forEach(el => {
      const k = +el.dataset.img, inp = el.querySelector('input[type=file]');
      inp.onchange = () => porImg(k, inp.files[0]);
      el.onpaste = ev => { const f = [...(ev.clipboardData?.items || [])].find(i => i.type.startsWith('image/'))?.getAsFile(); if (f) { ev.preventDefault(); porImg(k, f); } };
    });
    // colar com Ctrl+V em qualquer lugar do POP: vai para o último passo sem print (ou cria um passo novo)
    d.onpaste = ev => {
      if (ev.target.closest?.('[data-img]') || ev.defaultPrevented) return;
      const f = [...(ev.clipboardData?.items || [])].find(i => i.type.startsWith('image/'))?.getAsFile();
      if (!f) return;
      ev.preventDefault(); lerCampos();
      let k = pop.passos.findIndex(p => !p.img);
      if (k < 0) { pop.passos.push({ titulo: '', texto: '', img: '' }); k = pop.passos.length - 1; }
      porImg(k, f);
    };
    $('peSalvar').onclick = async () => {
      lerCampos();
      pop.passos = pop.passos.filter(p => p.titulo || p.texto || p.img);
      pop.links = pop.links.filter(l => l.url);
      const novo = { ...pop, escrito_por: acesso.nome || acesso.email || '', escrito_em: hoje(), aprovado_por: null, aprovado_em: null };
      const r = await gravar('cron_tarefas', 'id', { ...t, pop: novo });
      t.pop = novo; d.onpaste = null; recado(r); abrirPop(t, chave);
    };
  };
  desenharEd();
}
function escolhaPessoa() {
  const ps = pessoasAtivas();
  const chip = (id, nome, ini) => `<button type="button" class="cr-sp${est.pessoa === id && est.filtro !== 'minhas' ? ' on' : ''}" data-sempessoa="${esc(id)}">${ini != null ? `<span class="cr-av">${esc(ini)}</span>` : ''}${esc(nome)}</button>`;
  return `<div class="cr-sp-lin">${chip('', 'Todos', null)}${ps.map(p => chip(p.id, p.nome.split(' ')[0], iniciais(p))).join('')}</div>`;
}
/* Placar do dia (02/12/2026, pedido dele: "Vinícius, o que você tinha que
   fazer hoje? Foi feito ou não?"). Cada aba de seg a sex mostra "5 de 8" e a
   lista do dia vem em duas partes: Não feito (A fazer, se o dia ainda não
   passou) e Feito ✓. Entra o que vence no dia e o que foi concluído no dia. */
function semana() {
  const seg = segDe(est.dia), sex = addDias(seg, 4);
  const feitosNo = d => filtrados().filter(i => i.sit === 'feito' && i.feitaEm === d);
  // "Começa:" (período mensal) e "cobrar" não contam no placar: o prazo é outro dia
  const marcasDe = d => itensDoDia(d).filter(x => x.inicio || x.cobrar);
  const doDia = d => unicos([...itensDoDia(d).filter(x => !x.inicio && !x.cobrar), ...feitosNo(d)]);
  const abas = [0, 1, 2, 3, 4].map(i => {
    const d = addDias(seg, i), l = doDia(d), ok = l.filter(x => x.sit === 'feito').length;
    const falta = l.length - ok, passou = d < hoje();
    const cls = ['cr-sd', d === est.dia ? 'sel' : '', d === hoje() ? 'hoje' : '', l.length && !falta ? 'tudo' : '', falta && (passou || l.some(atrasado)) ? 'atraso' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-semdia="${d}" role="tab" aria-selected="${d === est.dia}">
      <b>${SEMANA[i + 1]}</b><small>${brCurto(d)}</small><span class="cr-sd-q">${l.length ? (falta ? `${ok} de ${l.length}` : `✓ ${ok} de ${l.length}`) : '—'}</span></button>`;
  }).join('');
  const l = doDia(est.dia).sort(ordemItens), marcas = unicos(marcasDe(est.dia)).filter(x => !l.some(y => y.chave === x.chave));
  const feitos = l.filter(x => x.sit === 'feito'), abertos = l.filter(x => x.sit !== 'feito');
  const pct = l.length ? Math.round(feitos.length * 100 / l.length) : 0;
  const passou = est.dia < hoje();
  const fds = unicos([...itensDoDia(addDias(seg, 5)), ...itensDoDia(addDias(seg, 6))]).length;
  const nomeP = est.filtro === 'minhas' ? 'Só as minhas' : est.pessoa === '-' ? 'Sem responsável' : est.pessoa ? (pessoa(est.pessoa)?.nome || '') : 'Todos';
  const rotAberto = passou ? '✗ Não feito' : est.dia === hoje() ? 'Ainda não feito' : 'A fazer';
  return `<div class="cr-semana">
    ${escolhaPessoa()}
    <div class="cr-mes-nav">
      <button type="button" class="btn mini" data-semnav="-7" aria-label="Semana anterior">‹</button>
      <b>${brCurto(seg)} a ${brCurto(sex)}</b>
      <button type="button" class="btn mini" data-semnav="7" aria-label="Próxima semana">›</button>
      <button type="button" class="btn mini" data-semnav="0">Esta semana</button>
    </div>
    <div class="cr-sd-abas" role="tablist">${abas}</div>
    <div class="cr-lista">
      <div class="cr-lista-cab"><b>${SEMANA[dataDe(est.dia).getDay()]}, ${brCurto(est.dia)}${est.dia === hoje() ? ' · hoje' : ''} · ${esc(nomeP)}</b></div>
      ${l.length ? `<div class="cr-placar${!abertos.length ? ' tudo' : passou ? ' ruim' : ''}"><b>${feitos.length} de ${l.length}</b><span>${!abertos.length ? 'tudo feito ✓' : `${feitos.length === 1 ? 'feita' : 'feitas'} · ${abertos.length} ${passou ? (abertos.length === 1 ? 'não feita' : 'não feitas') : (abertos.length === 1 ? 'falta' : 'faltam')}`}</span>
        <div class="cr-sd-barra" title="${pct}% feito"><i style="width:${pct}%"></i></div></div>` : ''}
      ${abertos.length ? `<h4 class="cr-sd-sec ${passou || est.dia === hoje() ? 'ruim' : ''}">${rotAberto} <span>${abertos.length}</span></h4>${abertos.map(linha).join('')}` : ''}
      ${feitos.length ? `<h4 class="cr-sd-sec ok">✓ Feito <span>${feitos.length}</span></h4>${feitos.map(linha).join('')}` : ''}
      ${marcas.length ? `<h4 class="cr-sd-sec">Começa ou cobrar neste dia <span>${marcas.length}</span></h4><p class="cr-sub">Não contam no placar: o prazo é outro dia.</p>${marcas.map(linha).join('')}` : ''}
      ${!l.length && !marcas.length ? '<p class="cr-vazio">Nada neste dia.</p>' : ''}
      <button type="button" class="cr-sd-nova" id="crSemNova">+ Tarefa ${SEMANA[dataDe(est.dia).getDay()].toLowerCase()} ${brCurto(est.dia)}</button>
      ${fds ? `<p class="cr-sub">Fim de semana: ${fds} ${fds === 1 ? 'tarefa' : 'tarefas'} no sábado ou domingo — veja no Calendário.</p>` : ''}
    </div>
  </div>`;
}
const COR_UNICA = '#51534A', COR_APP = '#A9ACA3';
const legendaAno = () => legendaFreq() + `<span><i style="background:${COR_UNICA}"></i>Única</span><span><i style="background:${COR_APP}"></i>Do app</span>`;
function passaTarefa(t, resps) {
  const meu = eu();
  if (est.filtro === 'minhas' && (!meu || !resps.includes(meu.id))) return false;
  if (est.pessoa === '-' && resps.length) return false;
  if (est.pessoa && est.pessoa !== '-' && !resps.includes(est.pessoa)) return false;
  if (est.area && (t.area || 'esc') !== est.area) return false;
  if (est.origem === 'app') return false;
  return true;
}
function ano() {
  const a = est.ano, ini = `${a}-01-01`, fim = `${a}-12-31`;
  const marcas = new Map();
  const marca = (d, c) => { if (!d || d < ini || d > fim) return; if (!marcas.has(d)) marcas.set(d, new Set()); marcas.get(d).add(c); };
  for (const t of dados.tarefas) {
    if (t.ativo === false || t.so_mapa || !t.data) continue;
    if (t.privada && String(t.dono_email || '').toLowerCase() !== meuEmail()) continue;
    const resps = respsT(t);
    if (!passaTarefa(t, resps)) continue;
    const rep = t.recorrencia && t.recorrencia !== 'nenhuma';
    if (!rep) { marca(t.data, 'unica'); continue; }
    const f = freqDaTarefa(t) || 'mensal';
    for (const d of ocorrencias(t, ini, fim)) marca(prazoDe(t, d) || d, f);
  }
  if (est.origem !== 'avulsa') for (const it of filtrados()) if (it.auto) marca(it.data, 'app');
  const ordem = [...FREQ.map(f => f.id), 'unica', 'app'];
  const cor = c => c === 'unica' ? COR_UNICA : c === 'app' ? COR_APP : freqDe(c).cor;
  const atr = new Map();
  for (const it of filtrados()) if (atrasado(it) && it.data.startsWith(a + '-')) atr.set(it.data.slice(0, 7), (atr.get(it.data.slice(0, 7)) || 0) + 1);
  const meses = MESES.map((nome, m) => {
    const mm = `${a}-${String(m + 1).padStart(2, '0')}`;
    const pri = new Date(a, m, 1).getDay(), n = new Date(a, m + 1, 0).getDate();
    let cel = SEMANA.map(x => `<span class="cr-an-sem">${x[0]}</span>`).join('') + '<span></span>'.repeat(pri);
    let tot = 0;
    for (let d = 1; d <= n; d++) {
      const s = `${mm}-${String(d).padStart(2, '0')}`, w = (pri + d - 1) % 7, cs = marcas.get(s);
      const pts = cs ? ordem.filter(c => cs.has(c)) : [];
      if (pts.length) tot++;
      cel += `<button type="button" class="cr-an-dia${w === 0 || w === 6 ? ' fds' : ''}${s === hoje() ? ' hoje' : ''}" data-anodia="${s}" aria-label="${br(s)}">${d}<span class="cr-an-pts">${pts.slice(0, 4).map(c => `<i style="background:${cor(c)}"></i>`).join('')}</span></button>`;
    }
    return `<div class="cr-an-mes${mm === hoje().slice(0, 7) ? ' atual' : ''}">
      <button type="button" class="cr-an-tit" data-anomes="${mm}"><b>${nome}</b>${atr.get(mm) ? `<span class="cr-an-atr">${atr.get(mm)} ${atr.get(mm) === 1 ? 'atrasada' : 'atrasadas'}</span>` : `<small>${tot} ${tot === 1 ? 'dia' : 'dias'}</small>`}</button>
      <div class="cr-an-grade">${cel}</div></div>`;
  }).join('');
  return `<div class="cr-ano">
    ${escolhaPessoa()}
    <div class="cr-mes-nav">
      <button type="button" class="btn mini" data-anonav="-1" aria-label="Ano anterior">‹</button>
      <b>${a}</b>
      <button type="button" class="btn mini" data-anonav="1" aria-label="Próximo ano">›</button>
      <button type="button" class="btn mini" data-anonav="0">Este ano</button>
      <button type="button" class="btn mini" data-visao="calendario">Ver o mês</button>
    </div>
    <div class="cr-an-meses">${meses}</div>
    <p class="cr-sub">Toque num dia para ver as tarefas no Calendário, ou no nome do mês para abrir o mês.</p>
  </div>`;
}

function calendario() {
  const itens = filtrados();
  const [a, m] = est.mes.split('-').map(Number);
  const primeiro = new Date(a, m - 1, 1);
  const ini = new Date(primeiro); ini.setDate(1 - primeiro.getDay());
  const ult = new Date(a, m, 0);
  const fim = new Date(ult); fim.setDate(ult.getDate() + (6 - ult.getDay()));
  const porDia = new Map();
  const por = (d, it) => { if (!porDia.has(d)) porDia.set(d, []); porDia.get(d).push(it); };
  for (const it of itens) {
    por(it.data, it);
    // tarefa com período: aparece também no dia em que começa ("Começa: …")
    if (it.comeca && it.comeca !== it.data && it.sit !== 'feito') por(it.comeca, { ...it, inicio: true });
    // bloqueada com data de cobrança: aparece também no dia de cobrar
    if (it.sit === 'bloqueado' && it.bloq?.cobrar && it.bloq.cobrar !== it.data) por(it.bloq.cobrar, { ...it, cobrar: true });
  }
  let cel = '';
  for (let d = new Date(ini); d <= fim; d.setDate(d.getDate() + 1)) {
    const s = iso(d), fora = d.getMonth() !== m - 1;
    const l = (porDia.get(s) || []).slice().sort(ordemItens);
    const temAtraso = l.some(atrasado);
    // bolinhas = situação (07/11/2026): atrasado, a fazer, em andamento, bloqueado, concluído
    const sits = ['atraso', 'afazer', 'fazendo', 'bloqueado', 'feito'].filter(k => l.some(x => sitCor(x) === k));
    const cls = ['cr-dia', fora ? 'fora' : '', s === hoje() ? 'hoje' : '', s === est.dia ? 'sel' : '', temAtraso ? 'atraso' : ''].filter(Boolean).join(' ');
    cel += `<button type="button" class="${cls}" data-dia="${s}" aria-label="${br(s)}: ${l.length} itens">
      <span class="n">${d.getDate()}</span>
      <span class="pts">${sits.map(k => `<i style="background:${COR_SIT[k]}"></i>`).join('')}</span>
      <span class="cr-evs">${l.slice(0, 3).map(x => `<span class="cr-ev s-${sitCor(x)}">${x.cobrar ? 'Cobrar: ' : ''}${x.inicio ? 'Começa: ' : ''}${esc(x.titulo)}</span>`).join('')}${l.length > 3 ? `<span class="cr-ev-mais" role="button" tabindex="0" data-mais="${s}" title="Abrir as tarefas do dia e mandar para o Foco do dia">+${l.length - 3} ${l.length - 3 === 1 ? 'tarefa' : 'tarefas'} 🎯</span>` : ''}</span>
      ${l.length ? `<span class="q">${l.length}</span>` : ''}
    </button>`;
  }
  const doDia = (porDia.get(est.dia) || []).sort(ordemItens);
  const dd = dataDe(est.dia);
  const titulo = `${SEMANA[dd.getDay()]}, ${brCurto(est.dia)}${est.dia === hoje() ? ' · hoje' : ''}`;
  const atrasos = itens.filter(atrasado).length;
  return `<div class="cr-cal">
    <div class="cr-mes">
      <div class="cr-mes-nav">
        <button type="button" class="btn mini" data-mes="-1" aria-label="Mês anterior">‹</button>
        <b>${MESES[m - 1]} ${a}</b>
        <button type="button" class="btn mini" data-mes="1" aria-label="Próximo mês">›</button>
        <button type="button" class="btn mini" data-mes="0">Hoje</button>
        <button type="button" class="btn mini" data-visao="ano" title="Ver os 12 meses">Ano inteiro</button>
      </div>
      <div class="cr-sem">${SEMANA.map(x => `<span>${x[0]}</span>`).join('')}</div>
      <div class="cr-grade">${cel}</div>
      ${atrasos ? `<p class="cr-alerta">${atrasos} ${atrasos === 1 ? 'item atrasado' : 'itens atrasados'} no filtro atual — os dias em vermelho.</p>` : ''}
    </div>
    <div class="cr-lista">
      <div class="cr-lista-cab"><b>${titulo}</b><span>${doDia.some(livreFoco) ? `<button type="button" class="btn mini cr-mais-bt" data-mais="${est.dia}">🎯 Mandar para o foco</button> ` : ''}${doDia.length} ${doDia.length === 1 ? 'item' : 'itens'}</span></div>
      ${doDia.length ? doDia.map(linha).join('') : '<p class="cr-vazio">Nada neste dia.</p>'}
    </div>
  </div>`;
}
const ordemItens = (a, b) => (a.sit === 'feito') - (b.sit === 'feito') || a.data.localeCompare(b.data) || a.titulo.localeCompare(b.titulo, 'pt-BR');
const legendaSit = () => [['atraso', 'Atrasado'], ['afazer', 'A fazer'], ['fazendo', 'Em andamento'], ['bloqueado', 'Bloqueado'], ['feito', 'Concluído']]
  .map(([k, n]) => `<span><i style="background:${COR_SIT[k]}"></i>${n}</span>`).join('')
  + '<span><i style="background:var(--verde)"></i>No foco hoje</span>';

/* ---------------- ir para a origem (29/10/2026, pedido dele) ----------------
   "Coloque um botão para ir para o local da atividade": o card e o detalhe
   ganham "Ir para", que abre a área e a tela de onde o item veio. */
function podeIr(ir) {
  if (!ir) return false;
  if (ir.a === 'anomalias') return true;
  const areaIr = ir.a === 'pessoas' && ir.t && moduloDe(ir.t) === 'sst' ? 'sst' : ir.a;
  if (!areasLiberadas().some(a => a.id === areaIr)) return false;
  if (ir.a === 'pessoas') return !!ir.t && podeTela(ir.t) && !!moduloDe(ir.t);
  return true;
}
function quandoPronta(idMoldura, fn, tentativas = 60) {
  let w = null;
  try { w = $(idMoldura)?.contentWindow; } catch {}
  if (w && w.areaPronta) { try { fn(w); } catch (e) { console.warn('[Cronograma] ir para', e); } return; }
  if (tentativas > 0) setTimeout(() => quandoPronta(idMoldura, fn, tentativas - 1), 250);
}
function irPara(ir) {
  if (!podeIr(ir)) return;
  const d = $('dlgCron'); if (d?.open) d.close();
  // Compras (10/11/2026): abre a aba Compras aqui mesmo, sem sair do Rastro
  if (ir.a === 'compras') { est.visao = 'compras'; guardarVis(); desenhar(); return; }
  if (ir.a === 'anomalias') { est.visao = 'anomalias'; est.anomSit = 'todas'; guardarVis(); desenhar(); return; }
  if (ir.a === 'pessoas' && moduloDe(ir.t) === 'sst') entrarNaArea('sst', ir.t);   // SST virou área própria (13/11/2026)
  else if (ir.a === 'pessoas') { entrarNaArea('pessoas'); abrirModulo(moduloDe(ir.t), ir.t); }
  else if (ir.a === 'certificacao') entrarNaArea('certificacao', ir.t);
  else if (ir.a === 'vistorias') { entrarNaArea('vistorias'); if (ir.m) abrirModulo(ir.m, ir.t); }
  else {
    entrarNaArea(ir.a, undefined, ir.x);
    if (ir.a === 'colheita' && ir.t) quandoPronta('molduraCP', w => w.abrirTelaColheita?.(ir.t));
    if (ir.a === 'estoque' && ir.t) quandoPronta('molduraEst', w => w.abrirTelaEstoque?.(ir.t));
    if (ir.a === 'custobase' && ir.t) quandoPronta('molduraCB', w => w.abrirTelaCustoBase?.(ir.t));
    if (ir.a === 'outorga' && ir.t) quandoPronta('molduraOT', w => w.abrirTelaOutorga?.(ir.t));
  }
  window.scrollTo?.(0, 0);
}
const botaoIr = it => podeIr(it.ir)
  ? `<span class="cr-ir" role="button" tabindex="0" data-ir="${esc(it.chave)}" title="Ir para ${esc(ORIGENS[it.origem]?.nome || '')}">Ir para ↗</span>` : '';

function linha(it) {
  const r = rotuloData(it);
  return `<button type="button" class="cr-item${it.sit === 'feito' ? ' feito' : ''}" data-item="${esc(it.chave)}">
    <span class="cr-barra" style="background:${areaDe(it.area).cor}"></span>
    <span class="cr-item-txt"><b>${numDe(it) ? `<span class="cr-num">#${numDe(it)}</span> ` : ''}${it.cobrar ? 'Cobrar: ' : ''}${it.inicio ? 'Começa: ' : ''}${it.sit === 'bloqueado' ? '🔒 ' : ''}${seloPriv(it)}${esc(it.titulo)}</b><small>${tagOrigem(it)}${seloAcum(it)}${it.checklist ? ' ' + seloCk(it) : ''}${it.sit !== 'afazer' && it.sit !== 'feito' ? ' · ' + SIT[it.sit].toLowerCase() : ''}</small>${it.bloq ? `<small class="cr-bloq-txt">Depende de: ${esc(it.bloq.motivo || 'a definir')}${diasParado(it) != null ? ` · parado há ${diasParado(it)} ${diasParado(it) === 1 ? 'dia' : 'dias'}` : ''}</small>` : ''}</span>
    <span class="cr-item-dir">${botaoIr(it)}${avatares(it)}<span class="cr-data ${r.cls}">${esc(r.txt)}</span>
      ${it.sit !== 'feito' ? `<span class="cr-ac ok" role="button" tabindex="0" data-acao="feito" data-alvo="${esc(it.chave)}">✓ Concluir</span>` : ''}
      ${it.sit !== 'feito' && it.sit !== 'bloqueado' ? (it.focoEm ? '<span class="cr-nofoco">🎯 no foco</span>'
        : est.visao === 'semana' && est.prioAberta !== it.chave ? `<span class="cr-ac foco" role="button" tabindex="0" data-acao="prioMenu" data-alvo="${esc(it.chave)}">🎯 Foco do dia</span>`
        : botoesFoco(it)) : ''}</span>
  </button>`;
}

/* Prioridade no Foco do dia (11/11/2026, pedido dele — matriz de Eisenhower
   com nomes de ação, porque tudo no foco já é para hoje). "Fazer agora" tem
   2 vagas por pessoa; quem não tem etiqueta conta como "Por último". O envio
   ao foco já escolhe a cor, num toque só. Fica em prioridade (cron_tarefas /
   cron_estado) e continua de um dia para o outro. */
const PRIO = [
  { id: 'agora', nome: 'Fazer agora', curto: 'Agora', exp: 'importante e urgente (até 2)', cor: '#F87168', tx: '#5D1010' },
  { id: 'seguida', nome: 'Fazer em seguida', curto: 'Em seguida', exp: 'importante, sem pressa', cor: '#FEA362', tx: '#633806' },
  { id: 'rapido', nome: 'Fazer rápido', curto: 'Rápido', exp: 'urgente, mas simples', cor: '#579DFF', tx: '#042C53' },
  { id: 'ultimo', nome: 'Por último', curto: 'Por último', exp: 'nem urgente nem importante', cor: '#C6C6BE', tx: '#444441', fundo: '#E3E3DD' },
];
const VAGAS_AGORA = 2;
const prioDe = it => PRIO.find(p => p.id === it.prio) || PRIO[3];
const rankPrio = it => PRIO.indexOf(prioDe(it));
const noFocoAberta = it => !!it.focoEm && (it.sit === 'afazer' || it.sit === 'fazendo');
/* Vagas de "Fazer agora" ocupadas, por pessoa responsável pela tarefa. */
let cacheAgora = null;   // zera a cada gravar() e desenhar()
function agoraCheio(it) {
  if (!cacheAgora) cacheAgora = todosItens().filter(x => noFocoAberta(x) && x.prio === 'agora');
  const outras = cacheAgora.filter(x => x.chave !== it.chave);
  const quem = it.resps.length ? it.resps : [null];
  return quem.some(q => outras.filter(x => q ? x.resps.includes(q) : !x.resps.length).length >= VAGAS_AGORA);
}
function botoesPrio(it, acao) {
  const cheio = agoraCheio(it);
  return `<span class="cr-prio-bts"><span class="cr-prio-l">${acao === 'foco' ? 'Foco:' : 'Trocar:'}</span>${PRIO.map(p => {
    const off = p.id === 'agora' && cheio && it.prio !== 'agora';
    const atual = acao === 'prio' && prioDe(it).id === p.id;
    return `<span class="cr-prio-bt${off ? ' off' : ''}${atual ? ' atual' : ''}" role="button" tabindex="0" ${off ? 'aria-disabled="true" title="As 2 vagas de Fazer agora estão ocupadas"' : ''} data-acao="${off ? 'cheio' : acao + ':' + p.id}" data-alvo="${esc(it.chave)}" style="--pc:${p.fundo || p.cor};--pt:${p.tx}">${off ? 'Agora · cheio' : p.curto}${atual ? ' ✓' : ''}</span>`;
  }).join('')}</span>`;
}
const botoesFoco = it => botoesPrio(it, 'foco');
const etiquetaPrio = it => { const p = prioDe(it); return `<span class="cr-prio-et" style="--pc:${p.fundo || p.cor};--pt:${p.tx}">${p.nome}</span>`; };
function legendaPrio() {
  return `<div class="cr-prio-leg">${PRIO.map(p => `<span><i style="background:${p.cor}"></i><b>${p.nome}</b> ${p.exp}</span>`).join('')}</div>`;
}

/* Ações rápidas do card (07/11/2026): no celular não dá para arrastar, então
   cada card leva o próximo passo — Iniciar, Concluir, Bloquear, Liberar. */
function acoes(it) {
  const b = (a, t, cls = '') => `<span class="cr-ac${cls}" role="button" tabindex="0" data-acao="${a}" data-alvo="${esc(it.chave)}">${t}</span>`;
  /* Concluir em todo lugar (02/12/2026, pedido dele: "às vezes foi concluído
     e não foi para o Foco do dia") — também fora do foco e na bloqueada. */
  if (it.sit === 'bloqueado') return b('feito', '✓ Concluir', ' ok') + b('liberar', 'Liberar');
  /* Um botão só para enviar ao foco (24/11/2026, pedido dele): fora do foco o
     cartão mostrava as 4 cores + Bloquear, 5 controles em cada um dos ~400
     cartões. Agora mostra "🎯 Foco do dia"; o toque abre as 4 cores no próprio
     cartão, pelo mesmo est.prioAberta que o "Prioridade ▾" já usa. A escolha da
     prioridade continua obrigatória — só deixou de ficar à mostra o tempo todo. */
  if (!it.focoEm) return it.sit === 'feito' ? b('afazer', 'Reabrir')
    : b('feito', '✓ Concluir', ' ok') + (est.prioAberta === it.chave ? botoesFoco(it) : b('prioMenu', '🎯 Foco do dia', ' foco')) + b('bloquear', 'Bloquear');
  const trocar = est.prioAberta === it.chave ? botoesPrio(it, 'prio') : b('prioMenu', 'Prioridade ▾');
  // Concluir direto do A fazer (09/11/2026): tarefa rápida não precisa passar por Em andamento
  if (it.sit === 'afazer') return b('fazendo', 'Iniciar') + b('feito', '✓ Concluir', ' ok') + b('bloquear', 'Bloquear') + b('tirar', 'Tirar do foco') + trocar;
  if (it.sit === 'fazendo') return b('feito', '✓ Concluir', ' ok') + b('bloquear', 'Bloquear') + trocar;
  return b('fazendo', 'Reabrir');
}
/* No foco desde um dia anterior e não concluída = "não feito" (07/11/2026). */
const naoFeito = it => !!it.focoEm && it.sit !== 'feito' && it.focoEm < hoje();
function seloNaoFeito(it) {
  if (!naoFeito(it)) return '';
  const n = -diasAte(it.focoEm);
  return `<span class="cr-sit naofeito">Não feito · no foco desde ${brCurto(it.focoEm)}${n > 1 ? ` (${n} dias)` : ''}</span>`;
}
function seloSit(it) {
  if (atrasado(it)) { const n = -diasAte(it.data); return `<span class="cr-sit atraso">Atrasada ${n} ${n === 1 ? 'dia' : 'dias'}</span>`; }
  return '';
}
function linhaBloq(it) {
  if (!it.bloq) return '';
  const n = diasParado(it), q = it.bloq.quem ? pessoa(it.bloq.quem)?.nome : null;
  return `<small class="cr-bloq-txt">Depende de: ${esc(it.bloq.motivo || 'a definir na reunião')}${q ? ` · com ${esc(q)}` : ''}${n != null ? ` · parado há ${n} ${n === 1 ? 'dia' : 'dias'}` : ''}${it.bloq.cobrar ? ` · cobrar ${brCurto(it.bloq.cobrar)}` : ''}</small>`;
}
function card(it, { semResp = false, comSit = false, comAcoes = true, mover = false } = {}) {
  const r = it.sit === 'fazendo' && it.inicioEm ? { txt: 'iniciada ' + brCurto(it.inicioEm) + (atrasado(it) ? ' · venceu ' + brCurto(it.data) : ''), cls: atrasado(it) ? 'atraso' : '' }
    : atrasado(it) ? { txt: 'venceu ' + brCurto(it.data), cls: 'atraso' } : rotuloData(it);
  return `<button type="button" class="cr-card${it.sit === 'bloqueado' ? ' bloq' : ''}${it.sit === 'feito' ? ' feito' : ''}" draggable="true" data-item="${esc(it.chave)}">
    <span class="cr-card-top"><span class="cr-card-tags">${seloNum(it)}${tagOrigem(it)}${seloCo(it)}${seloAcum(it)}${it.multi ? ` <span class="cr-acum leve">👥 ${esc(textoParte(it))}</span>` : ''}</span>${mover ? `<span class="cr-mover"><span class="cr-mv" role="button" tabindex="0" data-acao="subir" data-alvo="${esc(it.chave)}" title="Subir">▲</span><span class="cr-mv" role="button" tabindex="0" data-acao="descer" data-alvo="${esc(it.chave)}" title="Descer">▼</span></span>` : ''}${comSit ? `<span class="cr-sit ${sitCor(it)}">${atrasado(it) ? 'Atrasada' : SIT[it.sit]}</span>` : seloSit(it)}</span>
    ${noFocoAberta(it) ? etiquetaPrio(it) : ''}
    <b>${seloPriv(it)}${esc(it.titulo)}</b>
    ${it.checklist ? `<span class="cr-ckbar"><i style="width:${Math.round(feitosCk(it) / totalCk(it) * 100)}%"></i></span>` : ''}
    ${seloNaoFeito(it)}
    ${linhaBloq(it)}
    <span class="cr-card-pe"><span class="cr-data ${r.cls}">${esc(r.txt)}</span>${seloCk(it)}<span class="cr-card-dir">${botaoIr(it)}${semResp ? '' : avatares(it)}</span></span>
    ${comAcoes ? `<span class="cr-acs">${acoes(it)}</span>` : ''}
  </button>`;
}

/* Ordem dentro da coluna: atrasadas primeiro (mais antiga em cima), depois pela data. */
const ordemQuadro = (a, b) => (atrasado(b) - atrasado(a)) || a.data.localeCompare(b.data) || a.titulo.localeCompare(b.titulo, 'pt-BR');

/* Foco do dia (07/11/2026): o que a equipe escolheu fazer, enviado na reunião
   (ou pelo calendário). Fica aqui até concluir; o que entrou num dia anterior
   e não terminou ganha a etiqueta "Não feito". Concluído mostra o de hoje.
   Bloquear tira do foco (volta ao calendário com cadeado). Sem limite de
   tarefas por pessoa (decisão dele). */
/* Ordem manual do Foco do dia (09/11/2026, pedido dele: "mover para cima e
   para baixo, estilo Trello"). Fica no banco, igual para todos, numa linha de
   cron_estado (chave 'ordem:foco', lista de chaves em checks). O que ainda não
   foi movido vai para o fim, na ordem de antes. */
const ORDEM_FOCO = 'ordem:foco';
const posFoco = () => { const l = estadoDe(ORDEM_FOCO)?.checks || []; return new Map(l.map((k, i) => [k, i])); };
const ordemFoco = (a, b, pos = posFoco()) => {
  const pa = pos.has(a.chave) ? pos.get(a.chave) : 1e9, pb = pos.has(b.chave) ? pos.get(b.chave) : 1e9;
  return (rankPrio(a) - rankPrio(b)) || pa - pb || ordemFocoBase(a, b);
};
const ordemFocoBase = (a, b) => (naoFeito(b) - naoFeito(a)) || (a.focoEm || '').localeCompare(b.focoEm || '') || a.data.localeCompare(b.data) || a.titulo.localeCompare(b.titulo, 'pt-BR');
/* Equipe hoje (02/12/2026, pedido dele: "eu, gerente administrativo, qual a
   melhor forma de visualizar rápido"). No topo do Foco do dia, com "Todos":
   uma linha por pessoa — foco de hoje (feitas de quantas), não feitas de dias
   anteriores, atrasadas, bloqueadas e vezes acumuladas. Tocar abre a Semana da
   pessoa. Anomalias em aberto no fim (são do escritório, não de uma pessoa). */
function painelEquipe() {
  const its = todosItens().filter(it => !est.area || it.area === est.area);
  const linhas = pessoasAtivas().map(p => {
    const meu = its.filter(i => i.resps.includes(p.id)).map(i => paraPessoa(i, p.id));
    const foco = meu.filter(i => entraHoje(i) && !naoFeito(i));
    const ok = foco.filter(i => i.sit === 'feito').length;
    const nf = meu.filter(i => naoFeito(i) && i.sit !== 'bloqueado').length;
    const at = meu.filter(i => atrasado(i) && !i.focoEm).length;
    const bq = meu.filter(i => i.sit === 'bloqueado').length;
    const ac = meu.reduce((n, i) => n + (i.sit !== 'feito' && i.acumuladas ? i.acumuladas.length : 0), 0);
    return { p, foco: foco.length, ok, nf, at, bq, ac };
  }).filter(l => l.foco + l.nf + l.at + l.bq + l.ac > 0);
  if (!linhas.length) return '';
  const n = (v, cls, rot) => `<span class="cr-eq-n${v ? ' ' + cls : ''}" title="${rot}"><b>${v}</b><small>${rot}</small></span>`;
  const an = nAnomAbertas();
  return `<details class="cr-equipe" ${est.eqFechado ? '' : 'open'} id="crEquipe"><summary><b>Equipe hoje</b><small>toque numa pessoa para abrir a semana dela</small></summary>
    <div class="cr-eq-lista">${linhas.map(l => `<button type="button" class="cr-eq-lin" data-eqp="${esc(l.p.id)}">
      ${avatar(l.p.id)}<span class="cr-eq-nome"><b>${esc(l.p.nome.split(' ')[0])}</b><span class="cr-eq-bar"><i style="width:${l.foco ? Math.round(l.ok * 100 / l.foco) : 0}%"></i></span><small>foco: ${l.ok} de ${l.foco}</small></span>
      ${n(l.nf, 'ruim', 'não feitas')}${n(l.at, 'ruim', 'atrasadas')}${n(l.bq, 'bloq', 'bloqueadas')}${n(l.ac, 'acum', 'acumuladas')}
    </button>`).join('')}</div>
    ${an ? `<button type="button" class="cr-eq-anom" data-visao="anomalias">⚠ ${an} ${an === 1 ? 'anomalia aberta' : 'anomalias abertas'} sem ação →</button>` : ''}
  </details>`;
}
function foco() {
  const pos = posFoco();
  const itens = filtrados().filter(it => it.focoEm && it.sit !== 'bloqueado' && (it.sit !== 'feito' || (it.feitaEm || hoje()) >= hoje())).sort((a, b) => ordemFoco(a, b, pos));
  if (!itens.length && (est.colunas === 'pessoa' || !filtrados().some(i => i.sit === 'bloqueado'))) return `<div class="cr-foco-vazio"><b>Ninguém tem tarefa no foco agora.</b>
    <p>De manhã, cada pessoa abre a Semana, escolhe o próprio nome e manda para o foco o que vai fazer no dia.</p>
    <button type="button" class="btn principal" data-visao="semana">Abrir a Semana</button></div>`;
  let cols;
  if (est.colunas === 'pessoa') {
    const ps = pessoasAtivas();
    cols = [...ps.map(p => ({ id: p.id, nome: p.nome, cab: avatar(p.id, true), itens: itens.filter(i => i.resps.includes(p.id)) })),
      { id: '-', nome: 'Sem responsável', cab: avatar(null, true), itens: itens.filter(i => !i.resps.length) }]
      .filter(c => c.itens.length);
    return `<div class="cr-quadro">${cols.map(c => {
      const ok = c.itens.filter(i => i.sit === 'feito').length, nf = c.itens.filter(naoFeito).length;
      return `<section class="cr-col" data-col="${c.id}">
        <header class="cr-col-cab pessoa">${c.cab}<span class="cr-quem"><b>${esc(c.nome)}</b><small>${ok} de ${c.itens.length} concluídas${nf ? ` · ${nf} não feita${nf > 1 ? 's' : ''}` : ''}</small></span></header>
        <div class="cr-col-corpo">${c.itens.map(i => card(i, { semResp: true, comSit: true, mover: true })).join('')}</div>
      </section>`;
    }).join('')}</div>`;
  }
  /* A fazer mostra também todas as atrasadas fora do foco (02/12/2026, pedido
     dele), na faixa da prioridade delas; sem prioridade vão para "Sem
     prioridade", no fim, para alguém escolher a cor. */
  const atrasFora = filtrados().filter(i => !i.focoEm && i.sit === 'afazer' && atrasado(i)).sort((a, b) => a.data.localeCompare(b.data));
  cols = [
    { id: 'afazer', nome: 'A fazer', cor: '#51534A', itens: [...itens.filter(i => i.sit === 'afazer'), ...atrasFora] },
    { id: 'fazendo', nome: 'Em andamento', cor: COR_SIT.fazendo, itens: itens.filter(i => i.sit === 'fazendo') },
    { id: 'feito', nome: 'Concluído hoje', cor: COR_SIT.feito, itens: itens.filter(i => i.sit === 'feito') },
    /* Bloqueado (09/11/2026, pedido dele): lista de todas as bloqueadas — no
       foco ou não — com do que depende, quem precisa agir e há quantos dias
       está parada; as paradas há mais tempo em cima. "Liberar" volta para
       A fazer no foco. Arrastar um cartão para cá pede o "depende de". */
    { id: 'bloqueado', nome: 'Bloqueado', cor: COR_SIT.bloqueado, itens: filtrados().filter(i => i.sit === 'bloqueado')
      .sort((a, b) => (a.bloq?.desde || '9').localeCompare(b.bloq?.desde || '9') || a.titulo.localeCompare(b.titulo, 'pt-BR')) },
  ];
  const extra = c => { const n = c.itens.filter(naoFeito).length; return n ? ` · <span class="cr-at">${n} não feita${n > 1 ? 's' : ''}</span>` : ''; };
  // No celular as colunas viram abas (uma por vez); no computador ficam lado a lado.
  if (!cols.some(c => c.id === est.colMob)) est.colMob = 'afazer';
  return `<div class="cr-abas" role="tablist">${cols.map(c => `<button type="button" role="tab" data-colmob="${c.id}" aria-selected="${est.colMob === c.id}">${c.nome} <span>${c.itens.length}</span></button>`).join('')}</div>
    <div class="cr-quadro sit">${cols.map(c => `<section class="cr-col col-${c.id}${est.colMob === c.id ? ' ativa' : ''}" data-col="${c.id}">
      <header class="cr-col-cab"><span class="cr-pt" style="background:${c.cor}"></span><b>${c.nome}</b><span class="cr-cont">${c.itens.length}${extra(c)}</span></header>
      ${c.id === 'afazer' ? colAfazer(c.itens) : `<div class="cr-col-corpo">${c.itens.map(i => card(i, { mover: c.id !== 'bloqueado' })).join('') || `<p class="cr-vazio">${c.id === 'bloqueado' ? 'Nenhuma tarefa bloqueada.' : 'Nada aqui.'}</p>`}</div>`}
    </section>`).join('')}</div>`;
}

/* A fazer em faixas de prioridade (11/11/2026): Fazer agora no topo, com as
   2 vagas, depois Em seguida, Rápido e Por último. Cada faixa é um
   .cr-col-corpo próprio, então ▲▼ move dentro da faixa. */
function colAfazer(itens) {
  const vagas = () => {
    if (!est.pessoa || est.pessoa === '-') return `<p class="cr-prio-vaga leve">Até ${VAGAS_AGORA} por pessoa</p>`;
    const n = itens.filter(i => i.prio === 'agora').length;
    return n < VAGAS_AGORA ? `<p class="cr-prio-vaga">${VAGAS_AGORA - n === 1 ? 'Vaga livre' : '2 vagas livres'} — escolha ${VAGAS_AGORA - n === 1 ? 'mais uma' : 'até duas'} para "Fazer agora"</p>` : '';
  };
  const semPrio = itens.filter(i => !i.focoEm && !i.prio);
  return legendaPrio() + PRIO.map(p => {
    const g = itens.filter(i => (i.focoEm || i.prio) && prioDe(i).id === p.id);
    if (!g.length && p.id !== 'agora') return '';
    const nAgora = p.id === 'agora' ? vagas() : '';
    return `<div class="cr-prio-faixa" style="--pc:${p.cor};--pt:${p.tx}"><h4>${p.nome}${g.length ? ` <span>${g.length}</span>` : ''}</h4>
      <div class="cr-col-corpo">${g.map(i => card(i, { mover: !!i.focoEm })).join('')}${nAgora || (!g.length ? '<p class="cr-vazio">Nenhuma tarefa aqui ainda.</p>' : '')}</div></div>`;
  }).join('') + (semPrio.length ? `<div class="cr-prio-faixa sem" style="--pc:#E24B4A;--pt:#791F1F"><h4>Atrasadas sem prioridade <span>${semPrio.length}</span></h4>
      <p class="cr-sub">Abra a tarefa e escolha a prioridade para ela subir para a faixa certa.</p>
      <div class="cr-col-corpo">${semPrio.map(i => card(i)).join('')}</div></div>` : '');
}

/* ---------------- modo Reunião (07/11/2026, pedido dele) ----------------
   Reunião matinal de 15 minutos: uma pessoa por vez, com o que concluiu desde
   o último dia útil, o que está em andamento, o que vence hoje ou está
   atrasado e o que está bloqueado (inclusive o que depende dela). O
   cronômetro é só referência: não corta ninguém, fica vermelho quando passa.
   A ordem das pessoas fica guardada neste aparelho. */
const REU_SEG = 15 * 60;
/* 09/11/2026, pedido dele: escolher quem fica na reunião (gr.cronograma.reuFora,
   guardado no aparelho como a ordem). E a reunião é vista pela equipe toda:
   tarefa "Só eu vejo" não entra nela. */
const itensReu = () => todosItens().filter(i => !i.privada);
const reu = { fora: ler('gr.cronograma.reuFora', []), ordem: ler('gr.cronograma.reuOrdem', []), atual: null, rodando: false, acum: 0, marca: 0, porPessoa: {}, timer: null, etapa: 'inicio' };
/* Pauta da reunião (09/11/2026, a do papel na parede do escritório):
   1 Bom dia! · 2 O que tínhamos para ontem? · 3 Tivemos anomalias? ·
   4 O que temos para hoje? · 5 Bom trabalho! — às 07:00. 1 e 5 são da
   equipe toda; 2, 3 e 4 se repetem para cada pessoa. */
const PAUTA = ['Bom dia!', 'O que tínhamos para ontem?', 'Tivemos anomalias?', 'O que temos para hoje?', 'Bom trabalho!'];
const ANOMALIA = 'Anomalia é tudo que atrapalha ou dificulta o meu trabalho!';
function barraPauta() {
  const ativo = k => reu.etapa === 'inicio' ? k === 0 : reu.etapa === 'fim' ? k === 4 : k >= 1 && k <= 3;
  const feito = k => (reu.etapa === 'pessoas' && k === 0) || (reu.etapa === 'fim' && k < 4);
  return `<div class="cr-pauta"><span class="cr-pauta-hora">Pauta · 07:00</span><ol>${PAUTA.map((t, k) =>
    `<li class="${ativo(k) ? 'ativo' : ''}${feito(k) ? ' foi' : ''}"><i>${k + 1}</i>${esc(t)}</li>`).join('')}</ol></div>`;
}
const agoraS = () => Date.now() / 1000;
function trecho() { return reu.rodando ? agoraS() - reu.marca : 0; }
const tempoTotal = () => reu.acum + trecho();
const tempoDe = id => (reu.porPessoa[id] || 0) + (id === reu.atual ? trecho() : 0);
function fecharTrecho() {
  if (!reu.rodando) return;
  const t = trecho();
  reu.acum += t;
  if (reu.atual) reu.porPessoa[reu.atual] = (reu.porPessoa[reu.atual] || 0) + t;
  reu.marca = agoraS();
}
const mmss = s => { const n = Math.abs(Math.round(s)); return `${s < 0 ? '+' : ''}${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

/* "Desde ontem": na segunda, desde a sexta. */
function inicioOntem() {
  const d = new Date(); const dow = d.getDay();
  return addDias(hoje(), dow === 1 ? -3 : dow === 0 ? -2 : -1);
}
function blocosDe(id, itens) {
  const desde = inicioOntem();
  itens = itens.map(i => paraPessoa(i, id));
  const meu = it => it.resps.includes(id);
  return {
    feitos: itens.filter(it => meu(it) && it.sit === 'feito' && (it.feitaEm || it.data) >= desde),
    naoFeitos: itens.filter(it => meu(it) && naoFeito(it) && it.sit !== 'bloqueado').sort(ordemFoco),
    focoHoje: itens.filter(it => meu(it) && it.focoEm && !naoFeito(it) && (it.sit === 'afazer' || it.sit === 'fazendo')).sort(ordemFoco),
    foco: itens.filter(it => meu(it) && it.focoEm && (it.sit === 'afazer' || it.sit === 'fazendo')).sort(ordemFoco),
    hoje: itens.filter(it => meu(it) && !it.focoEm && it.sit !== 'feito' && it.sit !== 'bloqueado' && (it.comeca || it.data) <= hoje()).sort(ordemQuadro),
    proximos: itens.filter(it => meu(it) && !it.focoEm && it.sit !== 'feito' && it.sit !== 'bloqueado' && (it.comeca || it.data) > hoje() && (it.comeca || it.data) <= addDias(hoje(), 7)).sort(ordemQuadro),
    bloq: itens.filter(it => it.sit === 'bloqueado' && (meu(it) || it.bloq?.quem === id)).sort((a, b) => (a.bloq?.desde || '').localeCompare(b.bloq?.desde || '')),
  };
}
function candidatosReuniao(itens) {
  const tem = id => { const b = blocosDe(id, itens); return b.feitos.length + b.foco.length + b.hoje.length + b.proximos.length + b.bloq.length + b.naoFeitos.length > 0; };
  return pessoasAtivas().filter(p => tem(p.id));
}
function pessoasReuniao(itens) {
  const ps = candidatosReuniao(itens).filter(p => !reu.fora.includes(p.id));
  const pos = id => { const i = reu.ordem.indexOf(id); return i < 0 ? 999 : i; };
  return ps.sort((a, b) => pos(a.id) - pos(b.id) || (a.ordem ?? 999) - (b.ordem ?? 999));
}

/* Quem fica na reunião: um botão por pessoa que tem algo; tocar tira ou põe. */
function quemFica(itens) {
  const cands = candidatosReuniao(itens);
  return `<div class="cr-reu-quem"><small>Quem fica na reunião <span>(toque para tirar ou pôr)</span></small><div>${cands.map(x => {
    const fora = reu.fora.includes(x.id);
    return `<button type="button" class="cr-reu-chip${fora ? ' fora' : ''}" data-reufica="${x.id}" aria-pressed="${!fora}">${fora ? '' : '✓ '}${esc(x.nome)}</button>`;
  }).join('')}</div></div>`;
}
/* Reunião semanal junto da diária (13/11/2026, pedido dele): no "1 · Bom dia!"
   entram a frase da semana (quem traz; cadastra ali mesmo) e as atividades
   do escritório da semana, com o "feito" de cada uma. As telas de rodízio
   (Frases, Responsáveis, Atividades) continuam em Pessoas › Reunião semanal. */
function blocoSemanal() {
  let r; try { r = resumoSemana(); } catch { return ''; }
  if (!r.escala.length && !r.frase && !r.resp) return '';
  const frase = r.frase
    ? `<blockquote class="cr-sem-frase">“${esc(r.frase)}”${r.autor ? `<small>— ${esc(r.autor)}</small>` : ''}</blockquote>`
    : `<div class="cr-sem-sem">${r.resp ? `Quem traz a frase: <b>${esc(r.resp.nome)}</b>` : 'Ninguém no rodízio da frase.'}
        ${r.podeFrase && r.resp ? `<span class="cr-sem-in"><input id="crSemFrase" maxlength="300" placeholder="Escreva a frase da semana"><button type="button" class="btn mini principal" id="crSemFraseOk">Salvar</button></span>` : ''}</div>`;
  const atv = r.escala.map(e => `<li class="${e.feito ? 'ok' : ''}"><span>${esc(e.atividade.nome)}</span><b>${esc(e.pessoa.nome.split(' ')[0])}</b>
      <button type="button" class="btn mini${e.feito ? '' : ' principal'}" data-semfeito="${esc(e.atividade.id)}" data-v="${e.feito ? '0' : '1'}">${e.feito ? '✓ Feito' : 'Marcar feito'}</button></li>`).join('');
  return `<section class="cr-sem" data-semana="${r.semana}"><h4>📅 Reunião semanal <span>${esc(r.faixa)}</span></h4>
    <div class="cr-sem-rot">Frase da semana</div>${frase}
    ${atv ? `<div class="cr-sem-rot">Atividades do escritório</div><ul class="cr-sem-atv">${atv}</ul>` : ''}</section>`;
}
function ligarSemanal(r) {
  const sec = r.querySelector('.cr-sem'); if (!sec) return;
  const s = sec.dataset.semana;
  const ok = $('crSemFraseOk');
  if (ok) ok.onclick = async () => {
    const v = limpo($('crSemFrase').value); if (!v) return $('crSemFrase').focus();
    ok.disabled = true;
    try { recado(await salvarFraseSemana(s, v)); } catch (e) { const a = $('avisoGlobal'); if (a) { a.textContent = e.message; a.className = 'aviso erro'; a.hidden = false; } }
    desenhar();
  };
  sec.querySelectorAll('[data-semfeito]').forEach(b => b.onclick = async () => {
    b.disabled = true; recado(await marcarAtividadeSemana(s, b.dataset.semfeito, b.dataset.v === '1')); desenhar();
  });
}
let semOuvindo = false;

function reuniao() {
  const itens = itensReu();
  const ps = pessoasReuniao(itens);
  if (!candidatosReuniao(itens).length) return barraPauta() + '<p class="cr-vazio">Ninguém do escritório tem tarefa aberta agora.</p>' + blocoSemanal();
  if (!ps.length) return barraPauta() + `<section class="cr-reu-abre"><h3><i>1</i> Bom dia!</h3>${quemFica(itens)}<p class="cr-vazio">Escolha pelo menos uma pessoa para a reunião.</p></section>`;
  if (!reu.atual || !ps.some(p => p.id === reu.atual)) reu.atual = ps[0].id;
  const idx = ps.findIndex(p => p.id === reu.atual), p = ps[idx], prox = ps[idx + 1];
  const b = blocosDe(p.id, itens);
  const porPessoa = REU_SEG / ps.length;
  const resto = REU_SEG - tempoTotal();
  const dow = new Date().getDay();
  const lista = (l, vazio) => l.map(i => card(i, { semResp: true })).join('') || `<p class="cr-vazio">${vazio}</p>`;
  const sub = (t, n) => `<h5 class="cr-reu-sub">${t} <span>${n}</span></h5>`;
  const abertas = itens.filter(i => i.resps.includes(p.id) && i.sit !== 'feito');
  const lado = `<aside class="cr-reu-lado">
      <small>${reu.rodando || tempoTotal() ? 'Tempo restante' : 'Reunião de 15 minutos'}</small>
      <div class="cr-reu-relogio${resto < 0 ? ' estourou' : ''}" id="crReuRel">${mmss(resto)}</div>
      <div class="cr-reu-barra"><i id="crReuBar" style="width:${Math.min(100, tempoTotal() / REU_SEG * 100)}%"></i></div>
      <small>cerca de ${mmss(porPessoa)} por pessoa</small>
      <div class="cr-reu-ctl">
        ${reu.rodando ? '<button type="button" class="btn" id="crReuPausa">Pausar</button>'
          : `<button type="button" class="btn principal" id="crReuIni">${tempoTotal() ? 'Continuar' : 'Iniciar reunião'}</button>`}
        ${tempoTotal() ? '<button type="button" class="btn" id="crReuFim">Encerrar</button>' : ''}
      </div>
      <small>Ordem</small>
      <ol class="cr-reu-fila">${ps.map((x, k) => `<li class="${reu.etapa === 'pessoas' && x.id === p.id ? 'atual' : ''}${reu.etapa === 'fim' || (reu.etapa === 'pessoas' && k < idx) ? ' foi' : ''}">
        <button type="button" class="cr-reu-p" data-reup="${x.id}">${avatar(x.id)}<span>${esc(x.nome)}</span><em data-reut="${x.id}">${tempoDe(x.id) ? mmss(tempoDe(x.id)) : ''}</em></button>
        ${k ? `<button type="button" class="cr-reu-sobe" data-reusobe="${x.id}" aria-label="Subir ${esc(x.nome)} na ordem">↑</button>` : '<span class="cr-reu-sobe"></span>'}
      </li>`).join('')}</ol>
    </aside>`;

  // 1 · Bom dia! — visão da equipe antes de começar
  if (reu.etapa === 'inicio') {
    const linhaP = x => { const y = blocosDe(x.id, itens), at = itens.filter(i => i.resps.includes(x.id) && i.sit !== 'feito' && atrasado(i)).length;
      return `<li>${avatar(x.id)}<b>${esc(x.nome)}</b><span>${y.feitos.length} feitas · ${y.naoFeitos.length ? `<em class="cr-at">${y.naoFeitos.length} não feitas</em> · ` : ''}${at ? `<em class="cr-at">${at} atrasadas</em> · ` : ''}${y.bloq.length} bloqueadas</span></li>`; };
    return barraPauta() + `<div class="cr-reu">${lado}<div class="cr-reu-main">
      <section class="cr-reu-abre">
        <h3><i>1</i> Bom dia!</h3>
        <p>${esc(SEMANA[dow])}, ${esc(br(hoje()))} · ${ps.length} ${ps.length === 1 ? 'pessoa' : 'pessoas'} na reunião</p>
        ${quemFica(itens)}
        <ul class="cr-reu-equipe">${ps.map(linhaP).join('')}</ul>
        ${blocoSemanal()}
        <p class="cr-anomalia">⚠ ${esc(ANOMALIA)}</p>
        <button type="button" class="btn principal" id="crReuComecar">Começar: ${esc(ps[0].nome)} →</button>
      </section></div></div>`;
  }

  // 5 · Bom trabalho! — fechamento
  if (reu.etapa === 'fim') {
    return barraPauta() + `<div class="cr-reu">${lado}<div class="cr-reu-main">
      <section class="cr-reu-abre fim">
        <h3><i>5</i> Bom trabalho!</h3>
        <p>Reunião em ${mmss(tempoTotal())}${tempoTotal() > REU_SEG ? ' — passou dos 15 minutos' : ''}.</p>
        <ul class="cr-reu-equipe">${ps.map(x => { const y = blocosDe(x.id, itens);
          return `<li>${avatar(x.id)}<b>${esc(x.nome)}</b><span>🎯 ${y.focoHoje.length + y.naoFeitos.length} no foco hoje${y.bloq.length ? ` · 🔒 ${y.bloq.length} anomalia${y.bloq.length > 1 ? 's' : ''} em aberto` : ''}</span></li>`; }).join('')}</ul>
        <div class="cr-reu-nav"><button type="button" class="btn" id="crReuVoltar">‹ Voltar</button>
          <button type="button" class="btn principal" data-visao="foco">Abrir o Foco do dia</button></div>
      </section></div></div>`;
  }

  // 2 · 3 · 4 — uma pessoa por vez
  return barraPauta() + `<div class="cr-reu">${lado}
    <div class="cr-reu-main">
      <div class="cr-reu-cab">${avatar(p.id, true)}
        <div><b>${esc(p.nome)}</b><small>${b.focoHoje.length + b.naoFeitos.length} no foco · ${abertas.filter(atrasado).length} atrasadas · ${b.bloq.length} bloqueadas</small></div>
        <span class="cr-reu-nav">
          ${idx ? '<button type="button" class="btn" id="crReuAnt" aria-label="Pessoa anterior">‹</button>' : '<button type="button" class="btn" id="crReuInicio" aria-label="Voltar ao Bom dia">‹</button>'}
          ${prox ? `<button type="button" class="btn principal" id="crReuProx">Próxima: ${esc(prox.nome)} →</button>`
            : '<button type="button" class="btn principal" id="crReuTermina">5 · Bom trabalho! →</button>'}
        </span>
      </div>
      <div class="cr-reu-grade">
        <section class="cr-reu-bl ok"><h4><i class="cr-reu-n">2</i> O que tínhamos para ${dow === 1 ? 'sexta' : 'ontem'}?</h4>
          ${sub('✓ Feito', b.feitos.length)}${lista(b.feitos, 'Nada concluído.')}
          ${b.naoFeitos.length ? sub('✗ Não feito — continua no foco', b.naoFeitos.length) + lista(b.naoFeitos, '') : ''}
        </section>
        <section class="cr-reu-bl bq"><h4><i class="cr-reu-n">3</i> Tivemos anomalias? <span>${b.bloq.length}</span></h4>
          <p class="cr-anomalia">${esc(ANOMALIA)}</p>
          ${lista(b.bloq, 'Nenhuma anomalia registrada.')}
          <div class="cr-reu-anom"><button type="button" class="btn" id="crReuAnom" data-pessoa="${p.id}">+ Registrar anomalia</button>
            <small>Se uma tarefa travou, use Bloquear no cartão dela.</small></div>
        </section>
        <section class="cr-reu-bl and largo"><h4><i class="cr-reu-n">4</i> O que temos para hoje?</h4>
          ${sub('🎯 No foco', b.focoHoje.length)}${lista(b.focoHoje, 'Nada no foco ainda — escolha abaixo.')}
          ${sub('📅 Vence hoje ou atrasado — puxar para o foco?', b.hoje.length)}${lista(b.hoje, 'Nada vencendo hoje.')}
          ${b.proximos.length ? `<details class="cr-reu-prox"><summary>🗓 Próximos 7 dias <span>${b.proximos.length}</span></summary>${lista(b.proximos, '')}</details>` : ''}
        </section>
      </div>
    </div>
  </div>`;
}

function tic() {
  const rel = $('crReuRel');
  if (!rel || est.visao !== 'reuniao') { clearInterval(reu.timer); reu.timer = null; return; }
  const resto = REU_SEG - tempoTotal();
  rel.textContent = mmss(resto); rel.classList.toggle('estourou', resto < 0);
  const bar = $('crReuBar'); if (bar) bar.style.width = Math.min(100, tempoTotal() / REU_SEG * 100) + '%';
  const t = alvo?.querySelector(`[data-reut="${reu.atual}"]`); if (t) t.textContent = mmss(tempoDe(reu.atual));
}
function ligarReuniao() {
  const r = alvo;
  ligarSemanal(r);
  if (!semOuvindo) { semOuvindo = true; aoMudarReuniao(() => {
    if (est.visao !== 'reuniao' || !alvo || alvo.closest('[hidden]') || document.activeElement?.id === 'crSemFrase') return;
    desenhar();
  }); }
  const trocar = id => { fecharTrecho(); reu.atual = id; desenhar(); window.scrollTo?.({ top: r.offsetTop, behavior: 'smooth' }); };
  if ($('crReuIni')) $('crReuIni').onclick = () => { reu.rodando = true; reu.marca = agoraS(); desenhar(); };
  const comecar = () => { if (!reu.rodando) { reu.rodando = true; reu.marca = agoraS(); } reu.etapa = 'pessoas'; reu.atual = pessoasReuniao(itensReu())[0]?.id || null; desenhar(); };
  if ($('crReuComecar')) $('crReuComecar').onclick = comecar;
  if ($('crReuInicio')) $('crReuInicio').onclick = () => { fecharTrecho(); reu.etapa = 'inicio'; desenhar(); };
  if ($('crReuTermina')) $('crReuTermina').onclick = () => { fecharTrecho(); reu.rodando = false; reu.etapa = 'fim'; desenhar(); };
  if ($('crReuVoltar')) $('crReuVoltar').onclick = () => { reu.etapa = 'pessoas'; desenhar(); };
  if ($('crReuAnom')) $('crReuAnom').onclick = () => {
    const pid = $('crReuAnom').dataset.pessoa;
    abrirItem(null);
    const t = $('crTit'); if (t) { t.value = 'Anomalia: '; t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    const r2 = $('crRespSel'); if (r2) r2.value = pid;
    const d2 = $('crData'); if (d2) d2.value = hoje();
  };
  if ($('crReuPausa')) $('crReuPausa').onclick = () => { fecharTrecho(); reu.rodando = false; desenhar(); };
  if ($('crReuFim')) $('crReuFim').onclick = () => {
    if (!confirm('Encerrar a reunião e zerar o cronômetro?')) return;
    Object.assign(reu, { rodando: false, acum: 0, marca: 0, porPessoa: {}, atual: null, etapa: 'inicio' }); desenhar();
  };
  if ($('crReuProx')) $('crReuProx').onclick = () => { const ps = pessoasReuniao(itensReu()); const i = ps.findIndex(x => x.id === reu.atual); if (ps[i + 1]) trocar(ps[i + 1].id); };
  if ($('crReuAnt')) $('crReuAnt').onclick = () => { const ps = pessoasReuniao(itensReu()); const i = ps.findIndex(x => x.id === reu.atual); if (i > 0) trocar(ps[i - 1].id); };
  r.querySelectorAll('[data-reup]').forEach(b => b.onclick = () => { reu.etapa = 'pessoas'; trocar(b.dataset.reup); });
  r.querySelectorAll('[data-reusobe]').forEach(b => b.onclick = () => {
    const ids = pessoasReuniao(itensReu()).map(x => x.id), i = ids.indexOf(b.dataset.reusobe);
    if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; reu.ordem = ids; gravarLocal('gr.cronograma.reuOrdem', ids); desenhar(); }
  });
  r.querySelectorAll('[data-reufica]').forEach(b => b.onclick = () => {
    const id = b.dataset.reufica;
    reu.fora = reu.fora.includes(id) ? reu.fora.filter(x => x !== id) : [...reu.fora, id];
    gravarLocal('gr.cronograma.reuFora', reu.fora); desenhar();
  });
  if (!reu.timer) reu.timer = setInterval(tic, 1000);
}

/* ---------------- Reunião (14/12/2026, pedido dele) ----------------
   "Na segunda, reunião para analisar a semana; nos outros dias, 15 minutos
   para ver o que tínhamos para o dia anterior, se teve algum problema e o
   que temos para hoje." A aba não cria nada: só lê o que as rotinas (o mapa
   de tarefas), as avulsas e os módulos colocaram no dia de cada pessoa.
   Placar do dia = mesma conta da aba Semana (prazo no dia + concluídas no dia).
   Segunda abre na análise da semana anterior; terça a sexta, na de 15 min. */
const R7 = { modo: null, p: '', sem: 0, sel: null, t: { ini: 0, acum: 0, seg: 0 }, timer: null };
const diaUtilAntes = d => { let x = addDias(d, -1); while ([0, 6].includes(dataDe(x).getDay())) x = addDias(x, -1); return x; };
const r7Modo = () => R7.modo || (dataDe(hoje()).getDay() === 1 ? 'semana' : 'dia');
const r7Seg = () => addDias(segDe(hoje()), (dataDe(hoje()).getDay() === 1 ? -7 : 0) + 7 * R7.sem);
/* janela que vezesVisiveis mantém (vezes passadas de rotina não somem) */
function r7Janela() {
  if (r7Modo() === 'dia') return [diaUtilAntes(hoje()), hoje()];
  const s = r7Seg(); return [addDias(s, -7), addDias(s, 4)];
}
const r7Base = () => todosItens().filter(i => !i.privada);
const r7Pessoas = base => pessoasAtivas().filter(p => base.some(i => i.resps.includes(p.id))).filter(p => !R7.p || p.id === R7.p);
function r7Dia(base, d, pid) {
  const l = base.filter(i => i.resps.includes(pid)).map(i => paraPessoa(i, pid));
  return unicos([...l.filter(i => i.data === d), ...l.filter(i => i.sit === 'feito' && i.feitaEm === d)]).sort(ordemItens);
}
const r7Placar = l => ({ ok: l.filter(i => i.sit === 'feito').length, n: l.length });
const r7Cor = (ok, n) => !n ? '' : ok / n >= 0.9 ? 'bom' : ok / n >= 0.7 ? 'medio' : 'ruim';
const r7Pct = (ok, n) => n ? Math.round(ok * 100 / n) : 0;
/* rotina diária/semanal já cai de novo no Hoje: "→ Hoje" duplicaria */
const r7DoDia = it => !it.auto && ['diaria', 'semanal'].includes(it.tarefa?.recorrencia) && it.tarefa?.se_atrasar !== 'acumula';
function r7Linha(it, { hoje: comHoje = true } = {}) {
  const co = coDe(it).filter(c => c.tipo !== 'bloqueio').slice(-1)[0];
  return `<button type="button" class="cr-r7-it${it.sit === 'feito' ? ' feito' : ''}" data-item="${esc(it.chave)}">
    <span class="cr-r7-box ${it.sit === 'feito' ? 'ok' : it.sit === 'bloqueado' ? 'bq' : ''}">${it.sit === 'feito' ? '✓' : ''}</span>
    <span class="cr-r7-tx"><b>${it.sit === 'bloqueado' ? '⛔ ' : ''}${esc(it.titulo)}</b>${it.bloq ? `<small>Depende de: ${esc(it.bloq.motivo || 'a definir')}</small>` : ''}${co && it.sit !== 'feito' ? `<small class="cr-r7-co">💬 ${esc(co.texto)}</small>` : ''}</span>
    ${it.sit !== 'feito' && comHoje && !r7DoDia(it) ? (it.focoEm === hoje() ? '<span class="cr-r7-no">no Hoje</span>' : `<span class="cr-r7-hoje" role="button" tabindex="0" data-acao="hoje" data-alvo="${esc(it.chave)}">→ Hoje</span>`) : ''}
  </button>`;
}
const r7Chips = base => `<div class="cr-r7-chips"><button type="button" class="cr-chip" data-r7p="" aria-pressed="${!R7.p}">Todos</button>${pessoasAtivas().filter(p => base.some(i => i.resps.includes(p.id))).map(p => `<button type="button" class="cr-chip" data-r7p="${esc(p.id)}" aria-pressed="${R7.p === p.id}">${esc(p.nome.split(' ')[0])}</button>`).join('')}</div>`;
const mmssR7 = s => `${s < 0 ? '-' : ''}${String(Math.floor(Math.abs(s) / 60)).padStart(2, '0')}:${String(Math.abs(s) % 60).padStart(2, '0')}`;
const r7Total = () => r7Modo() === 'semana' ? 30 * 60 : 15 * 60;
const r7Usado = () => Math.floor((R7.t.acum + (R7.t.ini ? Date.now() - R7.t.ini : 0)) / 1000);
function r7Topo(base, titulo) {
  const sem = r7Modo() === 'semana';
  return `<div class="cr-r7-topo">
    <div><h3>${titulo}</h3>
      <div class="cr-r7-modo"><button type="button" class="cr-chip" data-r7modo="dia" aria-pressed="${!sem}">Reunião do dia (15 min)</button><button type="button" class="cr-chip" data-r7modo="semana" aria-pressed="${sem}">Análise da semana</button></div></div>
    <div class="cr-r7-rel"><span id="crR7Rel" class="${r7Total() - r7Usado() < 0 ? 'estourou' : ''}">⏱ ${mmssR7(r7Total() - r7Usado())}</span>
      <button type="button" class="btn mini" id="crR7Ini">${R7.t.ini ? 'Pausar' : r7Usado() ? 'Continuar' : 'Iniciar'}</button>${r7Usado() ? '<button type="button" class="btn mini" id="crR7Zera">Zerar</button>' : ''}</div>
  </div>${r7Chips(base)}`;
}
/* Problemas: anomalias abertas (Rastro e cartões de vistoria), bloqueadas e
   comentários deixados nos cartões no período. */
function r7Problemas(base, ini, fim) {
  const ps = new Set(r7Pessoas(base).map(p => p.id));
  const daPessoa = i => !R7.p || i.resps.some(r => ps.has(r));
  const anR = (dados.anom || []).filter(a => a.ativo !== false && a.situacao !== 'resolvida');
  const anV = base.filter(i => i.ckVist && i.sit !== 'feito' && daPessoa(i));
  const bq = base.filter(i => i.sit === 'bloqueado' && daPessoa(i));
  const chaves = new Map(base.map(i => [coChave(i), i]));
  const cm = (dados.coment || []).filter(c => { const d = iso(new Date(c.criado_em)); return d >= ini && d <= fim && c.tipo !== 'bloqueio' && chaves.has(c.chave) && daPessoa(chaves.get(c.chave)); })
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
  const novas = anR.filter(a => { const d = String(a.criado_em).slice(0, 10); return d >= ini && d <= fim; }).length;
  const sec = (t, n, h) => n ? `<h5 class="cr-r7-sub">${t} <span>${n}</span></h5>${h}` : '';
  const html = sec('Anomalias abertas', anR.length + anV.length,
      anR.map(a => `<div class="cr-r7-pb"><span class="cr-r7-tag an">${esc(numAn(a))}</span><span>${esc(a.descricao)}${a.local ? ` <small>· ${esc(a.local)}</small>` : ''}</span></div>`).join('')
      + anV.map(i => r7Linha(i, { hoje: false })).join(''))
    + sec('Bloqueadas', bq.length, bq.map(i => r7Linha(i, { hoje: false })).join(''))
    + sec('Comentários nos cartões', cm.length, cm.slice(0, 12).map(c => { const it = chaves.get(c.chave);
      return `<button type="button" class="cr-r7-pb" data-item="${esc(it.chave)}"><span class="cr-r7-tag cm">💬 ${esc((c.autor || '').split(' ')[0] || '—')}</span><span><b>${esc(it.titulo)}:</b> ${esc(c.texto)}</span></button>`; }).join(''));
  return { html: html || '<p class="cr-vazio">Nenhum problema registrado. 👏</p>', n: anR.length + anV.length + bq.length + cm.length, novas, bq: bq.length };
}
const r7Rodape = () => `<div class="cr-r7-pbfim">${podeVist() ? '<button type="button" class="btn mini" id="crR7Anom">+ Registrar anomalia</button>' : ''}<small>Anomalia é tudo que atrapalha ou dificulta o meu trabalho!</small></div>`;

function reuniao7() {
  return r7Modo() === 'semana' ? reuSemana7() : reuDia7();
}
function reuDia7() {
  const base = r7Base(), ontem = diaUtilAntes(hoje()), ps = r7Pessoas(base);
  const dOntem = ps.map(p => ({ p, l: r7Dia(base, ontem, p.id) })).filter(x => x.l.length);
  const tot = dOntem.reduce((a, x) => { const s = r7Placar(x.l); return { ok: a.ok + s.ok, n: a.n + s.n }; }, { ok: 0, n: 0 });
  const pb = r7Problemas(base, ontem, hoje());
  const pos = posHoje();
  const dHoje = ps.map(p => {
    const meu = base.filter(i => i.resps.includes(p.id)).map(i => paraPessoa(i, p.id));
    const l = ordenarHoje(meu.filter(i => entraHoje(i) && i.sit !== 'feito'), pos);
    const atr = meu.filter(i => atrasado(i) && !entraHoje(i) && i.sit !== 'bloqueado').length;
    return { p, l, atr };
  }).filter(x => x.l.length || x.atr);
  const nHoje = dHoje.reduce((n, x) => n + x.l.length, 0);
  const colOntem = dOntem.map(({ p, l }) => {
    const s = r7Placar(l), nf = l.filter(i => i.sit !== 'feito'), f = l.filter(i => i.sit === 'feito');
    return `<div class="cr-r7-pp ${r7Cor(s.ok, s.n)}"><span>${esc(p.nome.split(' ')[0])}</span><b>${s.ok}/${s.n}</b><i style="--p:${r7Pct(s.ok, s.n)}%"></i></div>
      ${nf.map(i => r7Linha(i)).join('') || '<p class="cr-r7-ok">Tudo feito 👏</p>'}
      ${f.length ? `<details class="cr-r7-mais"><summary>✓ ${f.length} ${f.length === 1 ? 'feita' : 'feitas'}</summary>${f.map(i => r7Linha(i)).join('')}</details>` : ''}`;
  }).join('') || '<p class="cr-vazio">Ninguém tinha tarefa nesse dia.</p>';
  const colHoje = dHoje.map(({ p, l, atr }) => `<div class="cr-r7-pp"><span>${esc(p.nome.split(' ')[0])}</span><b>${l.length}</b></div>
      ${l.slice(0, 3).map((i, k) => `<button type="button" class="cr-r7-it" data-item="${esc(i.chave)}"><span class="cr-r7-n">${k + 1}º</span><span class="cr-r7-tx"><b>${PRIO.find(x => x.id === i.prio) ? `<span class="cr-r7-pr" style="background:${PRIO.find(x => x.id === i.prio).cor};color:${PRIO.find(x => x.id === i.prio).tx}">${esc(PRIO.find(x => x.id === i.prio).curto)}</span> ` : ''}${esc(i.titulo)}</b></span></button>`).join('')}
      ${l.length > 3 ? `<details class="cr-r7-mais"><summary>+ ${l.length - 3} ${l.length - 3 === 1 ? 'tarefa' : 'tarefas'}</summary>${l.slice(3).map(i => r7Linha(i, { hoje: false })).join('')}</details>` : ''}
      ${atr ? `<p class="cr-r7-atr">${atr} ${atr === 1 ? 'atrasada' : 'atrasadas'} fora do Hoje — veja na aba Hoje</p>` : ''}`).join('') || '<p class="cr-vazio">Nada para hoje ainda.</p>';
  return `<div class="cr-r7">
    ${r7Topo(base, `${SEMANA[dataDe(hoje()).getDay()]}, ${brCurto(hoje())} · Reunião do dia`)}
    <p class="cr-r7-pauta">1 Bom dia! → <b>2 O que tínhamos para ontem?</b> → <b>3 Tivemos anomalias?</b> → <b>4 O que temos para hoje?</b> → 5 Bom trabalho!</p>
    <div class="cr-r7-cols">
      <section class="cr-r7-col"><header class="marrom">2 · O que tínhamos para ontem? <small>${SEMANA[dataDe(ontem).getDay()].toLowerCase()} ${brCurto(ontem)}</small><b>${tot.ok}/${tot.n}</b></header><div>${colOntem}</div></section>
      <section class="cr-r7-col"><header class="laranja">3 · Tivemos algum problema?<b>${pb.n}</b></header><div>${pb.html}${r7Rodape()}</div></section>
      <section class="cr-r7-col"><header class="verde">4 · O que temos para hoje?<b>${nHoje}</b></header><div>${colHoje}</div></section>
    </div>
    <p class="cr-sub">"→ Hoje" põe a tarefa no Hoje da pessoa. Toque numa tarefa para abrir, comentar ou bloquear.</p>
  </div>`;
}
function reuSemana7() {
  const base = r7Base(), seg = r7Seg(), sex = addDias(seg, 4), ps = r7Pessoas(base);
  const dias = [0, 1, 2, 3, 4].map(i => addDias(seg, i));
  const ate = d => d < hoje();   // só conta dia que já passou
  const grade = ps.map(p => ({ p, d: dias.map(d => ({ d, l: ate(d) ? r7Dia(base, d, p.id) : [] })) })).filter(x => x.d.some(c => c.l.length));
  const soma = cs => cs.reduce((a, c) => { const s = r7Placar(c.l); return { ok: a.ok + s.ok, n: a.n + s.n }; }, { ok: 0, n: 0 });
  const tot = soma(grade.flatMap(x => x.d));
  const ant = soma(ps.flatMap(p => dias.map(d => ({ l: r7Dia(base, addDias(d, -7), p.id) }))));
  const dif = tot.n && ant.n ? r7Pct(tot.ok, tot.n) - r7Pct(ant.ok, ant.n) : null;
  const pb = r7Problemas(base, seg, addDias(sex, 2));
  if (R7.sel && !grade.some(x => x.p.id === R7.sel.p && dias.includes(R7.sel.d))) R7.sel = null;
  const celula = (p, c) => {
    if (!ate(c.d)) return '<td class="cr-r7-fut">—</td>';
    const s = r7Placar(c.l);
    if (!s.n) return '<td>—</td>';
    const sel = R7.sel && R7.sel.p === p.id && R7.sel.d === c.d;
    return `<td class="${r7Cor(s.ok, s.n)}${sel ? ' sel' : ''}" data-r7cel="${esc(p.id)}|${c.d}" role="button" tabindex="0"><b>${s.ok}/${s.n}</b><small>${s.n - s.ok ? `${s.n - s.ok} não ${s.n - s.ok === 1 ? 'feita' : 'feitas'}` : 'tudo feito'}</small></td>`;
  };
  const tabela = grade.length ? `<div class="cr-r7-tab"><table>
    <tr><th>Pessoa</th>${dias.map(d => `<th>${SEMANA[dataDe(d).getDay()]} ${brCurto(d).slice(0, 2)}</th>`).join('')}<th>Semana</th></tr>
    ${grade.map(x => { const s = soma(x.d); return `<tr><td class="nm">${esc(x.p.nome.split(' ')[0])}</td>${x.d.map(c => celula(x.p, c)).join('')}<td class="tot"><b>${s.ok}/${s.n}</b><small>${r7Pct(s.ok, s.n)}%</small></td></tr>`; }).join('')}
    <tr class="eq"><td class="nm">Equipe</td>${dias.map((d, i) => { const s = soma(grade.map(x => x.d[i])); return `<td>${s.n ? `${s.ok}/${s.n}` : '—'}</td>`; }).join('')}<td>${r7Pct(tot.ok, tot.n)}%</td></tr>
  </table></div>` : '<p class="cr-vazio">Nenhuma tarefa nessa semana.</p>';
  let det = '';
  if (R7.sel) {
    const x = grade.find(g => g.p.id === R7.sel.p), c = x.d.find(c => c.d === R7.sel.d), s = r7Placar(c.l);
    const nf = c.l.filter(i => i.sit !== 'feito'), f = c.l.filter(i => i.sit === 'feito');
    det = `<div class="cr-r7-det"><header>${esc(x.p.nome.split(' ')[0])} · ${SEMANA[dataDe(c.d).getDay()]}, ${brCurto(c.d)} — ${s.ok} de ${s.n}<button type="button" class="btn mini" id="crR7Fecha">Fechar</button></header>
      <div class="cr-r7-det2"><div><h5 class="cr-r7-sub ruim">Não feito <span>${nf.length}</span></h5>${nf.map(i => r7Linha(i)).join('') || '<p class="cr-r7-ok">Tudo feito 👏</p>'}</div>
      <div><h5 class="cr-r7-sub ok">✓ Feito <span>${f.length}</span></h5>${f.map(i => r7Linha(i)).join('')}</div></div></div>`;
  }
  // o que mais ficou para trás: a mesma tarefa sem fazer em mais de um dia
  const atras = new Map();
  for (const x of grade) for (const c of x.d) for (const i of c.l) if (i.sit !== 'feito') {
    const k = (i.tarefa ? 't' + i.tarefa.id : i.chave) + '|' + x.p.id;
    const v = atras.get(k) || { t: i.titulo, p: x.p, n: 0, it: i }; v.n++; v.it = i; atras.set(k, v);
  }
  const topAtras = [...atras.values()].filter(a => a.n > 1).sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'pt-BR')).slice(0, 6);
  // o que vem esta semana: prazos que não são rotina do dia a dia
  const prox = addDias(segDe(hoje()), 4) < hoje() ? addDias(segDe(hoje()), 7) : segDe(hoje());
  const vem = unicos(base.filter(i => i.data >= (prox > hoje() ? prox : hoje()) && i.data <= addDias(prox, 4) && i.sit !== 'feito'
      && !['diaria', 'semanal'].includes(i.tarefa?.recorrencia) && (!R7.p || i.resps.includes(R7.p))))
    .sort((a, b) => a.data.localeCompare(b.data) || ordemItens(a, b));
  const sTot = `${r7Pct(tot.ok, tot.n)}%`;
  return `<div class="cr-r7">
    ${r7Topo(base, `Análise da semana · ${brCurto(seg)} a ${brCurto(sex)}`)}
    <div class="cr-mes-nav"><button type="button" class="btn mini" data-r7sem="-1" aria-label="Semana anterior">‹</button><b>${brCurto(seg)} a ${brCurto(sex)}</b><button type="button" class="btn mini" data-r7sem="1" aria-label="Próxima semana" ${addDias(seg, 7) > hoje() ? 'disabled' : ''}>›</button>${R7.sem ? '<button type="button" class="btn mini" data-r7sem="0">Voltar</button>' : ''}</div>
    <div class="cr-r7-kpis">
      <div><b class="v">${tot.ok} de ${tot.n}</b><small>tarefas feitas (${sTot})</small></div>
      <div><b class="o">${tot.n - tot.ok}</b><small>não feitas na semana</small></div>
      <div><b class="o">${pb.novas + pb.bq}</b><small>anomalias novas e bloqueios</small></div>
      <div><b>${dif == null ? '—' : (dif > 0 ? '↑ ' : dif < 0 ? '↓ ' : '') + Math.abs(dif) + ' pts'}</b><small>em relação à semana anterior</small></div>
    </div>
    ${tabela}${det}
    <div class="cr-r7-cols">
      <section class="cr-r7-col"><header class="marrom">O que mais ficou para trás<b>${topAtras.length}</b></header><div>${topAtras.map(a => `<button type="button" class="cr-r7-it" data-item="${esc(a.it.chave)}"><span class="cr-r7-n">${a.n}×</span><span class="cr-r7-tx"><b>${esc(a.t)}</b><small>${esc(a.p.nome.split(' ')[0])}</small></span>${a.it.sit !== 'feito' && a.it.focoEm !== hoje() && !r7DoDia(a.it) ? `<span class="cr-r7-hoje" role="button" tabindex="0" data-acao="hoje" data-alvo="${esc(a.it.chave)}">→ Hoje</span>` : ''}</button>`).join('') || '<p class="cr-r7-ok">Nenhuma tarefa ficou sem fazer em mais de um dia 👏</p>'}</div></section>
      <section class="cr-r7-col"><header class="laranja">Problemas da semana<b>${pb.n}</b></header><div>${pb.html}${r7Rodape()}</div></section>
      <section class="cr-r7-col"><header class="verde">O que vem esta semana<b>${brCurto(prox)} a ${brCurto(addDias(prox, 4))}</b></header><div>${vem.slice(0, 15).map(i => `<button type="button" class="cr-r7-it" data-item="${esc(i.chave)}"><span class="cr-r7-n">${SEMANA[dataDe(i.data).getDay()]}</span><span class="cr-r7-tx"><b>${esc(i.titulo)}</b><small>${i.resps.map(primNome).join(', ') || 'sem responsável'}</small></span></button>`).join('') || '<p class="cr-vazio">Sem prazos além das rotinas.</p>'}${vem.length > 15 ? `<p class="cr-sub">+ ${vem.length - 15} no Calendário</p>` : ''}<p class="cr-sub">Rotinas diárias e semanais não entram aqui: já caem no Hoje de cada um.</p></div></section>
    </div>
  </div>`;
}
function ligarReuniao7() {
  const r = alvo;
  r.querySelectorAll('[data-r7p]').forEach(b => b.onclick = () => { R7.p = b.dataset.r7p; R7.sel = null; desenhar(); });
  r.querySelectorAll('[data-r7modo]').forEach(b => b.onclick = () => { R7.modo = b.dataset.r7modo; R7.sel = null; R7.sem = 0; desenhar(); });
  r.querySelectorAll('[data-r7sem]').forEach(b => b.onclick = () => { const v = +b.dataset.r7sem; R7.sem = v ? R7.sem + v : 0; R7.sel = null; desenhar(); });
  r.querySelectorAll('[data-r7cel]').forEach(b => { const abre = () => { const [p, d] = b.dataset.r7cel.split('|'); R7.sel = R7.sel && R7.sel.p === p && R7.sel.d === d ? null : { p, d }; desenhar(); };
    b.onclick = abre; b.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abre(); } }; });
  const fecha = $('crR7Fecha'); if (fecha) fecha.onclick = () => { R7.sel = null; desenhar(); };
  const an = $('crR7Anom'); if (an) an.onclick = () => { vsTela.anomalias = 'vsAnNovo'; est.visao = 'anomalias'; guardarVis(); desenhar(); };
  const ini = $('crR7Ini'); if (ini) ini.onclick = () => {
    if (R7.t.ini) { R7.t.acum += Date.now() - R7.t.ini; R7.t.ini = 0; } else R7.t.ini = Date.now();
    desenhar();
  };
  const zera = $('crR7Zera'); if (zera) zera.onclick = () => { R7.t = { ini: 0, acum: 0 }; desenhar(); };
  if (!R7.timer) R7.timer = setInterval(() => {
    const el = document.getElementById('crR7Rel'); if (!el || !R7.t.ini) return;
    const s = r7Total() - r7Usado();
    el.textContent = '⏱ ' + mmssR7(s); el.classList.toggle('estourou', s < 0);
  }, 1000);
}

/* ---------------- eventos ---------------- */
function ligarTela() {
  const r = alvo;
  r.querySelectorAll('[data-visao]').forEach(b => b.onclick = () => {
    const v = b.dataset.visao;
    est.visao = v === 'todas' ? (VIS_TODAS.includes(est.ultTodas) ? est.ultTodas : 'situacao') : v;
    if (VIS_TODAS.includes(est.visao)) est.ultTodas = est.visao;
    guardarVis(); desenhar();
  });
  r.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => { est.filtro = b.dataset.filtro; guardarVis(); desenhar(); });
  r.querySelectorAll('[data-prazo]').forEach(b => b.onclick = () => { est.prazo = b.dataset.prazo; guardarVis(); desenhar(); });
  r.querySelectorAll('[data-mostrar]').forEach(b => b.onclick = () => { est.mostrar = b.dataset.mostrar; desenhar(); });
  r.querySelectorAll('details[data-mod]').forEach(d => d.ontoggle = () => {
    if (d.open) est.abertos.add(d.dataset.mod); else est.abertos.delete(d.dataset.mod);
    gravarLocal('gr.cronograma.modAbertos', [...est.abertos]);
  });
  r.querySelectorAll('[data-colunas]').forEach(b => b.onclick = () => { est.colunas = b.dataset.colunas; guardarVis(); desenhar(); });
  /* Números do alto da aba Situação: levam para a lista — no celular trocando
     a aba, no computador trazendo a coluna para a vista. O "no foco hoje" só
     rola até a faixa: ela fica acima das abas, aparece no celular do mesmo
     jeito e não é uma das colunas. */
  r.querySelectorAll('[data-sit-ir]').forEach(b => b.onclick = () => {
    const id = b.dataset.sitIr;
    if (id !== 'foco' && est.colMobSit !== id) { est.colMobSit = id; desenhar(); }
    $('crSit-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
  });
  if ($('crHBusca')) {
    let tm = null;
    $('crHBusca').oninput = e => {
      clearTimeout(tm);
      tm = setTimeout(() => {
        const pos = e.target.selectionStart;
        est.busca = e.target.value.trim() ? e.target.value : ''; desenhar();
        const b = $('crHBusca'); if (b) { b.value = e.target.value; b.focus(); try { b.setSelectionRange(pos, pos); } catch {} }
      }, 250);
    };
  }
  if ($('crBusca')) {
    let tm = null;
    $('crBusca').oninput = e => {
      clearTimeout(tm);
      tm = setTimeout(() => {
        const pos = e.target.selectionStart;
        est.busca = e.target.value; desenhar();
        const b = $('crBusca'); if (b) { b.focus(); try { b.setSelectionRange(pos, pos); } catch {} }
      }, 250);
    };
  }
  if ($('crPessoa')) $('crPessoa').onchange = e => { est.pessoa = e.target.value; desenhar(); };
  if ($('crOrigem')) $('crOrigem').onchange = e => { est.origem = e.target.value; desenhar(); };
  if ($('crArea')) $('crArea').onchange = e => { est.area = e.target.value; desenhar(); };
  if ($('crPeriodo')) $('crPeriodo').onchange = e => { est.periodo = +e.target.value; guardarVis(); desenhar(); };
  $('crAtualizar').onclick = () => carregarCronograma();
  if ($('crPacote')) $('crPacote').onclick = () => abrirPacote();
  $('crNova').onclick = () => abrirItem(null);
  if ($('crFocoLivre')) $('crFocoLivre').onclick = () => abrirFocoLivre();
  if ($('crResp')) $('crResp').onclick = abrirResponsaveis;
  r.querySelectorAll('[data-rsmes]').forEach(b => b.onclick = ev => { ev.stopPropagation(); novaNoMes(Number(b.dataset.rsmes), b.dataset.rspid); });
  r.querySelectorAll('[data-rsaba]').forEach(b => b.onclick = () => { est.rsAba = b.dataset.rsaba; desenhar(); });
  r.querySelectorAll('[data-rsnova]').forEach(b => b.onclick = ev => { ev.stopPropagation(); novaNaRotina(Number(b.dataset.rsnova), b.dataset.rspid); });
  r.querySelectorAll('[data-smt]').forEach(b => b.onclick = () => { const k = b.dataset.smt; est[k] = !est[k]; desenhar(); });
  r.querySelectorAll('[data-tpsel]').forEach(b => b.onclick = () => { const v = b.dataset.tpsel; est.tpSel = est.tpSel === v ? '' : v; desenhar(); });
  r.querySelectorAll('[data-tpm]').forEach(b => b.onclick = () => { est.tpMostra = b.dataset.tpm; desenhar(); });
  r.querySelectorAll('[data-hsec]').forEach(x => x.ontoggle = () => { est.hAbre[x.dataset.hsec] = x.open; });
  r.querySelectorAll('[data-eqp]').forEach(b => b.onclick = () => { est.pessoa = b.dataset.eqp; est.filtro = 'todos'; est.visao = 'hoje'; guardarVis(); desenhar(); });
  if ($('crEquipe')) $('crEquipe').ontoggle = () => { est.eqFechado = !$('crEquipe').open; };
  r.querySelectorAll('[data-sempessoa]').forEach(b => b.onclick = () => { est.pessoa = b.dataset.sempessoa; est.filtro = 'todos'; guardarVis(); desenhar(); });
  r.querySelectorAll('[data-semdia]').forEach(b => b.onclick = () => { est.dia = b.dataset.semdia; desenhar(); });
  r.querySelectorAll('[data-semnav]').forEach(b => b.onclick = () => { const n = +b.dataset.semnav; est.dia = n ? addDias(segDe(est.dia), n) : hoje(); desenhar(); });
  if ($('crSemNova')) $('crSemNova').onclick = () => abrirItem(null);
  r.querySelectorAll('[data-anonav]').forEach(b => b.onclick = () => { const n = +b.dataset.anonav; est.ano = n ? est.ano + n : Number(hoje().slice(0, 4)); desenhar(); });
  r.querySelectorAll('[data-anodia]').forEach(b => b.onclick = () => { est.dia = b.dataset.anodia; est.mes = est.dia.slice(0, 7); est.visao = 'calendario'; guardarVis(); desenhar(); });
  r.querySelectorAll('[data-anomes]').forEach(b => b.onclick = () => { est.mes = b.dataset.anomes; est.dia = est.mes === hoje().slice(0, 7) ? hoje() : est.mes + '-01'; est.visao = 'calendario'; guardarVis(); desenhar(); });
  r.querySelectorAll('[data-mes]').forEach(b => b.onclick = () => {
    const n = +b.dataset.mes;
    if (!n) { est.mes = hoje().slice(0, 7); est.dia = hoje(); }
    else { est.mes = addMeses(est.mes + '-01', n).slice(0, 7); est.dia = est.mes + '-01'; }
    desenhar();
  });
  r.querySelectorAll('[data-mais]').forEach(b => {
    const abrir = ev => { ev.preventDefault(); ev.stopPropagation(); abrirAtalhoDia(b.dataset.mais); };
    b.onclick = abrir;
    b.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') abrir(ev); };
  });
  r.querySelectorAll('[data-dia]').forEach(b => b.onclick = ev => {
    if (ev.target.closest('[data-mais]')) return;
    est.dia = b.dataset.dia;
    if (est.dia.slice(0, 7) !== est.mes) est.mes = est.dia.slice(0, 7);
    desenhar();
    if (matchMedia('(max-width: 899px)').matches) r.querySelector('.cr-lista')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  r.querySelectorAll('[data-rot]').forEach(b => {
    const abre = () => { const t = dados.tarefas.find(x => String(x.id) === b.dataset.rot); if (t?.so_mapa) { abrirSoMapa(t); return; } const k = t && vezAtual(t); if (k) abrirTarefa(k); };
    b.onclick = ev => {
      const f = ev.target.closest('[data-rotfoco]');
      if (f) { ev.preventDefault(); ev.stopPropagation(); f.disabled = true; f.textContent = 'Enviando…'; acaoRapida(f.dataset.rotfoco, 'foco'); return; }
      const k = ev.target.closest('[data-rotok]');
      if (k) { ev.preventDefault(); ev.stopPropagation(); k.disabled = true; k.textContent = 'Concluindo…'; acaoRapida(k.dataset.rotok, 'feito'); return; }
      abre();
    };
    b.onkeydown = ev => { if (ev.target.closest('[data-rotfoco], [data-rotok]')) return; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abre(); } };
  });
  r.querySelectorAll('[data-foco]').forEach(b => b.onclick = () => acaoFoco(b.dataset.foco));
  r.querySelectorAll('[data-colmob]').forEach(b => b.onclick = () => { est.colMob = b.dataset.colmob; desenhar(); });
  r.querySelectorAll('[data-colmobsit]').forEach(b => b.onclick = () => { est.colMobSit = b.dataset.colmobsit; desenhar(); });
  r.querySelectorAll('[data-item]').forEach(b => b.onclick = ev => {
    const ac = ev.target.closest('[data-acao]');
    if (ac) { ev.preventDefault(); ev.stopPropagation(); acaoRapida(ac.dataset.alvo, ac.dataset.acao); return; }
    const ir = ev.target.closest('[data-ir]');
    if (ir) { ev.preventDefault(); ev.stopPropagation(); irPara(todosItens().find(x => x.chave === ir.dataset.ir)?.ir); return; }
    abrirItem(b.dataset.item);
  });
  r.querySelectorAll('[data-acao]').forEach(b => b.onkeydown = ev => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault(); ev.stopPropagation(); acaoRapida(b.dataset.alvo, b.dataset.acao);
  });
  r.querySelectorAll('[data-ir]').forEach(b => b.onkeydown = ev => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault(); ev.stopPropagation(); irPara(todosItens().find(x => x.chave === b.dataset.ir)?.ir);
  });

  // arrastar (computador): entre colunas muda a situação/pessoa; na mesma
  // coluna, ou ao soltar entre dois cartões, muda a ordem (estilo Trello).
  let arrastando = null;
  const limparMarca = () => r.querySelectorAll('.cr-ins').forEach(x => x.classList.remove('cr-ins'));
  const cartaoAntes = (col, y) => [...col.querySelectorAll('.cr-card[data-item]')]
    .filter(c => c.dataset.item !== arrastando)
    .find(c => { const b = c.getBoundingClientRect(); return y < b.top + b.height / 2; }) || null;
  r.querySelectorAll('.cr-card[draggable]').forEach(c => {
    c.addEventListener('dragstart', ev => {
      arrastando = c.dataset.item; c.classList.add('arrastando');
      ev.dataTransfer.setData('text/plain', c.dataset.item); ev.dataTransfer.effectAllowed = 'move';
    });
    c.addEventListener('dragend', () => { c.classList.remove('arrastando'); arrastando = null; limparMarca(); r.querySelectorAll('.cr-col.alvo').forEach(x => x.classList.remove('alvo')); });
  });
  r.querySelectorAll('.cr-col').forEach(col => {
    col.addEventListener('dragover', ev => {
      // Por módulo e Situação são só vitrine: a coluna não é uma situação para soltar dentro
      if (est.visao === 'modulos' || est.visao === 'situacao') return;
      ev.preventDefault(); col.classList.add('alvo');
      if (est.visao !== 'foco') return;
      limparMarca();
      const antes = cartaoAntes(col, ev.clientY);
      (antes || col.querySelector('.cr-col-corpo'))?.classList.add('cr-ins');
    });
    col.addEventListener('dragleave', ev => { if (!col.contains(ev.relatedTarget)) { col.classList.remove('alvo'); limparMarca(); } });
    col.addEventListener('drop', async ev => {
      ev.preventDefault(); col.classList.remove('alvo'); limparMarca();
      const chave = ev.dataTransfer.getData('text/plain');
      const it = todosItens().find(x => x.chave === chave);
      if (!it) return;
      const c = col.dataset.col;
      const origem = r.querySelector(`.cr-card[data-item="${CSS.escape(chave)}"]`)?.closest('.cr-col');
      if (est.visao === 'modulos' || est.visao === 'situacao') return;   // colunas de módulo e de situação não mudam a tarefa
      if (c === 'bloqueado') { if (it.sit !== 'bloqueado') abrirBloquear(it); return; }
      if (est.visao === 'foco') {
        const antes = cartaoAntes(col, ev.clientY);
        const lista = [...col.querySelectorAll('.cr-card[data-item]')].map(x => x.dataset.item).filter(k => k !== chave);
        const i = antes ? lista.indexOf(antes.dataset.item) : lista.length;
        lista.splice(i < 0 ? lista.length : i, 0, chave);
        if (origem === col) return guardarOrdemFoco(lista);
        guardarOrdemFoco(lista, false);
      }
      if (est.colunas === 'pessoa' && est.visao === 'foco') await mudar(it, { resp: c === '-' ? null : c, foco: true });
      else await mudar(it, { sit: c, foco: true });
    });
  });
}

/* Grava a nova ordem de uma coluna do Foco do dia: a coluna vem primeiro, o
   resto mantém a ordem que já tinha (só o que ainda está no foco). */
function guardarOrdemFoco(coluna, redesenhar = true) {
  const noFoco = new Set(todosItens().filter(it => it.focoEm).map(it => it.chave));
  const pos = posFoco();
  const resto = [...noFoco].filter(k => !coluna.includes(k)).sort((a, b) => (pos.has(a) ? pos.get(a) : 1e9) - (pos.has(b) ? pos.get(b) : 1e9));
  const checks = [...coluna.filter(k => noFoco.has(k)), ...resto];
  const e = estadoDe(ORDEM_FOCO);
  const p = gravar('cron_estado', 'chave', { chave: ORDEM_FOCO, situacao: e?.situacao || 'afazer', checks });
  if (redesenhar) p.then(recado);
  return p;
}
/* Grava a ordem do bloco de hoje: o que está na tela vem primeiro, na ordem
   em que ficou; o que já tinha lugar guardado e não está nesta tela (outra
   pessoa escolhida no filtro) mantém o lugar atrás. Chaves de tarefas que não
   existem mais caem fora. */
function guardarOrdemHoje(lista) {
  const vivas = new Set(todosItens().map(it => it.chave));
  const pos = posHoje(), naTela = new Set(lista);
  const resto = [...pos.keys()].filter(k => !naTela.has(k) && vivas.has(k)).sort((a, b) => pos.get(a) - pos.get(b));
  const e = estadoDe(ORDEM_HOJE);
  return gravar('cron_estado', 'chave', { chave: ORDEM_HOJE, situacao: e?.situacao || 'afazer', checks: [...lista, ...resto] }).then(recado);
}
function moverNoHoje(chave, passo) {
  const corpo = alvo?.querySelector(`.cr-h-lin[data-item="${CSS.escape(chave)}"]`)?.closest('.cr-h-corpo');
  if (!corpo) return;
  const lista = [...corpo.querySelectorAll('.cr-h-lin[data-item]:not(.feito)')].map(x => x.dataset.item);
  const i = lista.indexOf(chave), j = i + passo;
  if (i < 0 || j < 0 || j >= lista.length) return;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  guardarOrdemHoje(lista);
}
function moverNoFoco(chave, passo) {
  const corpo = alvo?.querySelector(`.cr-card[data-item="${CSS.escape(chave)}"]`)?.closest('.cr-col-corpo');
  if (!corpo) return;
  const lista = [...corpo.querySelectorAll('.cr-card[data-item]')].map(x => x.dataset.item);
  const i = lista.indexOf(chave), j = i + passo;
  if (i < 0 || j < 0 || j >= lista.length) return;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  guardarOrdemFoco(lista);
}

function acaoRapida(chave, acao) {
  const it = todosItens().find(x => x.chave === chave);
  if (!it) return;
  if (acao === 'bloquear') return abrirBloquear(it);
  if (acao === 'focar') return iniciarFoco(it);
  if (acao === 'liberar') return est.visao === 'foco' ? mudar(it, { sit: 'afazer', foco: true }) : mudar(it, { sit: 'afazer' });
  if (acao === 'foco') return mudar(it, { sit: it.sit === 'feito' ? 'afazer' : it.sit, foco: true });
  if (acao === 'cheio') return alert('As 2 vagas de "Fazer agora" já estão ocupadas. Conclua uma ou troque a prioridade dela antes.');
  // Fechar o menu ao enviar, senão o cartão reabre já no "Trocar:" do foco.
  if (acao.startsWith('foco:')) { est.prioAberta = null; return mudar(it, { sit: it.sit === 'feito' ? 'afazer' : it.sit, foco: true, prio: acao.slice(5) }); }
  if (acao === 'prioMenu') { est.prioAberta = chave; desenhar(); return; }
  if (acao.startsWith('prio:')) { est.prioAberta = null; return mudar(it, { prio: acao.slice(5) }); }
  if (acao === 'tirar') return mudar(it, { foco: false });
  // "→ Hoje" (02/12/2026): entra no foco de hoje com a prioridade que já tem
  if (acao === 'hoje') return mudar(it, { sit: it.sit === 'feito' || it.sit === 'bloqueado' ? 'afazer' : it.sit, foco: true,
    prio: it.prio && !(it.prio === 'agora' && agoraCheio(it)) ? it.prio : 'seguida' });
  // concluída fora do foco entra no foco de hoje como "Concluído hoje" (02/12/2026)
  if (acao === 'feito') return mudar(it, { sit: 'feito', foco: true });
  if (acao === 'pacpronto') return pacotePronto(it);
  if (acao === 'hsubir') return moverNoHoje(chave, -1);
  if (acao === 'hdescer') return moverNoHoje(chave, 1);
  if (acao === 'subir') return moverNoFoco(chave, -1);
  if (acao === 'descer') return moverNoFoco(chave, 1);
  return mudar(it, { sit: acao });
}

/* Grava situação + campos que andam junto com ela:
   - Em andamento: guarda desde quando (inicio_em), se ainda não tinha;
   - Bloqueado: depende de / quem / cobrar / desde (vêm em bloq);
   - qualquer outra: limpa o bloqueio. */
function camposSit(it, novaSit, bloq, foco, prio) {
  const extra = {
    prioridade: prio !== undefined ? prio : (it.prio || null),
    // Foco do dia: entra com a data do dia; sai quando bloqueia ou quando tiram
    foco_em: foco === true ? (it.focoEm || hoje()) : foco === false || novaSit === 'bloqueado' ? null : (it.focoEm || null),
    inicio_em: novaSit === 'fazendo' ? (it.inicioEm || hoje()) : (novaSit === 'afazer' ? null : it.inicioEm || null),
    bloq_motivo: null, bloq_quem: null, bloq_cobrar: null, bloq_desde: null,
  };
  if (novaSit === 'bloqueado') {
    const b = bloq || it.bloq || {};
    Object.assign(extra, { bloq_motivo: b.motivo || null, bloq_quem: b.quem || null, bloq_cobrar: b.cobrar || null,
      bloq_desde: it.sit === 'bloqueado' ? (it.bloq?.desde || hoje()) : hoje() });
  }
  return extra;
}
async function mudar(it, { sit, resp, bloq, foco, prio, parte, todos }) {
  if (it.ckVist && sit === 'feito' && it.sit !== 'feito') {
    const ab = (it.checklist?.[0]?.i || []).filter(x => !(it.checks || []).includes(`${it.checklist[0].g}|${x.t}`)).length;
    if (ab && !confirm(`Concluir encerra também em Vistorias as ${ab} anomalia(s) em aberto deste relatório. Confirmar?`)) return;
    if (!(await fecharVistTodos(it))) return;
  }
  if (it.multi && sit === 'feito' && it.sit !== 'feito') {
    const quem = todos ? faltaParte(it) : [parte || quemParte(it)].filter(p => p && !it.partes[p]);
    if (!quem.length) {
      await abrirTarefa(it.chave);
      alert(`Cada um conclui a sua parte. Falta: ${faltaParte(it).map(primNome).join(', ')}.\nMarque no cartão, em "Quem já fez".`);
      return;
    }
    for (const p of quem) await gravarParte(it, p, true);
    const falta = faltaParte(it).filter(p => !quem.includes(p));
    if (falta.length) sit = 'fazendo';
  } else if (it.multi && sit === 'afazer' && it.sit !== 'bloqueado') {
    // desmarcar: só a parte de quem desmarcou; sem saber de quem é, todas
    const q = parte || quemParte(it), tira = q && it.partes[q] ? [q] : it.sit === 'feito' ? Object.keys(it.partes) : [];
    for (const p of tira) await gravarParte(it, p, false);
    if (Object.keys(it.partes).some(p => !tira.includes(p))) sit = 'fazendo';
  } else if (it.multi && it.sit === 'feito' && sit && sit !== 'feito') {
    for (const p of Object.keys(it.partes)) await gravarParte(it, p, false);
  }
  const novaSit = sit ?? it.sit, novoResp = resp === undefined ? it.explicito : resp;
  const feita = novaSit === 'feito' ? (it.sit === 'feito' ? it.feitaEm || hoje() : hoje()) : null;
  const extra = camposSit(it, novaSit, bloq, foco, prio);
  let r;
  if (!it.auto && !(it.tarefa.recorrencia && it.tarefa.recorrencia !== 'nenhuma')) {
    r = await gravar('cron_tarefas', 'id', { ...it.tarefa, situacao: novaSit, feita_em: feita, responsavel_id: novoResp, ...(resp !== undefined && it.tarefa.responsaveis ? { responsaveis: null } : {}), ...extra });
  } else {
    r = await gravar('cron_estado', 'chave', { chave: it.chave, situacao: novaSit, feita_em: feita, responsavel_id: novoResp, ...extra });
    // Acumula: concluir a vez mais recente fecha as que ficaram para trás
    if (novaSit === 'feito' && r === 'ok' && it.acumuladas?.length) {
      for (const d of it.acumuladas) {
        const r2 = await gravar('cron_estado', 'chave', { chave: `t:${it.tarefa.id}:${d}`, situacao: 'feito', feita_em: feita, responsavel_id: novoResp });
        if (r2 !== 'ok') r = r2;
      }
    }
  }
  recado(r);
}

/* Janela "Bloquear tarefa" (07/11/2026). "Depende de" é obrigatório: é o que
   se cobra na reunião. Quem precisa agir, sendo do escritório, faz a tarefa
   aparecer também na vez dessa pessoa na reunião. "Cobrar de novo em" põe a
   tarefa no calendário daquele dia. */
function abrirBloquear(it) {
  const d = dialogo();
  const b = it.bloq || {};
  d.innerHTML = `<form method="dialog" id="crBloqForm">
    <h3>🔒 Bloquear tarefa</h3>
    <p class="cr-dlg-orig">${esc(it.titulo)} · ${esc(nomesDe(it.resps) || 'sem responsável')}</p>
    <div class="grade">
      <label class="campo plena">Depende de<input id="crBqMot" required maxlength="200" value="${esc(b.motivo || '')}" placeholder="Oficina devolver as motos"></label>
      <label class="campo">Quem precisa agir<select id="crBqQuem"><option value="">Fora da equipe</option>${pessoasAtivas().map(p => `<option value="${p.id}" ${b.quem === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
      <label class="campo">Cobrar de novo em<input type="date" id="crBqCob" value="${esc(b.cobrar || addDias(hoje(), 3))}"></label>
      ${it.bloq ? '' : '<label class="campo plena cr-bq-anom"><span><input type="checkbox" id="crBqAnom"> Registrar também como anomalia</span><small class="dica">Vira uma anomalia na aba Anomalias (a do Vistorias).</small></label>'}
    </div>
    <p class="cr-erro" id="crBqErro" hidden>Escreva do que a tarefa depende.</p>
    <div class="barra entre"><span></span><span class="barra">
      <button class="btn" value="cancelar" formnovalidate>Cancelar</button>
      <button type="button" class="btn principal" id="crBqOk">Bloquear</button></span></div>
  </form>`;
  d.showModal();
  $('crBqMot').oninput = () => { $('crBqErro').hidden = true; };
  $('crBqOk').onclick = async () => {
    const motivo = limpo($('crBqMot').value);
    if (!motivo) { $('crBqErro').hidden = false; $('crBqMot').focus(); return; }
    const anom = $('crBqAnom')?.checked;
    d.close();
    if (motivo !== (it.bloq?.motivo || '')) comentar(it, motivo, 'bloqueio').then(e => { if (e) console.warn('[Rastro] motivo do bloqueio não foi para os comentários', e); else avisar(); });
    await mudar(it, { sit: 'bloqueado', bloq: { motivo, quem: $('crBqQuem').value || null, cobrar: $('crBqCob').value || null } });
    if (anom) registrarAnomVist({ problema: `${it.titulo} — depende de: ${motivo}`, responsavel: nomesDe(it.resps) || '' });
  };
}

function recado(r) {
  const a = $('avisoGlobal');
  if (!a || r === 'ok') return;
  a.textContent = r === 'fila' ? 'Sem conexão: salvo neste aparelho, sobe sozinho quando a rede voltar.'
    : 'Você não tem permissão para gravar no Cronograma. Peça ao administrador o acesso à área.';
  a.className = 'aviso ' + (r === 'fila' ? 'info' : 'erro'); a.hidden = false;
  clearTimeout(recado.t); recado.t = setTimeout(() => { a.hidden = true; }, 6000);
}

/* ---------------- checklist da tarefa (07/11/2026) ----------------
   Marcar um item grava na hora. Primeiro item marcado → Em andamento; todos
   marcados → Concluído; desmarcar um item de tarefa concluída → Em andamento. */
function ckParaTexto(ck) {
  return (ck || []).map(g => `# ${g.g}\n` + (g.i || []).map(txtCk).join('\n')).join('\n');
}
function textoParaCk(txt, antigo) {
  const links = new Map();
  (antigo || []).forEach(g => (g.i || []).forEach(x => { if (typeof x === 'object' && x.ir) links.set(txtCk(x), x.ir); }));
  const out = [];
  for (const l of String(txt || '').split('\n').map(limpo).filter(Boolean)) {
    if (l.startsWith('#')) { out.push({ g: limpo(l.slice(1)) || 'Itens', i: [] }); continue; }
    if (!out.length) out.push({ g: 'Itens', i: [] });
    out[out.length - 1].i.push(links.has(l) ? { t: l, ir: links.get(l) } : l);
  }
  return out.filter(g => g.i.length).length ? out.filter(g => g.i.length) : null;
}
/* Checklist estilo Trello (09/11/2026, pedido dele): barra de progresso com
   %, marcar direto, "Ocultar marcados", e nas tarefas avulsas "+ Adicionar um
   item" e × para tirar um item — muda o modelo da tarefa (vale para as
   próximas vezes também). */
let ocultarMarcados = false;
/* "Adicionar um item" igual ao Trello (12/11/2026, pedido dele): botão que
   abre a caixa com Adicionar / Cancelar. Enter adiciona e a caixa continua
   aberta para o próximo; Esc ou Cancelar fecha. Colar várias linhas cria um
   item por linha. Serve à tarefa nova (rascunho) e à tarefa já lançada. */
const addTrello = gi => `<div class="cr-ckadd2" data-ckbox="${gi}">
  <button type="button" class="cr-ckabrir" data-ckabrir="${gi}">Adicionar um item</button>
  <div class="cr-ckform" hidden><textarea rows="2" maxlength="400" placeholder="Adicionar um item" data-ckadd="${gi}" aria-label="Adicionar um item"></textarea>
  <div class="cr-ckform-bts"><button type="button" class="btn principal" data-ckaddbt="${gi}">Adicionar</button><button type="button" class="cr-ckcancel" data-ckcancel="${gi}">Cancelar</button></div></div></div>`;
function abrirAddCk(raiz, gi) {
  raiz.querySelectorAll('[data-ckbox]').forEach(b => { const on = b.dataset.ckbox === String(gi); b.querySelector('.cr-ckform').hidden = !on; b.querySelector('.cr-ckabrir').hidden = on; });
  raiz.querySelector(`[data-ckadd="${gi}"]`)?.focus();
}
function fecharAddCk(raiz, gi) {
  const b = raiz.querySelector(`[data-ckbox="${gi}"]`); if (!b) return;
  b.querySelector('.cr-ckform').hidden = true; b.querySelector('.cr-ckabrir').hidden = false;
  b.querySelector('textarea').value = '';
}
const linhasCk = v => String(v || '').split('\n').map(limpo).filter(Boolean);
function ligarAddTrello(raiz, adicionar) {
  raiz.querySelectorAll('[data-ckabrir]').forEach(b => b.onclick = () => abrirAddCk(raiz, b.dataset.ckabrir));
  raiz.querySelectorAll('[data-ckcancel]').forEach(b => b.onclick = () => fecharAddCk(raiz, b.dataset.ckcancel));
  const vai = gi => {
    const ta = raiz.querySelector(`[data-ckadd="${gi}"]`), ls = linhasCk(ta?.value);
    if (!ls.length) { ta?.focus(); return; }
    adicionar(+gi, ls);
  };
  raiz.querySelectorAll('[data-ckaddbt]').forEach(b => b.onclick = () => vai(b.dataset.ckaddbt));
  raiz.querySelectorAll('[data-ckadd]').forEach(ta => ta.onkeydown = ev => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); ev.stopPropagation(); vai(ta.dataset.ckadd); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fecharAddCk(raiz, ta.dataset.ckadd); }
  });
}
/* Checklist da TAREFA NOVA (12/11/2026): no lugar da caixa de texto "um item
   por linha, # é o grupo", o mesmo bloco do Trello — botão "Adicionar
   checklist", título editável, barra 0%, itens com ×, "Adicionar um item" e
   "+ Outro checklist". Fica em memória (rascunho) e grava junto no "Lançar". */
/* Clicar no texto do item edita, igual ao Trello (12/11/2026, pedido dele):
   o texto vira caixa já selecionada, com Salvar / Cancelar. Enter salva,
   Esc cancela. Caixa vazia não apaga — para tirar o item é o ×. */
function editarItemCk(span, salvar) {
  const row = span.closest('.cr-cki'); if (!row || row.classList.contains('editando')) return;
  const orig = span.textContent;
  row.classList.add('editando');
  const box = document.createElement('div'); box.className = 'cr-ckform cr-ckeditbox';
  box.innerHTML = `<textarea rows="2" maxlength="400" aria-label="Editar item"></textarea>
    <div class="cr-ckform-bts"><button type="button" class="btn principal">Salvar</button><button type="button" class="cr-ckcancel">Cancelar</button></div>`;
  const ta = box.querySelector('textarea'); ta.value = orig;
  span.hidden = true; span.after(box);
  const fechar = () => { box.remove(); span.hidden = false; row.classList.remove('editando'); };
  const ok = () => { const v = limpo(ta.value.replace(/\n+/g, ' ')); if (!v || v === orig) { fechar(); return; } salvar(v); };
  box.querySelector('.principal').onclick = ok;
  box.querySelector('.cr-ckcancel').onclick = fechar;
  ta.onkeydown = ev => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); ev.stopPropagation(); ok(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fechar(); }
  };
  ta.focus(); ta.select();
}
function ligarEditarCk(raiz, attr, salvar) {
  raiz.querySelectorAll(`[${attr}]`).forEach(sp => {
    const vai = () => { const [gi, xi] = sp.getAttribute(attr).split(':').map(Number); editarItemCk(sp, v => salvar(gi, xi, v)); };
    sp.onclick = vai;
    sp.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); vai(); } };
  });
}
function htmlCkRasc(rasc) {
  if (!rasc.length) return `<button type="button" class="cr-tk-ab cr-ckr-novo" data-rnovo>☑ Adicionar checklist</button>`;
  return rasc.map((g, gi) => `<div class="cr-ckbox cr-ckr">
    <div class="cr-ckcab"><span class="cr-ckr-tit">☑ <input data-rtit="${gi}" maxlength="80" value="${esc(g.g)}" aria-label="Nome do checklist"></span>
      <button type="button" class="cr-ckocultar" data-rexc="${gi}">Excluir</button></div>
    <div class="cr-ckprog"><span>0%</span><span class="cr-ckbar g"><i style="width:0%"></i></span><span>${g.i.length ? '0/' + g.i.length : ''}</span></div>
    ${g.i.map((x, xi) => `<div class="cr-cki"><label class="cr-ckmk"><input type="checkbox" disabled></label><span class="cr-cktxt" data-red="${gi}:${xi}" role="button" tabindex="0" title="Clique para editar">${esc(txtCk(x))}</span><button type="button" class="cr-ckdel" data-rdel="${gi}:${xi}" title="Tirar este item" aria-label="Tirar este item">×</button></div>`).join('')}
    ${addTrello(gi)}
  </div>`).join('') + `<button type="button" class="cr-ckmais" data-rnovo>+ Outro checklist</button>`;
}
function ligarCkRasc(lugar, rasc) {
  const desenhar = abrir => { lugar.innerHTML = htmlCkRasc(rasc); ligarCkRasc(lugar, rasc); if (abrir != null) abrirAddCk(lugar, abrir); };
  lugar.querySelectorAll('[data-rnovo]').forEach(b => b.onclick = () => { rasc.push({ g: 'Checklist', i: [] }); desenhar(rasc.length - 1); });
  lugar.querySelectorAll('[data-rtit]').forEach(i => i.oninput = () => { rasc[+i.dataset.rtit].g = i.value; });
  lugar.querySelectorAll('[data-rtit]').forEach(i => i.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); abrirAddCk(lugar, i.dataset.rtit); } });
  lugar.querySelectorAll('[data-rexc]').forEach(b => b.onclick = () => {
    const gi = +b.dataset.rexc;
    if (rasc[gi].i.length && !confirm(`Excluir o checklist "${rasc[gi].g || 'Checklist'}" com ${rasc[gi].i.length} ${rasc[gi].i.length === 1 ? 'item' : 'itens'}?`)) return;
    rasc.splice(gi, 1); desenhar();
  });
  lugar.querySelectorAll('[data-rdel]').forEach(b => b.onclick = () => { const [gi, xi] = b.dataset.rdel.split(':').map(Number); rasc[gi].i.splice(xi, 1); desenhar(gi); });
  ligarAddTrello(lugar, (gi, ls) => { rasc[gi].i.push(...ls); desenhar(gi); });
  ligarEditarCk(lugar, 'data-red', (gi, xi, v) => { rasc[gi].i[xi] = typeof rasc[gi].i[xi] === 'object' ? { ...rasc[gi].i[xi], t: v } : v; desenhar(); });
}
/* O que está no rascunho vira o checklist da tarefa; texto digitado e ainda
   não adicionado também entra (melhor que perder). */
function ckDoRascunho(lugar, rasc) {
  lugar?.querySelectorAll('[data-ckadd]').forEach(ta => { const ls = linhasCk(ta.value); if (ls.length) rasc[+ta.dataset.ckadd]?.i.push(...ls); });
  const out = rasc.filter(g => g.i.length).map(g => ({ g: limpo(g.g) || 'Checklist', i: g.i }));
  return out.length ? out : null;
}
function blocoCk(it) {
  const set = new Set(it.checks || []);
  const tot = totalCk(it), feitos = feitosCk(it), pct = tot ? Math.round(feitos / tot * 100) : 0;
  const edita = !it.auto && it.tarefa && !it.ckDoApp && !it.ckOut;
  const umGrupo = it.checklist.length === 1;
  return `<div class="cr-ckbox${ocultarMarcados ? ' oculta' : ''}" id="crCkBox">
    <div class="cr-ckcab"><b>☑ Checklist</b>
      <span class="cr-ckbts"><button type="button" class="cr-ckocultar" id="crCkOcultar">${ocultarMarcados ? 'Mostrar marcados' : 'Ocultar marcados'}</button></span></div>
    ${it.ckDoApp ? `<p class="dc-sem" style="margin:2px 0 6px">Itens do cadastro de Custo Base › Adm mensais (${esc(it.mesAdm.slice(5, 7) + '/' + it.mesAdm.slice(0, 4))}). Marcar aqui marca "Lançado" lá; para incluir ou tirar um item, use o cadastro.</p>` : ''}
    ${it.ckVist ? `<p class="dc-sem" style="margin:2px 0 6px">Anomalias do relatório de vistoria. Marcar aqui encerra o item em Vistorias (sem foto); desmarcar reabre.</p>` : ''}
    ${it.ckOut ? `<p class="dc-sem" style="margin:2px 0 6px">Fichas de ${esc(it.mesOut.slice(5, 7) + '/' + it.mesOut.slice(0, 4))} da aba Irrigação. Marcar aqui marca lá também; para incluir ou tirar uma ficha, use Cadastros › Itens do recolhimento.</p>` : ''}
    <div class="cr-ckprog"><span id="crCkPct">${pct}%</span><span class="cr-ckbar g${pct === 100 ? ' ok' : ''}"><i id="crCkBar" style="width:${pct}%"></i></span><span id="crCkCont">${feitos}/${tot}</span></div>
    ${it.checklist.map((g, gi) => { const sem = umGrupo && (norm(g.g) === norm(it.titulo) || norm(g.g) === 'checklist'); return `<fieldset class="cr-ckg">${sem && !edita ? '' : `<legend>${sem ? '' : esc(g.g)}${edita ? ` <button type="button" class="cr-ckexc" data-ckexc="${gi}">Excluir</button>` : ''}</legend>`}
      ${(g.i || []).map((x, xi) => { const ir = irCk(x), on = set.has(chaveCk(g.g, x)); return `<div class="cr-cki${on ? ' on' : ''}">
        ${edita ? `<label class="cr-ckmk"><input type="checkbox" data-ck="${gi}:${xi}" ${on ? 'checked' : ''} aria-label="Marcar ${esc(txtCk(x))}"></label><span class="cr-cktxt" data-cked="${gi}:${xi}" role="button" tabindex="0" title="Clique para editar">${esc(txtCk(x))}</span>`
          : `<label><input type="checkbox" data-ck="${gi}:${xi}" ${on ? 'checked' : ''}><span>${esc(txtCk(x))}</span></label>`}
        ${ir && podeIr(ir) ? `<button type="button" class="cr-ir" data-ckir="${gi}:${xi}">Abrir ↗</button>` : ''}
        ${edita ? `<button type="button" class="cr-ckdel" data-ckdel="${gi}:${xi}" title="Tirar este item" aria-label="Tirar este item">×</button>` : ''}</div>`; }).join('')}
      ${edita ? addTrello(gi) : ''}
    </fieldset>`; }).join('')}</div>`;
}
/* Muda o modelo do checklist (itens) de uma tarefa avulsa e redesenha o bloco. */
async function mudarModeloCk(d, it, fn) {
  const ck = JSON.parse(JSON.stringify(it.checklist));
  fn(ck);
  const limpoCk = ck.filter(g => (g.i || []).length);
  it.checklist = limpoCk.length ? limpoCk : null;
  const r = await gravar('cron_tarefas', 'id', { ...it.tarefa, checklist: it.checklist });
  it.tarefa = { ...it.tarefa, checklist: it.checklist };
  const box = d.querySelector('#crCkBox');
  if (box && it.checklist) { box.outerHTML = blocoCk(it); ligarCk(d, it); }
  else if (box) box.remove();
  recado(r);
}
const limparLugarCk = d => { const l = d.querySelector('#tkCkLugar'); if (l) l.innerHTML = ''; };
function ligarCk(d, it) {
  if (!it?.checklist) return;
  const oc = d.querySelector('#crCkOcultar');
  if (oc) oc.onclick = () => { ocultarMarcados = !ocultarMarcados; d.querySelector('#crCkBox').classList.toggle('oculta', ocultarMarcados); oc.textContent = ocultarMarcados ? 'Mostrar marcados' : 'Ocultar marcados'; };
  d.querySelectorAll('[data-ckdel]').forEach(b => b.onclick = () => {
    const [gi, xi] = b.dataset.ckdel.split(':').map(Number);
    if (!confirm(`Tirar "${txtCk(it.checklist[gi].i[xi])}" do checklist? Vale para as próximas vezes também.`)) return;
    mudarModeloCk(d, it, ck => ck[gi].i.splice(xi, 1));
  });
  const box = d.querySelector('#crCkBox');
  if (box) ligarAddTrello(box, (gi, ls) => {
    const g = it.checklist[gi]?.g;
    mudarModeloCk(d, it, ck => ck[gi].i.push(...ls)).then(() => {
      const ngi = (it.checklist || []).findIndex(x => x.g === g);
      const nb = d.querySelector('#crCkBox'); if (nb && ngi >= 0) abrirAddCk(nb, ngi);
    });
  });
  if (box) ligarEditarCk(box, 'data-cked', (gi, xi, v) => {
    const g = it.checklist[gi], x = g.i[xi];
    const velha = chaveCk(g.g, x), nova = chaveCk(g.g, v);
    const marcado = (it.checks || []).includes(velha);
    if (marcado) {
      // o item marcado continua marcado com o texto novo
      it.checks = it.checks.map(k => k === velha ? nova : k);
      const rep = it.tarefa?.recorrencia && it.tarefa.recorrencia !== 'nenhuma';
      if (rep) { const e = estadoDe(it.chave); if (e) gravar('cron_estado', 'chave', { ...e, checks: it.checks }); }
      else it.tarefa = { ...it.tarefa, checks: it.checks };
    }
    mudarModeloCk(d, it, ck => { ck[gi].i[xi] = typeof x === 'object' ? { ...x, t: v } : v; });
  });
  d.querySelectorAll('[data-ckexc]').forEach(b => b.onclick = () => {
    const gi = +b.dataset.ckexc, g = it.checklist[gi];
    if ((g.i || []).length && !confirm(`Excluir o checklist "${g.g}" com ${g.i.length} ${g.i.length === 1 ? 'item' : 'itens'}? Vale para as próximas vezes também.`)) return;
    if (!(g.i || []).length) { it.checklist.splice(gi, 1); if (!it.checklist.length) it.checklist = null; const bx = d.querySelector('#crCkBox'); if (bx && it.checklist) { bx.outerHTML = blocoCk(it); ligarCk(d, it); } else { bx?.remove(); limparLugarCk(d); } return; }
    mudarModeloCk(d, it, ck => ck.splice(gi, 1)).then(() => { if (!it.checklist) limparLugarCk(d); });
  });
  d.querySelectorAll('[data-ckir]').forEach(b => b.onclick = () => {
    const [gi, xi] = b.dataset.ckir.split(':').map(Number);
    irPara(irCk(it.checklist[gi].i[xi]));
  });
  d.querySelectorAll('[data-ck]').forEach(c => c.onchange = async () => {
    const marcados = [];
    d.querySelectorAll('[data-ck]').forEach(x => {
      if (!x.checked) return;
      const [gi, xi] = x.dataset.ck.split(':').map(Number);
      marcados.push(chaveCk(it.checklist[gi].g, it.checklist[gi].i[xi]));
    });
    if (it.ckVist) {
      const [gi, xi] = c.dataset.ck.split(':').map(Number), x = it.checklist[gi].i[xi];
      c.disabled = true;
      const ok = x?.vist ? await gravarVist(x.id, c.checked) : true;
      c.disabled = false;
      if (!ok) { c.checked = !c.checked; return; }
    }
    it.checks = marcados;
    if (it.ckDoApp) { const [gi, xi] = c.dataset.ck.split(':').map(Number); gravarAdm(it.mesAdm, it.checklist[gi].i[xi].id, c.checked); }
    if (it.ckOut) { const [gi, xi] = c.dataset.ck.split(':').map(Number), x = it.checklist[gi].i[xi]; if (x?.out) (x.lanc ? gravarLanc : gravarOut)(it.mesOut, x.id, c.checked); }
    c.closest('.cr-cki')?.classList.toggle('on', c.checked);
    const pct = Math.round(marcados.length / totalCk(it) * 100);
    $('crCkCont').textContent = `${marcados.length}/${totalCk(it)}`;
    $('crCkPct').textContent = pct + '%';
    $('crCkBar').style.width = pct + '%';
    $('crCkBar').parentElement.classList.toggle('ok', pct === 100);
    const todos = marcados.length === totalCk(it);
    let sit = it.sit;
    const fecha = todos && !it.multi;   // com mais de um responsável, quem fecha é a parte de cada um
    if (fecha) sit = 'feito';
    else if (marcados.length && (it.sit === 'afazer' || (it.sit === 'feito' && !it.multi))) sit = 'fazendo';
    const feita = sit === 'feito' ? (it.feitaEm || hoje()) : null;
    const extra = { ...camposSit(it, sit), checks: marcados };
    const rep = it.tarefa?.recorrencia && it.tarefa.recorrencia !== 'nenhuma';
    const r = rep || it.auto
      ? await gravar('cron_estado', 'chave', { chave: it.chave, situacao: sit, feita_em: feita, responsavel_id: it.explicito, ...extra })
      : await gravar('cron_tarefas', 'id', { ...it.tarefa, situacao: sit, feita_em: feita, ...extra });
    it.sit = sit; it.feitaEm = feita;
    if (fecha) { d.close(); }
    recado(r);
  });
}

/* ---------------- diálogo do item / tarefa nova ---------------- */
function dialogo() {
  let d = $('dlgCron');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'dlgCron'; d.className = 'cr-dlg';
    document.body.appendChild(d);
  }
  return d;
}
const opcoesPessoas = (sel, padrao) => `<option value="">${padrao ? esc('Responsável da área — ' + padrao) : 'Sem responsável'}</option>` +
  pessoasAtivas().map(p => `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('');


/* ---------------- lembrete com aviso no celular (16/11/2026, pedido dele) ----------------
   "Criar a tarefa e um lembrete que vibre no celular quando chegar a hora."
   Na tarefa: hora + "lembrar N min antes" (padrão 15 min). Avisa só o
   responsável (o da vez; sem responsável, os da área). Cada pessoa toca uma
   vez em "Ativar avisos" em cada aparelho (Web Push). Quem monta a fila
   (cron_lembretes) é o próprio app, que já sabe as vezes de cada rotina; o
   servidor (pg_cron + edge function lembretes-push) só envia. */
const VAPID_PUB = 'BCIZZmUNG84AhD6Ud4zjbWmajfkJf7eX7EOakXNoZHKIm8h2njvk9EWrTH2oi-eA7uvKVdCjuDPGHEEu5ifbU4M';
const ANTES = [[0, 'Na hora'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [120, '2 horas antes'], [1440, '1 dia antes'], [2880, '2 dias antes'], [4320, '3 dias antes'], [7200, '5 dias antes']];
const ANTES_PADRAO = 15;
const HORIZONTE_LEMB = 21; // dias à frente que vão para a fila
const opcoesAntes = v => ANTES.map(([m, n]) => `<option value="${m}" ${Number(v ?? ANTES_PADRAO) === m ? 'selected' : ''}>${n}</option>`).join('');
const horaCurta = h => String(h || '').slice(0, 5);
const textoLemb = t => t?.lembrete_hora ? `${horaCurta(t.lembrete_hora)} · ${(ANTES.find(a => a[0] === Number(t.lembrete_antes ?? ANTES_PADRAO)) || ANTES[3])[1].toLowerCase()}` : '';
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Situação dos avisos neste aparelho: 'ok' | 'pode' | 'negado' | 'ios-instalar' | 'sem-suporte' */
async function situacaoAvisos() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return ehIOS() && !instalado() ? 'ios-instalar' : 'sem-suporte';
  if (Notification.permission === 'denied') return 'negado';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted' && localStorage.getItem('gr.push.ok') === sub.endpoint) return 'ok';
  } catch {}
  return 'pode';
}
async function ativarAvisos() {
  const me = eu();
  if (!me) throw new Error('Seu nome não está entre as pessoas do escritório (Reunião semanal › Responsáveis).');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'O aviso foi bloqueado. Libere as notificações do app nas configurações do aparelho (no computador: cadeado ao lado do endereço).' : 'Permissão não dada.');
  destravarSom();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUB) });
  const j = sub.toJSON();
  const aparelho = (ehIOS() ? 'iPhone' : /android/i.test(navigator.userAgent) ? 'Android' : 'Computador') + ' · ' + new Date().toLocaleDateString('pt-BR');
  const { error } = await estado.cliente.rpc('push_inscrever', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_pessoa: me.id, p_aparelho: aparelho });
  if (error) throw new Error('Não consegui registrar o aparelho: ' + error.message);
  try { localStorage.setItem('gr.push.ok', j.endpoint); } catch {}
  // aviso de teste na hora, para a pessoa ver (e sentir) como chega
  try { await reg.showNotification('✓ Avisos do Rastro ativados', { body: 'Os lembretes das suas tarefas vão chegar assim.', vibrate: [300, 120, 300], icon: './icons/rastro-192.v1.png', badge: './icons/rastro-96.v1.png', tag: 'rastro-teste' }); } catch {}
}
async function desativarAvisos() {
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) { await estado.cliente.rpc('push_sair', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  } catch {}
  try { localStorage.removeItem('gr.push.ok'); } catch {}
}
/** Linha "Avisos neste aparelho" dentro da janela da tarefa. */
async function desenharAvisos(el) {
  if (!el) return;
  const s = await situacaoAvisos();
  const txt = {
    ok: '📳 Avisos ativados neste aparelho. <button type="button" class="cr-tk-link" data-av="sair">desativar</button>',
    pode: '<button type="button" class="btn principal cr-av-bt" data-av="ativar">📳 Ativar avisos neste aparelho</button> <small>no celular vibra; no computador aparece no canto da tela</small>',
    negado: '⚠ As notificações do app estão bloqueadas neste aparelho. No celular: configurações › Notificações › LOP. No computador: cadeado ao lado do endereço › Notificações › Permitir. Depois volte aqui.',
    'ios-instalar': '📱 No iPhone o aviso só funciona com o app na Tela de Início: toque em Compartilhar › Adicionar à Tela de Início e abra por lá.',
    'sem-suporte': 'Este navegador não recebe avisos. No celular, use o app instalado (Chrome no Android; Tela de Início no iPhone).',
  }[s];
  el.innerHTML = txt + linhaAlarme();
  ligarLinhaAlarme(el, () => desenharAvisos(el));
  el.querySelectorAll('[data-av]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try {
      if (b.dataset.av === 'ativar') await ativarAvisos(); else await desativarAvisos();
    } catch (e) { alert(e.message || e); }
    desenharAvisos(el);
  });
}

/* Fila de avisos: os próximos HORIZONTE_LEMB dias de cada tarefa com
   lembrete, uma linha por responsável. Roda depois de carregar e de cada
   gravação; sobe só o que mudou e tira o que não vale mais. */
let lembT = null, lembRodando = false;
function agendarSincLembretes(ms = 1500) { clearTimeout(lembT); lembT = setTimeout(sincronizarLembretes, ms); }
async function sincronizarLembretes() {
  if (lembRodando || !estado.cliente || !estado.sessao || !navigator.onLine || dados.semTabelas) return;
  lembRodando = true;
  try {
    const c = estado.cliente, agora = Date.now(), lim = addDias(hoje(), HORIZONTE_LEMB);
    const visiveis = new Set(dados.tarefas.filter(t => t.ativo !== false).map(t => t.id));
    const quer = new Map();
    for (const it of todosItens()) {
      const t = it.tarefa;
      if (it.auto || !t?.lembrete_hora || it.sit === 'feito') continue;
      const dia = it.comeca || it.data;
      if (dia < hoje() || dia > lim) continue;
      const quando = new Date(`${dia}T${horaCurta(t.lembrete_hora)}:00-03:00`);
      const antes = Number(t.lembrete_antes ?? ANTES_PADRAO);
      const avisar = new Date(quando.getTime() - antes * 60000);
      if (avisar.getTime() < agora - 5 * 60000) continue;
      for (const pid of (it.resps || []).filter(p => p && !it.partes?.[p])) {
        const id = `${it.chave}|${pid}`;
        quer.set(id, { id, chave: it.chave, tarefa_id: t.id, pessoa_id: pid, titulo: it.titulo, quando: quando.toISOString(),
          avisar_em: avisar.toISOString(), antes, privada: !!t.privada, dono_email: t.dono_email || null });
      }
    }
    const { data: tem, error } = await c.from('cron_lembretes').select('id,tarefa_id,avisar_em,titulo,enviado_em').is('enviado_em', null);
    if (error) return;
    const atual = new Map((tem || []).map(r => [r.id, r]));
    const subir = [...quer.values()].filter(r => { const a = atual.get(r.id); return !a || new Date(a.avisar_em).getTime() !== new Date(r.avisar_em).getTime() || a.titulo !== r.titulo; })
      .map(r => ({ ...r, atualizado_em: new Date().toISOString() }));
    // tira só o que é de tarefa que este aparelho enxerga (a privada de outro fica)
    // (apagada sai pelo servidor, que confere a tarefa antes de enviar)
    const tirar = (tem || []).filter(r => !quer.has(r.id) && r.tarefa_id && visiveis.has(r.tarefa_id)).map(r => r.id);
    if (subir.length) await c.from('cron_lembretes').upsert(subir, { onConflict: 'id' });
    for (let i = 0; i < tirar.length; i += 100) await c.from('cron_lembretes').delete().in('id', tirar.slice(i, i + 100)).is('enviado_em', null);
  } catch (e) { console.warn('[Rastro] lembretes', e); }
  finally { lembRodando = false; }
}

/** Toque na notificação: abre o Rastro já na tarefa daquele aviso. */
export async function abrirTarefaAtalho(chave) {
  try { await Promise.race([carregarCronograma(), new Promise(ok => setTimeout(ok, 4000))]); } catch {}
  const its = todosItens();
  const it = its.find(x => x.chave === chave) || its.find(x => x.tarefa && `t:${x.tarefa.id}` === String(chave).split(':').slice(0, 2).join(':'));
  if (it) abrirTarefa(it.chave);
}

/* ---------------- alarme com som no computador (04/12/2026, pedido dele) ----------------
   "Quando usar no computador, conseguimos colocar alertas das atividades
   vinculados ao PC? Tipo alarme?" O aviso do Web Push já chega no canto da
   tela, mas não toca. Este alarme roda dentro do app aberto (mesmo
   minimizado ou em outra aba): na hora do lembrete (com o "avisar N min
   antes") toca um bip repetido e abre uma janela com Concluir / Adiar
   10 min / Abrir. Só para o responsável da vez (igual ao push). Liga e
   desliga por aparelho; vem ligado no computador e desligado no celular
   (lá o push já vibra). Fecha sozinho depois de 3 min tocando. */
const ALARME_LIG = 'gr.alarme.ligado', ALARME_FEITOS = 'gr.alarme.feitos', ALARME_ADIA = 'gr.alarme.adiar';
const ehToque = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
const alarmeLigado = () => { const v = ler(ALARME_LIG, null); return v == null ? !ehToque() : !!v; };
let somCtx = null;
function destravarSom() {
  try {
    if (!somCtx) somCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (somCtx.state === 'suspended') somCtx.resume();
  } catch {}
}
// o navegador só deixa tocar som depois de um toque/clique na página
['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, () => { if (alarmeLigado() || (focoAgora() && somFocoLigado())) destravarSom(); }, { passive: true }));
function bip() {
  try {
    destravarSom();
    if (!somCtx) return;
    const t0 = somCtx.currentTime;
    [0, 0.25, 0.5].forEach((d, i) => {
      const o = somCtx.createOscillator(), g = somCtx.createGain();
      o.type = 'square'; o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
      o.connect(g).connect(somCtx.destination); o.start(t0 + d); o.stop(t0 + d + 0.2);
    });
  } catch {}
}
function linhaAlarme() {
  const on = alarmeLigado();
  return `<div class="cr-alarme-lin">🔔 Alarme com som neste aparelho <small>(toca com o LOP aberto, mesmo minimizado)</small>:
    <button type="button" class="cr-tk-link" data-alarme="trocar">${on ? 'ligado — desligar' : 'desligado — ligar'}</button>
    ${on ? '<button type="button" class="cr-tk-link" data-alarme="testar">testar som</button>' : ''}</div>`;
}
function ligarLinhaAlarme(el, redesenhar) {
  el.querySelectorAll('[data-alarme]').forEach(b => b.onclick = () => {
    if (b.dataset.alarme === 'testar') { destravarSom(); bip(); return; }
    gravarLocal(ALARME_LIG, !alarmeLigado());
    if (alarmeLigado()) { destravarSom(); bip(); }
    redesenhar();
  });
}
/** Lembretes meus que já venceram e ainda não tocaram neste aparelho. */
function alarmesVencidos() {
  const me = eu();
  if (!me) return [];
  const agora = Date.now(), feitos = ler(ALARME_FEITOS, {}), adia = ler(ALARME_ADIA, {}), out = [];
  for (const it of todosItens()) {
    const t = it.tarefa;
    if (it.auto || !t?.lembrete_hora || it.sit === 'feito' || !(it.resps || []).includes(me.id) || it.partes?.[me.id]) continue;
    const dia = it.comeca || it.data;
    if (dia < addDias(hoje(), -1) || dia > addDias(hoje(), 2)) continue;
    const quando = new Date(`${dia}T${horaCurta(t.lembrete_hora)}:00-03:00`);
    const avisarEm = quando.getTime() - Number(t.lembrete_antes ?? ANTES_PADRAO) * 60000;
    const id = `${it.chave}|${new Date(avisarEm).toISOString()}`;
    const quandoToca = adia[id] || avisarEm;
    if (feitos[id] || agora < quandoToca || agora - quandoToca > 3 * 3600000) continue;
    out.push({ it, id, quando });
  }
  return out;
}
let alarmeAberto = null;
function marcarAlarme(id, adiarMin) {
  const feitos = ler(ALARME_FEITOS, {}), adia = ler(ALARME_ADIA, {});
  if (adiarMin) adia[id] = Date.now() + adiarMin * 60000; else { feitos[id] = Date.now(); delete adia[id]; }
  // limpa o que tem mais de 3 dias
  const lim = Date.now() - 3 * 86400000;
  for (const o of [feitos, adia]) for (const k of Object.keys(o)) if (o[k] < lim) delete o[k];
  gravarLocal(ALARME_FEITOS, feitos); gravarLocal(ALARME_ADIA, adia);
}
function tocarAlarme(lista) {
  if (alarmeAberto) return;
  // <dialog> em modo modal: fica por cima até de outra janela aberta do app
  const caixa = document.createElement('dialog');
  caixa.className = 'cr-alarme';
  const linha = ({ it, quando }) => `<li><b>${seloNum(it)} ${esc(it.titulo)}</b><span>⏰ ${esc(quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }))}${it.data !== hoje() ? ' · ' + esc(br(it.comeca || it.data)) : ''}</span></li>`;
  caixa.innerHTML = `<div class="cr-alarme-cx">
      <h3>🔔 Lembrete do Rastro</h3>
      <ul>${lista.map(linha).join('')}</ul>
      <div class="cr-alarme-bts">
        <button type="button" class="btn principal" data-al="feito">✓ Concluir${lista.length > 1 ? ' todas' : ''}</button>
        <button type="button" class="btn" data-al="adiar">⏰ Adiar 10 min</button>
        ${lista.length === 1 ? '<button type="button" class="btn" data-al="abrir">Abrir a tarefa</button>' : ''}
        <button type="button" class="btn" data-al="ok">Ok, vi</button>
      </div></div>`;
  document.body.appendChild(caixa);
  try { caixa.showModal(); } catch { caixa.setAttribute('open', ''); }
  caixa.addEventListener('cancel', ev => { ev.preventDefault(); fechar('ok'); });   // Esc = "Ok, vi"
  const tituloAntes = document.title;
  let n = 0;
  bip();
  const timer = setInterval(() => {
    n++;
    document.title = n % 2 ? '🔔 Lembrete!' : tituloAntes;
    if (n % 2 === 0) bip();
    if (n >= 180) fechar(null);          // ~3 min tocando: para o som, a janela fica
  }, 1000);
  alarmeAberto = { caixa, timer };
  try { window.focus(); } catch {}
  function pararSom() { clearInterval(timer); document.title = tituloAntes; }
  async function fechar(acao) {
    pararSom();
    if (acao === null) return;           // só parou de tocar
    try { caixa.close(); } catch {}
    caixa.remove(); alarmeAberto = null;
    for (const { it, id } of lista) {
      marcarAlarme(id, acao === 'adiar' ? 10 : 0);
      if (acao === 'feito') { try { await mudar(it, { sit: 'feito', parte: eu()?.id }); } catch (e) { console.warn('[Rastro] alarme concluir', e); } }
    }
    if (acao === 'abrir') abrirTarefa(lista[0].it.chave);   // a janela da tarefa abre por cima de qualquer tela
  }
  caixa.querySelectorAll('[data-al]').forEach(b => b.onclick = () => fechar(b.dataset.al));
}
let alarmeLendo = false, alarmeLeuEm = 0;
async function verificarAlarmes() {
  if (alarmeAberto || !alarmeLigado() || !estado.sessao) return;
  // fora do Rastro os dados não se renovam sozinhos: relê as tarefas de vez em quando
  if (!visivel() && Date.now() - alarmeLeuEm > 5 * 60000 && !alarmeLendo && navigator.onLine) {
    alarmeLendo = true; alarmeLeuEm = Date.now();
    try { await releituraLeve(); } catch {} finally { alarmeLendo = false; }
  }
  const l = alarmesVencidos();
  if (l.length) tocarAlarme(l);
}
setInterval(() => { verificarAlarmes().catch(() => {}); }, 20000);

/* ---------------- ▶ Focar (08/12/2026, pedido dele) ----------------
   Ciclo: 25 min de foco numa tarefa só → 5 min de pit stop (WhatsApp e
   demandas pequenas) → a cada 4 blocos, pit stop de 15 min. O foco seguinte
   só começa no toque. Desde 14/12/2026 vale para todos e qualquer tarefa
   (antes só o Lincoln, em algumas tarefas). O relógio fica neste aparelho
   ('gr.foco'); o tempo feito e o motivo da parada vão para cron_foco. O fim
   do foco e dos recados também vai para a fila de avisos do celular. */
const FOCO_K = 'gr.foco', FOCO_MIN = 25, RECADO_MIN = 5, DESCANSO_MIN = 15, CICLO = 4;
const MOTIVOS_FOCO = ['Telefone ou WhatsApp', 'Alguém me chamou', 'Faltou informação', 'Outro motivo'];
const podeFocar = () => !!eu()?.id;
const focoAgora = () => { const f = ler(FOCO_K, null); return f && f.pessoa === eu()?.id ? f : null; };
const focando = f => f?.fase === 'foco' || f?.fase === 'parei';
const focavel = it => podeFocar() && it.resps.includes(eu().id) && it.sit !== 'feito' && it.sit !== 'bloqueado'
  && !(it.tarefa?.pacote && it.tarefa.pacote.etapa === 'conferir');
const mmssFoco = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const nBlocos = n => `${n} ${n === 1 ? 'bloco' : 'blocos'}`;
function seloFoco(it) {
  const l = (dados.foco || []).filter(x => x.chave === it.chave);
  if (!l.length) return '';
  const n = l.filter(x => x.bloco).length, m = Math.round(l.reduce((s, x) => s + x.segundos, 0) / 60);
  return `<span class="cr-fo-selo">🎯 ${n ? nBlocos(n) + ' · ' : ''}${m < 60 ? m + ' min' : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`}</span>`;
}
async function registrarFoco(f, fim, bloco, motivo = null) {
  const segundos = Math.min(FOCO_MIN * 60, Math.max(0, Math.round((fim - f.inicio) / 1000)));
  if (segundos < 30) return;   // toque por engano
  const item = { id: f.id, chave: f.chave, tarefa_id: f.tarefaId, pessoa_id: f.pessoa, titulo: f.titulo, inicio: new Date(f.inicio).toISOString(), segundos, bloco, motivo };
  if (!dados.foco.some(x => x.id === item.id)) dados.foco.unshift(item);
  salvarCache();
  const enfileirar = () => gravarLocal(FILA, [...ler(FILA, []), { tabela: 'cron_foco', chave: 'id', item }]);
  if (!estado.cliente || !estado.sessao || !navigator.onLine) return enfileirar();
  const { error } = await estado.cliente.from('cron_foco').upsert(item, { onConflict: 'id' }).then(x => x, e => ({ error: e }));
  if (error) { console.warn('[Rastro] foco', error); if (!/permission|policy|violates/i.test(error.message || '')) enfileirar(); }
}
/* Avisos no celular: refaz a fila do ciclo. Entram também os do fim dos
   recados, porque com o celular bloqueado o app não roda para agendar depois. */
let focoAvT = Promise.resolve();
function avisosFoco(f) {
  if (!estado.cliente || !estado.sessao || !navigator.onLine) return;
  const pid = eu()?.id, l = [];
  const por = (n, em, titulo, corpo) => l.push({ id: `foco|${pid}|${n}`, chave: 'aviso-geral', tarefa_id: null, pessoa_id: pid, titulo, corpo,
    quando: new Date(em).toISOString(), avisar_em: new Date(em).toISOString(), antes: 0, privada: false, enviado_em: null, resultado: null });
  const volta = em => por(2, em, 'Bora voltar?', 'O tempo acabou. Toque para voltar ao foco.');
  if (f?.fase === 'foco') {
    const longa = f.blocos + 1 >= CICLO;
    por(1, f.fimEm, longa ? `Pit stop de ${DESCANSO_MIN} min` : `Pit stop de ${RECADO_MIN} min`, longa ? `${CICLO} blocos feitos. Levante, tome uma água e um café.` : `${RECADO_MIN} minutos para o WhatsApp e o que é rápido.`);
    volta(f.fimEm + (longa ? DESCANSO_MIN : RECADO_MIN) * 60000);
  } else if (f?.fase === 'recados' || f?.fase === 'descanso') volta(f.fimEm);
  const c = estado.cliente;
  focoAvT = focoAvT.then(async () => {
    await c.from('cron_lembretes').delete().in('id', [1, 2].map(n => `foco|${pid}|${n}`));
    if (l.length) { const { error } = await c.from('cron_lembretes').upsert(l, { onConflict: 'id' }); if (error) console.warn('[Rastro] aviso do foco', error); }
  }).catch(e => console.warn('[Rastro] aviso do foco', e));
}
/* Bloco terminado: pit stop de 5 min ou, no 4º, de 15 min. */
function fecharBloco(f, fim, concluida) {
  registrarFoco(f, fim, true);
  const blocos = f.blocos + 1, longa = blocos >= CICLO;
  return { ...f, quase: false, chamou: 0, blocos, concluida, fase: longa ? 'descanso' : 'recados', inicio: fim, fimEm: fim + (longa ? DESCANSO_MIN : RECADO_MIN) * 60000 };
}
const guardarFoco = f => { gravarLocal(FOCO_K, f); avisar(); };
async function iniciarFoco(it) {
  const a = focoAgora();
  if (!focavel(it) || focando(a)) return;
  destravarSom(); somFoco('foco');
  const agora = Date.now();
  // os blocos continuam contando para o descanso se a parada foi curta
  const blocos = a && a.fase !== 'descanso' && agora - (a.fimEm || 0) < 30 * 60000 ? a.blocos % CICLO : 0;
  const f = { id: crypto.randomUUID(), pessoa: eu().id, chave: it.chave, tarefaId: it.auto ? null : it.tarefa?.id || null, titulo: it.titulo, fase: 'foco', blocos, inicio: agora, fimEm: agora + FOCO_MIN * 60000 };
  if (!pipWin) gravarLocal(FOCO_VISTA, 'janela');
  guardarFoco(f); avisosFoco(f);
  await mudar(it, { sit: 'fazendo', foco: true });
}
/* Tarefa concluída durante o foco (pelo painel ou pelo quadradinho): com 10
   min ou mais conta como bloco e ganha os recados; menos que isso, só guarda o tempo. */
function focoConcluido(f, fim) {
  if (fim - f.inicio >= 10 * 60000) return fecharBloco(f, fim, true);
  registrarFoco(f, fim, false);
  return { ...f, fase: 'livre', fimEm: fim };
}
async function acaoFoco(ac) {
  const f = focoAgora(), agora = Date.now();
  if (ac === 'som') { const on = !somFocoLigado(); gravarLocal(FOCO_SOM, on); if (on) somFoco('recados', true); avisar(); return; }
  if (!f) return;
  const it = todosItens().find(x => x.chave === f.chave);
  let n = f;
  if (ac === 'parei') n = { ...f, fase: 'parei', pausaEm: agora };
  else if (ac === 'continuar') { const p = agora - f.pausaEm; n = { ...f, fase: 'foco', inicio: f.inicio + p, fimEm: f.fimEm + p }; }
  else if (ac.startsWith('motivo:')) { registrarFoco(f, f.pausaEm, false, MOTIVOS_FOCO[Number(ac.slice(7))]); n = { ...f, fase: 'livre', fimEm: agora }; }
  else if (ac === 'encerrar') n = { ...f, fase: 'livre', fimEm: agora, blocos: f.fase === 'descanso' ? 0 : f.blocos };
  else if (ac === 'tarefa') { abrirItem(null); return; }
  else if (ac === 'voltar') { if (f.livre) return iniciarLivre(f.titulo === 'Foco livre' ? '' : f.titulo); if (it && focavel(it)) return iniciarFoco(it); n = { ...f, concluida: true }; }
  else if (ac === 'concluir') {
    n = f.fase === 'foco' ? focoConcluido(f, agora) : { ...f, fase: 'livre', fimEm: agora };
    guardarFoco(n); avisosFoco(n);
    if (it && it.sit !== 'feito') await mudar(it, { sit: 'feito', foco: true, parte: eu()?.id });
    return;
  }
  guardarFoco(n); avisosFoco(n);
}
/* ---------------- sons e alertas do ▶ Focar (14/12/2026, pedido dele) ----------------
   "Crie alertas, sons" + "2 olhos vidrantes do lobo". Tudo sintetizado aqui
   (sem arquivo de áudio): início do foco = toque grave e curto · pit stop de 5 min = ding-ding · pit stop de
   15 min = melodia mais longa · falta 1 min do pit stop = toque suave ·
   bora voltar = dois toques graves, repetido 2x a cada minuto se ninguém tocar.
   Vibra no celular e, com o app em segundo plano, abre o aviso na hora (mesma
   etiqueta do push do servidor, para não chegar dobrado). Som liga e desliga
   no próprio painel, por aparelho; vem ligado. */
const FOCO_SOM = 'gr.foco.som';
const somFocoLigado = () => ler(FOCO_SOM, true) !== false;
function nota(c, t, f, dur, vol = 0.22, tipo = 'sine') {
  const o = c.createOscillator(), g = c.createGain();
  o.type = tipo; o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
}
/* Toque grave e curto (14/12/2026: "esqueça o uivo, faz um som mais curto e
   grosso"): um "bum" de buzina grossa, com um grave por baixo, que cai um
   pouquinho de tom no fim. */
function grave(c, t, dur = 0.7, base = 98, vol = 0.32) {
  const g = c.createGain(), filtro = c.createBiquadFilter();
  filtro.type = 'lowpass'; filtro.Q.value = 2;
  filtro.frequency.setValueAtTime(260, t);
  filtro.frequency.exponentialRampToValueAtTime(900, t + 0.06);
  filtro.frequency.exponentialRampToValueAtTime(220, t + dur);
  [['sawtooth', 1, 0.5], ['square', 1, 0.18], ['sine', 0.5, 0.9], ['sine', 1, 0.6]].forEach(([tipo, h, a]) => {
    const o = c.createOscillator(), og = c.createGain();
    o.type = tipo; og.gain.value = a;
    o.frequency.setValueAtTime(base * h, t);
    o.frequency.exponentialRampToValueAtTime(base * h * 0.9, t + dur);
    o.connect(og).connect(filtro); o.start(t); o.stop(t + dur + 0.05);
  });
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.setValueAtTime(vol, t + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  filtro.connect(g).connect(c.destination);
}
const SONS_FOCO = {
  foco: (c, t) => grave(c, t),
  recados: (c, t) => { nota(c, t, 1047, 0.5); nota(c, t + 0.22, 1319, 0.7); },
  descanso: (c, t) => [784, 988, 1175, 1568].forEach((f, i) => nota(c, t + i * 0.2, f, i === 3 ? 1.1 : 0.4)),
  quase: (c, t) => nota(c, t, 880, 0.6, 0.12),
  voltar: (c, t) => { grave(c, t, 0.32); grave(c, t + 0.42, 0.32); },
};
const VIBRA_FOCO = { foco: [500, 150, 500], recados: [200, 100, 200], descanso: [300, 120, 300, 120, 600], quase: [120], voltar: [400, 120, 400, 120, 400] };
function somFoco(tipo, forca) {
  if (!forca && !somFocoLigado()) return;
  try { navigator.vibrate?.(VIBRA_FOCO[tipo] || 200); } catch {}
  try { destravarSom(); if (somCtx && SONS_FOCO[tipo]) SONS_FOCO[tipo](somCtx, somCtx.currentTime + 0.05); } catch {}
}
/* Com o app aberto mas em outra aba/tela, o aviso aparece na hora. */
async function avisoFocoJa(f) {
  if (!document.hidden || !('serviceWorker' in navigator) || window.Notification?.permission !== 'granted') return;
  const longa = f.fase === 'descanso', n = f.fase === 'voltar' ? 2 : 1;
  const [titulo, corpo] = f.fase === 'voltar' ? ['Bora voltar?', 'O tempo acabou. Toque para voltar ao foco.']
    : [`Pit stop de ${longa ? DESCANSO_MIN : RECADO_MIN} min`, longa ? `${CICLO} blocos feitos. Levante, tome uma água e um café.` : `${RECADO_MIN} minutos para o WhatsApp e o que é rápido.`];
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(titulo, { body: corpo, tag: `foco|${f.pessoa}|${n}`, renotify: true, vibrate: VIBRA_FOCO[f.fase], icon: './icons/rastro-192.v1.png', badge: './icons/rastro-96.v1.png', data: { url: './?area=cronograma' } });
  } catch {}
}
const olhosLobo = acende => `<span class="cr-fo-olhos${acende ? ' acende' : ''}" aria-hidden="true"><i></i><i></i></span>`;

function painelFoco(f = focoAgora(), noPip = false) {
  if (!f || f.fase === 'livre') return '';
  const bol = /boletim|boletins/.test(norm(f.titulo)), falta = CICLO - f.blocos;
  const bt = (ac, t, p) => `<button type="button" class="${p ? 'p' : ''}" data-foco="${ac}">${t}</button>`;
  const voltar = t => f.concluida ? bt('encerrar', 'Escolher a próxima', 1) : bt('voltar', t, 1);
  const T = {
    foco: ['f', 'Foco total', `<b>${esc(f.titulo)}</b><br>Uma tarefa só. O WhatsApp espera.`, f.blocos ? `${nBlocos(f.blocos)} ${f.blocos === 1 ? 'feito' : 'feitos'} · agora o ${f.blocos + 1}º` : 'começando o 1º bloco', bt('parei', 'Parei') + bt('concluir', '✓ Concluí', 1)],
    recados: ['r', `Pit stop · ${RECADO_MIN} min`, 'Veja o WhatsApp e resolva o que é rápido.<br><b>Vai demorar? Lance como tarefa.</b>', `${nBlocos(f.blocos)} ${f.blocos === 1 ? 'feito' : 'feitos'}`, bt('tarefa', '+ Tarefa') + voltar('▶ Voltar ao foco')],
    voltar: ['v', 'Bora voltar?', f.concluida ? 'Tarefa concluída!<br><b>Escolha a próxima e toque em ▶ Focar.</b>' : `O que ficou pendente já tem lugar no Rastro.<br><b>Agora é só você e ${bol ? 'os boletins' : 'a tarefa'}.</b>`,
      f.blocos ? `${falta === 1 ? 'falta' : 'faltam'} ${nBlocos(falta)} para o pit stop de ${DESCANSO_MIN} min` : 'pit stop longo feito, ciclo novo', f.concluida ? voltar() : bt('encerrar', 'Encerrar') + bt('concluir', '✓ Concluí') + voltar('▶ Mais 25 min')],
    descanso: ['d', `Pit stop · ${DESCANSO_MIN} min`, `Foram ${CICLO} blocos de foco, ${esc((eu()?.nome || '').split(' ')[0])}.<br><b>Levante, tome uma água e um café.</b>`, `${nBlocos(CICLO)} feitos`, bt('encerrar', 'Encerrar') + (f.concluida ? '' : voltar('▶ Voltar ao foco'))],
    parei: ['f', 'O que fez parar?', 'O tempo feito até aqui fica guardado.', '', MOTIVOS_FOCO.map((m, i) => bt('motivo:' + i, m)).join('') + bt('continuar', '▶ Continuar o foco', 1)],
  }[f.fase];
  if (!T) return '';
  const som = `<button type="button" class="cr-fo-som" data-foco="som" title="Som e vibração do foco neste aparelho">${somFocoLigado() ? '🔊 Som ligado' : '🔇 Som desligado'}</button>`;
  const topo = noPip ? '' : `<div class="cr-fo-topo"><button type="button" data-foco="minimizar" title="Vira uma bolha no canto da tela">▾ Minimizar</button>${window.documentPictureInPicture ? '<button type="button" data-foco="pip" title="Janela pequena por cima de todos os programas">⧉ Janela flutuante</button>' : ''}</div>`;
  return `<section class="cr-fo ${T[0]}" aria-label="Foco">${topo}${som}${f.fase === 'foco' ? olhosLobo(Date.now() - f.inicio < 4000) : ''}<h3>${T[1]}</h3>
    ${f.fase === 'parei' ? '' : `<span class="cr-fo-t" role="timer">${mmssFoco(f.fase === 'voltar' ? 0 : f.fimEm - Date.now())}</span>`}
    <p>${T[2]}</p>${f.fase === 'parei' ? '' : `<span class="cr-fo-q" aria-hidden="true">${Array.from({ length: CICLO }, (_, i) => `<i class="${i < f.blocos ? 'o' : ''}"></i>`).join('')}</span><em>${T[3]}</em>`}
    <div class="cr-fo-b${f.fase === 'parei' ? ' col' : ''}">${T[4]}</div></section>`;
}
/* ---------------- janela de sobrepor (14/12/2026, pedido dele) ----------------
   "E se fizermos estilo uma janela de sobrepor?" O foco sai de dentro da
   aba Hoje e vira uma janela por cima da tela (fundo escurecido), que vale
   em qualquer área do LOP — as outras áreas abrem em moldura dentro desta
   mesma página. "▾ Minimizar" (ou tocar fora) vira uma bolha no canto de
   baixo à esquerda, com os olhos e o tempo; tocar na bolha abre de novo. A
   cada troca de fase a janela abre sozinha. No computador (Chrome/Edge),
   "⧉ Janela flutuante" abre uma janelinha por cima de todos os programas
   (Document Picture-in-Picture); fechar a janelinha não para o foco. */
const FOCO_VISTA = 'gr.foco.vista';
let flutEl = null, flutChave = '', pipWin = null, livreAberto = false;
const focoLocal = () => { const f = ler(FOCO_K, null), me = eu(); return f && (!me || f.pessoa === me.id) ? f : null; };
const ROT_BOLHA = { foco: 'Foco total', recados: `Pit stop · ${RECADO_MIN} min`, descanso: `Pit stop · ${DESCANSO_MIN} min`, voltar: 'Bora voltar?', parei: 'Parado' };
const tempoFlut = f => f.fase === 'parei' ? '⏸' : mmssFoco(f.fase === 'voltar' ? 0 : f.fimEm - Date.now());
function desenharFlut() {
  const f = estado.sessao ? focoLocal() : null, ativo = !!(f && f.fase !== 'livre');
  if (!ativo && pipWin) { try { pipWin.close(); } catch {} pipWin = null; }
  if (ativo) livreAberto = false;
  if (!flutEl) {
    if (!ativo && !livreAberto) return;
    flutEl = document.createElement('div'); flutEl.id = 'grFocoFlut';
    document.body.appendChild(flutEl);
    flutEl.addEventListener('click', ev => {
      const b = ev.target.closest('[data-foco]');
      if (b) { ev.preventDefault(); acaoFlut(b.dataset.foco); }
      else if (ev.target.classList.contains('gr-fo-sob')) acaoFlut(livreAberto ? 'livre-fechar' : 'minimizar');
    });
    flutEl.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'grFoLivre') { ev.preventDefault(); acaoFlut('livre-ir'); } });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && flutEl?.querySelector('.gr-fo-sob') && !document.querySelector('dialog[open]')) acaoFlut('minimizar'); });
  }
  const vista = pipWin ? 'bolha' : ler(FOCO_VISTA, 'janela');
  const acende = ativo && f.fase === 'foco' && Date.now() - f.inicio < 4000;
  const chave = ativo ? [f.fase, f.blocos, f.concluida, f.titulo, vista, somFocoLigado(), !!pipWin, acende, f.id].join('|') : livreAberto ? 'livre' : '';
  if (chave !== flutChave) {
    flutChave = chave;
    if (!ativo && livreAberto) {
      const antes = flutEl.querySelector('#grFoLivre')?.value || '', antesT = flutEl.querySelector('#grFoTarefa')?.value || '';
      flutEl.innerHTML = `<div class="gr-fo-sob"><div class="gr-fo-jan" role="dialog" aria-modal="true" aria-label="Foco livre"><section class="cr-fo f">
        <div class="cr-fo-topo"><button type="button" data-foco="livre-fechar">✕ Fechar</button></div>${olhosLobo(false).replace('cr-fo-olhos', 'cr-fo-olhos apagado')}
        <h3>Focar</h3>${(() => { const l = tarefasParaFocar(); return l.length ? `<p>Escolha uma tarefa sua:</p>
        <select id="grFoTarefa" class="gr-fo-in"><option value="">— Sem tarefa (foco livre) —</option>${l.map(it => `<option value="${esc(it.chave)}"${it.chave === antesT ? ' selected' : ''}>${it.data < hoje() ? '⚠ ' : ''}${esc(it.titulo)}</option>`).join('')}</select>
        <p class="gr-fo-ou">ou escreva no que vai focar <small>(opcional)</small>:</p>` : '<p>No que você vai focar? <small>(opcional)</small></p>'; })()}
        <input id="grFoLivre" class="gr-fo-in" maxlength="80" autocomplete="off" placeholder="Ex.: conferir notas fiscais" value="${esc(antes)}">
        <em>${FOCO_MIN} min de foco · ${RECADO_MIN} min de pit stop · no 4º, ${DESCANSO_MIN} min</em>
        <div class="cr-fo-b"><button type="button" class="p" data-foco="livre-ir">▶ Começar ${FOCO_MIN} min</button></div></section></div></div>`;
    } else if (!ativo) flutEl.innerHTML = '';
    else if (vista === 'bolha') {
      flutEl.innerHTML = `<button type="button" class="gr-fo-bolha ${({ foco: 'f', parei: 'f', recados: 'r', descanso: 'd', voltar: 'v' })[f.fase] || 'f'}" data-foco="abrir" title="Abrir o foco">
        ${f.fase === 'foco' ? olhosLobo(false) : ''}<span><b class="gr-fo-bt">${tempoFlut(f)}</b><small>${ROT_BOLHA[f.fase] || ''}${pipWin ? ' · janela aberta' : ''}</small></span></button>`;
    } else flutEl.innerHTML = `<div class="gr-fo-sob"><div class="gr-fo-jan" role="dialog" aria-modal="true" aria-label="Foco">${painelFoco(f)}</div></div>`;
    if (pipWin) pipWin.document.body.innerHTML = ativo ? painelFoco(f, true) : '';
  }
  if (!ativo) return;
  const t = tempoFlut(f);
  flutEl.querySelectorAll('.cr-fo-t, .gr-fo-bt').forEach(el => { if (el.textContent !== t) el.textContent = t; });
  pipWin?.document.querySelectorAll('.cr-fo-t').forEach(el => { if (el.textContent !== t) el.textContent = t; });
}
async function acaoFlut(ac) {
  if (ac === 'livre-ir') {
    const t = (flutEl?.querySelector('#grFoLivre')?.value || '').trim(), k = flutEl?.querySelector('#grFoTarefa')?.value;
    const it = k && todosItens().find(x => x.chave === k);
    livreAberto = false;
    if (it && focavel(it)) await iniciarFoco(it); else await iniciarLivre(t);
  }
  else if (ac === 'livre-fechar') livreAberto = false;
  else if (ac === 'minimizar') gravarLocal(FOCO_VISTA, 'bolha');
  else if (ac === 'abrir') { if (pipWin) { try { pipWin.close(); } catch {} pipWin = null; } gravarLocal(FOCO_VISTA, 'janela'); }
  else if (ac === 'pip') await abrirPip();
  else await acaoFoco(ac);
  flutChave = ''; desenharFlut();
}
/* 🎯 Focar sem tarefa (14/12/2026, pedido dele: "quero um botão independente
   da tarefa"). Botão no topo do Rastro; pergunta, sem obrigar, no que vai
   focar e roda o mesmo ciclo. Fica gravado em cron_foco com chave 'livre'. */
function abrirFocoLivre() {
  if (!eu()) return alert('Seu login não está ligado a uma pessoa do Rastro.');
  const a = focoAgora();
  if (a && a.fase !== 'livre') { if (!pipWin) gravarLocal(FOCO_VISTA, 'janela'); flutChave = ''; desenharFlut(); return; }
  destravarSom(); livreAberto = true; flutChave = ''; desenharFlut();
  setTimeout(() => flutEl?.querySelector('#grFoLivre')?.focus(), 60);
}
/* Tarefas que dá para escolher no 🎯 Focar: as suas de hoje e as atrasadas. */
function tarefasParaFocar() {
  try {
    const h = hoje(), vistas = new Set();
    return todosItens().filter(it => focavel(it) && (it.data <= h || it.focoEm))
      .sort((a, b) => (b.data < h) - (a.data < h) || a.data.localeCompare(b.data))
      .filter(it => { const k = !it.auto && it.tarefa?.id ? 't:' + it.tarefa.id : it.chave; if (vistas.has(k)) return false; vistas.add(k); return true; })
      .slice(0, 40);
  } catch { return []; }
}
async function iniciarLivre(titulo) {
  const a = focoAgora();
  if (!eu() || focando(a)) return;
  destravarSom(); somFoco('foco');
  const agora = Date.now();
  const blocos = a && a.fase !== 'descanso' && agora - (a.fimEm || 0) < 30 * 60000 ? a.blocos % CICLO : 0;
  const f = { id: crypto.randomUUID(), pessoa: eu().id, chave: 'livre', livre: true, tarefaId: null, titulo: titulo || 'Foco livre', fase: 'foco', blocos, inicio: agora, fimEm: agora + FOCO_MIN * 60000 };
  if (!pipWin) gravarLocal(FOCO_VISTA, 'janela');
  guardarFoco(f); avisosFoco(f);
}
async function abrirPip() {
  const dp = window.documentPictureInPicture;
  if (!dp || pipWin) return;
  try {
    const w = await dp.requestWindow({ width: 330, height: 420 });
    const d = w.document;
    d.title = 'LOP · Foco';
    const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('css/cronograma.css', location.href).href; d.head.appendChild(l);
    const st = d.createElement('style');
    st.textContent = 'html,body{margin:0;height:100%;font-family:Arial,Helvetica,sans-serif;background:#1B232B}.cr-fo{border-radius:0;min-height:100%;box-sizing:border-box;justify-content:center;padding:36px 12px 14px}.cr-fo h3{font-size:19px}.cr-fo-t{font-size:48px}.cr-fo p{font-size:13.5px}.cr-fo-b button{min-height:38px;font-size:13px}';
    d.head.appendChild(st);
    d.body.addEventListener('click', ev => { const b = ev.target.closest('[data-foco]'); if (b) acaoFlut(b.dataset.foco); });
    w.addEventListener('pagehide', () => { if (pipWin === w) { pipWin = null; gravarLocal(FOCO_VISTA, 'janela'); flutChave = ''; desenharFlut(); } });
    pipWin = w;
  } catch (e) { console.warn('[Rastro] janela flutuante', e); pipWin = null; }
}
ouvintes.add(() => { flutChave = ''; try { desenharFlut(); } catch {} });

/* A cada segundo: anda o relógio e troca de fase na hora certa. Usa a hora
   marcada, então funciona mesmo se a aba ficou parada ou o app foi reaberto. */
let focoTit = null, focoTicN = 0;
function ticFoco() {
  let f = focoAgora();
  const titulo = t => { if (alarmeAberto) return; if (t) { if (focoTit == null) focoTit = document.title; document.title = t; } else if (focoTit != null) { document.title = focoTit; focoTit = null; } };
  if (!f || f.fase === 'livre' || !estado.sessao) { desenharFlut(); return titulo(null); }
  const agora = Date.now(), antes = f.fase;
  if (f.fase === 'foco' && agora < f.fimEm) {
    // concluída ou bloqueada por outro botão enquanto o foco corria
    const it = focoTicN++ % 5 ? null : todosItens().find(x => x.chave === f.chave);
    if (it?.sit === 'feito' || it?.partes?.[f.pessoa]) f = focoConcluido(f, agora);
    else if (it?.sit === 'bloqueado') { registrarFoco(f, agora, false, 'Tarefa bloqueada'); f = { ...f, fase: 'livre', fimEm: agora }; }
    if (f.fase !== 'foco') { gravarLocal(FOCO_K, f); avisosFoco(f); avisar(); return; }
  }
  if (f.fase === 'foco' && agora >= f.fimEm) f = fecharBloco(f, f.fimEm, false);
  if ((f.fase === 'recados' || f.fase === 'descanso') && agora >= f.fimEm) f = { ...f, chamou: 0, blocos: f.fase === 'descanso' ? 0 : f.blocos, fase: 'voltar' };
  if ((f.fase === 'voltar' && agora - f.fimEm > 2 * 3600000) || (f.fase === 'parei' && agora - f.pausaEm > 2 * 3600000)) {
    if (f.fase === 'parei') registrarFoco(f, f.pausaEm, false, 'Não informado');
    f = { ...f, fase: 'livre' };   // esquecido aberto
  }
  // falta 1 min do pit stop: toque suave (uma vez)
  if ((f.fase === 'recados' || f.fase === 'descanso') && f.fase === antes && f.fimEm - agora <= 60000 && !f.quase) {
    f = { ...f, quase: true }; gravarLocal(FOCO_K, f); somFoco('quase');
  }
  // ninguém tocou em "voltar": chama de novo com 1 e 2 min
  if (f.fase === 'voltar' && f.fase === antes) {
    const vez = Math.floor((agora - f.fimEm) / 60000);
    if (vez >= 1 && vez <= 2 && (f.chamou || 0) < vez) { f = { ...f, chamou: vez }; gravarLocal(FOCO_K, f); somFoco('voltar'); }
  }
  if (f.fase !== antes) {
    gravarLocal(FOCO_K, f);
    if (f.fase !== 'livre' && f.fase !== 'parei') { somFoco(f.fase); avisoFocoJa(f); if (!pipWin) gravarLocal(FOCO_VISTA, 'janela'); }
    avisar();
  }
  titulo(f.fase === 'foco' ? `${mmssFoco(f.fimEm - agora)} Foco total` : f.fase === 'recados' || f.fase === 'descanso' ? `${mmssFoco(f.fimEm - agora)} Pit stop` : f.fase === 'voltar' ? 'Bora voltar?' : null);
  desenharFlut();
}
setInterval(() => { try { ticFoco(); } catch (e) { console.warn('[Rastro] foco', e); } }, 1000);

/* ---------------- janela da tarefa estilo Trello (09/11/2026, pedido dele) ----------------
   Tudo à mostra e editável direto: nome (toca e escreve), chips de
   Responsável / Data / Repete / Área, barra de Situação, descrição que se
   edita tocando, checklist, e a coluna da direita com "Adicionar à tarefa"
   (Checklist, Data, Repetir, Só eu vejo) e Ações (Foco do dia, Bloquear,
   Abrir a tela, Apagar). Salva na hora, sem botão Salvar. A tarefa nova
   continua no formulário de antes (abrirItem(null)), com "Lançar". */
function abrirTarefa(chave) {
  const d = dialogo();
  const it = todosItens().find(x => x.chave === chave);
  if (!it) { if (d.open) d.close(); return; }
  const t = it.tarefa || null;
  const edita = !it.auto && !!t;
  const rep = !!(t && t.recorrencia && t.recorrencia !== 'nenhuma');
  const podePriv = edita && (!t.dono_email || String(t.dono_email).toLowerCase() === meuEmail());
  const r = rotuloData(it);
  const respId = rep ? (t.responsavel_id || it.explicito || it.resp) : (it.explicito || it.resp);
  const padraoArea = nomesDe(respsDaArea(it.area, it.unid));
  const lista = it.multi ? it.resps : respId && (it.explicito || t?.responsavel_id) ? [respId] : [];
  const chip = (cls, rot, conteudo, extra = '') => `<span class="cr-tk-chip ${cls}"${extra}><small>${rot}</small><span>${conteudo}</span></span>`;
  const selResp = `<select id="tkResp" aria-label="Responsável">${opcoesPessoas(respId || '', padraoArea)}</select>`;
  const p = pessoa(respId);
  const repTxt = repTexto(t);

  d.innerHTML = `<form method="dialog" class="cr-tk" id="crTk">
    <div class="cr-tk-cab">
      <div class="cr-tk-tags">${numDe(it) ? `<span class="cr-num g">#${numDe(it)}</span>` : ''}${seloPriv(it)}${tagOrigem(it)} ${tagArea(it.area)}</div>
      ${edita ? `<input class="cr-tk-tit" id="tkTit" maxlength="160" value="${esc(t.titulo || '')}" aria-label="Nome da tarefa" title="Toque para editar o nome">`
        : `<h3 class="cr-tk-tit fixo">${esc(it.titulo)}</h3>`}
      ${edita ? '<small class="cr-tk-dica">toque no nome para editar · Enter salva</small>' : ''}
      <button type="button" class="cr-tk-x" id="tkFechar" aria-label="Fechar">×</button>
    </div>
    <div class="cr-tk-corpo">
      <div class="cr-tk-main">
        <div class="cr-tk-rot">${edita ? 'Responsáveis · Suporte' : 'Responsável'} · Data${edita ? ' · Repete · Área' : ''}</div>
        <div class="cr-tk-chips">
          ${edita ? `${lista.length ? lista.map(x => `<span class="cr-tk-chip fixo">${avatar(x)}<span>${esc(primNome(x))}</span><button type="button" class="cr-tk-vx" data-rstira="${esc(x)}" aria-label="Tirar ${esc(primNome(x))}">×</button></span>`).join('')
            : `<span class="cr-tk-chip fixo">${esc(padraoArea ? 'Da área — ' + padraoArea : 'Sem responsável')}</span>`}
            <button type="button" class="cr-tk-chip cr-tk-vmais" id="tkRsMais" aria-expanded="${est.rsAberto === it.chave}">+ Responsável</button>
            <label class="cr-tk-chip sel cr-tk-sup${suporteDe(t) ? ' on' : ''}">🤝 <span>Suporte: ${esc(suporteDe(t) ? primNome(t.suporte_id) : 'ninguém')} ▾</span><select id="tkSup" aria-label="Suporte">${opcoesSuporte(t.suporte_id || '')}</select></label>` : `<label class="cr-tk-chip sel">${avatar(respId)}<span>${esc(p ? p.nome : (padraoArea ? 'Da área — ' + padraoArea : 'Sem responsável'))} ▾</span>${selResp}</label>`}
          ${edita && !rep ? `<span class="cr-tk-chip data ${r.cls}" id="tkDataBt" role="button" tabindex="0">📅 ${esc(br(it.data))} · ${esc(r.txt)} ▾<input type="date" id="tkData" value="${esc(t.data || '')}" tabindex="-1" aria-label="Data"></span>`
            : `<span class="cr-tk-chip data ${r.cls} fixo">📅 ${it.comeca ? `${esc(brCurto(it.comeca))} → ${esc(brCurto(it.data))} · ${esc(r.txt.replace(/^prazo \S+ · /, '').replace(/^de \S+ a \S+$/, 'ainda não começou'))}` : `${esc(br(it.data))} · ${esc(r.txt)}`}</span>`}
          ${edita ? `<label class="cr-tk-chip sel">🔁 <span>${repTxt} ▾</span><select id="tkRep" aria-label="Repete">
              ${opcoesRep(t)}</select></label>
            <label class="cr-tk-chip sel">🏷 <span>${esc(areaDe(t.area || 'esc').nome)} ▾</span><select id="tkArea" aria-label="Área">${Object.entries(AREAS_C).map(([k, a]) => `<option value="${k}" ${(t.area || 'esc') === k ? 'selected' : ''}>${esc(a.nome)}</option>`).join('')}</select></label>
            <label class="cr-tk-chip sel qa-setor-chip"${setorDe(t.setor) ? ` style="background:${setorDe(t.setor).cor};color:${setorDe(t.setor).tx}"` : ''}>🗂 <span>${t.setor ? esc(t.setor) : 'Setor'} ▾</span><select id="tkSetor" aria-label="Setor do quadro">${opcoesSetor(t.setor || '')}</select></label>
            <span class="cr-tk-chip qa-cod-chip"># <input id="tkCod" maxlength="12" value="${esc(t.codigo || '')}" placeholder="Código (GC-01)" aria-label="Código do quadro"></span>` : ''}
        </div>
        ${edita ? `<div class="cr-tk-vl" id="tkRs" ${est.rsAberto === it.chave ? '' : 'hidden'}><b>Quem é responsável?</b>${pessoasAtivas().map(x => `<label class="${lista.includes(x.id) ? 'on' : ''}"><input type="checkbox" data-rs="${esc(x.id)}" ${lista.includes(x.id) ? 'checked' : ''}>${avatar(x.id)}<span>${esc(x.nome)}</span></label>`).join('')}</div>` : ''}
        ${it.multi ? `<div class="cr-tk-rot">Quem já fez${rep ? ' (desta vez)' : ''} · ${esc(textoParte(it))}</div><div class="cr-tk-vp">${it.resps.map(x => { const ok = it.partes[x] || it.sit === 'feito'; return `<label class="${ok ? 'on' : ''}"><input type="checkbox" data-parte="${esc(x)}" ${ok ? 'checked' : ''}><span>${esc(primNome(x))}<small>${it.partes[x] ? 'concluiu ' + esc(brCurto(it.partes[x])) : ok ? 'concluída' : 'falta'}</small></span></label>`; }).join('')}</div>` : ''}
        ${edita && rep ? `<div class="cr-tk-rep">
            <label>Começa em <input type="date" id="tkIni" value="${esc(t.data || '')}"></label>
            <label>Até <input type="date" id="tkAte" value="${esc(t.ate || '')}"></label>
            ${comDias(t.recorrencia) ? `<div class="cr-dias-l"><small>Dias da semana</small>${seletorDias('tkDias', diasPadrao(t.recorrencia, t, t.data))}</div>` : ''}
            ${t.recorrencia === 'mensal' ? `<label>Prazo até o dia <input type="number" id="tkPrazo" min="1" max="31" style="width:64px" value="${esc(t.prazo_dia || '')}" placeholder="—"></label>` : ''}
            <label>Se não fizer na data <select id="tkSeAtr">${Object.entries(SE_ATRASAR).map(([k, x]) => `<option value="${k}" ${(t.se_atrasar || 'vez') === k ? 'selected' : ''}>${x.nome} — ${x.exp}</option>`).join('')}</select></label>
            ${it.acumuladas?.length ? `<small class="cr-acum-txt">Faltou: ${esc(it.acumuladas.map(x => SEMANA[dataDe(x).getDay()].slice(0, 3).toLowerCase() + ' ' + brCurto(x)).join(' · '))}. Concluir esta fecha todas.</small>` : ''}
            <small>O responsável vale para todas as vezes.</small></div>` : ''}

        ${edita ? `<div class="cr-tk-rot" id="tkLembRot">⏰ Lembrete${rep ? ' (todas as vezes)' : ''}</div>
          <div class="cr-tk-lemb">
            <label>Hora <input type="time" id="tkHora" value="${esc(horaCurta(t.lembrete_hora))}"></label>
            <label>Avisar <select id="tkAntes">${opcoesAntes(t.lembrete_antes)}</select></label>
            ${t.lembrete_hora ? '<button type="button" class="cr-tk-link" id="tkSemLemb">tirar lembrete</button>' : '<small>escolha a hora para ligar o aviso</small>'}
            <div class="cr-tk-av" id="tkAvisos"></div>
          </div>` : ''}

        ${it.sit !== 'feito' ? `<div class="cr-tk-rot">Prioridade${rep ? ' (todas as vezes)' : ''}</div>
        <div class="cr-tk-seg prio" role="group" aria-label="Prioridade">${PRIO.map(p => `<button type="button" data-tkprio="${p.id}" class="${it.prio === p.id ? 'on' : ''}" style="--pc:${p.fundo || p.cor};--pt:${p.tx}" aria-pressed="${it.prio === p.id}">${p.curto}</button>`).join('')}</div>` : ''}
        ${t?.pacote ? `<div class="cr-tk-pac">📦 ${t.pacote.faz === 'qc' ? 'Quebra Cocão' : 'Matriz'}${t.pacote.nome ? ' · <b>' + esc(t.pacote.nome) + '</b>' : ''} · recolhido ${esc(brCurto(t.pacote.rec || it.data))} · <b>N ${t.pacote.n || 0} · I ${t.pacote.i || 0}</b> · ${(t.pacote.n || 0) + (t.pacote.i || 0)} boletins
          <br><button type="button" class="btn mini" id="tkPacEtq">🖨 ${t.pacote.faz === 'qc' ? 'Imprimir etiqueta' : 'Imprimir etiqueta do dia'}</button>
          ${it.sit !== 'feito' ? `<div class="cr-tk-rot" style="margin-top:8px">Anomalias encontradas ao lançar</div><div class="cr-pac-add" id="tkPacAn">
            <select id="tkAnQuem" aria-label="Quem verifica">${PAC_QUEM.map(q => `<option>${q}</option>`).join('')}</select>
            <input type="text" id="tkAnOp" maxlength="60" placeholder="Operador (quem teve)" aria-label="Operador">
            <input type="text" id="tkAnOque" maxlength="160" placeholder="O que foi (ex.: marcou 0,5 tanque)" aria-label="O que foi">
            <button type="button" class="btn" id="tkAnAdd">+ Anomalia</button></div>` : ''}
          ${t.pacote.etapa === 'conferir' && it.sit !== 'feito' ? '<br><button type="button" class="btn principal mini" id="tkPacPronto">✓ Conferido → Lincoln lançar</button>' : t.pacote.conferido_em ? `<br><small>Conferido por ${esc((pessoa(t.pacote.montou)?.nome || '').split(' ')[0] || '—')} em ${esc(brCurto(t.pacote.conferido_em))}</small>` : ''}</div>` : ''}
        <div class="cr-tk-rot">Situação${rep ? ' (desta vez)' : ''}</div>
        <div class="cr-tk-seg" role="group" aria-label="Situação">${Object.entries(SIT).map(([k, n]) =>
          `<button type="button" data-tksit="${k}" class="${it.sit === k ? 'on' : ''}" aria-pressed="${it.sit === k}">${it.sit === k ? '● ' : ''}${n}</button>`).join('')}</div>
        ${it.sit === 'bloqueado' ? `<p class="cr-tk-bloq">🔒 Depende de: <b>${esc(it.bloq?.motivo || 'a definir')}</b>${it.bloq?.quem ? ' · com ' + esc(pessoa(it.bloq.quem)?.nome || '') : ''}${it.bloq?.cobrar ? ' · cobrar ' + esc(brCurto(it.bloq.cobrar)) : ''} <button type="button" class="cr-tk-link" id="tkBloqEd">editar</button></p>` : ''}

        <div id="tkCo">${blocoCo(it)}</div>
        ${edita ? `<div class="cr-tk-rot">Descrição</div>
          <textarea class="cr-tk-desc" id="tkDesc" rows="2" placeholder="Toque para escrever uma descrição…">${esc(t.descricao || '')}</textarea>`
          : (it.texto ? `<div class="cr-tk-rot">Descrição</div><p class="cr-tk-desc fixo">${esc(it.texto)}</p>` : '')}
        ${it.detalhes?.length ? `<div class="cr-dlg-det"><b>${it.detalhes.length} ${(it.detRot || ['pessoa', 'pessoas'])[it.detalhes.length === 1 ? 0 : 1]}</b><ul>${it.detalhes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
        <div id="tkCkLugar">${it.checklist ? `<div class="cr-tk-rot">Checklist</div>${blocoCk(it)}` : ''}</div>
        ${it.auto ? '<p class="dica">Este item vem sozinho da área de origem e some quando ela for atualizada (exame renovado, OS concluída…). Aqui você marca o andamento e quem cuida.</p>' : ''}
      </div>
      <aside class="cr-tk-lado">
        ${edita ? `<div class="cr-tk-rot">Adicionar à tarefa</div>
          ${it.checklist ? '' : '<button type="button" class="cr-tk-ab" id="tkAddCk">☑ Checklist</button>'}
          ${!rep ? '<button type="button" class="cr-tk-ab" id="tkAddData">📅 Data</button>' : ''}
          <button type="button" class="cr-tk-ab${t.lembrete_hora ? ' on' : ''}" id="tkAddLemb">⏰ Lembrete${t.lembrete_hora ? ' ' + esc(horaCurta(t.lembrete_hora)) : ''}</button>
          <button type="button" class="cr-tk-ab" id="tkAddRep">🔁 Repetir</button>
          ${acesso.admin && !t.pacote && (rep || t.codigo) ? '<button type="button" class="cr-tk-ab" id="tkSoMapa" title="Fica só no Mapa por setor, para mostrar que existe: ninguém conclui">🗂 Deixar só no mapa</button>' : ''}
          ${podePriv ? `<button type="button" class="cr-tk-ab priv${t.privada ? ' on' : ''}" id="tkPriv" aria-pressed="${!!t.privada}">👁 Só eu vejo${t.privada ? ' ✓' : ''}</button>` : ''}` : ''}
        ${t ? `<div class="cr-tk-rot">POP — como fazer</div><button type="button" class="cr-tk-ab pop${temPop(t) ? ' on' : ''}" id="tkPop">📘 ${temPop(t) ? 'Ver o POP' + (t.pop?.aprovado_em ? ' ✓' : '') : edita ? 'Escrever o POP' : 'Sem POP ainda'}</button>` : ''}
        <div class="cr-tk-rot">Ações</div>
        ${it.sit !== 'feito' ? '<button type="button" class="cr-tk-ab ok" id="tkFeito">✓ Concluir</button>' : ''}
        ${it.sit !== 'feito' && it.sit !== 'bloqueado' ? `<button type="button" class="cr-tk-ab foco${it.focoEm ? ' on' : ''}" id="tkFoco">🎯 ${it.focoEm ? 'Tirar do foco' : 'Foco do dia'}</button>` : ''}
        ${it.sit === 'bloqueado' ? '<button type="button" class="cr-tk-ab" id="tkLiberar">🔓 Liberar</button>' : it.sit !== 'feito' ? '<button type="button" class="cr-tk-ab" id="tkBloq">🔒 Bloquear</button>' : ''}
        ${podeIr(it.ir) ? `<button type="button" class="cr-tk-ab" id="tkIr">↗ ${it.auto ? `Ir para ${esc(ORIGENS[it.origem]?.nome || 'a origem')}` : 'Abrir a tela no app'}</button>` : ''}
        ${edita ? `<button type="button" class="cr-tk-ab perigo" id="tkApagar">🗑 Apagar tarefa</button>` : ''}
        <small class="cr-tk-salvo" id="tkSalvo" aria-live="polite"></small>
      </aside>
    </div>
    <div class="cr-tk-pe"><small>Tudo salva na hora, sem botão Salvar.</small><button class="btn" value="fechar">Fechar</button></div>
  </form>`;
  if (!d.open) d.showModal();
  // não abre já com o nome em edição (no celular subiria o teclado)
  if (document.activeElement && d.contains(document.activeElement)) document.activeElement.blur();

  const reabrir = (k = it.chave) => setTimeout(() => abrirTarefa(k), 0);
  const salvo = r => { const s = $('tkSalvo'); if (s) { s.textContent = r === 'ok' ? '✓ Salvo' : r === 'fila' ? '✓ Salvo neste aparelho' : ''; } recado(r); };
  // grava campos da tarefa (modelo) e devolve o resultado
  const salvarT = async patch => {
    const novo = { ...t, ...patch };
    const r = await gravar('cron_tarefas', 'id', novo);
    Object.assign(t, patch); salvo(r); return r;
  };

  $('tkFechar').onclick = () => d.close();
  ligarCk(d, it);
  ligarCo(d, it);
  // Quadro do Administrativo: setor e código (16/12/2026)
  if ($('tkSup')) $('tkSup').onchange = async e => { await salvarT({ suporte_id: e.target.value || null }); reabrir(); };
  if ($('tkSetor')) $('tkSetor').onchange = async e => { await salvarT({ setor: e.target.value || null }); reabrir(); };
  if ($('tkCod')) { $('tkCod').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); ev.target.blur(); } };
    $('tkCod').onblur = async e => { const v = limpo(e.target.value).toUpperCase() || null; e.target.value = v || ''; if (v !== (t.codigo || null)) await salvarT({ codigo: v }); }; }
  if ($('tkSoMapa')) $('tkSoMapa').onclick = async () => { await salvarT({ so_mapa: true }); agendarSincLembretes(200); abrirSoMapa(t); };
  if ($('tkPop')) $('tkPop').onclick = () => abrirPop(t, it.chave, edita && !temPop(t));

  // nome
  const tit = $('tkTit');
  if (tit) {
    const gravarNome = async () => { const v = limpo(tit.value).toLocaleUpperCase('pt-BR'); if (!v) { tit.value = t.titulo; return; } if (v !== String(t.titulo || '').toLocaleUpperCase('pt-BR')) await salvarT({ titulo: v }); };
    tit.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); tit.blur(); } if (ev.key === 'Escape') { tit.value = t.titulo; } };
    tit.onblur = gravarNome;
  }
  // descrição
  const desc = $('tkDesc');
  if (desc) {
    const crescer = () => { desc.style.height = 'auto'; desc.style.height = Math.min(desc.scrollHeight + 2, 320) + 'px'; };
    crescer(); desc.oninput = crescer;
    desc.onblur = async () => { const v = desc.value.trim() || null; if (v !== (t.descricao || null)) await salvarT({ descricao: v }); };
  }
  // responsáveis (um ou mais)
  const gravarResps = async l => {
    await salvarT({ responsavel_id: l[0] || null, responsaveis: l.length > 1 ? l : null });
    if (rep && estadoDe(it.chave)?.responsavel_id) await gravar('cron_estado', 'chave', { chave: it.chave, situacao: estadoDe(it.chave).situacao, responsavel_id: l[0] || null });
    agendarSincLembretes(200); reabrir();
  };
  if ($('tkRsMais')) $('tkRsMais').onclick = () => { const b = $('tkRs'); b.hidden = !b.hidden; est.rsAberto = b.hidden ? null : it.chave; $('tkRsMais').setAttribute('aria-expanded', String(!b.hidden)); };
  d.querySelectorAll('[data-rs]').forEach(c => c.onchange = () => gravarResps(c.checked ? [...lista, c.dataset.rs] : lista.filter(x => x !== c.dataset.rs)));
  d.querySelectorAll('[data-rstira]').forEach(b => b.onclick = () => gravarResps(lista.filter(x => x !== b.dataset.rstira)));
  d.querySelectorAll('[data-parte]').forEach(c => c.onchange = async () => { await mudar(it, { sit: c.checked ? 'feito' : 'afazer', parte: c.dataset.parte }); reabrir(); });
  if ($('tkResp')) $('tkResp').onchange = async () => {
    const v = $('tkResp').value || null;
    if (rep) {
      await salvarT({ responsavel_id: v });
      if (estadoDe(it.chave)?.responsavel_id) await mudar(it, { resp: v });
    } else if (edita) {
      await salvarT({ responsavel_id: v });
    } else {
      await mudar(it, { resp: v });
    }
    reabrir();
  };
  // data
  const dt = $('tkData');
  if (dt) {
    $('tkDataBt').onclick = ev => { if (ev.target === dt) return; try { dt.showPicker(); } catch { dt.focus(); dt.click(); } };
    dt.onchange = async () => {
      if (!dt.value || dt.value === t.data) return;
      // adiou para depois de hoje: sai do Foco do dia (volta pelo calendário/reunião no dia)
      const adiou = dt.value > hoje() && !!t.foco_em && t.situacao !== 'feito';
      await salvarT(adiou ? { data: dt.value, foco_em: null } : { data: dt.value });
      reabrir(`t:${t.id}`);
    };
  }
  if ($('tkAddData')) $('tkAddData').onclick = () => $('tkDataBt')?.click();
  // repete / começa / até
  const rp = $('tkRep');
  if (rp) rp.onchange = async () => {
    const v = rp.value;
    await salvarT({ recorrencia: v, ate: v === 'nenhuma' ? null : t.ate || null,
      dias_semana: v === 'semanal' ? (diasDe(t).length ? diasDe(t) : [dataDe(t.data).getDay()]) : v === 'diaria' ? DIAS_UTEIS : null });
    const novos = todosItens().filter(x => x.tarefa?.id === t.id).sort((a, b) => (a.data < b.data ? 1 : -1));
    reabrir(novos[0]?.chave || `t:${t.id}`);
  };
  if ($('tkAddRep')) $('tkAddRep').onclick = () => { try { rp.showPicker(); } catch { rp.focus(); } };
  if ($('tkIni')) $('tkIni').onchange = async () => {
    const v = $('tkIni').value; if (!v || v === t.data) return;
    await salvarT({ data: v });
    const novos = todosItens().filter(x => x.tarefa?.id === t.id).sort((a, b) => (a.data < b.data ? 1 : -1));
    reabrir(novos[0]?.chave || it.chave);
  };
  if ($('tkAte')) $('tkAte').onchange = async () => { await salvarT({ ate: $('tkAte').value || null }); };
  if ($('tkDias')) $('tkDias').querySelectorAll('input').forEach(c => c.onchange = async () => {
    const v = lerDias('tkDias');
    if (!v.length) { c.checked = true; return; } // pelo menos um dia
    c.closest('.cr-dia')?.classList.toggle('on', c.checked);
    await salvarT({ dias_semana: v });
    const novos = todosItens().filter(x => x.tarefa?.id === t.id).sort((a, b) => (a.data < b.data ? 1 : -1));
    reabrir(novos[0]?.chave || it.chave);
  });
  if ($('tkSeAtr')) $('tkSeAtr').onchange = async () => { await salvarT({ se_atrasar: $('tkSeAtr').value }); reabrir(); };
  if ($('tkPrazo')) $('tkPrazo').onchange = async () => {
    const n = parseInt($('tkPrazo').value, 10);
    await salvarT({ prazo_dia: n >= 1 && n <= 31 ? n : null });
    reabrir();
  };
  // lembrete
  const hr = $('tkHora');
  if (hr) {
    desenharAvisos($('tkAvisos'));
    hr.onchange = async () => {
      const v = hr.value || null;
      if ((v || null) === (horaCurta(t.lembrete_hora) || null)) return;
      await salvarT({ lembrete_hora: v, lembrete_antes: Number($('tkAntes').value) });
      agendarSincLembretes(200); reabrir();
    };
    $('tkAntes').onchange = async () => {
      await salvarT({ lembrete_antes: Number($('tkAntes').value) });
      agendarSincLembretes(200);
    };
    if ($('tkSemLemb')) $('tkSemLemb').onclick = async () => { await salvarT({ lembrete_hora: null }); agendarSincLembretes(200); reabrir(); };
    $('tkAddLemb').onclick = () => { $('tkLembRot')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); try { hr.showPicker(); } catch { hr.focus(); } };
  }
  // área
  if ($('tkArea')) $('tkArea').onchange = async () => { await salvarT({ area: $('tkArea').value }); reabrir(); };
  // só eu vejo
  if ($('tkPriv')) $('tkPriv').onclick = async () => {
    const on = !t.privada;
    if (!on && !confirm('Deixar a tarefa visível para a equipe toda?')) return;
    await salvarT({ privada: on, dono_email: on ? (meuEmail() || t.dono_email) : (t.dono_email || meuEmail() || null) });
    reabrir();
  };
  // prioridade (02/12/2026): avulsa grava na tarefa; rotina grava na tarefa
  // (padrão de todas as vezes) e na vez atual
  d.querySelectorAll('[data-tkprio]').forEach(b => b.onclick = async () => {
    const p = b.dataset.tkprio;
    if (p === it.prio) return;
    if (p === 'agora' && it.focoEm && agoraCheio(it)) { alert('As 2 vagas de "Fazer agora" já estão ocupadas. Conclua uma ou troque a prioridade dela antes.'); return; }
    if (rep && !it.auto) await salvarT({ prioridade: p });
    await mudar(it, { prio: p });
    reabrir();
  });
  // situação
  if ($('tkPacEtq')) $('tkPacEtq').onclick = () => etiquetaPacote(t);
  if ($('tkPacPronto')) $('tkPacPronto').onclick = () => { d.close(); pacotePronto(it); };
  if ($('tkAnAdd')) {
    const addAn = async () => {
      const oque = limpo($('tkAnOque').value); if (!oque) { $('tkAnOque').focus(); return; }
      const g = 'Verificar ' + $('tkAnQuem').value, op = limpo($('tkAnOp').value), txt = `${op ? op + ' · ' : ''}${oque}`;
      const ck = (t.checklist || []).map(x => ({ ...x, i: [...(x.i || [])] }));
      let gr = ck.find(x => x.g === g);
      if (!gr) { gr = { g, i: [] }; const iL = ck.findIndex(x => x.g === 'Lincoln'); ck.splice(iL < 0 ? ck.length : iL, 0, gr); }
      gr.i.push(txt);
      const r = await gravar('cron_tarefas', 'id', { ...t, checklist: ck, situacao: t.situacao === 'feito' ? 'afazer' : t.situacao });
      recado(r); reabrir();
    };
    $('tkAnAdd').onclick = addAn;
    $('tkAnOque').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addAn(); } };
  }
  d.querySelectorAll('[data-tksit]').forEach(b => b.onclick = async () => {
    const s = b.dataset.tksit;
    if (s === it.sit) return;
    if (s === 'bloqueado') { abrirBloquear(it); return; }
    await mudar(it, { sit: s });
    if (s === 'feito' && !it.multi) { d.close(); return; }
    reabrir();
  });
  /* "✓ Concluir" na coluna Ações (07/12/2026, pedido dele): o mesmo que tocar
     em "Concluído" na barra de Situação, mas à mão, junto das outras ações. */
  if ($('tkFeito')) $('tkFeito').onclick = async () => { await mudar(it, { sit: 'feito' }); if (it.multi) reabrir(); else d.close(); };
  if ($('tkBloq')) $('tkBloq').onclick = () => abrirBloquear(it);
  if ($('tkBloqEd')) $('tkBloqEd').onclick = () => abrirBloquear(it);
  if ($('tkLiberar')) $('tkLiberar').onclick = async () => { await mudar(it, { sit: 'afazer' }); reabrir(); };
  if ($('tkFoco')) $('tkFoco').onclick = async () => { await mudar(it, { foco: !it.focoEm }); reabrir(); };
  if ($('tkIr')) $('tkIr').onclick = () => irPara(it.ir);
  // checklist novo
  if ($('tkAddCk')) $('tkAddCk').onclick = () => {
    it.checklist = [{ g: 'Checklist', i: [] }];
    $('tkCkLugar').innerHTML = `<div class="cr-tk-rot">Checklist</div>${blocoCk(it)}`;
    ligarCk(d, it);
    $('tkAddCk').remove();
    const bx = d.querySelector('#crCkBox'); if (bx) abrirAddCk(bx, 0);
  };
  // apagar
  if ($('tkApagar')) $('tkApagar').onclick = async () => {
    if (!confirm(rep ? 'Apagar esta tarefa e todas as repetições?' : 'Apagar esta tarefa?')) return;
    const r = await gravar('cron_tarefas', 'id', { ...t, ativo: false });
    d.close(); recado(r);
  };
}

/* Atalho "+ Tarefa" na tela do celular (12/11/2026, pedido dele): o ícone
   abre o app já com o formulário de tarefa nova do Rastro, sem passar pelas
   telas. Espera a base carregar (as pessoas do campo Responsável). */
/* Botão "+ Tarefa" no canto de todas as outras áreas (13/11/2026, pedido
   dele): lembrou de uma tarefa no meio do Pessoas, toca, abre a janela e
   lança — vai tudo para o Rastro, sem sair da tela. opc.area já deixa a
   área da tarefa escolhida conforme a tela de onde veio. */
let novaOpc = {};
export async function abrirNovaTarefaAtalho(opc = {}) {
  novaOpc = opc || {};
  try { await Promise.race([carregarCronograma(), new Promise(ok => setTimeout(ok, 4000))]); } catch {}
  abrirItem(null);
}

function abrirItem(chave) {
  if (chave) return abrirTarefa(chave);
  const opc = novaOpc; novaOpc = {};
  const areaIni = AREAS_C[opc.area] ? opc.area : 'esc';
  const d = dialogo();
  const it = chave ? todosItens().find(x => x.chave === chave) : null;
  if (chave && !it) return;
  const nova = !it;
  const t = it?.tarefa || null;
  const editavel = nova || !it.auto;
  const rep = t && t.recorrencia && t.recorrencia !== 'nenhuma';
  const r = it ? rotuloData(it) : null;
  d.innerHTML = `<form method="dialog" id="crForm">
    <h3>${nova ? 'Nova tarefa' : `${numDe(it) ? `<span class="cr-num g">#${numDe(it)}</span> ` : ''}${seloPriv(it)}${esc(it.titulo)}`}</h3>
    ${it ? `<p class="cr-dlg-orig">${tagOrigem(it)} ${tagArea(it.area)} · <span class="cr-data ${r.cls}">${esc(br(it.data))} · ${esc(r.txt)}</span></p>` : ''}
    ${it?.texto && !/^rotina · /i.test(it.texto) ? `<p class="cr-dlg-txt">${esc(it.texto)}</p>` : ''}
    ${it?.checklist ? blocoCk(it) : ''}
    ${it?.detalhes?.length ? `<div class="cr-dlg-det"><b>${it.detalhes.length} ${(it.detRot || ['pessoa', 'pessoas'])[it.detalhes.length === 1 ? 0 : 1]}</b><ul>${it.detalhes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
    ${editavel ? `${nova ? '' : '<details class="cr-editar"><summary>Editar tarefa (nome, data, repetição, checklist)</summary>'}<div class="grade">
      <label class="campo plena">Tarefa<input id="crTit" required maxlength="160" value="${esc(t?.titulo || '')}" placeholder="O que precisa ser feito"></label>
      <label class="campo plena">Detalhes<textarea id="crDesc" rows="2" placeholder="Opcional">${esc(t?.descricao || '')}</textarea></label>
      <div class="campo plena cr-ckr-campo">Checklist <small class="dica">(opcional)</small><div id="crCkRasc"></div></div>
      <label class="campo">${rep ? 'Começa em' : 'Data'}<input type="date" id="crData" required value="${esc(t?.data || (opc.area ? hoje() : est.dia) || hoje())}"></label>
      <label class="campo">Área<select id="crAreaT">${Object.entries(AREAS_C).map(([k, a]) => `<option value="${k}" ${(t?.area || areaIni) === k ? 'selected' : ''}>${esc(a.nome)}</option>`).join('')}</select></label>
      <label class="campo">Setor do quadro<select id="crSetorT">${opcoesSetor(t?.setor || opc.setor || '')}</select></label>
      <label class="campo">Repete<select id="crRep">
        ${opcoesRep(t)}
      </select></label>
      <div class="campo plena" id="crDiasCampo" ${comDias(t?.recorrencia) ? '' : 'hidden'}>Dias da semana${seletorDias('crDias', diasPadrao(t?.recorrencia, t, t?.data || (opc.area ? hoje() : est.dia) || hoje()))}</div>
      <label class="campo" id="crAteCampo" ${rep ? '' : 'hidden'}>Até (opcional)<input type="date" id="crAte" value="${esc(t?.ate || '')}"></label>
      <label class="campo plena" id="crSeAtrCampo" ${rep ? '' : 'hidden'}>Se não fizer na data<select id="crSeAtr">${Object.entries(SE_ATRASAR).map(([k, x]) => `<option value="${k}" ${(t?.se_atrasar || 'vez') === k ? 'selected' : ''}>${x.nome} — ${x.exp}</option>`).join('')}</select></label>
      <label class="campo">⏰ Lembrete (hora)<input type="time" id="crHora" value="${esc(horaCurta(t?.lembrete_hora))}"></label>
      <label class="campo">Avisar<select id="crAntes">${opcoesAntes(t?.lembrete_antes)}</select></label>
      ${nova || !t?.dono_email || String(t.dono_email).toLowerCase() === meuEmail() ? `<label class="campo plena cr-priv-campo"><span><input type="checkbox" id="crPriv" ${t?.privada ? 'checked' : ''}> <b>Só eu vejo</b> — a tarefa não aparece para mais ninguém da equipe</span></label>` : ''}
    </div>${nova ? '' : '</details>'}` : ''}
    <div class="grade">
      <label class="campo">Responsável${rep && it ? ' (só desta vez)' : ''}<select id="crRespSel">${opcoesPessoas(it ? (it.explicito || '') : '', nomesDe(respsDaArea(it ? it.area : (t?.area || areaIni), it?.unid)))}</select></label>
      ${editavel ? `<label class="campo">🤝 Suporte (opcional)<select id="crSupT">${opcoesSuporte(t?.suporte_id || '')}</select></label>` : ''}
      ${nova ? `<div class="campo plena" id="crPrioCampo">Prioridade
        <span class="cr-prio-bts">${PRIO.map(p => `<span class="cr-prio-bt" role="button" tabindex="0" data-prio="${p.id}" style="--pc:${p.fundo || p.cor};--pt:${p.tx}">${p.curto}</span>`).join('')}</span>
        <label id="crFocoCampo" class="cr-foco-chk"><input type="checkbox" id="crFocoJa"> 🎯 Já mandar para o Foco do dia de hoje</label></div>` : ''}
      ${it ? `<div class="campo">Situação${rep ? ' (desta vez)' : ''}<div class="cr-sits">${Object.entries(SIT).map(([k, n]) =>
        `<label><input type="radio" name="crSit" value="${k}" ${it.sit === k ? 'checked' : ''}> ${n}</label>`).join('')}</div></div>` : ''}
    </div>
    ${it ? `<div class="grade cr-bloq-campos" id="crBqCampos" ${it.sit === 'bloqueado' ? '' : 'hidden'}>
      <label class="campo plena">Depende de<input id="crBqMot" maxlength="200" value="${esc(it.bloq?.motivo || '')}" placeholder="Oficina devolver as motos"></label>
      <label class="campo">Quem precisa agir<select id="crBqQuem"><option value="">Fora da equipe</option>${pessoasAtivas().map(p => `<option value="${p.id}" ${it.bloq?.quem === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
      <label class="campo">Cobrar de novo em<input type="date" id="crBqCob" value="${esc(it.bloq?.cobrar || addDias(hoje(), 3))}"></label>
    </div>
    <p class="cr-erro" id="crBqErro" hidden>Escreva do que a tarefa depende.</p>` : ''}
    ${rep && it ? `<p class="dica">Para mudar o responsável de todas as vezes, edite a tarefa e escolha em "Responsável padrão" abaixo.</p>
      <label class="campo">Responsável padrão (todas as vezes)<select id="crRespPadrao">${opcoesPessoas(t.responsavel_id, nomesDe(respsDaArea(t.area || 'esc', null)))}</select></label>` : ''}
    ${it?.auto ? '<p class="dica">Este item vem sozinho da área de origem e some quando ela for atualizada (exame renovado, OS concluída…). Aqui você marca o andamento e quem cuida.</p>' : ''}
    <div class="barra entre">
      <span class="barra">${!nova && !it.auto ? '<button type="button" class="btn perigo" id="crApagar">Apagar tarefa</button>' : ''}${it && podeIr(it.ir) ? `<button type="button" class="btn" id="crIr">${it.auto ? `Ir para ${esc(ORIGENS[it.origem]?.nome || 'a origem')}` : 'Abrir a tela no app'} ↗</button>` : ''}</span>
      <span class="barra">
        <button class="btn" value="cancelar" formnovalidate>Fechar</button>
        ${it && it.sit !== 'feito' && it.sit !== 'bloqueado' ? `<button type="button" class="btn" id="crFoco">${it.focoEm ? 'Tirar do foco' : 'Foco do dia →'}</button>` : ''}
        <button type="button" class="btn principal" id="crSalvar">${nova ? 'Lançar' : 'Salvar'}</button>
      </span>
    </div>
  </form>`;
  d.showModal();
  const rasc = JSON.parse(JSON.stringify(t?.checklist || []));
  if ($('crCkRasc')) { $('crCkRasc').innerHTML = htmlCkRasc(rasc); ligarCkRasc($('crCkRasc'), rasc); }
  if ($('crIr')) $('crIr').onclick = () => irPara(it.ir);
  ligarCk(d, it);
  if ($('crFoco')) $('crFoco').onclick = async () => { d.close(); await mudar(it, { foco: !it.focoEm }); };
  // trocar a área da tarefa mostra quem é o responsável da área
  if ($('crAreaT')) $('crAreaT').onchange = () => {
    const o = $('crRespSel').options[0], n = nomesDe(respsDaArea($('crAreaT').value, null));
    o.textContent = n ? 'Responsável da área — ' + n : 'Sem responsável';
  };
  /* Foco do dia já no lançamento (24/11/2026, pedido dele): quem lança uma
     tarefa para hoje quase sempre quer ela no foco, e antes tinha que achar o
     cartão no quadro depois. Nenhuma cor marcada = como era antes. Só aparece
     em tarefa que não repete e com data de hoje (ou antes): "foco de hoje" não
     vale para rotina nem para data lá na frente — tanto que adiar a data já
     tira do foco, logo abaixo no crSalvar. */
  const focoCampo = $('crFocoCampo'), prioCampo = $('crPrioCampo');
  const verFoco = () => {
    if (!focoCampo) return;
    focoCampo.hidden = $('crRep').value !== 'nenhuma' || $('crData').value > hoje();
    if (focoCampo.hidden) $('crFocoJa').checked = false;
  };
  if (prioCampo) {
    prioCampo.querySelectorAll('.cr-prio-bt').forEach(bt => {
      bt.onclick = () => {
        const marcado = bt.classList.contains('atual');
        prioCampo.querySelectorAll('.cr-prio-bt').forEach(x => x.classList.remove('atual'));
        if (!marcado) bt.classList.add('atual');   // tocar de novo na mesma cor desmarca
      };
      bt.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bt.onclick(); } };
    });
    $('crData').onchange = verFoco;
    verFoco();
  }
  const rep2 = $('crRep');
  if (rep2) rep2.onchange = () => { $('crAteCampo').hidden = rep2.value === 'nenhuma'; if ($('crSeAtrCampo')) $('crSeAtrCampo').hidden = rep2.value === 'nenhuma'; $('crDiasCampo').hidden = !comDias(rep2.value);
    if (rep2.value === 'diaria' && !diasDe(t).length) document.querySelectorAll('#crDias input').forEach(x => { x.checked = DIAS_UTEIS.includes(Number(x.value)); x.closest('.cr-dia')?.classList.toggle('on', x.checked); });
    verFoco(); };
  if ($('crDias')) $('crDias').querySelectorAll('input').forEach(c => c.onchange = () => c.closest('.cr-dia')?.classList.toggle('on', c.checked));
  d.querySelectorAll('input[name=crSit]').forEach(x => x.onchange = () => {
    if ($('crBqCampos')) $('crBqCampos').hidden = d.querySelector('input[name=crSit]:checked')?.value !== 'bloqueado';
  });
  $('crSalvar').onclick = async () => {
    const resp = $('crRespSel').value || null;
    const sit = d.querySelector('input[name=crSit]:checked')?.value || 'afazer';
    let bloq = null;
    if (sit === 'bloqueado') {
      bloq = { motivo: limpo($('crBqMot').value), quem: $('crBqQuem').value || null, cobrar: $('crBqCob').value || null };
      if (!bloq.motivo) { $('crBqErro').hidden = false; $('crBqMot').focus(); return; }
    }
    const ext = it ? camposSit(it, sit, bloq) : {};
    let r = 'ok';
    if (editavel) {
      const titulo = limpo($('crTit').value).toLocaleUpperCase('pt-BR'), data = $('crData').value; // tudo em maiúsculo (04/12/2026, pedido dele)
      if (!titulo || !data) { (titulo ? $('crData') : $('crTit')).focus(); return; }
      const recorrencia = $('crRep').value;
      const base = {
        id: t?.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
        titulo, descricao: limpo($('crDesc').value) || null, data, area: $('crAreaT').value,
        recorrencia, ate: recorrencia === 'nenhuma' ? null : ($('crAte').value || null), ativo: true,
        dias_semana: comDias(recorrencia) && $('crDias') ? (lerDias('crDias').length ? lerDias('crDias') : diasPadrao(recorrencia, null, data)) : null,
        responsavel_id: t?.responsavel_id ?? resp,
        situacao: t?.situacao || 'afazer', feita_em: t?.feita_em || null,
        criado_por: t?.criado_por || acesso.nome || acesso.email || null,
        privada: t?.privada || false, dono_email: t?.dono_email || meuEmail() || null,
        se_atrasar: recorrencia !== 'nenhuma' && $('crSeAtr') ? $('crSeAtr').value : (t?.se_atrasar || 'vez'),
        suporte_id: $('crSupT') ? ($('crSupT').value || null) : (t?.suporte_id ?? null),
        setor: $('crSetorT') ? ($('crSetorT').value || null) : (t?.setor ?? null),
      };
      if ($('crPriv')) {
        base.privada = $('crPriv').checked;
        if (base.privada) base.dono_email = meuEmail() || base.dono_email;
      }
      if (nova || recorrencia === 'nenhuma') base.responsavel_id = resp || (nova ? vincTexto(titulo) : null);
      if ($('crRespPadrao')) base.responsavel_id = $('crRespPadrao').value || null;
      // cor escolhida no campo do foco: grava foco_em + prioridade na própria
      // linha da tarefa, que é de onde o painel lê (bloqDe) quando não repete
      const prioEsc = prioCampo ? (prioCampo.querySelector('.cr-prio-bt.atual')?.dataset.prio || null) : null;
      if (prioEsc) base.prioridade = prioEsc;
      const prioNova = focoCampo && !focoCampo.hidden && $('crFocoJa')?.checked ? (prioEsc || 'seguida') : null;
      if (prioNova) {
        // as 2 vagas de "Fazer agora" também valem no lançamento, senão o limite vaza por aqui
        if (prioNova === 'agora' && agoraCheio({ chave: '', resps: base.responsavel_id ? [base.responsavel_id] : respsDaArea(base.area, null), prio: null }))
          return alert('As 2 vagas de "Fazer agora" já estão ocupadas. Conclua uma ou troque a prioridade dela antes.');
        base.foco_em = hoje();
        base.prioridade = prioNova;
      }
      base.checklist = ckDoRascunho($('crCkRasc'), rasc);
      if ($('crHora')) { base.lembrete_hora = $('crHora').value || null; base.lembrete_antes = Number($('crAntes').value); }
      if (!nova && recorrencia === 'nenhuma') { base.situacao = sit; base.feita_em = sit === 'feito' ? (t.feita_em || hoje()) : null; Object.assign(base, ext);
        // data adiada para depois de hoje tira do Foco do dia
        if (data !== t.data && data > hoje() && sit !== 'feito') base.foco_em = null; }
      r = await gravar('cron_tarefas', 'id', base);
      if (!nova && rep && it) {
        // ocorrência desta vez
        const e = estadoDe(it.chave);
        if (sit !== it.sit || resp !== it.explicito || e || bloq)
          r = await gravar('cron_estado', 'chave', { chave: it.chave, situacao: sit, responsavel_id: resp,
            feita_em: sit === 'feito' ? (it.feitaEm || hoje()) : null, ...ext });
      }
    } else {
      r = await gravar('cron_estado', 'chave', { chave: it.chave, situacao: sit, responsavel_id: resp,
        feita_em: sit === 'feito' ? (it.feitaEm || hoje()) : null, ...ext });
    }
    d.close();
    recado(r);
    agendarSincLembretes(300);
    if (nova && opc.avisar && r === 'ok') {
      const a = $('avisoGlobal');
      if (a) { a.textContent = `Tarefa lançada no Rastro: ${limpo($('crTit')?.value || '')}`; a.className = 'aviso ok fixo'; a.hidden = false;
        clearTimeout(recado.t); recado.t = setTimeout(() => { a.hidden = true; a.className = 'aviso info'; }, 5000); }
    }
  };
  const ap = $('crApagar');
  if (ap) ap.onclick = async () => {
    if (!confirm(rep ? 'Apagar esta tarefa e todas as repetições?' : 'Apagar esta tarefa?')) return;
    const r = await gravar('cron_tarefas', 'id', { ...t, ativo: false });
    d.close(); recado(r);
  };
}

/* ---------------- responsáveis por área e por origem (admin) ---------------- */
function abrirResponsaveis() {
  const d = dialogo();
  const atual = responsaveisPadrao();
  const porArea = respAreaCfg();
  const ps = pessoasAtivas();
  d.innerHTML = `<form method="dialog">
    <h3>Quem cuida de cada área</h3>
    <p class="dica">Os itens automáticos e as tarefas lançadas sem responsável vão para estas pessoas. Máquinas e DP se dividem por unidade (Matriz e Quebra Cocão). Com duas pessoas marcadas, o item aparece para as duas. No card dá para trocar caso a caso.</p>
    <div class="cr-resp-lista">
      ${LINHAS_AREA.map(([a, u]) => {
        const k = u ? `${a}@${u}` : a, sel = porArea[k] || [];
        return `<div class="campo cr-resp-linha"><span>${tagArea(a)}${u ? ' ' + esc(u) : ''}</span>
          <span class="cr-resp-pessoas">${ps.map(p => `<label><input type="checkbox" data-area="${esc(k)}" value="${esc(p.id)}" ${sel.includes(p.id) ? 'checked' : ''}> ${esc(p.nome)}</label>`).join('')}</span></div>`;
      }).join('')}
    </div>
    <details class="cr-resp-exc"><summary>Exceção por origem (opcional)</summary>
      <p class="dica">Só quando uma origem precisa de alguém diferente do responsável da área dela.</p>
      <div class="cr-resp-lista">
      ${Object.entries(ORIGENS).map(([k, o]) => `<label class="campo cr-resp-linha">
        <span>${tagArea(o.area)} ${esc(o.nome)}</span>
        <select data-origem="${k}">${opcoesPessoas(atual[k] || '', 'mesmo da área')}</select></label>`).join('')}
      </div>
    </details>
    <div class="barra entre"><span></span><span class="barra">
      <button class="btn" value="cancelar" formnovalidate>Fechar</button>
      <button type="button" class="btn principal" id="crRespSalvar">Salvar</button></span></div>
  </form>`;
  d.showModal();
  $('crRespSalvar').onclick = async () => {
    const valor = {}, area = {};
    d.querySelectorAll('select[data-origem]').forEach(s => { if (s.value) valor[s.dataset.origem] = s.value; });
    d.querySelectorAll('input[data-area]').forEach(c => {
      area[c.dataset.area] = area[c.dataset.area] || [];
      if (c.checked) area[c.dataset.area].push(c.value);
    });
    let r = await gravar('cron_config', 'chave', { chave: 'responsaveis', valor });
    const r2 = await gravar('cron_config', 'chave', { chave: 'responsaveis_area', valor: area });
    if (r2 !== 'ok') r = r2;
    d.close(); recado(r);
  };
}
