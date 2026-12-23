// jornada-excecoes.js — Relatório de Exceções da Escala (23/12/2026)
//
// Uso interno, para melhorar a escala: onde ela estourou, com quem e quanto.
// Não separa pagamento: toda hora trabalhada continua no Relatório Horas
// Extras e no holerite. Aqui só se aponta o que passou da regra.
//
// Regras conferidas:
//   • mais de 10 h trabalhadas no dia (CLT, art. 59: jornada + 2 h extras);
//   • semana (segunda a domingo) com menos de 2 descansos — EC 141/2026, desde
//     16/12/2026; antes disso, semana com os 7 dias trabalhados;
//   • 7 ou mais dias seguidos de trabalho;
//   • menos de 11 h entre a saída de um dia e a entrada do outro (CLT, art. 66;
//     Lei 5.889/73, art. 5º).
//
// acharExcecoes() é pura: recebe os dados prontos e devolve a lista.

import * as escala from './jornada-escala.js';

export const LIMITE_DIA = 600, ENTRE_JORNADAS = 660, SEGUIDOS = 7;
export const REGRAS = {
  dia: 'Mais de 10 h no dia',
  descanso: 'Descanso não dado na semana',
  seguidos: '7 dias seguidos ou mais',
  entre: 'Menos de 11 h entre jornadas',
};
const min = h => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };
export const hhmm = m => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
const curto = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 *   pessoas   [{ id, nome, unidadeId, admissao }]
 *   boletins  [{ funcionario_id, data_fato, hora_ini, hora_fim, intervalo_min }] já sem
 *             cancelados e sem falta/atestado, cobrindo as semanas inteiras do período
 *   marcas    { 'fid|AAAA-MM-DD': situação } de Boletins diários
 *   ini, fim  período; `ate` = último dia já terminado
 */
export function acharExcecoes({ pessoas, boletins, marcas = {}, ini, fim, ate }) {
  const saida = [];
  const porPessoa = new Map();
  for (const b of boletins) {
    if (!b.hora_ini || !b.hora_fim) continue;
    if (!porPessoa.has(b.funcionario_id)) porPessoa.set(b.funcionario_id, new Map());
    const dias = porPessoa.get(b.funcionario_id), i = min(b.hora_ini), f = min(b.hora_fim);
    const d = dias.get(b.data_fato) || { ini: i, fim: f, total: 0 };
    d.ini = Math.min(d.ini, i); d.fim = Math.max(d.fim, f);
    d.total += Math.max(0, f - i - Number(b.intervalo_min || 0));
    dias.set(b.data_fato, d);
  }
  for (const p of pessoas) {
    const dias = porPessoa.get(p.id);
    if (!dias) continue;
    const add = (regra, data, quando, passou, ajuste) => saida.push({ ...p, regra, data, quando, passou, ajuste });
    const datas = [...dias.keys()].sort();
    const noPeriodo = d => d >= ini && d <= fim;

    for (const d of datas) {
      const x = dias.get(d);
      if (noPeriodo(d) && x.total > LIMITE_DIA) add('dia', d, curto(d), `trabalhou ${hhmm(x.total)}, passou ${hhmm(x.total - LIMITE_DIA)}`, 'Dividir o turno ou revezar');
      const y = dias.get(escala.somar(d, -1));
      if (noPeriodo(d) && y) {
        const pausa = 1440 - y.fim + x.ini;
        if (pausa < ENTRE_JORNADAS) add('entre', d, `${curto(escala.somar(d, -1))} para ${curto(d)}`, `descansou ${hhmm(pausa)}, faltou ${hhmm(ENTRE_JORNADAS - pausa)}`, 'Entrar mais tarde no dia seguinte');
      }
    }
    // Semanas que terminam no período e já acabaram.
    for (let dom = escala.semanaDe(ini)[6]; dom <= fim && dom <= ate; dom = escala.somar(dom, 7)) {
      const s = escala.semanaDe(dom);
      if (p.admissao && p.admissao > s[0]) continue;
      const trabalhados = s.filter(d => dias.has(d)).length;
      if (!trabalhados) continue;
      const rotulo = `semana ${curto(s[0])} a ${curto(dom)}`;
      if (!escala.vale(dom)) {
        if (trabalhados === 7) add('descanso', dom, rotulo, 'nenhum descanso (devia ter 1)', 'Programar a folga antes do 7º dia');
        continue;
      }
      const descansos = s.filter((d, i) => !dias.has(d) && (i >= 5 || marcas[p.id + '|' + d] === 'folga')).length;
      if (descansos < 2) add('descanso', dom, rotulo, `${descansos || 'nenhum'} descanso (devia ter 2)`,
        descansos ? 'Dar mais 1 descanso na semana' : 'Dar 2 descansos na semana');
    }
    // Sequências de dias trabalhados que terminam no período.
    let inicio = null;
    datas.forEach((d, i) => {
      if (!inicio) inicio = d;
      if (datas[i + 1] === escala.somar(d, 1)) return;
      const n = Math.round((Date.parse(d) - Date.parse(inicio)) / 864e5) + 1;
      if (n >= SEGUIDOS && d >= ini) add('seguidos', d, `${curto(inicio)} a ${curto(d)}`, `${n} dias seguidos`, 'Pôr um descanso até o 6º dia');
      inicio = null;
    });
  }
  return saida.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.data.localeCompare(b.data) || a.regra.localeCompare(b.regra));
}
