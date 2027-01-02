// acesso.js — quem entra vê o quê
// A lista fica na tabela app_usuarios. Quem é administrador enxerga tudo
// e pode mexer nesta lista; os outros só leem a própria linha.
import { estado } from './store.js';
import { ICONE_TELA, ICONE_MODULO, svgIcone } from './icones.js';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Os módulos do app. Para criar um módulo novo no futuro, basta acrescentar
   um item aqui (com as telas que já existirem no index.html) — o menu, a tela
   de configurações e as permissões passam a enxergá-lo sozinhos.

   Um módulo pode ter as telas direto em `telas` (duas faixas de menu) ou
   agrupá-las em `subs`, os submódulos (três faixas: módulo, submódulo, tela).
   É o caso do SST. */
export const MODULOS = [
  /* A ordem daqui é a ordem das abas na tela, e é ela que ele pediu:
     Cadastros, SST, RH, DP.

     "Cadastros" reúne o que todo o resto do app consome: as pessoas, as
     funções e a estrutura (empregador, fazenda, unidade). Antes isso estava
     espalhado — função e setor não tinham tela nenhuma, e empregador e fazenda
     só existiam escondidos dentro de DP → Configurações. A Certificação, que
     era módulo solto com uma tela só, virou submódulo daqui.
     `admin: true` no submódulo deixa a faixa só para administrador. */
  { id: 'pessoas', nome: 'Cadastros', subs: [
    { id: 'gente', nome: 'Funcionários', telas: [
      ['funcionarios', 'Cadastro'],
      ['aniversarios', 'Aniversariantes'],
    ] },
    /* Admissão e demissão (23/10/2026): tarefas que nascem ao cadastrar e ao
       desligar um funcionário — js/dp-tarefas.js, tabelas jor_tarefa_modelos
       e jor_tarefas. Quem tem o Painel marca qualquer tarefa. Mora em
       Cadastros (pedido dele no mesmo dia; saiu do DP). */
    { id: 'tarefas', nome: 'Admissão e demissão', telas: [
      ['tfPainel', 'Painel'],
      ['tfModelos', 'Listas modelo'],
    ] },
    /* Folha de ponto (28/09/2026): imprime empregador, nome, mês e ano na
       folha de ponto que vem da gráfica. Ele pediu aqui em Cadastros. */
    { id: 'folhaPonto', nome: 'Folha de ponto', telas: [
      ['folhaPonto', 'Folha de ponto'],
    ] },
    /* "Impressos" (23/10/2026): era "Certificação" — ele renomeou e pediu o
       contrato de trabalho aqui. O id do submódulo (certificacao) não mudou,
       para não mexer nas permissões já gravadas. */
    { id: 'certificacao', nome: 'Impressos', telas: [
      ['lista', 'Lista de presença'],
      ['termoSindical', 'Termo de liberdade sindical'],
      ['contratoTrab', 'Contrato de trabalho'],
      ['termoContrato', 'Recebimento do contrato'],
    ] },
    /* Quadro de pessoal (29/09/2026): saiu de RH › Relatórios a pedido dele — é
       relatório do cadastro de funcionários. A chave da tela (rhQuadro) não mudou. */
    { id: 'relatoriosCad', nome: 'Relatórios', telas: [
      ['cadRelatorios', 'Relatórios'],
      ['rhQuadro', 'Quadro de pessoal'],
      /* Férias do mês (15/10/2026): só consulta, lê o DP › Férias. */
      ['cadFerias', 'Férias do mês'],
    ] },
    /* Etiquetas (23/10/2026): Armários (js/etiquetas.js) e, desde
       29/10/2026, Envelopes (js/etiquetas-envelope.js). */
    { id: 'etiquetas', nome: 'Etiquetas', telas: [
      ['etqArmarios', 'Armários'],
      ['etqEnvelopes', 'Envelopes'],
      /* Pastas suspensas (03/11/2026): js/etiquetas-pasta.js, 50 × 30 mm. */
      ['etqPastas', 'Pastas suspensas'],
      /* Anomalias dos boletins (23/12/2026): js/etiquetas-anomalia.js, 3 folhas A4 fixas. */
      ['etqAnomalias', 'Anomalias dos boletins'],
    ] },
    /* "Estrutura" (29/09/2026): Funções e setores e Empregador e fazenda viraram
       um submódulo só, a pedido dele. As chaves das telas não mudaram. */
    { id: 'estrutura', nome: 'Estrutura', admin: true, telas: [
      ['cadFuncoes', 'Funções e setores'],
      ['cadEstrutura', 'Empregador e fazenda'],
    ] },
  ] },
  /* 13/11/2026, pedido dele: o SST saiu de Pessoas e virou área própria, logo
     abaixo de Pessoas na tela inicial (js/areas.js). As telas não mudaram. */
  { id: 'sst', nome: 'SST', area: 'sst', subs: [
    { id: 'epis', nome: "EPI's", telas: [
      ['fichas', 'Fichas'],
      // Entregas, entradas e saldo pelo estoque (13/11/2026): js/sst-epi-mov.js
      ['epiSaida', 'Entregas'],   // entradas e saldo de EPI ficam no Estoque › EPIs (13/11/2026, pedido dele)
      ['epiDevol', 'Devoluções'],  // troca pede devolução na ficha anterior (13/11/2026)
      ['epiUso', 'Entregas por fazenda'],   // veio do Estoque (13/11/2026)
      ['epis', 'Tipos de EPI'],
      ['epiCrono', 'Cronograma de troca'],
      ['epiLavagem', 'Lavagem e higienização'],
      ['modelo', 'Modelo da ficha'],
      ['fichaRev', 'Revisões'],   // revisões da ficha (FORM 057), 13/11/2026
    ] },
    /* Armários dos vestiários (09/12/2026, pedido dele): o mapa da parede —
       quem tem armário em cada fazenda. js/sst-armarios.js, tabela sst_armarios. */
    { id: 'armarios', nome: 'Armários', telas: [
      ['armMapa', 'Mapa dos armários'],
    ] },
    { id: 'exames', nome: 'Exames', telas: [
      ['exPainel', 'Painel'],
      ['exVenc', 'Vencimentos'],
      ['exRel', 'Relatório por funcionário'],
      ['exAso', 'Impressão do ASO'],
      ['exFuncoes', 'Exames por função'],
      ['exRiscos', 'Riscos por função'],
      ['exTipos', 'Tipos e periodicidade'],
    ] },
    { id: 'treinamentos', nome: 'Treinamentos', telas: [
      ['trPainel', 'Painel'],
      ['trVenc', 'Vencimentos'],
      ['trConsol', 'Consolidado'],
      ['trFuncoes', 'Treinamentos por função'],
      ['trTipos', 'Tipos e periodicidade'],
    ] },
    /* Atividades (22/10/2026): o que a pessoa faz e exige treinamento/exame
       além da função — js/sst-atividades.js e js/atividades-dados.js. */
    { id: 'atividades', nome: 'Atividades', telas: [
      ['sstAtv', 'Atividades e exigências'],
    ] },
    /* Acidentes e CAT (08/10/2026): js/sst-acidentes.js, tabela sst_acidentes. */
    { id: 'acidentes', nome: 'Acidentes', telas: [
      ['acPainel', 'Painel'],
      ['acLista', 'Registros e CAT'],
    ] },
    /* Calendário (15/10/2026): vencimentos e realizados de exames e
       treinamentos num mês só — js/sst-calendario.js. Só consulta. */
    { id: 'sstCalendario', nome: 'Calendário', telas: [
      ['sstCal', 'Calendário'],
    ] },
    /* Campanhas de segurança e saúde (21/10/2026): js/sst-campanhas.js,
       tabelas sst_campanhas, sst_campanha_atividades, sst_campanha_temas. */
    /* Brigada e primeiros socorros (22/10/2026): tem × precisa × falta —
       js/sst-brigada.js, tabela sst_brigada_config + atividades do SST. */
    { id: 'brigada', nome: 'Brigada e socorros', telas: [
      ['brPainel', 'Painel'],
      ['brMembros', 'Membros'],
      ['brMinimos', 'Mínimos'],
    ] },
    { id: 'campanhas', nome: 'Campanhas', telas: [
      ['camPainel', 'Painel'],
      ['camLista', 'Campanhas'],
      ['camCal', 'Calendário anual'],
      ['camTemas', 'Catálogo de temas'],
    ] },
    /* NRs (29/10/2026, pedido dele): painel das Normas Regulamentadoras com
       botão para o portal oficial do MTE (gov.br) — js/sst-nrs.js, sem banco. */
    { id: 'nrs', nome: 'NRs', telas: [
      ['sstNrs', 'Normas regulamentadoras'],
    ] },
    /* Junção (09/12/2026, pedido dele: "eliminar um módulo"): a área Vistorias
       e Segurança saiu da tela inicial. Inspeções, Equipamentos e os relatórios
       vieram para o SST; Anomalias e Antes e Depois foram para o Rastro. As
       telas são as mesmas da moldura vistorias/ (js/areas.js, abrirTelaVist).
       Quem vê: quem tem SST E a liberação "Vistorias" (a mesma do banco). */
    { id: 'sstInsp', nome: 'Inspeções', telas: [
      ['vsVistoria', 'Vistoria'],
      ['vsChecklists', 'Checklists prontos'],
      ['vsAberto', 'Em aberto'],
      ['vsConfig', 'Configurações das vistorias'],
    ] },
    { id: 'sstEquip', nome: 'Equipamentos', telas: [
      ['vsEx', 'Extintores'],
      ['vsExSem', 'Inspeção semanal'],
      ['vsExTri', 'Inspeção trimestral'],
      ['vsExHist', 'Histórico das inspeções'],
      ['vsKit', 'Primeiros socorros'],
    ] },
    { id: 'sstRelVist', nome: 'Relatórios de vistoria', telas: [
      ['vsPainel', 'Painel geral'],
      ['vsRelatorio', 'Relatório da vistoria'],
    ] },
  ] },
  { id: 'rh', nome: 'RH', subs: [
    { id: 'disc', nome: 'DISC', telas: [
      ['disc', 'Perfil comportamental'],
    ] },
    { id: 'cargos', nome: 'Cargos e salários', telas: [
      ['rhCargos', 'Plano de cargos'],
      /* Salários e projeção por pessoa (01/10/2026) — js/rh-salarios.js. */
      ['rhSalarios', 'Salários'],
      ['rhSalProj', 'Projeção'],
      /* Enquadramento e Reajuste anual (20/10/2026) — js/rh-enquadramento.js. */
      ['rhEnquadra', 'Enquadramento'],
      ['rhReajuste', 'Reajuste anual'],
      ['rhProposta', 'Gerar proposta'],
      /* Alteração de salário (03/11/2026): mesmo formulário do Gerar proposta,
         preso no tipo alteração — sai o Comunicado de alteração salarial. */
      ['rhAlteracao', 'Alteração de salário'],
    ] },
    /* Organograma (29/09/2026): hierarquia por função — js/organograma.js. */
    { id: 'organograma', nome: 'Organograma', telas: [
      ['rhOrganograma', 'Organograma'],
    ] },
    /* Salário digno (07/10/2026): função + faixa em uso × benchmark, planos de
       ação e parâmetros com vigência — js/rh-salario-digno.js. */
    { id: 'salarioDigno', nome: 'Salário digno', telas: [
      ['sdQuadro', 'Funções'],
      ['sdPlanos', 'Planos de ação'],
      ['sdConfig', 'Configurações'],
    ] },
    /* Indicadores (01/10/2026): absenteísmo e turnover — js/rh-indicadores.js. */
    { id: 'indicadores', nome: 'Indicadores', telas: [
      ['rhIndPainel', 'Painel'],
      ['rhIndPessoa', 'Por pessoa'],
      ['rhIndCert', 'Certificação'],
      ['rhIndMetas', 'Metas'],
    ] },
  ] },
  /* DP em submódulos (21/09/2026). O Painel é a tela de abertura, fora dos
     submódulos — submódulo de uma tela só esconde a terceira faixa. As chaves
     das telas antigas (jorLancar, jorBoletins…) não mudaram: a permissão por
     tela que já estiver gravada em app_usuarios continua valendo. */
  { id: 'jornada', nome: 'DP', subs: [
    { id: 'dpPainel', nome: 'Painel', telas: [
      ['jorPainel',       'Painel'],
    ] },
    { id: 'gestaoJornada', nome: 'Gestão de jornada', telas: [
      // Na ordem do processo (02/01/2027, pedido dele); depois, as telas de consulta.
      ['jorLancar',       'Lançar jornada'],
      ['jorBoletins',     'Lançados'],
      ['jorAbatimento',   'Abatimento de horas'],
      ['jorFechamento',   'Fechamento'],
      ['jorHistorico',    'Histórico de fechamentos'],
      ['jorExtras',       'Resumo Ponto 1 e 2'],
      ['jorDescansos',    'Descansos da semana'],
      ['jorSemDescanso',  'Quem não descansou'],
      ['jorEscala',       'Escala de descansos'],
    ] },
    /* Boletins diários (24/09/2026): quem entregou o boletim de serviço do dia
       e o relatório individual do que falta. Substitui a planilha
       Controle_Entrega_Boletim.xlsx. */
    { id: 'boletinsDiarios', nome: 'Boletins diários', telas: [
      ['bdDia',           'Marcar o dia'],
      ['bdMes',           'Mês'],
      ['bdPend',          'Pendências'],
    ] },
    /* Folha, holerite e recibo (30/09/2026): os documentos que todo mês o
       funcionário assina e devolve — mais o 13º em novembro e dezembro —, e o
       escaneamento depois. js/jornada-documentos.js. */
    { id: 'docMensais', nome: 'Folha, holerite e recibo', telas: [
      ['dmPainel',        'Painel'],
      ['dmMes',           'Mês'],
      ['dmScan',          'Escanear'],
    ] },
    /* Ticket alimentação (14/10/2026): relatório mensal "Ticket início" por
       empregador e fazenda; valor no RH › Salários (ficha da pessoa), abatimento só do mês.
       js/jornada-ticket.js. */
    { id: 'ticket', nome: 'Ticket alimentação', telas: [
      ['tkMes',           'Mês'],
      ['tkHist',          'Histórico'],
    ] },
    { id: 'emprestimo', nome: 'Empréstimo Funcionário', telas: [
      ['empEmissao',      'Emissão recibo'],
      ['empRecibos',      'Recibos emitidos'],
      ['empHistorico',    'Conta corrente'],
    ] },
    /* Recibo de serviços (18/12/2026): substitui a planilha "Recibo NOVO -
       José Dalmo Ferreira" — recibo de pagamento a prestador (turma, fretes),
       com comissão, adiantamentos e valor por extenso. js/recibo-servico.js. */
    { id: 'reciboServ', nome: 'Recibo de serviços', telas: [
      ['rsvEmissao',      'Emissão recibo'],
      ['rsvRecibos',      'Recibos emitidos'],
      ['rsvPrestador',    'Por prestador'],
      ['rsvCadastros',    'Cadastros'],
    ] },
    /* Férias (23/09/2026): direito e prazo, sem valores. Afastamento mora aqui
       porque é ele que decide a perda do período aquisitivo — e o bloqueio da
       parcela do empréstimo lê o mesmo lançamento. */
    { id: 'ferias', nome: 'Férias', telas: [
      ['ferPainel',       'Painel'],
      ['ferPrev',         'Previsão'],
      ['ferLanc',         'Lançamentos'],
      ['ferAfast',        'Afastamentos'],
      ['ferRisco',        'Períodos em risco'],
      ['ferIni',          'Situação inicial'],
    ] },
    { id: 'dpRelatorios', nome: 'Relatórios', telas: [
      ['jorRelatorios',   'Relatórios'],
    ] },
    { id: 'dpConfig', nome: 'Configurações', telas: [
      ['jorConfig',       'Jornada'],
      ['empSalarios',     'Salário base'],
    ] },
  ] },
  /* Reunião semanal do administrativo (15/10/2026, pedido dele): frase da
     semana (aparece na tela principal), responsáveis fixos em rodízio e as
     atividades semanais do escritório. js/reuniao.js; tabelas reu_*. */
  /* 13/11/2026, pedido dele: saiu do menu de Pessoas (oculto). Continua
     abrindo pela frase da semana e pelo alerta da tela inicial e pelo Rastro. */
  { id: 'reuniao', nome: 'Reunião semanal', oculto: true, subs: [
    { id: 'reuSub', nome: 'Reunião semanal', telas: [
      ['reuSemana', 'Esta semana'],
      ['reuFrases', 'Frases'],
      ['reuResp',   'Responsáveis'],
      ['reuAtiv',   'Atividades'],
    ] },
  ] },
  /* Área Certificação (13/10/2026): o módulo mora na área dela (`area`), não
     no menu de Pessoas. js/certificacao.js; tabelas cert_*; permissão 'cert'. */
  { id: 'cert', nome: 'Certificação', area: 'certificacao', subs: [
    { id: 'cePainelSub', nome: 'Início', telas: [
      ['cePainel', 'Início'],
    ] },
    /* Três portas (29/10/2026, desenho aprovado — claude/cert-redesenho-lean.md):
       Início + Documentos · Registros · Pendências. `grupo` junta os submódulos
       numa porta; `secao` separa os FORMS Digital dos check lists na lista da porta. */
    { id: 'ceDocSub', grupo: 'Documentos', nome: 'Lista mestra', telas: [
      ['ceDocumentos', 'Lista mestra'],
    ] },
    /* Evidências (03/11/2026, pedido do Guilherme: painel lean e fácil): o ano período a período.
       Quem tinha a Lista mestra ganha esta (podeTela). */
    { id: 'ceEvidSub', grupo: 'Documentos', nome: 'Evidências', telas: [
      ['ceEvidencias', 'Evidências'],
    ] },
    { id: 'ceReqSub', grupo: 'Documentos', nome: 'Requisitos', telas: [
      ['ceRequisitos', 'Requisitos'],
    ] },
    /* Sinalética (29/10/2026, pedido dele: "as placas crie em certificação, o
       módulo sinalética, e já coloca essas"): placas para imprimir. Começa com
       as placas das pranchetas de ENTRADA e SAÍDA do estoque (js/folhas-estoque.js).
       Placas (29/10/2026): as da pasta 18 - Placas, com miniatura para marcar e
       imprimir — js/sinaletica.js, arquivos em sinaletica/. */
    { id: 'ceSinalSub', grupo: 'Documentos', nome: 'Sinalética', telas: [
      ['siPlacas',        'Placas'],
      ['siPlacasEstoque', 'Placas do estoque'],
      ['siEtiquetasL',    'Etiquetas da pasta L'],
      ['siAdesivos',      'Adesivos entrada e saída'],
      ['siReclamacao',    'QR de reclamação'],   // 10/11/2026 — js/sinal-reclamacao.js
    ] },
    /* Impressões (04/11/2026, pedido dele): impressos de papel com seleção de
       funcionários e função — Lista de presença (FORM 018, também da reunião GRASP),
       Reunião com a gerência (FORM 024) e Ata da reunião GRASP (FORM 044, mensal).
       Só imprime, nada grava. js/cert-impressoes.js. */
    { id: 'ceImpSub', grupo: 'Documentos', nome: 'Impressões', telas: [
      ['ceImpressoes', 'Impressões'],
    ] },
    { id: 'ceCertSub', grupo: 'Documentos', nome: 'Certificações', telas: [
      ['ceCertificacoes', 'Certificações'],
    ] },
    /* Melhoria contínua (26/10/2026): registro de melhorias, não conformidades,
       reclamações, sugestões e elogios — a planilha FORMAGR-42A sem as
       manutenções de máquinas (FORM 020 / FORM 042). js/cert-melhorias.js. */
    /* 26/10/2026, pedido dele: cada um independente, com o seu FORM
       (antes era um submódulo só, "Melhoria contínua · FORM 020 · 042"). */
    { id: 'ceNcSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 004', nome: 'Não conformidades', telas: [
      ['mcNcs',        'Não conformidades'],
    ] },
    { id: 'ceMelhSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 020', nome: 'Melhorias contínuas', telas: [
      ['mcMelhorias',  'Melhorias contínuas'],
    ] },
    { id: 'ceFbSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 042', nome: 'Reclamações e sugestões', telas: [
      ['mcFeedbacks',  'Reclamações e sugestões'],
      ['mcCaixas',     'Abertura das caixas'],
    ] },
    /* Fornecedores (26/10/2026): avaliação de fornecedores — o FORM 023 virou
       aba (POP 021). js/cert-fornecedores.js; tabela cfo_avaliacoes. */
    { id: 'ceFornSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 023', nome: 'Fornecedores', telas: [
      ['foPainel',     'Painel'],
      ['foCl07',       'CL 07'],
      ['foCadastro',   'Cadastros'],
    ] },
    /* Reunião GRASP (27/10/2026): FORM 044 — ata da reunião mensal com o
       representante dos trabalhadores e lista de presença. js/cert-grasp.js; tabela cg_reunioes. */
    { id: 'ceGraspSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 044', nome: 'Reunião GRASP', telas: [
      ['gpPainel',    'Registros'],
    ] },
    /* Resíduos (27/10/2026): gestão de resíduos — FORM 053 (POP 004): saídas
       em kg, avaliação mensal do manejo e indicadores. js/cert-residuos.js; tabelas cr_*. */
    { id: 'ceResiduosSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 053', nome: 'Resíduos', telas: [
      ['rePainel',    'Registros'],
      ['reAvaliacao', 'Avaliação'],
      ['reTipos',     'Tipos'],
    ] },
    /* Energia (26/10/2026): consumo de energias — o FORM 043 virou painel.
       js/cert-energia.js; tabelas ce_fontes / ce_consumos. */
    { id: 'ceEnergiaSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 043', nome: 'Energia', telas: [
      ['enPainel',      'Registros'],
      ['enFontes',      'Fontes'],
    ] },
    /* Biodiversidade (26/10/2026): monitoramento de animais pelas câmeras de
       trilha — o FORM 050 virou painel. js/cert-fauna.js; tabelas cf_*. */
    { id: 'ceFaunaSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 050', nome: 'Biodiversidade', telas: [
      ['faPainel',    'Registros'],
      ['faEspecies',  'Espécies'],
      ['faCameras',   'Câmeras'],
    ] },
    /* Balanço de massa (26/10/2026): FORM 013 do abacate — cargas da Colheita
       e Produção + lotes de venda. js/cert-balanco.js; tabela cp_lotes_venda. */
    { id: 'ceBalancoSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 013', nome: 'Balanço de massa', telas: [
      ['bmPainel',     'Registros'],
      ['bmRastreio',   'Rastreabilidade'],
      ['bmFechamento', 'Comparativo de safras'],
    ] },
    /* Banho e higiene pessoal (FORM 054) saiu do FORMS Digital em 30/10/2026, pedido dele: "esse form,
       somente no papel, coloque nos form, não será digital". O FORM 054 é documento em papel na Lista
       mestra (2 - FORMULÁRIOS) e as fichas preenchidas vão para o RG 054. js/cert-banho.js e a tabela cb_banhos
       (vazia) ficaram sem uso. */
    /* Folhas de estoque (29/10/2026): folhas de ENTRADA e SAÍDA da prancheta de
       cada estoque e as placas — as mesmas da área Estoque › Formulários
       (nem todos têm acesso à Certificação). js/folhas-estoque.js. */
    { id: 'ceFolhasEstSub', grupo: 'Registros', secao: 'FORMS Digital', codigo: 'FORM 048 · 049', nome: 'Folhas de estoque', telas: [
      ['feFolhas', 'Folhas de entrada e saída'],
    ] },
    /* Check List Digital (29/10/2026, pedido dele: "igual Forms digital, agora vamos
       criar Check list digitais, aonde tem como pôr foto e deixar registrado"):
       C/NC/NA por item com foto, NC abre não conformidade no FORM 004, cada um
       conta como RG CL nn. js/cert-checklist.js; tabelas ccl_modelos e ccl_registros. */
    /* AN Digital (30/10/2026, pedido dele: "crie AN digital e coloque esse AN lá, para dentro do app abrir"):
       anexos que abrem dentro do app — AN 22 croqui no satélite, AN 08 CAR e reserva legal, AN 62 captações
       outorgadas. js/cert-croqui.js; tabela cert_croquis. */
    { id: 'ceAnSub', grupo: 'Registros', secao: 'AN Digital', codigo: 'AN', nome: 'AN Digital', telas: [
      ['anDigital', 'Croqui, CAR e outorgas'],
    ] },
    { id: 'ceClSub', grupo: 'Registros', secao: 'Check lists e caderno', codigo: 'CL', nome: 'CHECKS Digital', telas: [
      ['clLista',     'Check lists'],
      ['clRegistros', 'Registros'],
      /* 12/11/2026, pedido dele: os checklists de certificação feitos na área Vistorias
         (RA Moradia, IFA, GRASP…) com o histórico aqui para a auditoria. js/cert-vistorias.js */
      ['clVistorias', 'Vistorias'],
      ['clModelos',   'Modelos'],
    ] },
    /* Caderno de campo (19/10/2026): registros por plantio para a auditoria
       IFA. js/cert-caderno.js; tabelas cc_*; mesma permissão 'cert'. */
    { id: 'ceCadSub', grupo: 'Registros', secao: 'Check lists e caderno', codigo: 'IFA', nome: 'Caderno de campo', telas: [
      /* Etapa 5 (29/10/2026): 7 abas viraram 4. Lançamentos = painel + lançamentos;
         Cadastros = plantios + insumos + calibrações (TELA_JUNTA). */
      ['ccPainel',      'Lançamentos'],
      ['ccAnalises',    'Análises'],
      ['ccPlantios',    'Cadastros'],
      ['ccRelatorios',  'Relatórios'],
    ] },
    /* Pendências (etapa 3, 29/10/2026): atrasados, o que vence e a situação das certificações. */
    /* Vencimentos (03/11/2026, pedido do Guilherme): AN, RG e CL do que vence primeiro ao último,
       "Feito" com a evidência e lembrete por WhatsApp. Quem tinha Pendências ganha esta (podeTela). */
    { id: 'ceVencSub', grupo: 'Pendências', nome: 'Vencimentos', telas: [
      ['ceVencimentos', 'Vencimentos'],
    ] },
    { id: 'cePendSub', grupo: 'Pendências', nome: 'Pendências', telas: [
      ['cePendencias', 'Pendências'],
    ] },
    { id: 'ceCrono', grupo: 'Pendências', nome: 'Cronograma', telas: [
      ['ceCalendario', 'Calendário'],
      ['ceAnual', 'Cronograma anual'],
    ] },
    /* Absenteísmo e turnover dos 3 últimos meses fechados — a mesma tela de
       RH › Indicadores › Certificação (js/rh-indicadores.js). Os números vêm
       do rh_ind_base, que o banco só abre para quem tem o módulo RH. */
    /* Indicadores como porta própria (29/10/2026, pedido dele: "informações do DP vão
       para a certificação, objetivo é apresentar na certificação"): Absenteísmo e
       Turnover separados; o resto do painel do RH em "Resumo e metas". */
    { id: 'ceIndAbsSub', grupo: 'Indicadores', nome: 'Absenteísmo', telas: [
      ['ceIndAbs', 'Absenteísmo'],
    ] },
    { id: 'ceIndTurnSub', grupo: 'Indicadores', nome: 'Turnover', telas: [
      ['ceIndTurn', 'Turnover'],
    ] },
    { id: 'ceIndSub', grupo: 'Indicadores', nome: 'Resumo e metas', telas: [
      ['ceIndRh', 'Últimos 3 meses'],
      ['ceIndPainel', 'Painel geral'],
      ['ceIndPessoa', 'Por pessoa'],
      ['ceIndMetas', 'Metas'],
    ] },
  ] },
];

/* Um módulo sem submódulo se comporta como se tivesse um só, com o nome dele.
   Assim o resto do código não precisa saber qual é qual. */
export const subsDe = m => m.subs || [{ id: m.id, nome: m.nome, telas: m.telas || [] }];
export const telasDe = m => subsDe(m).flatMap(s => s.telas);

export const moduloDe = tela =>
  MODULOS.find(m => telasDe(m).some(([t]) => t === tela))?.id || null;

/* O que algumas telas deixam FAZER, além de ver. Aparece embaixo da tela na
   lista de permissões (Configurações), para quem dá o acesso saber o que está
   liberando. Quem não tem a tela não tem a ação — e o banco confere também. */
export const ACAO_TELA = {
  dmPainel: 'consulta: quem deve e o que falta escanear',
  dmMes:    'marca entregue, não entregue, em correção',
  dmScan:   'marca escaneado (só o que já foi entregue)',
  tfPainel: 'marca as tarefas de admissão e demissão como feitas',
  tfModelos: 'edita as listas modelo de admissão e demissão',
};

// Quem ainda não estiver na lista entra com estes módulos — assim ninguém
// fica trancado do lado de fora; RH e Configurações ficam sempre de fora.
const PADRAO = ['pessoas', 'sst'];

export const acesso = { email: '', admin: false, modulos: [...PADRAO], telas: [], destinos: [], carregado: false };

/* DP que o login enxerga (07/10/2026, pedido dele: "um cadastro que tem acesso
   somente ao DP 2"). Lista de jor_destinos_dp.id em app_usuarios.destinos;
   vazia = todos, como sempre foi. Administrador vê tudo. O recorte é de tela —
   decisão dele: quem tem esse login não acessa o banco por fora. */
export const dpRestrito = () => !acesso.admin && (acesso.destinos || []).length > 0;
export const veDestino = id => !dpRestrito() || acesso.destinos.includes(id);
/* Configurações do DP valem para a empresa toda: ficam fora de quem vê um DP só. */
const SO_DP_INTEIRO = new Set(['jorConfig', 'empSalarios']);
let usuarios = [];
let editando = null;
/* Destinos de DP para o campo "DP que enxerga" (lidos ao abrir Configurações). */
let destinosDp = [];
const rotuloDp = d => d.organograma ? `${d.nome} · ${d.organograma}` : d.nome;
const nomesDp = ids => ids.map(id => destinosDp.find(d => d.id === id)).filter(Boolean).map(rotuloDp).join(' e ') || 'DP escolhido';

export const pode = m => acesso.admin || acesso.modulos.includes(m);

/* Ver salários (14/10/2026, pedido dele): quem pode abrir o olho do salário
   na Emissão de recibo do Adiantamento. Marcado em Usuários - Acessos; guarda
   'ver_salarios' na lista de módulos de app_usuarios (não é módulo do menu).
   Administrador sempre pode. Quem pode abre o olho sem senha; quem não pode
   não vê o botão. */
export const PERM_SALARIOS = 'ver_salarios';
export const veSalario = () => acesso.admin || (acesso.modulos || []).includes(PERM_SALARIOS);

/* ---------- área Manutenções (LOP - Gestão Rápida, 09/10/2026) ----------
   Quem entra na área é quem tem 'manutencoes' em app_usuarios.modulos (ou é
   administrador). Além disso, cada pessoa vê as máquinas das FAZENDAS marcadas
   para ela (manutencao.usuario_fazendas) e pode ser administradora só da área
   (manutencao.administradores) — mexe nos cadastros de lá sem ser
   administradora do app inteiro. As duas listas usam o e-mail como chave,
   igual a app_usuarios. */
const manut = { carregado: false, erro: '', locais: [], fazendas: {}, admins: new Set(), restritos: new Set() };
/* 22/10/2026: administrador da área pode ser só das fazendas marcadas
   (manutencao.administradores.todas_fazendas = false) — cadastra máquinas,
   itens e bens, mas só enxerga as fazendas dele. */
const temManut = u => !!u && (u.admin || (u.modulos || []).includes('manutencoes'));

/* Estoques da área Estoque (22/10/2026), para marcar quem vê qual. */
const estq = { carregado: false, locais: [] };
async function carregarEstoques() {
  estq.carregado = true;
  if (!estado.cliente || !acesso.admin) return;
  try {
    const { data, error } = await estado.cliente.from('est_locais').select('id,nome,ordem,ativo').order('ordem');
    if (error) throw error;
    estq.locais = (data || []).filter(x => x.ativo !== false);
  } catch (e) { console.warn('não li os estoques', e); }
}
/* Os módulos da área Estoque (mesmos ids de estoque/js/acesso.js). */
const EST_MODULOS = [['contagem', 'Contagem'], ['compra', 'Compra inteligente'], ['qc', 'Gestão de estoque'], ['acerto', 'Acerto'], ['cadastros', 'Cadastros']];
const EST_LOCAL = 'estoque.local:', EST_MOD = 'estoque.modulo:';
const estMarcados = (e, pre) => (e.telas || []).filter(x => x.startsWith(pre)).map(x => x.slice(pre.length));

async function carregarManut() {
  manut.carregado = true;   // marca antes: um erro aqui não pode virar laço
  if (!estado.cliente || !acesso.admin) return;
  const sc = estado.cliente.schema('manutencao');
  try {
    const [l, f, a] = await Promise.all([
      sc.from('locais').select('id,codigo,nome,ativo').order('nome'),
      sc.from('usuario_fazendas').select('email,local_id'),
      sc.from('administradores').select('email,todas_fazendas'),
    ]);
    const erro = l.error || f.error || a.error;
    if (erro) throw erro;
    manut.locais = (l.data || []).filter(x => x.ativo !== false);
    manut.fazendas = {};
    (f.data || []).forEach(x => { const k = x.email.toLowerCase(); (manut.fazendas[k] = manut.fazendas[k] || []).push(x.local_id); });
    manut.admins = new Set((a.data || []).map(x => x.email.toLowerCase()));
    manut.restritos = new Set((a.data || []).filter(x => x.todas_fazendas === false).map(x => x.email.toLowerCase()));
    manut.erro = '';
  } catch (e) {
    manut.erro = 'Não consegui ler as fazendas da área Máquinas e Patrimônio: ' + (e.message || e);
  }
}

/* Grava fazendas e administrador da área de uma pessoa (troca a lista inteira). */
async function gravarManut(email, dados) {
  if (!dados || manut.erro) return true;
  const sc = estado.cliente.schema('manutencao');
  const k = email.toLowerCase();
  const tem = temManut(dados.u);
  const quer = tem && !dados.u.admin ? (dados.fazendas || []) : [];
  const antes = manut.fazendas[k] || [];
  const sai = antes.filter(id => !quer.includes(id));
  const entra = quer.filter(id => !antes.includes(id));
  try {
    if (sai.length) { const r = await sc.from('usuario_fazendas').delete().eq('email', k).in('local_id', sai); if (r.error) throw r.error; }
    if (entra.length) { const r = await sc.from('usuario_fazendas').insert(entra.map(id => ({ email: k, local_id: id }))); if (r.error) throw r.error; }
    manut.fazendas[k] = quer;
    const adm = tem && !dados.u.admin && !!dados.admin;
    const todas = !dados.restrito;
    if (adm && !manut.admins.has(k)) { const r = await sc.from('administradores').insert({ email: k, todas_fazendas: todas }); if (r.error) throw r.error; manut.admins.add(k); }
    else if (adm && manut.restritos.has(k) === todas) { const r = await sc.from('administradores').update({ todas_fazendas: todas }).eq('email', k); if (r.error) throw r.error; }
    if (adm) { if (todas) manut.restritos.delete(k); else manut.restritos.add(k); }
    if (!adm && manut.admins.has(k)) { const r = await sc.from('administradores').delete().eq('email', k); if (r.error) throw r.error; manut.admins.delete(k); manut.restritos.delete(k); }
    return true;
  } catch (e) {
    const a = $('cfAviso');
    a.textContent = 'O acesso foi salvo, mas as fazendas da área Máquinas e Patrimônio não: ' + (e.message || e);
    a.hidden = false;
    return false;
  }
}

/* E-mail trocado: as duas listas da área acompanham. */
async function trocarEmailManut(antigo, novo) {
  if (manut.erro) return;
  const sc = estado.cliente.schema('manutencao');
  await sc.from('usuario_fazendas').update({ email: novo }).eq('email', antigo);
  await sc.from('administradores').update({ email: novo }).eq('email', antigo);
  if (manut.fazendas[antigo]) { manut.fazendas[novo] = manut.fazendas[antigo]; delete manut.fazendas[antigo]; }
  if (manut.admins.delete(antigo)) manut.admins.add(novo);
  if (manut.restritos.delete(antigo)) manut.restritos.add(novo);
}

function resumoManut(u) {
  if (!temManut(u) || u.admin) return null;
  const k = (u.email || '').toLowerCase();
  const n = (manut.fazendas[k] || []).length;
  if (manut.admins.has(k) && !manut.restritos.has(k)) return 'administra · todas as fazendas';
  if (manut.admins.has(k)) return 'administra · ' + (n === 1 ? (manut.locais.find(l => l.id === manut.fazendas[k][0])?.nome || '1 fazenda') : n + ' fazendas');
  return n ? (n === 1 ? (manut.locais.find(l => l.id === manut.fazendas[k][0])?.nome || '1 fazenda') : n + ' fazendas') : 'nenhuma fazenda marcada';
}

/* Permissão por tela (submódulo). A lista guarda 'modulo:tela'.
   Enquanto nenhuma tela de um módulo estiver na lista, a pessoa vê o módulo
   inteiro — que é como sempre funcionou. Basta marcar uma para o resto sumir. */
const temRestricao = m => acesso.telas.some(x => x.startsWith(m + ':'));

/* Telas de submódulo marcado com `admin: true`. Ficam fora para quem não é
   administrador, mesmo que o módulo inteiro esteja liberado — é o caso de
   empregador, fazenda e funções, que a equipe consulta mas não edita. */
const soAdmin = new Set(
  MODULOS.flatMap(m => subsDe(m).filter(s => s.admin).flatMap(s => s.telas.map(([t]) => t)))
);

export function podeTela(tela) {
  if (acesso.admin) return true;
  // telas do Vistorias no SST (09/12/2026): SST + liberação "Vistorias" (regra do banco)
  if (/^vs[A-Z]/.test(tela)) return pode('sst') && acesso.modulos.includes('vistorias');
  if (soAdmin.has(tela)) return false;
  if (SO_DP_INTEIRO.has(tela) && dpRestrito()) return false;
  const m = moduloDe(tela);
  if (!m || !pode(m)) return false;
  /* Quem já tinha o Gerar proposta liberado ganha a Alteração de salário,
     que nasceu de dentro dele (03/11/2026). */
  if (tela === 'rhAlteracao' && acesso.telas.includes(m + ':rhProposta')) return true;
  /* Quem já tinha etiqueta de armário ou de envelope ganha a de pasta suspensa (03/11/2026). */
  if (tela === 'ceEvidencias' && acesso.telas.includes(m + ':ceDocumentos')) return true;
  /* Impressões (04/11/2026): quem tinha a Lista mestra ou a Reunião GRASP ganha. */
  if (tela === 'ceImpressoes' && ['ceDocumentos', 'gpPainel'].some(t => acesso.telas.includes(m + ':' + t))) return true;
  if (tela === 'ceVencimentos' && acesso.telas.includes(m + ':cePendencias')) return true;
  if (tela === 'foCl07' && acesso.telas.includes(m + ':foPainel')) return true;   /* 05/11/2026: quem vê o painel de fornecedores vê o CL 07 */
  if (tela === 'etqAnomalias' && ['etqArmarios', 'etqEnvelopes', 'etqPastas'].some(t => acesso.telas.includes(m + ':' + t))) return true;   /* 23/12/2026 */
  if (tela === 'etqPastas' && ['etqArmarios', 'etqEnvelopes'].some(t => acesso.telas.includes(m + ':' + t))) return true;
  /* Impressão do ASO (19/11/2026): nasceu dentro do Relatório por funcionário, então quem tinha ele ganha esta. */
  if (tela === 'exAso' && acesso.telas.includes(m + ':exRel')) return true;
  /* Riscos por função (19/11/2026): quem já monta os exames por função ganha esta. */
  if (tela === 'exRiscos' && acesso.telas.includes(m + ':exFuncoes')) return true;
  /* Quem não descansou (02/01/2027): quem vê Descansos da semana ganha esta. */
  if (tela === 'jorSemDescanso' && acesso.telas.includes(m + ':jorDescansos')) return true;
  /* Primeiros socorros (07/12/2026): mora junto dos extintores, então quem vê Extintores ganha esta. */
  if (tela === 'vsKit' && acesso.telas.includes(m + ':vsEx')) return true;
  return !temRestricao(m) || acesso.telas.includes(m + ':' + tela);
}

export const telasLiberadas = m => {
  const mod = MODULOS.find(x => x.id === m);
  return mod ? telasDe(mod).filter(([t]) => podeTela(t)) : [];
};

/* Menus das áreas que moram numa moldura (Vistorias e Segurança, 14/10/2026).
   Usam a mesma barra de módulos e a mesma faixa de submódulos do Pessoas, mas
   ficam fora do MODULOS: quem entra na área vê o menu inteiro (a permissão é
   a da área), e eles não aparecem na lista de permissões das Configurações. */
const MENUS_AREA = {};
export function registrarMenuArea(mods) { mods.forEach(m => { MENUS_AREA[m.id] = m; }); }
const modPorId = id => MODULOS.find(m => m.id === id) || MENUS_AREA[id];

/** Submódulos com pelo menos uma tela liberada. */
export const subsLiberados = m => {
  if (MENUS_AREA[m]) return subsDe(MENUS_AREA[m]);
  const mod = MODULOS.find(x => x.id === m);
  if (!mod) return [];
  return subsDe(mod)
    .map(s => ({ ...s, telas: s.telas.filter(([t]) => podeTela(t)) }))
    .filter(s => s.telas.length);
};

const CHAVE_ACESSO = 'gr.acesso';
function guardarAcesso() {
  try {
    localStorage.setItem(CHAVE_ACESSO, JSON.stringify({
      email: acesso.email, admin: acesso.admin, nome: acesso.nome,
      modulos: acesso.modulos, telas: acesso.telas, destinos: acesso.destinos,
    }));
  } catch {}
}
function acessoGuardado() {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_ACESSO) || 'null');
    return v && v.email && v.email === acesso.email ? v : null;
  } catch { return null; }
}

export async function carregarAcesso() {
  acesso.email = (estado.sessao?.user?.email || '').toLowerCase();
  acesso.provisorio = false;
  try {
    if (!acesso.email) throw new Error('sessão ainda sem e-mail');
    /* 22/10/2026 (Vinícius ficava sem os ícones ou só com Pessoas): a
       leitura das permissões não pode ficar pendurada com sinal fraco.
       10 segundos; se não vier, usa o último acesso guardado e tenta de
       novo por trás (carregarTudo, em app.js). */
    const { data, error } = await Promise.race([
      estado.cliente.from('app_usuarios').select('*').order('email'),
      new Promise((_, nao) => setTimeout(() => nao(new Error('demorou')), 10000)),
    ]);
    if (error) throw error;
    if (!(data || []).some(u => (u.email || '').toLowerCase() === acesso.email)) {
      /* Veio a lista mas sem a própria linha (resposta incompleta): não
         rebaixa a pessoa para o padrão — trata como falha e tenta de novo. */
      const salvo0 = acessoGuardado();
      if (salvo0 || (data || []).length === 0) throw new Error('sem a linha do próprio login');
    }
    usuarios = data || [];
    const meu = usuarios.find(u => (u.email || '').toLowerCase() === acesso.email);
    acesso.admin = !!meu?.admin;
    acesso.nome = meu?.nome || meu?.usuario || '';
    acesso.modulos = meu ? (meu.modulos || []) : [...PADRAO];
    // quem tinha o módulo antigo "EPIs" enxerga o SST, que tomou o lugar dele
    if (acesso.modulos.includes('epis') && !acesso.modulos.includes('sst')) acesso.modulos.push('sst');
    acesso.telas = meu ? (meu.telas || []) : [];
    acesso.destinos = meu ? (meu.destinos || []) : [];
    /* "Certificação" era módulo próprio e virou submódulo de Cadastros. Quem
       tinha só ela continua entrando na lista de presença — e só nela, pelo
       recorte por tela; quem já tinha Cadastros não muda nada. */
    if (acesso.modulos.includes('certificacao') && !acesso.modulos.includes('pessoas')) {
      acesso.modulos = [...acesso.modulos, 'pessoas'];
      acesso.telas = [...acesso.telas, 'pessoas:lista'];
    }
    guardarAcesso();
  } catch {
    /* Sem internet (14/10/2026): usa o último acesso que esta pessoa teve
       neste aparelho, em vez de cair no padrão e sumir com DP, RH e
       Usuários - Acessos. É só o menu: quem protege os dados é o RLS. */
    const salvo = acessoGuardado();
    /* Sem nada guardado neste aparelho, o padrão é só provisório: o app
       tenta de novo e redesenha as áreas quando a resposta chegar. */
    acesso.provisorio = !salvo;
    acesso.admin = !!salvo?.admin;
    acesso.nome = salvo?.nome || '';
    acesso.modulos = salvo?.modulos || [...PADRAO];
    acesso.telas = salvo?.telas || [];
    acesso.destinos = salvo?.destinos || [];
  }
  acesso.carregado = true;
  return acesso;
}

/* =============== menu =============== */
let aoTrocar = () => {};
let moduloAberto = null;
/** Módulo do Pessoas aberto agora (o "+ Tarefa" do canto escolhe a área da tarefa, 13/11/2026). */
export const moduloAtual = () => moduloAberto;

/* Só os módulos da área Pessoas: módulo com `area` (Certificação) tem menu próprio. */
export const modulosLiberados = () =>
  MODULOS.filter(m => !m.area && !m.oculto && pode(m.id) && telasLiberadas(m.id).length);

/** Monta o menu com o que a pessoa pode ver e abre o primeiro módulo. */
export function montarMenu(callback) {
  if (callback) aoTrocar = callback;
  /* Módulos como botões com ícone (30/09/2026, pedido dele: "dar mais
     destaque"). O aberto fica verde cheio; Configurações vai para a direita. */
  /* Configurações (quem acessa o quê) saiu da barra (14/10/2026, pedido dele):
     virou o cartão "Usuários - Acessos" da tela principal (js/areas.js).
     abrirModulo('config') continua abrindo a tela. */
  /* 15/10/2026, pedido dele: todos os módulos da área aparecem; os que a
     pessoa não tem ficam em cinza (fantasma) e não abrem. */
  const libs = new Set(modulosLiberados().map(m => m.id));
  pintarModulos(MODULOS.filter(m => !m.area && !m.oculto).map(m =>
    ({ id: m.id, nome: m.nome, icone: ICONE_MODULO[m.id] || 'lista', bloqueado: !libs.has(m.id) })));

  // Entra na tela de marca, não num módulo: quem escolhe o que abrir é ele.
  mostrarInicio();
}

/** A barra de módulos do topo. Cada área pinta a sua (Pessoas, Vistorias). */
export function pintarModulos(itens, op = {}) {
  moduloAberto = null;
  $('navModulos').innerHTML = itens.map(m => m.bloqueado
    ? `<button class="aba aba-fantasma${m.direita ? ' aba-config' : ''}" type="button" disabled aria-disabled="true" data-fantasma="${m.id}" title="Você não tem acesso a este módulo. Peça ao administrador.">${svgIcone(m.icone || 'lista')}<span>${esc(m.nome)}</span></button>`
    : `<button class="aba${m.direita ? ' aba-config' : ''}" role="tab" data-modulo="${m.id}" aria-selected="false">${svgIcone(m.icone || 'lista')}<span>${esc(m.nome)}</span></button>`).join('');
  $('navModulos').querySelectorAll('.aba[data-modulo]').forEach(b =>
    b.addEventListener('click', () => {
      /* Categoria aberta (20/10/2026, pedido dele): clicar de novo no módulo
         fecha tudo e voltam os módulos principais. */
      if ($('navModulos').classList.contains('aberto') && b.dataset.modulo === moduloAberto) {
        if (SEMPRE_ABERTO.has(b.dataset.modulo)) return;
        return op.aoFechar ? op.aoFechar() : mostrarInicio();
      }
      abrirModulo(b.dataset.modulo);
    }));
}

/* Fecha a categoria aberta na barra de cima: some a lista de submódulos ao
   lado do módulo e voltam todos os principais. */
function fecharCategoria() {
  const nav = $('navModulos');
  nav.classList.remove('aberto');
  nav.querySelector('.mod-subs')?.remove();
  nav.querySelectorAll('.mod-foco').forEach(x => x.remove());
  nav.querySelectorAll('.foco-oculto').forEach(x => x.classList.remove('foco-oculto'));
  faixaEstado.foco = null;
}

/** Nenhum módulo marcado e sem faixa: o início de uma área. */
export function desmarcarModulos() {
  moduloAberto = null;
  fecharCategoria();
  faixaEstado.modulo = null; faixaEstado.sub = null; faixaEstado.tela = null;
  $('navModulos').querySelectorAll('.aba').forEach(b => b.setAttribute('aria-selected', 'false'));
  $('navTelas').hidden = true;
  $('navSub').hidden = true;
}

/** A tela aberta na faixa agora (null no início da área). */
export const telaNaFaixa = () => faixaEstado.tela;

/* Depois de pintar a faixa (ex.: Vistorias põe os números de pendências). */
let aposFaixa = () => {};
export function aoPintarFaixa(fn) { aposFaixa = fn || (() => {}); }

/** A tela de entrada: nenhum módulo aberto, só SAKUMA e LOP. */
export function mostrarInicio() {
  moduloAberto = null;
  fecharCategoria();
  $('navModulos').querySelectorAll('.aba').forEach(b => b.setAttribute('aria-selected', 'false'));
  $('navTelas').hidden = true;
  $('navSub').hidden = true;
  aoTrocar('inicio');
}

/* Telas que viraram parte de outra (etapa 2 da Certificação, 29/10/2026): o
   histórico mora embaixo do painel, na aba Registros. Link antigo cai lá e
   rola até o histórico. */
const TELA_JUNTA = { ccRegistros: 'ccPainel', ccInsumos: 'ccPlantios', ccCalibracoes: 'ccPlantios', bmLotes: 'bmPainel', foAvaliacoes: 'foPainel', faRegistros: 'faPainel', enLancamentos: 'enPainel', reSaidas: 'rePainel', gpReunioes: 'gpPainel' };
/** painel → [telas que aparecem embaixo dele] */
export const TELAS_JUNTAS = {};
for (const [h, p] of Object.entries(TELA_JUNTA)) (TELAS_JUNTAS[p] ||= []).push(h);

/* Módulo que mora numa área própria (Certificação, SST): aberto de fora dela
   (Rastro, atalhos, "Abrir ›" das tarefas), entra na área primeiro. */
let entrarNaAreaDoModulo = null;
export const ligarAreaDoModulo = fn => { entrarNaAreaDoModulo = fn; };
export function abrirModulo(id, tela) {
  if (!id) return;
  const mArea = MODULOS.find(m => m.id === id && m.area);
  if (mArea && entrarNaAreaDoModulo && !$('navModulos').querySelector(`[data-modulo="${id}"]`)) { entrarNaAreaDoModulo(mArea.area, tela); return; }
  if (TELA_JUNTA[tela]) {
    const hist = 'tela' + tela[0].toUpperCase() + tela.slice(1);
    tela = TELA_JUNTA[tela];
    setTimeout(() => document.getElementById(hist)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
  }
  moduloAberto = id;
  $('navModulos').querySelectorAll('.aba').forEach(b =>
    b.setAttribute('aria-selected', String(b.dataset.modulo === id)));

  if (id === 'config') {
    fecharCategoria();
    $('navTelas').hidden = true;
    $('navSub').hidden = true;
    aoTrocar('config');
    // vindo daqui (não do ícone de LOP - Principal): a lista de acessos aberta
    if ($('cfConteudo')) $('cfConteudo').hidden = false;
    return;
  }

  const subs = subsLiberados(id);
  if (!subs.length) return;
  // módulo pode dizer por qual tela começa (ex.: Anomalias abre no Em aberto, não no formulário de novo)
  desenharFaixa(id, subs, tela || MENUS_AREA[id]?.inicial);
}

/* Faixa de ícones (29/09/2026, pedido dele a partir de um protótipo): no lugar
   das duas faixas de botões de texto (submódulo e tela), todas as telas do
   módulo aparecem de uma vez, como botões com ícone, agrupadas pelo
   submódulo, com o nome do grupo numa faixa colorida embaixo. Acima do
   conteúdo fica o caminho "Módulo › Submódulo › Tela". Permissão continua
   igual: só entra o que subsLiberados() devolve. */
const CORES_GRUPO = ['rb-verde', 'rb-marrom', 'rb-cinza'];

/* Submódulos primeiro (30/09/2026, pedido dele — "está com muitos itens
   abertos"). Módulo com mais de um submódulo abre mostrando só um ícone por
   submódulo; clicar num submódulo de várias telas troca a faixa para as telas
   dele, com "← Módulo" para voltar. Submódulo de uma tela só abre direto.
   Módulo de um submódulo só continua mostrando as telas. */
const ICONE_SUB = {
  gente: 'pessoa', folhaPonto: 'calendario', certificacao: 'check', relatoriosCad: 'grafico', etiquetas: 'etiqueta', estrutura: 'predio',
  epis: 'escudo', exames: 'exame', treinamentos: 'treino', campanhas: 'megafone', brigada: 'chama', nrs: 'livro',
  armarios: 'armario', sstInsp: 'capacete', sstEquip: 'extintor', sstRelVist: 'grafico',
  disc: 'disc', cargos: 'cargo', organograma: 'organograma', indicadores: 'grafico', salarioDigno: 'balanca',
  dpPainel: 'painel', gestaoJornada: 'relogio', boletinsDiarios: 'boletim', docMensais: 'recibo', ticket: 'cartao',
  emprestimo: 'dinheiro', reciboServ: 'recibo', ferias: 'sol', dpRelatorios: 'grafico', dpConfig: 'config',
  vsSubVistoria: 'escudo', vsSubChecklists: 'boletim', vsSubAberto: 'relogio',
  vsSubAnNovo: 'mais', vsSubAnAberto: 'relogio', vsSubAnHist: 'historico',
  vsSubAdNovo: 'mais', vsSubAdAberto: 'relogio', vsSubAdFechados: 'check', vsSubAdHist: 'historico', vsSubEx: 'extintor', vsSubExSem: 'check', vsSubExTri: 'calendario', vsSubExHist: 'historico', vsSubKit: 'kit', vsSubPainel: 'painel', vsSubRelatorio: 'documento', vsSubConfig: 'config',
  reuSub: 'reuniao',
  cePainelSub: 'painel', ceReqSub: 'check', ceDocSub: 'documento', cePendSub: 'alerta', ceIndAbsSub: 'relogio', ceIndTurnSub: 'pessoas', ceCrono: 'calendario', ceIndSub: 'grafico', ceCertSub: 'escudo', ceCadSub: 'boletim', ceFaunaSub: 'folha', ceEnergiaSub: 'raio', ceResiduosSub: 'reciclar', ceBalancoSub: 'balanca', ceFornSub: 'predio', ceNcSub: 'alerta', ceMelhSub: 'grafico', ceFbSub: 'reuniao', ceGraspSub: 'pessoas', ceBanhoSub: 'pessoa', ceFolhasEstSub: 'ficha', ceSinalSub: 'etiqueta', ceImpSub: 'ficha', ceClSub: 'check', ceAnSub: 'mapa',
};
/* Ícone das portas da Certificação (29/10/2026). */
const ICONE_GRUPO = { 'Documentos': 'documento', 'Registros': 'lapis', 'Pendências': 'calendario', 'Indicadores': 'grafico' };
const iconeGrupo = g => ICONE_GRUPO[g] || 'documento';
/* Quem quer saber quando uma porta (grupo) abre ou fecha — a entrada da
   Certificação desenha a lista da porta escolhida. */
const ouvintesGrupo = [];
export function aoMudarGrupo(fn) { ouvintesGrupo.push(fn); }
/** Porta (grupo) aberta agora na faixa, ou null. */
export const grupoAberto = () => faixaEstado.grupoHub;
/** Abre uma porta (grupo) do módulo: os submódulos dela na linha de baixo. */
export function abrirGrupo(id, g) {
  const subs = subsLiberados(id);
  if (!subs.some(s => s.grupo === g)) return;
  faixaEstado.grupoHub = g;
  if (SEMPRE_ABERTO.has(id)) faixaEstado.foco = 'g:' + g;
  pintarCategoria(id, subs);
}
const iconeSub = (s, id) => ICONE_SUB[s.id] || ICONE_TELA[s.telas[0]?.[0]] || ICONE_MODULO[id] || 'lista';
/* Submódulo aberto na faixa (null = nível dos submódulos) e última tela usada em cada um. */
const faixaEstado = { modulo: null, sub: null, tela: null, grupoHub: null, foco: null };
const ultimaTela = {};

function desenharFaixa(id, subs, tela) {
  const todas = subs.flatMap(s => s.telas);
  const alvo = todas.some(([t]) => t === tela) ? tela : todas[0][0];
  const subAlvo = subs.find(s => s.telas.some(([t]) => t === alvo));
  // Veio com tela escolhida (atalho, link de outra tela) e ela mora num
  // submódulo de várias telas: já abre dentro dele. Senão, nível dos submódulos.
  const dentro = subs.length > 1 && tela && subAlvo.telas.length > 1 ? subAlvo.id : null;
  faixaEstado.modulo = id; faixaEstado.sub = subs.length > 1 ? dentro : subAlvo.id; faixaEstado.tela = alvo; faixaEstado.grupoHub = null;
  faixaEstado.foco = focoDe(id, subs, subAlvo);
  pintarFaixa(id, subs);
  marcarTela(id, subs, alvo, true);
}

/* Categoria na barra de cima (20/10/2026, pedido dele — "tudo em cima, nada
   lateral ou embaixo"): ao clicar no módulo (ex.: Cadastros) os outros
   principais somem e os submódulos aparecem AO LADO dele; ao clicar num
   submódulo, as telas dele aparecem LOGO ABAIXO. Clicar no módulo de novo
   fecha tudo. Vale para os módulos da barra do Pessoas; Certificação e
   Vistorias continuam como eram. */
const emCategoria = id => !$('navModulos').hidden && !!$('navModulos').querySelector(`.aba[data-modulo="${id}"]`);
/* Módulo que não fecha ao clicar de novo (Certificação: é o único da área). */
const SEMPRE_ABERTO = new Set(['cert', 'sst']);
/* Submódulo em foco (26/10/2026, pedido dele): na Certificação, ao abrir um
   submódulo (Requisitos, Caderno de campo, Forms…) ele toma o lugar do botão
   verde "Certificação", os outros saem da linha e o que tem dentro fica logo
   abaixo. "← Certificação" (ou o ✕ no verde) volta para a lista. O primeiro
   submódulo (Painel) é o início da área: não entra em foco. */
/* Faixa própria de uma tela (26/10/2026): submódulo de uma tela só que tem
   navegação dentro (ex.: Lista mestra › POP · IT · FORM…) pinta a faixa de
   baixo com o que quiser. A tela registra uma função (faixa) => void. */
const FAIXA_TELA = {};
export function registrarFaixaTela(tela, fn) {
  /* Dentro de uma porta (29/10/2026): a faixa própria ganha o "← Porta" na frente.
     Devolve a versão embrulhada, para a tela usar quando repinta a faixa sozinha. */
  const embrulhada = faixa => {
    fn(faixa);
    const g = faixaEstado.modulo && subsLiberados(faixaEstado.modulo).find(s => s.telas.some(([t]) => t === tela))?.grupo;
    if (!g || faixaEstado.grupoHub || faixa.querySelector('.rb-voltar')) return;
    faixa.insertAdjacentHTML('afterbegin', `<button type="button" class="rb-voltar" title="Voltar aos ${esc(g)}">${svgIcone('seta-esq')}<span>${esc(g)}</span></button>`);
    faixa.querySelector('.rb-voltar').addEventListener('click', () => abrirGrupo(faixaEstado.modulo, g));
  };
  FAIXA_TELA[tela] = embrulhada;
  return embrulhada;
}
export const faixaDaTelaAtiva = tela => faixaEstado.tela === tela && !$('navTelas').hidden;
const focoDe = (id, subs, s) => !SEMPRE_ABERTO.has(id) || !s || s === subs[0] ? null : (s.grupo ? 'g:' + s.grupo : 's:' + s.id);

function pintarCategoria(id, subs) {
  const nav = $('navModulos');
  const faixa = $('navTelas');
  const atual = subs.find(s => s.telas.some(([t]) => t === faixaEstado.tela)) || subs[0];
  faixaEstado.sub = atual.id;

  // linha de cima: módulo aberto + submódulos ao lado
  nav.classList.add('aberto');
  nav.querySelector('.mod-subs')?.remove();
  nav.querySelectorAll('.mod-foco').forEach(x => x.remove());
  const mod = nav.querySelector(`.aba[data-modulo="${id}"]`);
  mod?.classList.remove('foco-oculto');
  if (mod) {
    mod.classList.toggle('sem-fechar', SEMPRE_ABERTO.has(id));
    mod.title = SEMPRE_ABERTO.has(id) ? (modPorId(id)?.nome || '') : 'Fechar ' + (modPorId(id)?.nome || '') + ' e voltar aos módulos';
  }
  /* Grupos (26/10/2026, pedido dele): submódulos com `grupo` (ex.: os Forms da
     Certificação — Biodiversidade, Energia, Balanço de massa, Fornecedores,
     Melhoria contínua) viram um botão só na linha de cima; clicar nele mostra
     os submódulos do grupo na linha de baixo; dentro de um, "← FORMS Digital" volta. */
  const abrirSub = s => {
    const t = (ultimaTela[s.id] && s.telas.some(([x]) => x === ultimaTela[s.id])) ? ultimaTela[s.id] : s.telas[0][0];
    faixaEstado.tela = t; faixaEstado.grupoHub = null;
    faixaEstado.foco = focoDe(id, subs, s);
    pintarCategoria(id, subs);
    marcarTela(id, subs, t, true);
  };
  if (faixaEstado.foco && mod) {
    const grupo = faixaEstado.foco.startsWith('g:') ? faixaEstado.foco.slice(2) : null;
    const nomeMod = modPorId(id)?.nome || 'Voltar';
    const voltar = document.createElement('button');
    voltar.type = 'button'; voltar.className = 'aba aba-sub mod-foco mod-foco-voltar';
    voltar.title = 'Voltar para a lista de ' + nomeMod;
    voltar.innerHTML = `${svgIcone('seta-esq')}<span>${esc(nomeMod)}</span>`;
    const verde = document.createElement('button');
    verde.type = 'button'; verde.className = 'aba mod-foco'; verde.setAttribute('aria-selected', 'true');
    verde.title = 'Fechar e voltar para a lista de ' + nomeMod;
    verde.innerHTML = `${svgIcone(grupo ? iconeGrupo(grupo) : iconeSub(atual, id))}<span>${esc(grupo || atual.nome)}</span>`;
    mod.classList.add('foco-oculto');
    mod.before(voltar, verde);
    const sair = () => { faixaEstado.foco = null; faixaEstado.grupoHub = null; pintarCategoria(id, subs); };
    voltar.addEventListener('click', sair);
    verde.addEventListener('click', sair);
  } else if (subs.length > 1 && mod) {
    const caixa = document.createElement('span');
    caixa.className = 'mod-subs';
    const vistos = new Set();
    caixa.innerHTML = subs.map(s => {
      if (s.grupo) {
        if (vistos.has(s.grupo)) return '';
        vistos.add(s.grupo);
        const sel = faixaEstado.grupoHub === s.grupo || (!faixaEstado.grupoHub && atual.grupo === s.grupo);
        return `<button type="button" class="aba aba-sub" data-grupo="${esc(s.grupo)}" aria-selected="${sel}" title="${esc(s.grupo)}">
          ${svgIcone(iconeGrupo(s.grupo))}<span>${esc(s.grupo)}</span></button>`;
      }
      return `<button type="button" class="aba aba-sub" data-sub="${s.id}" aria-selected="${!faixaEstado.grupoHub && s === atual}" title="${esc(s.nome)}">
      ${svgIcone(iconeSub(s, id))}<span>${esc(s.nome)}</span></button>`;
    }).join('');
    mod.after(caixa);
    caixa.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => abrirSub(subs.find(x => x.id === b.dataset.sub))));
    caixa.querySelectorAll('[data-grupo]').forEach(b => b.addEventListener('click', () => {
      faixaEstado.grupoHub = b.dataset.grupo;
      if (SEMPRE_ABERTO.has(id)) faixaEstado.foco = 'g:' + b.dataset.grupo;
      pintarCategoria(id, subs);
    }));
  }

  // linha de baixo do grupo: os submódulos dele (hub) ou, dentro de um, voltar + as telas
  if (faixaEstado.grupoHub || atual.grupo) {
    const g = faixaEstado.grupoHub || atual.grupo;
    const doGrupo = subs.filter(s => s.grupo === g);
    faixa.hidden = false;
    faixa.classList.add('rb');
    if (faixaEstado.grupoHub) {
      faixa.innerHTML = `<section class="rb-grupo rb-subs" aria-label="${esc(g)}"><div class="rb-botoes">${doGrupo.map(s => `
        <button type="button" class="rb-btn rb-sub" data-gsub="${s.id}" aria-selected="${s === atual}" title="${esc(s.nome)}">
          ${svgIcone(iconeSub(s, id))}<span>${esc(s.nome)}</span>${s.codigo ? `<small>${esc(s.codigo)}</small>` : ''}</button>`).join('')}
      </div><div class="rb-rotulo">${esc(g)}</div></section>`;
    } else if (atual.telas.length < 2 && FAIXA_TELA[atual.telas[0][0]]) {
      // dentro da porta, submódulo com faixa própria (Lista mestra › POP · IT…): voltar + a faixa dele
      try { FAIXA_TELA[atual.telas[0][0]](faixa); } catch { faixa.innerHTML = ''; }
    } else {
      faixa.innerHTML = `<button type="button" class="rb-voltar" data-gvoltar title="Voltar aos ${esc(g)}">${svgIcone('seta-esq')}<span>${esc(g)}</span></button>
        <section class="rb-grupo ${CORES_GRUPO[doGrupo.indexOf(atual) % CORES_GRUPO.length]}" aria-label="${esc(atual.nome)}">
        <div class="rb-botoes">${atual.telas.map(([t, rot]) => `<button type="button" class="rb-btn" role="tab" data-tela="${t}" aria-selected="${t === faixaEstado.tela}" title="${esc(rot)}">
          ${svgIcone(ICONE_TELA[t] || ICONE_MODULO[id] || 'lista')}<span>${esc(rot)}</span></button>`).join('')}</div>
        <div class="rb-rotulo">${esc(atual.nome)}${atual.codigo ? ' · ' + esc(atual.codigo) : ''}</div></section>`;
    }
    faixa.querySelectorAll('[data-gsub]').forEach(b => b.addEventListener('click', () => abrirSub(subs.find(x => x.id === b.dataset.gsub))));
    faixa.querySelector('[data-gvoltar]')?.addEventListener('click', () => { faixaEstado.grupoHub = g; pintarCategoria(id, subs); });
    faixa.querySelectorAll('[data-tela]').forEach(b => b.addEventListener('click', () => {
      faixaEstado.tela = b.dataset.tela;
      ultimaTela[atual.id] = b.dataset.tela;
      marcarTela(id, subs, b.dataset.tela, true);
    }));
  } else if (atual.telas.length < 2 && FAIXA_TELA[atual.telas[0][0]]) {
    faixa.hidden = false;
    faixa.classList.add('rb');
    try { FAIXA_TELA[atual.telas[0][0]](faixa); } catch { faixa.hidden = true; }
  } else if (atual.telas.length < 2) {
    faixa.hidden = true;
    faixa.innerHTML = '';
  } else {
    faixa.hidden = false;
    faixa.classList.add('rb');
    faixa.innerHTML = `<section class="rb-grupo ${CORES_GRUPO[subs.indexOf(atual) % CORES_GRUPO.length]}" aria-label="${esc(atual.nome)}">
      <div class="rb-botoes">${atual.telas.map(([t, rot]) => `<button type="button" class="rb-btn" role="tab" data-tela="${t}" aria-selected="${t === faixaEstado.tela}" title="${esc(rot)}">
        ${svgIcone(ICONE_TELA[t] || ICONE_MODULO[id] || 'lista')}<span>${esc(rot)}</span></button>`).join('')}</div>
      ${subs.length > 1 ? `<div class="rb-rotulo">${esc(atual.nome)}</div>` : ''}</section>`;
    faixa.querySelectorAll('[data-tela]').forEach(b => b.addEventListener('click', () => {
      faixaEstado.tela = b.dataset.tela;
      ultimaTela[atual.id] = b.dataset.tela;
      marcarTela(id, subs, b.dataset.tela, true);
    }));
  }
  aposFaixa(id);
  ouvintesGrupo.forEach(fn => { try { fn(id, faixaEstado.grupoHub, faixaEstado.tela); } catch {} });
  nav.querySelector('.aba-sub[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  sombraFaixa();
}

function pintarFaixa(id, subs) {
  if (emCategoria(id)) return pintarCategoria(id, subs);
  const faixa = $('navTelas');
  faixa.hidden = false;
  faixa.classList.add('rb');
  const mod = modPorId(id);
  const atual = subs.find(s => s.telas.some(([t]) => t === faixaEstado.tela));
  const botaoTela = (t, rot) => `<button type="button" class="rb-btn" role="tab" data-tela="${t}" aria-selected="${t === faixaEstado.tela}" title="${esc(rot)}">
          ${svgIcone(ICONE_TELA[t] || ICONE_MODULO[id] || 'lista')}<span>${esc(rot)}</span></button>`;

  if (subs.length === 1) {
    // Um submódulo só: as telas direto, como sempre foi.
    faixa.innerHTML = `<section class="rb-grupo ${CORES_GRUPO[0]}" aria-label="${esc(subs[0].nome)}">
      <div class="rb-botoes">${subs[0].telas.map(([t, rot]) => botaoTela(t, rot)).join('')}</div></section>`;
  } else if (!faixaEstado.sub) {
    // Nível dos submódulos: um ícone por submódulo.
    faixa.innerHTML = `<section class="rb-grupo rb-subs" aria-label="${esc(mod?.nome || '')}"><div class="rb-botoes">${subs.map(s => `
      <button type="button" class="rb-btn rb-sub" data-sub="${s.id}" aria-selected="${s === atual}" title="${esc(s.nome)}">
        ${svgIcone(iconeSub(s, id))}<span>${esc(s.nome)}</span>${s.telas.length > 1 ? `<small>${s.telas.length} telas</small>` : ''}</button>`).join('')}
    </div></section>`;
  } else {
    // Dentro de um submódulo: voltar + as telas dele.
    const s = subs.find(x => x.id === faixaEstado.sub);
    const i = subs.indexOf(s);
    faixa.innerHTML = `<button type="button" class="rb-voltar" data-voltar title="Voltar aos submódulos de ${esc(mod?.nome || '')}">
        ${svgIcone('seta-esq')}<span>${esc(mod?.nome || 'Voltar')}</span></button>
      <section class="rb-grupo ${CORES_GRUPO[i % CORES_GRUPO.length]}" aria-label="${esc(s.nome)}">
        <div class="rb-botoes">${s.telas.map(([t, rot]) => botaoTela(t, rot)).join('')}</div>
        <div class="rb-rotulo">${esc(s.nome)}</div></section>`;
  }

  faixa.querySelectorAll('[data-tela]').forEach(b =>
    b.addEventListener('click', () => {
      faixaEstado.tela = b.dataset.tela;
      if (faixaEstado.sub) ultimaTela[faixaEstado.sub] = b.dataset.tela;
      marcarTela(id, subs, b.dataset.tela, true);
    }));
  faixa.querySelectorAll('[data-sub]').forEach(b =>
    b.addEventListener('click', () => {
      const s = subs.find(x => x.id === b.dataset.sub);
      const t = (ultimaTela[s.id] && s.telas.some(([x]) => x === ultimaTela[s.id])) ? ultimaTela[s.id] : s.telas[0][0];
      faixaEstado.tela = t;
      faixaEstado.sub = s.telas.length > 1 ? s.id : null;
      pintarFaixa(id, subs);
      marcarTela(id, subs, t, true);
    }));
  faixa.querySelector('[data-voltar]')?.addEventListener('click', () => {
    faixaEstado.sub = null;
    pintarFaixa(id, subs);   // só a faixa: a tela aberta continua a mesma
  });
  aposFaixa(id);
  faixa.scrollLeft = 0;
  faixa.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  sombraFaixa();
  requestAnimationFrame(sombraFaixa);
}

/* Faixa maior que a tela (o DP tem muitas telas): um esmaecido na borda avisa
   que há mais para o lado; some quando se chega ao fim. */
function sombraFaixa() {
  const f = $('navTelas');
  if (!f) return;
  const resto = f.scrollWidth - f.clientWidth - f.scrollLeft;
  f.classList.toggle('rb-mais', resto > 4);
}
addEventListener('resize', sombraFaixa);
document.addEventListener('scroll', ev => { if (ev.target?.id === 'navTelas') sombraFaixa(); }, true);

function marcarTela(id, subs, tela, abrir) {
  $('navTelas').querySelectorAll('[data-tela]').forEach(x =>
    x.setAttribute('aria-selected', String(x.dataset.tela === tela)));
  const subDaTela = subs.find(s => s.telas.some(([t]) => t === tela));
  document.querySelectorAll('#navTelas [data-sub], #navModulos [data-sub]').forEach(x =>
    x.setAttribute('aria-selected', String(!faixaEstado.grupoHub && x.dataset.sub === subDaTela?.id)));
  document.querySelectorAll('#navModulos [data-grupo]').forEach(x =>
    x.setAttribute('aria-selected', String(faixaEstado.grupoHub ? x.dataset.grupo === faixaEstado.grupoHub : x.dataset.grupo === subDaTela?.grupo)));
  const mod = modPorId(id);
  const sub = subs.find(s => s.telas.some(([t]) => t === tela));
  const rot = sub?.telas.find(([t]) => t === tela)?.[1] || '';
  const partes = [mod?.nome, sub?.grupo || null, subs.length > 1 && sub && sub.nome !== rot ? sub.nome : null, rot].filter(Boolean);
  const cam = $('navSub');
  cam.hidden = false;
  cam.classList.add('rb-caminho');
  cam.innerHTML = partes.map((p, i) => i === partes.length - 1
    ? `<b>${esc(p)}</b>` : `<span>${esc(p)}</span><span class="rb-sep" aria-hidden="true">›</span>`).join('');
  if (abrir) aoTrocar(tela);
}

/* =============== tela de configurações =============== */

/* Telas que dá para liberar a quem não é administrador (as de submódulo
   `admin: true` ficam de fora: essas só o administrador vê). */
const telasLiberaveis = m => subsDe(m).filter(s => !s.admin).flatMap(s => s.telas.map(([t]) => t));

/** O que a pessoa u enxerga no módulo m: lista de telas (vazia = nada). */
function telasVistas(u, m) {
  const todas = telasLiberaveis(m);
  if (u.admin) return telasDe(m).map(([t]) => t);
  if (!(u.modulos || []).includes(m.id)) return [];
  const marc = (u.telas || []).filter(x => x.startsWith(m.id + ':')).map(x => x.slice(m.id.length + 1));
  return marc.length ? todas.filter(t => marc.includes(t)) : todas;
}

/** Grava em u a lista de telas vistas de um módulo, no formato do banco:
 *  nenhuma = sem o módulo; todas = módulo inteiro (sem restrição, pega telas
 *  novas no futuro); algumas = só elas. */
function definirTelas(u, m, vistas) {
  const todas = telasLiberaveis(m);
  const set = new Set(vistas.filter(t => todas.includes(t)));
  const mods = new Set(u.modulos || []);
  let telas = (u.telas || []).filter(x => !x.startsWith(m.id + ':'));
  if (!set.size) mods.delete(m.id);
  else {
    mods.add(m.id);
    if (set.size < todas.length) telas = [...telas, ...[...set].map(t => m.id + ':' + t)];
  }
  u.modulos = [...mods];
  u.telas = telas;
}

function resumoModulo(u, m) {
  const v = telasVistas(u, m), total = telasLiberaveis(m).length;
  if (u.admin) return { txt: 'tudo', cls: 'cf-tudo' };
  if (!v.length) return null;
  if (v.length >= total) return { txt: 'tudo', cls: 'cf-tudo' };
  return { txt: `${v.length} de ${total} telas`, cls: 'cf-parte' };
}

export function desenharConfig() {
  const aviso = $('cfAviso');
  if (!acesso.admin) {
    aviso.textContent = 'Só quem é administrador mexe nesta lista.';
    aviso.hidden = false;
    $('cfTabela').innerHTML = '';
    return;
  }
  aviso.hidden = true;
  if (!destinosDp.length && estado.cliente) {
    estado.cliente.from('jor_destinos_dp').select('id,nome,organograma,ativo').order('nome')
      .then(({ data }) => {
        destinosDp = (data || []).filter(d => d.ativo !== false);
        if (destinosDp.length) desenharConfig();
      });
  }

  if (!manut.carregado) carregarManut().then(() => desenharConfig());
  if (!estq.carregado) carregarEstoques().then(() => { desenharConfig(); if (editando) desenharPermissoes(); });

  $('cfTabela').innerHTML = usuarios.length ? `
    <table class="dc-planilha cf-tab"><thead><tr>
      <th>Pessoa</th><th>Login</th><th>O que enxerga</th><th></th>
    </tr></thead><tbody>${usuarios.map(u => {
      const eu = (u.email || '').toLowerCase() === acesso.email;
      const chips = u.admin
        ? '<span class="cf-chip cf-admin">Administrador · tudo, inclusive Configurações</span>'
        : MODULOS.map(m => { const r = resumoModulo(u, m);
            const dp = r && m.id === 'jornada' && (u.destinos || []).length
              ? (r.txt === 'tudo' ? '' : r.txt + ' · ') + 'só ' + nomesDp(u.destinos) : '';
            return r ? `<button type="button" class="cf-chip ${dp ? 'cf-parte' : r.cls}" data-editar-us="${esc(u.email)}" data-foco="${m.id}">${esc(m.nome)} · ${esc(dp || r.txt)}</button>` : ''; })
            .concat([resumoManut(u)].filter(Boolean).map(t =>
              `<button type="button" class="cf-chip cf-manut" data-editar-us="${esc(u.email)}" data-foco="manutencoes">Máquinas e Patrimônio · ${esc(t)}</button>`))
            .concat(!u.admin && (u.modulos || []).includes('estoque') && (u.telas || []).some(x => x.startsWith(EST_LOCAL))
              ? [`<button type="button" class="cf-chip cf-manut" data-editar-us="${esc(u.email)}" data-foco="estoque">Estoque · ${esc((u.telas || []).filter(x => x.startsWith(EST_LOCAL))
                .map(x => (estq.locais.find(l => l.id === x.slice(EST_LOCAL.length)) || {}).nome || '1 estoque').join(', '))}</button>`] : [])
            .concat((u.modulos || []).includes('compras')
              ? [`<button type="button" class="cf-chip cf-manut" data-editar-us="${esc(u.email)}" data-foco="compras">Comprador</button>`] : [])
            .concat((u.modulos || []).includes(PERM_SALARIOS)
              ? [`<button type="button" class="cf-chip cf-manut" data-editar-us="${esc(u.email)}" data-foco="salarios">Vê salários</button>`] : [])
            .join('') || '<span class="dc-sem">nenhum módulo — não vê nada</span>';
      return `<tr>
        <td><b>${esc(u.nome || u.email)}</b>${eu ? ' <span class="tag ativo">você</span>' : ''}
          <br><span class="dc-sem">${esc(u.email)}</span></td>
        <td>${u.usuario ? `<code>${esc(u.usuario)}</code>` : '<span class="dc-sem">entra pelo e-mail</span>'}</td>
        <td><div class="cf-chips">${chips}</div></td>
        <td class="ce"><button class="btn mini" data-editar-us="${esc(u.email)}">Editar acesso</button></td>
      </tr>`;
    }).join('')}</tbody></table>`
    : '<div class="vazio">Ninguém cadastrado ainda.</div>';

  $('cfTabela').querySelectorAll('[data-editar-us]').forEach(b =>
    b.addEventListener('click', () => abrirUsuario(b.dataset.editarUs, b.dataset.foco)));
}

async function gravar(u) {
  const { error } = await estado.cliente.from('app_usuarios').upsert({
    email: u.email.trim().toLowerCase(), nome: u.nome || null,
    usuario: u.usuario || null,
    admin: !!u.admin, modulos: u.modulos || [], telas: u.telas || [],
    destinos: u.admin ? [] : (u.destinos || []),
    atualizado_em: new Date().toISOString(),
  }, { onConflict: 'email' });
  if (error) {
    const a = $('cfAviso');
    a.textContent = erroDeLogin(error) || ('Não consegui salvar: ' + error.message);
    a.hidden = false;
    return false;
  }
  $('cfAviso').hidden = true;
  return true;
}

/* O banco é quem garante que não existem dois logins iguais e que o formato
   está certo. Aqui só traduzimos o que ele reclama. */
function erroDeLogin(error) {
  const m = String(error?.message || '');
  if (/app_usuarios_usuario_unico|duplicate key/i.test(m)) {
    return 'Esse login já é de outra pessoa. Escolha outro.';
  }
  if (/app_usuarios_usuario_formato|violates check constraint/i.test(m)) {
    return 'Login inválido: use de 3 a 30 caracteres, só letras, números, '
      + 'ponto, traço ou sublinhado — sem espaço e sem acento.';
  }
  return null;
}

/* Cria o login de verdade (Supabase Auth) e o acesso, de uma vez.
   Quem cria é a função 'criar-usuario' no servidor: ela confere se quem
   pediu é administrador e devolve a senha uma única vez. */
async function criarLogin(u) {
  const aviso = $('cfAviso');
  try {
    const { data, error } = await estado.cliente.functions.invoke('criar-usuario', {
      body: { email: u.email, nome: u.nome, admin: !!u.admin,
              modulos: u.modulos || [], telas: u.telas || [] },
    });
    if (error) throw error;
    if (data?.erro) throw new Error(data.erro);

    const i = usuarios.findIndex(x => x.email === u.email);
    const linha = { email: u.email, nome: u.nome, usuario: u.usuario || null,
                    admin: !!u.admin,
                    modulos: u.modulos || [], telas: u.telas || [] };
    if (i >= 0) usuarios[i] = linha; else usuarios.push(linha);
    usuarios.sort((a, b) => a.email.localeCompare(b.email));

    const caixa = $('usSenha');
    caixa.hidden = false;
    caixa.innerHTML = data.jaExistia
      ? `<b>Esse e-mail já tinha login.</b> A senha continua a mesma;
         o que mudou foi o acesso aos módulos e telas.`
      : `<b>Login criado.</b> Anote a senha agora — ela não fica guardada
         e não dá para ver de novo:<br><br>
         <code id="usSenhaTexto">${esc(data.senha)}</code>
         <div class="barra"><button type="button" class="btn mini" id="bCopiarSenha">Copiar</button>
         <span class="dc-sem">Peça para a pessoa trocar no primeiro acesso.</span></div>`;

    $('bCopiarSenha')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(data.senha);
        $('bCopiarSenha').textContent = 'Copiada';
      } catch { $('bCopiarSenha').textContent = 'Selecione e copie'; }
    });

    editando.novo = false;
    editando.emailOriginal = u.email;
    aviso.hidden = true;
    return true;
  } catch (e) {
    const caixa = $('usSenha');
    caixa.hidden = false;
    caixa.className = 'us-senha erro';
    caixa.innerHTML = '<b>Não consegui criar o acesso.</b><br>' + esc(e.message || String(e));
    return false;
  }
}

function mostrarErroNoDialogo(titulo, texto) {
  const caixa = $('usSenha');
  caixa.hidden = false;
  caixa.className = 'us-senha erro';
  caixa.innerHTML = '<b>' + esc(titulo) + '</b><br>' + esc(texto);
}

/* Troca o e-mail de quem já tem login. Quem faz é a função 'criar-usuario'
   (acao 'email'), porque mexer na conta exige a chave de serviço. A senha e o
   login (nome de usuário) continuam os mesmos. */
async function trocarEmail(antigo, novo) {
  try {
    const { data, error } = await estado.cliente.functions.invoke('criar-usuario', {
      body: { acao: 'email', email: antigo, novo },
    });
    if (error) {
      // a função devolve o motivo no corpo mesmo quando o status é de erro
      let motivo = '';
      try { motivo = (await error.context?.json())?.erro || ''; } catch {}
      throw new Error(motivo || error.message);
    }
    if (data?.erro) throw new Error(data.erro);
    return true;
  } catch (e) {
    mostrarErroNoDialogo('Não troquei o e-mail.', e.message || String(e));
    return false;
  }
}

function abrirUsuario(email, foco) {
  const u = email ? usuarios.find(x => x.email === email) : null;
  editando = u ? { ...u, telas: [...(u.telas || [])], destinos: [...(u.destinos || [])], novo: false, emailOriginal: u.email }
                : { email: '', nome: '', usuario: '', admin: false,
                    modulos: [...PADRAO], telas: [], destinos: [], novo: true };
  const k = (editando.email || '').toLowerCase();
  editando.manut = { fazendas: [...(manut.fazendas[k] || [])], admin: manut.admins.has(k), restrito: manut.restritos.has(k) };
  $('usSenha').hidden = true;
  $('usSenha').className = 'us-senha';
  $('usSenha').innerHTML = '';
  $('bSalvarUsuario').textContent = u ? 'Salvar' : 'Criar login e acesso';
  $('tituloUsuario').textContent = u ? 'Editar pessoa' : 'Adicionar pessoa';
  $('usEmail').value = editando.email || '';
  $('usEmail').disabled = false;
  $('usNome').value = editando.nome || '';
  $('usUsuario').value = editando.usuario || '';
  $('bApagarUsuario').hidden = !u || (u.email || '').toLowerCase() === acesso.email;
  $('bNovaSenha').hidden = !u;
  desenharPermissoes();
  $('dlgUsuario').showModal();
  if (foco) $('usPermissoes').querySelector(`[data-bloco="${foco}"]`)?.scrollIntoView({ block: 'start' });
}

/* O que a pessoa enxerga, em árvore: módulo → submódulo → tela.
   Marcado = enxerga. Tudo marcado num módulo é gravado como "módulo
   inteiro" (e aí tela nova que surgir depois já entra); parte marcada é
   gravada tela a tela. O banco lê o mesmo formato (app_pode_tela). */
function desenharPermissoes() {
  const e = editando;
  if (!e) return;
  const outros = usuarios.filter(u => u.email !== e.email && !u.admin);

  $('usPermissoes').innerHTML = `
    <label class="us-admin"><input type="checkbox" id="usAdmin" ${e.admin ? 'checked' : ''}
        ${(e.email || '').toLowerCase() === acesso.email ? 'disabled title="Você não pode tirar o próprio acesso de administrador"' : ''}>
      <span><b>Administrador</b><br><span class="dc-sem">Enxerga e faz tudo, inclusive esta tela de Configurações.</span></span></label>
    ${e.admin ? '' : `
    <div class="us-copiar">
      <select id="usCopiar" aria-label="Copiar acesso de outra pessoa">
        <option value="">Copiar o acesso de outra pessoa…</option>
        ${outros.map(u => `<option value="${esc(u.email)}">${esc(u.nome || u.email)}</option>`).join('')}
      </select>
      <button type="button" class="btn mini" data-tudo="1">Marcar tudo</button>
      <button type="button" class="btn mini" data-tudo="0">Limpar tudo</button>
    </div>
    ${MODULOS.map(m => {
      const vistas = telasVistas(e, m), todas = telasLiberaveis(m);
      const estadoCx = !vistas.length ? '' : vistas.length >= todas.length ? 'checked' : 'data-meio="1"';
      return `<div class="us-mod ${vistas.length ? '' : 'desligado'}" data-bloco="${m.id}">
        <label class="us-mod__topo">
          <input type="checkbox" data-mod="${m.id}" ${estadoCx}>
          <b>${esc(m.nome)}</b>
          <span class="dc-sem">${!vistas.length ? 'não enxerga' : vistas.length >= todas.length ? 'o módulo inteiro' : `${vistas.length} de ${todas.length} telas`}</span>
        </label>
        ${m.id === 'jornada' && vistas.length && destinosDp.length ? `
        <label class="us-dp campo">DP que enxerga
          <select id="usDestinos">
            <option value="">Todos os DP</option>
            ${destinosDp.map(d => `<option value="${d.id}"${(e.destinos || []).length === 1 && e.destinos[0] === d.id ? ' selected' : ''}>Só ${esc(rotuloDp(d))}</option>`).join('')}
          </select>
          <small class="dc-sem">Com um DP só, as telas do DP mostram apenas as pessoas dele; Jornada e Salário base (configurações) ficam fora.</small>
        </label>` : ''}
        ${subsDe(m).map(sb => {
          const ts = sb.telas.map(([t]) => t);
          const nSub = ts.filter(t => vistas.includes(t)).length;
          return `<div class="us-subbloco">
          ${m.subs ? `<label class="us-sub">${sb.admin ? '' : `<input type="checkbox" data-mod="${m.id}" data-sub="${sb.id}"
              ${nSub === ts.length ? 'checked' : nSub ? 'data-meio="1"' : ''}>`}${esc(sb.nome)}${sb.admin ? ' <span class="us-soadmin">só administrador</span>' : ''}</label>` : ''}
          <div class="us-telas">
            ${sb.telas.map(([tid, rot]) => `
              <label class="us-tela ${ACAO_TELA[tid] ? 'com-acao' : ''}">
                <input type="checkbox" data-mod="${m.id}" data-tela="${tid}" ${vistas.includes(tid) ? 'checked' : ''} ${sb.admin ? 'disabled' : ''}>
                <span>${esc(rot)}${ACAO_TELA[tid] ? `<small>${esc(ACAO_TELA[tid])}</small>` : ''}</span>
              </label>`).join('')}
          </div></div>`;
        }).join('')}
      </div>`;
    }).join('')}
    ${blocoManut(e)}
    ${blocoVist(e)}
    ${blocoProg(e)}
    ${blocoEst(e)}
    ${blocoCB(e)}
    ${blocoCP(e)}
    ${blocoOT(e)}
    ${blocoPJ(e)}
    ${blocoCron(e)}
    ${blocoCompras(e)}
    ${blocoSal(e)}`}`;

  const raiz = $('usPermissoes');
  raiz.querySelectorAll('[data-meio]').forEach(cx => { cx.indeterminate = true; });
  $('usAdmin')?.addEventListener('change', ev => { e.admin = ev.target.checked; desenharPermissoes(); });
  $('usDestinos')?.addEventListener('change', ev => { e.destinos = ev.target.value ? [ev.target.value] : []; });
  $('usManut')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('manutencoes');
    else { mods.delete('manutencoes'); e.telas = (e.telas || []).filter(x => !x.startsWith(MQ_TELA)); }
    e.modulos = [...mods];
    desenharPermissoes();
  });
  raiz.querySelectorAll('input[name="usManutNivel"]').forEach(r => r.addEventListener('change', () => {
    e.manut.admin = r.value !== 'uso';
    e.manut.restrito = r.value === 'fazenda';
    desenharPermissoes();
  }));
  raiz.querySelectorAll('input[data-mq-tela]').forEach(cx => cx.addEventListener('change', () => {
    const t = new Set(e.telas || []);
    if (cx.checked) t.add(MQ_TELA + cx.dataset.mqTela); else t.delete(MQ_TELA + cx.dataset.mqTela);
    e.telas = [...t];
    desenharPermissoes();
  }));
  $('usMqTodas')?.addEventListener('click', () => { e.telas = (e.telas || []).filter(x => !x.startsWith(MQ_TELA)); desenharPermissoes(); });
  $('usSal')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add(PERM_SALARIOS); else mods.delete(PERM_SALARIOS);
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usProg')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('programacao'); else mods.delete('programacao');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usEst')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('estoque');
    else { mods.delete('estoque'); e.telas = (e.telas || []).filter(x => !x.startsWith(EST_LOCAL) && !x.startsWith(EST_MOD)); }
    e.modulos = [...mods];
    desenharPermissoes();
  });
  raiz.querySelectorAll('input[data-est-local], input[data-est-mod]').forEach(cx => cx.addEventListener('change', () => {
    const v = cx.dataset.estLocal ? EST_LOCAL + cx.dataset.estLocal : EST_MOD + cx.dataset.estMod;
    const t = new Set(e.telas || []);
    if (cx.checked) t.add(v); else t.delete(v);
    e.telas = [...t];
    desenharPermissoes();
  }));
  $('usCB')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('custobase'); else mods.delete('custobase');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usCP')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('colheita'); else mods.delete('colheita');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usOT')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('outorga'); else mods.delete('outorga');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usCmp')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('compras'); else mods.delete('compras');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usCron')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('cronograma'); else mods.delete('cronograma');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usPJ')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('projetos'); else mods.delete('projetos');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  $('usVist')?.addEventListener('change', ev => {
    const mods = new Set(e.modulos || []);
    if (ev.target.checked) mods.add('vistorias'); else mods.delete('vistorias');
    e.modulos = [...mods];
    desenharPermissoes();
  });
  raiz.querySelectorAll('input[data-fazenda]').forEach(cx => cx.addEventListener('change', () => {
    const id = cx.dataset.fazenda;
    e.manut.fazendas = cx.checked ? [...new Set([...e.manut.fazendas, id])] : e.manut.fazendas.filter(x => x !== id);
    desenharPermissoes();
  }));
  $('usCopiar')?.addEventListener('change', ev => {
    const o = usuarios.find(u => u.email === ev.target.value);
    if (!o) return;
    e.modulos = [...(o.modulos || [])]; e.telas = [...(o.telas || [])]; e.destinos = [...(o.destinos || [])];
    const ko = (o.email || '').toLowerCase();
    e.manut = { fazendas: [...(manut.fazendas[ko] || [])], admin: manut.admins.has(ko), restrito: manut.restritos.has(ko) };
    desenharPermissoes();
  });
  raiz.querySelectorAll('[data-tudo]').forEach(b => b.addEventListener('click', () => {
    MODULOS.forEach(m => definirTelas(e, m, b.dataset.tudo === '1' ? telasLiberaveis(m) : []));
    desenharPermissoes();
  }));
  raiz.querySelectorAll('input[data-mod]').forEach(cx => cx.addEventListener('change', () => {
    const m = MODULOS.find(x => x.id === cx.dataset.mod);
    let vistas = telasVistas(e, m);
    if (cx.dataset.tela) {
      vistas = cx.checked ? [...vistas, cx.dataset.tela] : vistas.filter(t => t !== cx.dataset.tela);
    } else if (cx.dataset.sub) {
      const ts = subsDe(m).find(x => x.id === cx.dataset.sub).telas.map(([t]) => t);
      vistas = cx.checked ? [...vistas, ...ts] : vistas.filter(t => !ts.includes(t));
    } else {
      vistas = cx.checked ? telasLiberaveis(m) : [];
    }
    definirTelas(e, m, vistas);
    desenharPermissoes();
  }));
}

/* Bloco "Área Vistorias e Segurança" (14/10/2026): entra ou não. Quem
   administra a área e quem vê as vistorias de todos é marcado lá dentro, em
   Configurações · Quem pode editar (vistorias.administradores). */
function blocoVist(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('vistorias'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="vistorias">
    <label class="us-mod__topo">
      <input type="checkbox" id="usVist" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Vistorias</b>
      <span class="dc-sem">${!tem ? 'não vê' : e.admin ? 'administrador do sistema · vê tudo' : 'vê Inspeções e Equipamentos no SST (se tiver SST) e Anomalias e Antes e Depois no Rastro'}</span>
    </label>
  </div>`;
}

/* Bloco "Área Programação Campo" (15/10/2026): entra ou não. As fazendas que
   cada pessoa enxerga são marcadas lá dentro, em Configurações. */
function blocoProg(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('programacao'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="programacao">
    <label class="us-mod__topo">
      <input type="checkbox" id="usProg" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Programação Campo</b>
      <span class="dc-sem">${!tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo' : 'entra · as fazendas que vê são marcadas lá dentro'}</span>
    </label>
  </div>`;
}

/* Bloco "Área Estoque" (15/10/2026): entra ou não. Desde 22/10/2026 (pedido
   dele) dá para marcar quais estoques e quais módulos da área a pessoa vê —
   gravados em telas como 'estoque.local:<id>' e 'estoque.modulo:<id>'.
   Nada marcado = todos. */
function blocoEst(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('estoque'));
  const locs = estMarcados(e, EST_LOCAL), mods = estMarcados(e, EST_MOD);
  const todosL = !locs.length, todosM = !mods.length;
  const resumo = !tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo'
    : `entra · ${todosL ? 'todos os estoques' : locs.length + (locs.length === 1 ? ' estoque' : ' estoques')} · ${todosM ? 'todos os módulos' : mods.length + (mods.length === 1 ? ' módulo' : ' módulos')}`;
  const detalhe = tem && !e.admin ? `
    <div class="us-est"><div class="us-est__topo"><b>Estoques que vê</b> <span class="dc-sem">nada marcado = todos</span></div>
      <div class="us-telas">${estq.locais.length ? estq.locais.map(l => `
        <label class="us-tela"><input type="checkbox" data-est-local="${esc(l.id)}" ${locs.includes(l.id) ? 'checked' : ''}><span>${esc(l.nome)}</span></label>`).join('')
        : '<span class="dc-sem">abrindo a lista de estoques…</span>'}</div></div>
    <div class="us-est"><div class="us-est__topo"><b>Módulos da área</b> <span class="dc-sem">nada marcado = todos</span></div>
      <div class="us-telas">${EST_MODULOS.map(([id, nome]) => `
        <label class="us-tela"><input type="checkbox" data-est-mod="${id}" ${mods.includes(id) ? 'checked' : ''}><span>${esc(nome)}</span></label>`).join('')}</div>
      <p class="dc-sem">Os estoques valem para a Contagem (contar, em andamento, reposição, mapa e histórico). Acerto e Compra inteligente comparam todos os estoques; o Estoque Quebra Cocão é um módulo próprio.</p></div>` : '';
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="estoque">
    <label class="us-mod__topo">
      <input type="checkbox" id="usEst" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Estoque</b>
      <span class="dc-sem">${resumo}</span>
    </label>${detalhe}
  </div>`;
}

/* Bloco "Área Custo Base" (20/10/2026): entra ou não. */
function blocoCB(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('custobase'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="custobase">
    <label class="us-mod__topo">
      <input type="checkbox" id="usCB" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Custo Base</b>
      <span class="dc-sem">${!tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo' : 'entra · rateio mensal, plantios e culturas'}</span>
    </label>
  </div>`;
}

/* Bloco "Área Colheita e Produção" (20/10/2026): entra ou não. */
function blocoCP(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('colheita'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="colheita">
    <label class="us-mod__topo">
      <input type="checkbox" id="usCP" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Colheita e Produção</b>
      <span class="dc-sem">${!tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo' : 'entra · cargas, conferência, painel e cadastros'}</span>
    </label>
  </div>`;
}

/* Bloco "Área Outorga e Irrigação" (12/11/2026): entra ou não. */
function blocoOT(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('outorga'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="outorga">
    <label class="us-mod__topo">
      <input type="checkbox" id="usOT" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Outorga e Irrigação</b>
      <span class="dc-sem">${!tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo' : 'entra · recebimento das fichas, impressão e cadastros'}</span>
    </label>
  </div>`;
}

/* Bloco "Área Projetos (PMBOK)" (23/10/2026): entra ou não. */
function blocoPJ(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('projetos'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="projetos">
    <label class="us-mod__topo">
      <input type="checkbox" id="usPJ" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Projetos (PMBOK)</b>
      <span class="dc-sem">${!tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo' : 'entra · todos os projetos, painel e lições aprendidas'}</span>
    </label>
  </div>`;
}

/* Bloco "Área Cronograma geral" (28/10/2026): entra ou não. Os vencimentos
   de cada área só aparecem lá para quem tem acesso a ela. */
function blocoCron(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('cronograma'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="cronograma">
    <label class="us-mod__topo">
      <input type="checkbox" id="usCron" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Rastro (tarefas e prazos)</b>
      <span class="dc-sem">${!tem ? 'não entra' : e.admin ? 'administrador do sistema · vê tudo' : 'entra · tarefas e vencimentos das áreas que já acessa'}</span>
    </label>
  </div>`;
}

/* Bloco "Comprador" (10/11/2026): pedir compra todo login pode; o comprador
   vê os pedidos de todos no quadro e anda com eles (cmp_pedidos, RLS
   app_pode('compras')). */
function blocoCompras(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes('compras'));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="compras">
    <label class="us-mod__topo">
      <input type="checkbox" id="usCmp" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Comprador (Compras)</b>
      <span class="dc-sem">${!tem ? 'só pede compra e vê os próprios pedidos' : e.admin ? 'administrador do sistema · vê tudo' : 'vê o quadro com os pedidos de todos e muda a situação'}</span>
    </label>
  </div>`;
}

/* Bloco "Ver salários" (14/10/2026). */
function blocoSal(e) {
  const tem = !!e && (e.admin || (e.modulos || []).includes(PERM_SALARIOS));
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="salarios">
    <label class="us-mod__topo">
      <input type="checkbox" id="usSal" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Ver salários</b>
      <span class="dc-sem">${!tem ? 'não vê — salário e teto ficam escondidos, sem o botão do olho'
        : e.admin ? 'administrador · sempre vê' : 'vê — abre o olho sem senha'}</span>
    </label>
    <p class="dc-sem" style="margin:4px 0 0 28px">Vale para a caixa do teto na Emissão de recibo (Adiantamentos).</p>
  </div>`;
}

/* Bloco "Área Máquinas e Patrimônio" na ficha da pessoa (refeito 22/10/2026,
   pedido dele: "quero decidir esse acesso em Usuários e acesso"). Três
   decisões, de cima para baixo:
   1) Nível — usa no dia a dia / administra as fazendas marcadas / administra
      todas (manutencao.administradores, coluna todas_fazendas);
   2) Fazendas que enxerga (manutencao.usuario_fazendas);
   3) Telas da área — em app_usuarios.telas com o prefixo 'maquinas.tela:'
      (nada marcado = todas), lido por manutencoes/js/acesso.js. */
const MQ_TELA = 'maquinas.tela:';
const MQ_MODULOS = [
  ['Manutenções', [['painel', 'Preventivas'], ['checklist', 'Check list'], ['maquinas', 'Cadastros'], ['atualizar_horimetros', 'Horímetros (em Cadastros)'],
    ['calendario', 'Calendário'], ['ordens', 'Todas as OS'], ['horimetros', 'Horímetros lançados'], ['vencimentos', 'Planilha']]],
  ['Patrimônio', [['patrimonio', 'Bens'], ['patrimonio_mov', 'Movimentações']]],
];
const MQ_NIVEIS = [
  ['uso', 'Usa no dia a dia', 'lança horímetro, abre e fecha OS, faz check list e movimenta bens — não mexe nos cadastros'],
  ['fazenda', 'Administra as fazendas marcadas', 'também cadastra e edita máquinas, itens de manutenção, tipos de máquina, modelos de check list, trocas e bens — as máquinas e bens só nas fazendas marcadas abaixo'],
  ['total', 'Administra todas as fazendas', 'mexe em tudo da área, em todas as fazendas'],
];
const nivelManut = m => !m.admin ? 'uso' : m.restrito ? 'fazenda' : 'total';

function blocoManut(e) {
  const tem = temManut(e);
  const m = e.manut || { fazendas: [], admin: false, restrito: false };
  const nivel = nivelManut(m);
  const telas = estMarcados(e, MQ_TELA);
  const nomeF = id => manut.locais.find(l => l.id === id)?.nome || '';
  const fz = m.fazendas.map(nomeF).filter(Boolean);
  const resumo = !tem ? 'não entra'
    : e.admin ? 'administrador do sistema · vê tudo'
    : `${MQ_NIVEIS.find(n => n[0] === nivel)[1].toLowerCase()} · ${nivel === 'total' ? 'todas as fazendas' : fz.length ? fz.join(', ') : 'nenhuma fazenda'} · ${telas.length ? telas.length + (telas.length === 1 ? ' tela' : ' telas') : 'todas as telas'}`;

  let detalhe = '';
  if (tem && !e.admin) {
    detalhe = manut.erro ? `<p class="dc-sem">${esc(manut.erro)}</p>` : `
    <div class="us-est"><div class="us-est__topo"><b>1. O que pode fazer</b></div>
      <div class="us-niveis">${MQ_NIVEIS.map(([id, nome, txt]) => `
        <label class="us-nivel ${nivel === id ? 'ativo' : ''}"><input type="radio" name="usManutNivel" value="${id}" ${nivel === id ? 'checked' : ''}>
          <span><b>${esc(nome)}</b><small>${esc(txt)}</small></span></label>`).join('')}</div></div>
    <div class="us-est"><div class="us-est__topo"><b>2. Fazendas que enxerga</b>
      ${nivel === 'total' ? '<span class="dc-sem">todas — quem administra todas vê todas</span>' : '<span class="dc-sem">só as máquinas e bens destas fazendas aparecem para ela</span>'}</div>
      ${nivel === 'total' ? '' : `<div class="us-telas">${manut.locais.map(l => `
        <label class="us-tela"><input type="checkbox" data-fazenda="${l.id}" ${m.fazendas.includes(l.id) ? 'checked' : ''}>
          <span>${esc(l.nome)}</span></label>`).join('') || '<span class="dc-sem">Nenhuma fazenda cadastrada.</span>'}</div>
        ${m.fazendas.length ? '' : '<p class="us-alerta">Marque pelo menos uma fazenda — sem fazenda a pessoa entra e não vê nenhuma máquina.</p>'}`}</div>
    <div class="us-est"><div class="us-est__topo"><b>3. Telas que abre</b> <span class="dc-sem">nada marcado = todas</span>
      ${telas.length ? '<button type="button" class="btn-fantasma us-mq-limpar" id="usMqTodas">Liberar todas</button>' : ''}</div>
      ${MQ_MODULOS.map(([mod, ts]) => `<div class="us-mq-grupo"><span class="us-sub">${esc(mod)}</span>
        <div class="us-telas">${ts.map(([t, nome]) => `
          <label class="us-tela"><input type="checkbox" data-mq-tela="${t}" ${telas.includes(t) ? 'checked' : ''}><span>${esc(nome)}</span></label>`).join('')}</div></div>`).join('')}
      <p class="dc-sem">Marcando uma tela, só as marcadas aparecem; o módulo sem nenhuma tela marcada fica em cinza.</p></div>`;
  }
  return `<div class="us-mod us-manut ${tem ? '' : 'desligado'}" data-bloco="manutencoes">
    <label class="us-mod__topo">
      <input type="checkbox" id="usManut" ${tem ? 'checked' : ''} ${e.admin ? 'disabled' : ''}>
      <b>Área Máquinas e Patrimônio</b>
      <span class="dc-sem">${esc(resumo)}</span>
    </label>${detalhe}
  </div>`;
}

export function ligarAcesso() {
  $('cfNovo').addEventListener('click', () => abrirUsuario(null));

  $('formUsuario').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!editando) return;
    const email = $('usEmail').value.trim().toLowerCase();
    if (!email) return;

    const usuario = $('usUsuario').value.trim().toLowerCase();
    if (usuario && !/^[a-z0-9._-]{3,30}$/.test(usuario)) {
      const a = $('cfAviso');
      a.textContent = 'Login inválido: use de 3 a 30 caracteres, só letras, '
        + 'números, ponto, traço ou sublinhado — sem espaço e sem acento.';
      a.hidden = false;
      return;
    }
    // conferência amigável antes de bater no banco; a garantia de verdade é o índice único
    if (usuario && usuarios.some(x => (x.usuario || '') === usuario && x.email !== email)) {
      const a = $('cfAviso');
      a.textContent = 'Esse login já é de outra pessoa. Escolha outro.';
      a.hidden = false;
      return;
    }

    const u = { ...editando, email, nome: $('usNome').value.trim(),
                 usuario: usuario || null,
                 modulos: editando.modulos || [], telas: editando.telas || [],
                 destinos: editando.destinos || [] };

    if (editando.novo) {
      // Pessoa nova: o login precisa ser criado no servidor, porque a chave
      // que cria login não pode existir no navegador.
      const ok = await criarLogin(u);
      if (!ok) return;                 // erro já apareceu; o diálogo fica aberto
      await gravarManut(u.email, { u, ...editando.manut });
      // A função do servidor grava módulos e telas; o recorte de DP vai à parte.
      if ((u.destinos || []).length && await gravar(u)) {
        const i = usuarios.findIndex(x => x.email === u.email);
        if (i >= 0) usuarios[i] = { ...usuarios[i], destinos: u.destinos };
      }
      desenharConfig();
      return;                          // fica aberto para copiar a senha
    }

    // Trocou o e-mail de quem já tem login: a conta de login e as tabelas
    // que usam o e-mail como chave mudam juntas, no servidor.
    const antigo = (editando.emailOriginal || '').toLowerCase();
    const trocouEmail = antigo && email !== antigo;
    if (trocouEmail) {
      if (usuarios.some(x => (x.email || '').toLowerCase() === email)) {
        mostrarErroNoDialogo('Não troquei o e-mail.', 'Esse e-mail já é de outra pessoa no app.');
        return;
      }
      const ok = await trocarEmail(antigo, email);
      if (!ok) return;                 // erro já apareceu; o diálogo fica aberto
      usuarios = usuarios.filter(x => (x.email || '').toLowerCase() !== antigo);
      await trocarEmailManut(antigo, email);
      editando.email = email;
      editando.emailOriginal = email;
      // Foi o próprio e-mail: o token atual ainda carrega o endereço velho, e
      // é por ele que o banco reconhece o administrador. Renova já, antes de
      // gravar o resto — senão o banco recusa por não achar o admin.
      if (antigo === acesso.email) {
        try {
          const { data } = await estado.cliente.auth.refreshSession();
          if (data?.session) estado.sessao = data.session;
        } catch {}
      }
    }

    if (await gravar(u)) {
      const i = usuarios.findIndex(x => x.email === email);
      if (i >= 0) usuarios[i] = u; else usuarios.push(u);
      usuarios.sort((a, b) => a.email.localeCompare(b.email));
      await gravarManut(email, { u, ...editando.manut });
    }

    if (trocouEmail && antigo === acesso.email) {
      await carregarAcesso();
      montarMenu();
      abrirModulo('config');
    }
    $('dlgUsuario').close();
    desenharConfig();
  });

  $('bNovaSenha').addEventListener('click', async () => {
    if (!editando?.email) return;
    if (!confirm(`Gerar uma senha nova para ${editando.email}?\n\n` +
                 'A senha atual deixa de funcionar na hora, e a nova aparece uma vez só.')) return;
    const caixa = $('usSenha');
    caixa.hidden = false;
    caixa.className = 'us-senha';
    caixa.textContent = 'Gerando...';
    try {
      const { data, error } = await estado.cliente.functions.invoke('criar-usuario', {
        body: { acao: 'senha', email: editando.email },
      });
      if (error) throw error;
      if (data?.erro) throw new Error(data.erro);
      caixa.innerHTML = `<b>Senha nova.</b> Anote agora — ela não fica guardada:<br><br>
        <code>${esc(data.senha)}</code>
        <div class="barra"><button type="button" class="btn mini" id="bCopiarSenha">Copiar</button>
        <span class="dc-sem">A senha anterior já não funciona mais.</span></div>`;
      $('bCopiarSenha').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(data.senha);
          $('bCopiarSenha').textContent = 'Copiada';
        } catch { $('bCopiarSenha').textContent = 'Selecione e copie'; }
      });
    } catch (e) {
      caixa.className = 'us-senha erro';
      caixa.innerHTML = '<b>Não consegui trocar a senha.</b><br>' + esc(e.message || String(e));
    }
  });

  $('bApagarUsuario').addEventListener('click', async () => {
    if (!editando?.email) return;
    if (!confirm(`Tirar o acesso de ${editando.email}? A conta continua existindo no Supabase, ` +
      'mas o app deixa de mostrar qualquer aba para ela.')) return;
    const { error } = await estado.cliente.from('app_usuarios').delete().eq('email', editando.email);
    if (error) { alert('Não consegui tirar: ' + error.message); return; }
    usuarios = usuarios.filter(x => x.email !== editando.email);
    await gravarManut(editando.email, { u: { email: editando.email, modulos: [] } });
    $('dlgUsuario').close();
    desenharConfig();
  });
}

export function limparAcesso() {
  usuarios = []; editando = null;
  acesso.email = ''; acesso.admin = false;
  acesso.modulos = [...PADRAO]; acesso.destinos = []; acesso.carregado = false;
  destinosDp = [];
  manut.carregado = false; manut.erro = ''; manut.locais = []; manut.fazendas = {}; manut.admins = new Set();
  estq.carregado = false; estq.locais = [];
}
