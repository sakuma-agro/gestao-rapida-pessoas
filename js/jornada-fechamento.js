// jornada-fechamento.js — J5 · fechamento da competência por destino de DP
//
// Fluxo: analista envia → administrador aprova → competência travada.
// Reabertura exige motivo e gera versão 2 (RN-19, RN-130).
//
// Requisito crítico: nada aqui mistura destinos de DP. Cada destino tem
// a própria competência, o próprio envio e o próprio relatório.

import { estado } from './store.js';
import * as jd from './jornada-dados.js';
import * as escala from './jornada-escala.js';
import { situacaoDia } from './jornada-boletins.js';
import { apurarCompetencia, cobrirEntrePartes, minParaHHMM, minParaDecimal } from './jornada-motor.js';

/**
 * Consolida a competência de um destino: uma linha por funcionário,
 * já com a compensação falta × extras aplicada (Leitura A, RN-23.1).
 */
/* Recorte pela data do registro (27/10/2026, pedido dele): quem foi
   registrado no meio do mês só tem no Relatório Horas Extras os dias a
   partir da admissão; os dias de antes saem no relatório à parte
   "Horas extras antes do registro". recorte = 'registrado' (padrão, o que vai
   ao DP), 'antes' (só os dias anteriores à admissão) ou 'todos'. */
const admissaoDe = f => (f?.admissao || '').slice(0, 10) || null;

/* Soma as apurações dos períodos de dezembro/2026 (cada um se resolve sozinho). */
function somarApuracoes(rs) {
  const t = { ...rs[0] };
  for (const r of rs.slice(1)) for (const [k, v] of Object.entries(r)) {
    if (typeof v === 'number') t[k] = (t[k] || 0) + v;
    else if (Array.isArray(v)) t[k] = [...(t[k] || []), ...v];
    else if (typeof v === 'string') t[k] = [t[k], v].filter(Boolean).join('\n');
  }
  return t;
}

/* `periodo` ('a' | 'b'): só uma das partes de dezembro/2026 (dois relatórios,
   23/12/2026). O boletim de mês anterior entra na primeira (escala antiga). */
export function consolidar(competencia, destinoId, { recorte = 'registrado', periodo = null } = {}) {
  const periodos = escala.periodosDe(competencia);
  const parte = periodos && periodo ? periodos.find(p => p.k === periodo) : null;
  const parteDe = b => !periodos ? null : b.data_fato < escala.INICIO ? 'a' : 'b';
  const fimMesComp = new Date(Date.UTC(+competencia.slice(0, 4), +competencia.slice(5, 7), 0)).toISOString().slice(0, 10);
  const unidades = jd.dados.unidades.filter(u => u.destino_id === destinoId);
  const idsUnidade = new Set(unidades.map(u => u.id));

  const vinculos = jd.dados.vinculos.filter(v => idsUnidade.has(v.unidade_id) && v.ativo !== false);

  const linhas = vinculos.map(v => {
    const f = jd.pessoasDp().find(x => x.id === v.funcionario_id);
    const adm = admissaoDe(f);
    const noRecorte = b => recorte === 'todos' ? true
      : recorte === 'antes' ? !!adm && b.data_fato < adm
      : !adm || b.data_fato >= adm;
    const boletins = jd.dados.boletins.filter(b =>
      b.funcionario_id === v.funcionario_id &&
      b.competencia === competencia &&
      b.situacao !== 'cancelado' && noRecorte(b) && (!parte || parteDe(b) === parte.k));
    // Insalubridade é do mês inteiro, mesmo no relatório de um período só.
    const doMes = !parte ? boletins : jd.dados.boletins.filter(b => b.funcionario_id === v.funcionario_id
      && b.competencia === competencia && b.situacao !== 'cancelado' && noRecorte(b));

    /* Falta justificada (28/09/2026) entra na conta das faltas com a dedução
       que teria se não fosse justificada — 8h no Campo, jornada do dia no
       Administrativo —, para o analista poder compensar ou descontar. Sem
       decisão, o motor a deixa sem desconto. */
    const codigoDe = b => jd.dados.tipos.find(t => t.id === b.tipo_id)?.codigo || '';
    const regime = jd.setorDe(v)?.regime || 'boletim';

    // Um "dia" por boletim apurado, do jeito que o motor da competência espera.
    // `doMes`: com dezembro em partes, uma parte pode cobrir a falta da outra.
    const dias = doMes.filter(b => !jd.deCompetenciaAnterior(b)).map(b => {
      const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id) || {};
      if (codigoDe(b) === 'FALTAJ') {
        const ded = regime === 'excecao' || escala.vale(b.data_fato) ? (a.min_previstos || 0)
          : Number(jd.parametrosEm(b.data_fato).falta_campo_min ?? 480);
        return { data: b.data_fato, minExtra50: 0, minExtra100: 0, minDeficit: ded,
          minIntervaloSuprimido: 0, minNoturnos: 0, contaDias: ded > 0 ? 1 : 0,
          boletimId: b.id, decisao: decisaoDe(b), tira100: tira100De(b.id), justificada: true,
          bancoOk: !!usoDe(b.id), avisos: a.avisos || [] };
      }
      return {
        data: b.data_fato,
        minExtra50: a.min_extra_50 || 0,
        minExtra100: a.min_extra_100 || 0,
        minDeficit: a.min_deficit || 0,
        minIntervaloSuprimido: a.min_intervalo_suprimido || 0,
        minNoturnos: a.min_noturnos || 0,
        contaDias: (a.min_deficit || 0) > 0 && !b.hora_ini ? 1 : 0,
        boletimId: b.id,
        decisao: decisaoDe(b),
        tira100: tira100De(b.id),
        bancoOk: !!usoDe(b.id),
        avisos: a.avisos || [],
      };
    });

    /* Boletim atrasado (RN-18, 28/09/2026): fato de um mês já enviado, pago
       neste. As horas entram à parte e NÃO absorvem falta deste mês (A-03).
       Falta atrasada vai direto como informada — o mês dela já fechou. */
    const atrasados = boletins.filter(b => jd.deCompetenciaAnterior(b)).map(b => {
      const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id) || {};
      const extra = (a.min_extra_50 || 0) + (a.min_extra_100 || 0);
      const falta = (a.min_deficit || 0) > 0 && !b.hora_ini;
      return { b, data: b.data_fato, origem: jd.competenciaDe(b.data_fato),
               extra, extra50: a.min_extra_50 || 0, extra100: a.min_extra_100 || 0, falta, deficit: falta ? 0 : (a.min_deficit || 0),
               supr: a.min_intervalo_suprimido || 0 };
    });
    const minExtraAnterior = atrasados.reduce((s, x) => s + x.extra, 0);

    const opc = { parametros: jd.parametrosEm(competencia), faltaAbate: escala.faltaAbate(competencia) };
    const partes = !periodos ? null : cobrirEntrePartes(Object.fromEntries(periodos.map(p => [p.k, apurarCompetencia({ ...opc, adiar: true,
      dias: dias.filter(d => (d.data < escala.INICIO ? 'a' : 'b') === p.k) })])));
    const r = parte ? { ...partes[parte.k], minExtraAnterior }
      : partes ? { ...somarApuracoes(Object.values(partes)), minExtraAnterior }
      : apurarCompetencia({ ...opc, dias, minExtraAnterior });

    /* Horas guardadas (01/10/2026). Depois das faltas: o que o analista
       guardou sai das extras deste mês; o que mandou pagar do saldo entra. */
    const mesExtra50 = r.minExtra50, mesExtra100 = r.minExtra100;
    // Horas guardadas e pagas do saldo valem só para o período registrado.
    const zero = { min_50: 0, min_100: 0 };
    /* Com dezembro em duas partes, o que foi guardado ou pago do saldo é do mês:
       sai só no segundo relatório. */
    const semBanco = recorte === 'antes' || parte?.k === 'a';
    const g = semBanco ? zero : guardadoEm(v.funcionario_id, competencia);
    const p = semBanco ? zero : pagoEm(v.funcionario_id, competencia);
    const g50 = Math.min(g.min_50, mesExtra50), g100 = Math.min(g.min_100, mesExtra100);
    r.minExtraMes50 = mesExtra50; r.minExtraMes100 = mesExtra100;
    r.minGuardado50 = g50; r.minGuardado100 = g100; r.minGuardado = g50 + g100;
    r.guardadoAcima = g.min_50 > mesExtra50 || g.min_100 > mesExtra100;
    r.minBancoPago50 = p.min_50; r.minBancoPago100 = p.min_100; r.minBancoPago = p.min_50 + p.min_100;
    r.minExtra50 = mesExtra50 - g50 + p.min_50;
    r.minExtra100 = mesExtra100 - g100 + p.min_100;
    r.minExtraTotal = r.minExtra50 + r.minExtra100;
    r.saldoBanco = saldoFim(v.funcionario_id, competencia);
    const faltasAtrasadas = atrasados.filter(x => x.falta).map(x => ({ data: x.data, absorvida: false, atrasada: true }));
    r.faltasInformadas += faltasAtrasadas.length;
    r.faltasDatas = [...(r.faltasDatas || []), ...faltasAtrasadas];
    r.minDeficitAvulso += atrasados.reduce((s, x) => s + x.deficit, 0);
    r.minIntervaloSuprimido += atrasados.reduce((s, x) => s + x.supr, 0);
    // Horas extras por mês do fato — o relatório de conferência abre por aqui.
    const porMes = { [competencia]: r.minExtraTotal };
    for (const x of atrasados) porMes[x.origem] = (porMes[x.origem] || 0) + x.extra;
    /* Horas a pagar pelo divisor do salário-hora (holerite do DP 2): até 15/12/2026
       ÷ 220, depois ÷ 210. Guardadas e pagas do saldo contam na escala nova. */
    const novaNoMes = periodos ? null : escala.vale(competencia);
    const velha = parte?.k === 'b' ? { minExtra50: 0, minExtra100: 0 } : periodos ? partes.a : novaNoMes ? { minExtra50: 0, minExtra100: 0 } : { minExtra50: r.minExtra50, minExtra100: r.minExtra100 };
    const antigo = q => (velha[q] || 0) + atrasados.filter(x => !escala.vale(x.data)).reduce((s, x) => s + (q === 'minExtra50' ? x.extra50 : x.extra100), 0);
    const tot = (q, k) => r[q] + atrasados.reduce((s, x) => s + x[k], 0);
    r.div220 = { min50: antigo('minExtra50'), min100: antigo('minExtra100') };
    r.div210 = { min50: tot('minExtra50', 'extra50') - r.div220.min50, min100: tot('minExtra100', 'extra100') - r.div220.min100 };
    const unidade = jd.unidadeDe(v);

    /* Para os relatórios de faltas, atestados e o de horas no formato 12.7
       (25/09/2026). A fonte é a Gestão de jornada, a mesma do cálculo acima:
       o tipo do dia de cada boletim. */
    const codigo = b => jd.dados.tipos.find(t => t.id === b.tipo_id)?.codigo || '';
    const datasDe = cod => boletins.filter(b => codigo(b) === cod).map(b => b.data_fato).sort();
    const insal = v.insalubridade || 'nao';

    return {
      vinculo: v,
      funcionario: f,
      admissao: adm,
      recorte,
      // Registrado depois do 1º dia da competência: o relatório avisa o período.
      registroNoMes: !!adm && adm > competencia + '-01' && adm <= fimMesComp,
      unidade,
      nome: f?.nome || '—',
      cpf: f?.cpf || '',
      matricula: v.matricula || f?.cadastro || '',
      caepf: unidade?.caepf || '',
      codigoEmpresa: unidade?.codigo_empresa || '',
      unidadeNome: unidade ? jd.nomeUnidade(unidade) : '—',
      boletins: boletins.length,
      ...r,
      atrasados,
      porMes,
      // O que vai para a folha: as extras do mês + as de competência anterior.
      minExtraPagar: r.minExtraTotal + minExtraAnterior,
      // 23/12/2026: 50% e 100% separados no relatório do DP.
      minPagar50: r.minExtra50 + atrasados.reduce((s, x) => s + x.extra50, 0),
      minPagar100: r.minExtra100 + atrasados.reduce((s, x) => s + x.extra100, 0),
      faltasNJ: (r.faltasDatas || []).filter(x => !x.justificada),   // [{ data, absorvida }]
      faltasTodas: r.faltasDatas || [],                              // não justificadas + justificadas
      faltasJDesc: (r.faltasDatas || []).filter(x => x.justificada && x.desconta).map(x => x.data),
      faltasJComp: (r.faltasDatas || []).filter(x => x.justificada && x.absorvida).map(x => x.data),
      faltasJ: datasDe('FALTAJ'),               // falta justificada não desconta
      atestadoDatas: datasDe('ATESTADO'),
      /* Correção (25/09/2026): o motor contava atestado como "dia sem
         dedução com contaDias", mas o fechamento só marca contaDias quando
         há déficit — o atestado saía sempre 0 no Detalhado e no Excel.
         O número de dias vem agora direto dos boletins do tipo Atestado. */
      diasAtestado: datasDe('ATESTADO').length,
      /* Diárias (27/10/2026, relatório antes do registro): dias com lançamento
         de segunda a sábado, fora feriado, falta, falta justificada e atestado.
         Domingo e feriado já vão inteiros como horas extras. */
      diarias: (() => {
        const mun = jd.fazendaDe(unidade)?.municipio;
        const fora = new Set(['FALTA', 'FALTAJ', 'ATESTADO']);
        return new Set(boletins.filter(b => b.data_fato && !fora.has(codigo(b))
          && new Date(b.data_fato + 'T12:00:00Z').getUTCDay() !== 0
          && jd.dados.apuracoes.find(a => a.boletim_id === b.id)?.parametros?._descanso?.estado !== 'trabalhado'
          && !jd.feriadoEm(b.data_fato, mun, unidade?.destino_id)).map(b => b.data_fato)).size;
      })(),
      // RN-27/RN-28: permanente paga sempre; sem permanente, paga se algum
      // boletim do mês marcou a exposição no dia.
      // 23/10/2026: quem recebe periculosidade (vínculo ou RH › Salários) não
      // recebe insalubridade — não acumulam (CLT, art. 193, §2º). Se algum
      // boletim marcou, a insalubridade é desconsiderada e o relatório avisa.
      ...(() => {
        const fimMes = new Date(Date.UTC(+competencia.slice(0, 4), +competencia.slice(5, 7), 0)).toISOString().slice(0, 10);
        const peric = jd.recebePericulosidade(v.funcionario_id, fimMes);
        const insalMarcada = insal === 'permanente' || doMes.some(b => b.insalubridade_dia);
        return { insalubridadePagar: insalMarcada && !peric, insalDesconsiderada: insalMarcada && peric, periculosidade: peric };
      })(),
    };
  }).filter(l => recorte === 'antes' ? l.boletins > 0
    : recorte === 'registrado' ? !l.admissao || l.admissao <= fimMesComp
    : true);

  // Quem tem mais extras primeiro — é onde o olho precisa cair.
  linhas.sort((a, b) => b.minExtraTotal - a.minExtraTotal || a.nome.localeCompare(b.nome, 'pt-BR'));

  const total = campo => linhas.reduce((s, l) => s + (l[campo] || 0), 0);

  return {
    competencia,
    parte,
    destino: jd.dados.destinos.find(d => d.id === destinoId) || null,
    unidades,
    linhas,
    totais: {
      pessoas: linhas.length,
      extra50: total('minExtra50'),
      extra100: total('minExtra100'),
      extraTotal: total('minExtraTotal'),
      extraAnterior: total('minExtraAnterior'),
      extraPagar: total('minExtraPagar'),
      guardado: total('minGuardado'),
      bancoPago: total('minBancoPago'),
      atrasados: linhas.reduce((s, l) => s + l.atrasados.length, 0),
      deficit: total('minDeficitAvulso'),
      intervaloSuprimido: total('minIntervaloSuprimido'),
      noturnas: total('minNoturnas'),
      faltasInformadas: total('faltasInformadas'),
      faltasAbsorvidas: total('faltasAbsorvidas'),
      atestados: total('diasAtestado'),
      boletins: total('boletins'),
    },
  };
}

/**
 * "Posso enviar?" — separa o que impede de enviar do que é só para saber.
 * Bloqueio é coisa que quebra o relatório; o resto informa e deixa passar.
 */
export function podeEnviar(consolidado) {
  const bloqueios = [];
  const informativos = [];
  const { competencia, destino, linhas, unidades } = consolidado;

  if (!destino) bloqueios.push('Destino de DP não encontrado.');

  const comp = jd.competenciaDoDestino(competencia, destino?.id);
  if (comp && ['enviada', 'aprovada', 'travada'].includes(comp.situacao)) {
    bloqueios.push(`Competência já ${comp.situacao} em ${(comp.enviada_em || '').slice(0, 10).split('-').reverse().join('/')}. Para mexer, reabra com motivo.`);
  }

  if (!linhas.length) bloqueios.push('Nenhum funcionário com vínculo neste destino.');

  // Boletim sem apuração é erro de gravação — nunca deve sair para o DP.
  const semApuracao = jd.dados.boletins.filter(b =>
    b.competencia === competencia &&
    unidades.some(u => u.id === b.unidade_id) &&
    !jd.dados.apuracoes.some(a => a.boletim_id === b.id));
  if (semApuracao.length) {
    bloqueios.push(`${semApuracao.length} boletim(ns) sem cálculo gravado. Reabra e grave de novo antes de enviar.`);
  }

  const atrasados = linhas.flatMap(l => l.atrasados.map(x => ({ l, x })));
  if (atrasados.length) {
    const meses = [...new Set(atrasados.map(a => a.x.origem))].sort().map(mesCurto).join(', ');
    informativos.push(`${atrasados.length} boletim(ns) de competência anterior (${meses}) lançado(s) depois do envio — `
      + `entram neste pagamento, somados às horas extras, e não abatem falta deste mês.`);
  }

  // Dezembro/2026: os dois relatórios têm de somar o total do mês.
  const periodos = escala.periodosDe(competencia);
  if (periodos && destino) {
    const soma = periodos.reduce((t, p) => t + consolidar(competencia, destino.id, { periodo: p.k }).totais.extraPagar, 0);
    if (soma !== consolidado.totais.extraPagar) bloqueios.push(`Os dois relatórios do mês somam ${minParaHHMM(soma)} e o total é ${minParaHHMM(consolidado.totais.extraPagar)}. `
      + `Confira as horas guardadas em Gestão de jornada › Abatimento de horas.`);
    else informativos.push(`Este mês sai em dois Relatórios Horas Extras: ${periodos.map(p => p.rotulo).join(' e ')}. A soma dos dois confere com o total.`);
  }

  const semCodigo = unidades.filter(u => !u.codigo_empresa);
  if (semCodigo.length) {
    informativos.push(`${semCodigo.length} unidade(s) sem código da empresa — o Excel sai identificando por CPF e matrícula.`);
  }

  const semLancamento = linhas.filter(l => l.boletins === 0);
  if (semLancamento.length) {
    informativos.push(`${semLancamento.length} pessoa(s) sem nenhum lançamento no mês: ${semLancamento.slice(0, 5).map(l => l.nome).join(', ')}${semLancamento.length > 5 ? '…' : ''}`);
  }

  const faltas = linhas.flatMap(l => l.faltasNJ || []);
  if (faltas.length) {
    const comp = faltas.filter(f => f.absorvida && !f.banco).length;
    const doBanco = faltas.filter(f => f.banco).length;
    informativos.push(`${faltas.length} falta(s) não justificada(s): ${comp} compensada(s) com horas extras, `
      + `${doBanco ? `${doBanco} com horas guardadas, ` : ''}${faltas.length - comp - doBanco} vão ao DP para desconto. `
      + 'Para mudar, use Gestão de jornada › Abatimento de horas.');
  }

  const comBanco = linhas.filter(l => l.minGuardado || l.minBancoPago);
  if (comBanco.length) {
    const g = comBanco.reduce((s, l) => s + (l.minGuardado || 0), 0), p = comBanco.reduce((s, l) => s + (l.minBancoPago || 0), 0);
    informativos.push(`Horas guardadas: ${minParaHHMM(g)} guardadas neste mês e ${minParaHHMM(p)} pagas do saldo, em ${comBanco.length} pessoa(s) — `
      + `os relatórios já saem com esse ajuste. Para mudar, use Gestão de jornada › Abatimento de horas.`);
  }
  const acima = linhas.filter(l => l.guardadoAcima);
  if (acima.length) {
    bloqueios.push(`${acima.length} pessoa(s) com horas guardadas acima das extras que sobraram no mês (${acima.slice(0, 3).map(l => l.nome).join(', ')}${acima.length > 3 ? '…' : ''}). `
      + `Acerte em Gestão de jornada › Abatimento de horas antes de enviar.`);
  }

  // Marcou "Trabalhou no descanso" num dia de semana e folgou sábado e domingo:
  // já teve os dois descansos, a marca pode estar pagando dobrado a mais.
  const cem = descansosDe(consolidado).trabalhados;
  const sobra = cem.filter(x => x.marcado && escala.semanaDe(x.data)[6] < new Date().toLocaleDateString('sv-SE')
    && !escala.semanaDe(x.data).slice(5).some(d => jd.dados.boletins.some(b => b.funcionario_id === x.fid && b.data_fato === d && b.situacao !== 'cancelado' && b.hora_ini)));
  if (sobra.length) informativos.push(`Marcado "Trabalhou no descanso" em semana com sábado e domingo de folga — confira: ${sobra.map(x => `${x.nome} (${br(x.data)})`).join(', ')}.`);

  // Descanso trabalhado a 100% com dia de semana sem marcação (23/12/2026):
  // pode ter sido um descanso que ninguém marcou.
  const duvida = cem.flatMap(x => {
    if (x.marcado) return [];
    if (jd.setorDe(jd.vinculoDe(x.fid))?.regime === 'excecao') return [];
    const u = jd.unidadeDe(jd.vinculoDe(x.fid));
    const vazios = escala.semanaDe(x.data).slice(0, 5).filter(d => escala.vale(d) && jd.competenciaDe(d) === competencia
      && !jd.feriadoEm(d, jd.fazendaDe(u)?.municipio, u?.destino_id) && !situacaoDia(x.fid, d).sit);
    return vazios.length ? [`${x.nome} (${br(x.data)}): sem marcação em ${vazios.map(br).join(', ')}`] : [];
  });
  if (duvida.length) informativos.push(`Descanso trabalhado a 100% com dia sem marcação na mesma semana — foi descanso ou falta? ${duvida.join('; ')}. `
    + `Marque em Boletins diários; o app recalcula sozinho.`);

  const comArt59 = linhas.filter(l => (l.avisos || []).some(a => a.includes('art. 59')));
  if (comArt59.length) {
    informativos.push(`${comArt59.length} pessoa(s) com dia acima de 2h de extra (art. 59 da CLT).`);
  }

  const comSuprimido = linhas.filter(l => l.minIntervaloSuprimido > 0);
  if (comSuprimido.length) {
    informativos.push(`${comSuprimido.length} pessoa(s) com intervalo não feito — já somado às horas extras.`);
  }

  return { bloqueios, informativos, pode: bloqueios.length === 0 };
}

const br = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Descansos trabalhados e trocados da competência, por pessoa e dia (23/12/2026). */
function descansosDe({ competencia, linhas }) {
  const mapa = new Map();
  for (const l of linhas) {
    const fid = l.vinculo.funcionario_id;
    for (const b of jd.dados.boletins) {
      if (b.funcionario_id !== fid || b.competencia !== competencia || b.situacao === 'cancelado' || !b.hora_ini) continue;
      if (l.admissao && b.data_fato < l.admissao) continue;
      const a = jd.dados.apuracoes.find(x => x.boletim_id === b.id), x = a?.parametros?._descanso;
      if (!x) continue;
      const k = fid + '|' + b.data_fato;
      const r = mapa.get(k) || { fid, nome: l.nome, unidadeId: l.unidade?.id, data: b.data_fato, ...x, horarios: [], trabalhou: 0, pagar: 0, extra: 0 };
      r.horarios.push(`${b.hora_ini.slice(0, 5)}–${(b.hora_fim || '').slice(0, 5)}`);
      r.trabalhou += a.min_trabalhados || 0; r.pagar += a.min_extra_100 || 0; r.extra += a.min_extra_50 || 0;
      mapa.set(k, r);
    }
  }
  const todos = [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.data.localeCompare(b.data));
  return { trabalhados: todos.filter(x => x.estado === 'trabalhado'), trocados: todos.filter(x => x.estado === 'trocado') };
}

const MESES_ABREV = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
export const mesCurto = c => { const [a, m] = c.split('-').map(Number); return `${MESES_ABREV[m - 1]}/${a}`; };

/* ------------------------------------------------------------------
   Pendências do mês anterior (23/10/2026, pedido dele). Boletim que ficou
   gravado no mês anterior de um destino cujo mês anterior NÃO foi enviado
   pelo app (ex.: setembro do DP 2 fechado fora do app). O botão do
   Fechamento lista esses boletins e traz os escolhidos para a competência
   aberta — viram "competência anterior", com observação no relatório.
   ------------------------------------------------------------------ */

const MESES_NOME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = c => MESES_NOME[Number(c.split('-')[1]) - 1];

export function competenciaAnterior(comp) {
  const [a, m] = comp.split('-').map(Number);
  return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`;
}

export function pendenciasMesAnterior(competencia, destinoId) {
  const ant = competenciaAnterior(competencia);
  if (jd.travada(ant, destinoId)) return [];      // mês anterior já foi ao DP: nada pendente
  const atual = jd.competenciaDoDestino(competencia, destinoId);
  if (atual && !['aberta', 'reaberta'].includes(atual.situacao)) return [];
  const unidades = new Set(jd.dados.unidades.filter(u => u.destino_id === destinoId).map(u => u.id));
  return (jd.dados.bolAnterior || [])
    .filter(b => b.competencia === ant && b.situacao !== 'cancelado' && unidades.has(b.unidade_id))
    .map(b => {
      const a = (jd.dados.apurAnterior || []).find(x => x.boletim_id === b.id) || {};
      const f = jd.pessoasDp().find(x => x.id === b.funcionario_id);
      return { b, nome: f?.nome || '', data: b.data_fato,
               extra: (a.min_extra_50 || 0) + (a.min_extra_100 || 0),
               falta: (a.min_deficit || 0) > 0 && !b.hora_ini };
    })
    .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR') || x.data.localeCompare(y.data));
}

/** Leva os boletins escolhidos para a competência aberta, com registro na auditoria. */
export async function trazerParaCompetencia(boletins, competencia) {
  for (const b of boletins) {
    const depois = { ...b, competencia, atualizado_em: new Date().toISOString() };
    delete depois._base;
    await jd.salvar('boletins', depois);
    // A apuração vem junto para a memória da competência aberta (no banco ela não muda).
    const ap = (jd.dados.apurAnterior || []).find(x => x.boletim_id === b.id);
    if (ap && !jd.dados.apuracoes.some(x => x.boletim_id === b.id)) jd.dados.apuracoes.push({ ...ap });
    jd.dados.bolAnterior = (jd.dados.bolAnterior || []).filter(x => x.id !== b.id);
    await jd.registrar({ tabela: 'jor_boletins', registro_id: b.id, acao: 'update', antes: b, depois,
      justificativa: `Pendência do mês anterior trazida para ${mesCurto(competencia)}` });
  }
}

/** "obs.: inclui 1,00 h de setembro (30/09)" — linha da competência com boletim atrasado. */
export function obsAnterior(linha, fmt) {
  if (!linha.atrasados?.length) return '';
  const porMes = {};
  for (const x of linha.atrasados) (porMes[x.origem] ||= []).push(x);
  return 'obs.: inclui ' + Object.keys(porMes).sort().map(m => {
    const xs = porMes[m];
    const min = xs.reduce((s, x) => s + x.extra, 0);
    const faltas = xs.filter(x => x.falta).length;
    const dias = xs.map(x => x.data.slice(8, 10) + '/' + x.data.slice(5, 7)).join(', ');
    const partes = [];
    if (min) partes.push(`${formatarHoras(min, fmt)} h`);
    if (faltas) partes.push(`${faltas} falta${faltas > 1 ? 's' : ''}`);
    return `${partes.join(' e ') || 'lançamento'} de ${nomeMes(m)} (boletim ${dias})`;
  }).join('; ');
}

/** Comparativo com o mês anterior, para o número estranho saltar aos olhos. */
export async function comparativo(competencia, destinoId) {
  const [a, m] = competencia.split('-').map(Number);
  const ant = m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`;

  if (!estado.cliente || !estado.sessao) return null;
  const { data, error } = await estado.cliente
    .from('jor_competencias').select('*')
    .eq('competencia', ant).eq('destino_id', destinoId).maybeSingle();
  if (error || !data?.snapshot?.totais) return null;
  return { competencia: ant, totais: data.snapshot.totais };
}

/* ------------------------------------------------------------------
   Mudanças de situação. Cada uma grava trilha.
   ------------------------------------------------------------------ */

const agora = () => new Date().toISOString();
const usuario = () => estado.sessao?.user?.email || null;

export async function enviar(consolidado) {
  const { competencia, destino, totais } = consolidado;
  const atual = jd.competenciaDoDestino(competencia, destino.id);

  const linha = {
    ...(atual || {}),
    competencia,
    destino_id: destino.id,
    situacao: 'enviada',
    versao: atual?.versao || 1,
    enviada_por: usuario(),
    enviada_em: agora(),
    // O snapshot congela os parâmetros e os totais: competência fechada
    // nunca recalcula, mesmo que alguém mude um percentual depois (A-06).
    snapshot: {
      parametros: jd.parametrosEm(competencia),
      totais,
      em: agora(),
    },
  };

  const gravada = await jd.salvar('competencias', linha);
  await jd.registrar({
    tabela: 'jor_competencias', registro_id: gravada.id,
    acao: atual ? 'update' : 'insert', antes: atual || null, depois: gravada,
  });
  return gravada;
}

export async function aprovar(competencia, destinoId) {
  const atual = jd.competenciaDoDestino(competencia, destinoId);
  if (!atual) throw new Error('Envie a competência antes de aprovar.');

  const linha = {
    ...atual,
    situacao: 'aprovada',
    aprovada_por: usuario(),
    aprovada_em: agora(),
  };
  const gravada = await jd.salvar('competencias', linha);
  await jd.registrar({
    tabela: 'jor_competencias', registro_id: gravada.id,
    acao: 'update', antes: atual, depois: gravada,
  });
  return gravada;
}

/** Reabrir exige motivo e sobe a versão — a próxima emissão sai como versão 2. */
export async function reabrir(competencia, destinoId, motivo) {
  const atual = jd.competenciaDoDestino(competencia, destinoId);
  if (!atual) throw new Error('Não há competência fechada para reabrir.');
  if (!motivo || motivo.trim().length < 5) throw new Error('O motivo da reabertura é obrigatório.');

  const linha = {
    ...atual,
    situacao: 'reaberta',
    versao: (atual.versao || 1) + 1,
    motivo_reabertura: motivo.trim(),
  };
  const gravada = await jd.salvar('competencias', linha);
  await jd.registrar({
    tabela: 'jor_competencias', registro_id: gravada.id,
    acao: 'update', antes: atual, depois: gravada, justificativa: motivo.trim(),
  });
  return gravada;
}

export const formatarHoras = (min, formato) =>
  formato === 'hm' ? minParaHHMM(min) : minParaDecimal(min).toFixed(2).replace('.', ',');

/* ------------------------------------------------------------------
   Histórico de fechamentos (29/09/2026) — jor_fechamentos guarda, a cada
   envio, os relatórios como saíram. Só insere; o banco não deixa alterar
   nem apagar. Reabrir e reenviar gera uma linha nova (v2, v3…).
   ------------------------------------------------------------------ */

export async function arquivar(gravada, totais, pacote) {
  if (!estado.cliente || !estado.sessao) throw new Error('Sem conexão para arquivar o envio.');
  const linha = {
    competencia: gravada.competencia,
    destino_id: gravada.destino_id,
    versao: gravada.versao || 1,
    enviada_por: gravada.enviada_por,
    enviada_em: gravada.enviada_em,
    motivo_reabertura: (gravada.versao || 1) > 1 ? (gravada.motivo_reabertura || null) : null,
    totais,
    ...pacote,
  };
  const { error } = await estado.cliente.from('jor_fechamentos')
    .upsert(linha, { onConflict: 'competencia,destino_id,versao', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function listarArquivo() {
  if (!estado.cliente || !estado.sessao) return [];
  const { data, error } = await estado.cliente.from('jor_fechamentos')
    .select('id,competencia,destino_id,versao,enviada_por,enviada_em,motivo_reabertura,totais,csv_nome')
    .order('competencia', { ascending: false }).order('versao', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function abrirArquivo(id) {
  const { data, error } = await estado.cliente.from('jor_fechamentos')
    .select('id,relatorios,csv_nome,csv').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/* ------------------------------------------------------------------
   Horas guardadas (01/10/2026) — jor_banco_horas.
   guardar: sai das extras do mês e vai para o saldo (vale do mês seguinte).
   pagar:   sai do saldo e entra nas extras do mês em que foi pago.
   usar:    sai do saldo para compensar uma falta (um por boletim).
   Tudo separado em 50% e 100%. Sem vencimento: quem decide é o analista.
   ------------------------------------------------------------------ */

export const chaveGuardar = (fid, comp) => `bh|g|${fid}|${comp}`;
export const chavePagar   = (fid, comp) => `bh|p|${fid}|${comp}`;
export const chaveUsar    = boletimId => `bh|u|${boletimId}`;

/* A decisão "compensar com horas guardadas" fica gravada no boletim como
   'compensar' + um movimento "usar" (o banco ainda não aceita o valor
   'banco' em jor_boletins.compensacao). Aqui ela volta a ser 'banco'. */
export const decisaoDe = b => (b.compensacao === 'compensar' && usoDe(b.id)) ? 'banco' : (b.compensacao || null);

const ZERO = { min_50: 0, min_100: 0 };
const movsDe = fid => (jd.dados.banco || []).filter(m => m.funcionario_id === fid);
const mov = chave => (jd.dados.banco || []).find(m => m.chave === chave) || null;

export const guardadoEm = (fid, comp) => mov(chaveGuardar(fid, comp)) || ZERO;
export const pagoEm     = (fid, comp) => mov(chavePagar(fid, comp)) || ZERO;
export const usoDe      = boletimId => mov(chaveUsar(boletimId));

/* Falta descontada em horas, primeiro das de 100% (02/01/2027). É só uma marca
   ao lado dos movimentos, com zero minuto: não mexe no saldo guardado. */
export const chaveTira100 = boletimId => `bh|t|${boletimId}`;
export const tira100De    = boletimId => !!mov(chaveTira100(boletimId));

function somar(lista) {
  return lista.reduce((s, m) => ({ min_50: s.min_50 + (m.min_50 || 0), min_100: s.min_100 + (m.min_100 || 0) }), { min_50: 0, min_100: 0 });
}
const menos = (a, b) => ({ min_50: a.min_50 - b.min_50, min_100: a.min_100 - b.min_100 });

/** Saldo ao fim da competência (inclusive). */
export function saldoFim(fid, comp) {
  const ms = movsDe(fid).filter(m => m.competencia <= comp);
  const s = menos(somar(ms.filter(m => m.tipo === 'guardar')), somar(ms.filter(m => m.tipo !== 'guardar')));
  return { ...s, total: s.min_50 + s.min_100 };
}

/** Saldo do fim do mês anterior — o que existia ao abrir a competência. */
export function saldoInicio(fid, comp) {
  const ms = movsDe(fid).filter(m => m.competencia < comp);
  const s = menos(somar(ms.filter(m => m.tipo === 'guardar')), somar(ms.filter(m => m.tipo !== 'guardar')));
  return { ...s, total: s.min_50 + s.min_100 };
}

/**
 * O que dá para pagar ou usar na competência: guardado em meses anteriores,
 * menos o que já saiu (pago ou usado) até esta competência — fora o próprio
 * movimento que está sendo editado.
 */
export function disponivel(fid, comp, excetoChave = null) {
  const ms = movsDe(fid).filter(m => m.chave !== excetoChave);
  const entra = somar(ms.filter(m => m.tipo === 'guardar' && m.competencia < comp));
  const sai = somar(ms.filter(m => m.tipo !== 'guardar' && m.competencia <= comp));
  const s = menos(entra, sai);
  return { min_50: Math.max(0, s.min_50), min_100: Math.max(0, s.min_100), total: Math.max(0, s.min_50) + Math.max(0, s.min_100) };
}

/** Confere se, trocando um movimento, o saldo fica negativo em algum mês. */
export function saldoFicaNegativo(fid, novo) {
  const ms = movsDe(fid).filter(m => m.chave !== novo.chave);
  if (novo.min_50 || novo.min_100) ms.push(novo);
  const meses = [...new Set(ms.map(m => m.competencia))].sort();
  for (const c of meses) {
    const entra = somar(ms.filter(m => m.tipo === 'guardar' && m.competencia < c));
    const sai = somar(ms.filter(m => m.tipo !== 'guardar' && m.competencia <= c));
    if (entra.min_50 - sai.min_50 < 0 || entra.min_100 - sai.min_100 < 0) return c;
  }
  return null;
}

/** Parte um total em 50% e 100%, tirando primeiro das de 50%. */
export function partir(min, de) {
  const a = Math.min(de.min_50, min);
  return { min_50: a, min_100: min - a };
}
