// jornada-escala.js — escala de 42 h com dois descansos por semana (23/12/2026)
//
// Vale para TODOS (campo, escritório, gado e irrigação) a partir de INICIO.
// Antes dessa data nada muda: segue a jornada do cadastro.
//
// Decisões do Guilherme em 23/12/2026:
//   • segunda a quinta 07:00–16:30 e sexta 07:00–16:00, almoço 11:00–12:00;
//     sábado e domingo são descanso;
//   • escala flexível: quem descansou num dia da semana e trabalhou no sábado
//     (ou domingo) da MESMA semana (segunda a domingo) troca um pelo outro —
//     o dia trabalhado vira dia normal, com a jornada do dia em que descansou;
//   • descanso trabalhado sem troca: menos de 60% do dia (8h30) paga as horas;
//     de 60% para cima paga o dia inteiro; o que passar do dia soma. Tudo a 100%;
//   • falta não é descanso: não abate;
//   • feriado continua com a regra dele (só as horas trabalhadas, a 100%).
//
// Puro: não importa nada do app, não lê banco.

export const INICIO = '2026-12-16';
export const MIN_DIA = 510;      // 8h30 — referência do dia de descanso
export const CORTE = 0.6;        // 60% → 5h06
export const TETO_PONTO1 = 1800; // Ponto 1: até 30 h extras a 50% no mês; o que passar vai ao Ponto 2
export const EXTRA_APOS = 480;   // no descanso, o que passa de 8 h é extra além do dia (Guilherme, 23/12/2026)
export const GRADE = {
  1: { ini: '07:00', fim: '16:30', int: 60 },
  2: { ini: '07:00', fim: '16:30', int: 60 },
  3: { ini: '07:00', fim: '16:30', int: 60 },
  4: { ini: '07:00', fim: '16:30', int: 60 },
  5: { ini: '07:00', fim: '16:00', int: 60 },
};
export const NOMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const D = s => { const [a, m, d] = s.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); };
export const dow = s => D(s).getUTCDay();
export const somar = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const vale = data => !!data && data >= INICIO;
export const fimDeSemana = data => [0, 6].includes(dow(data));
/** Os sete dias da semana, de segunda a domingo. */
export const semanaDe = data => {
  const seg = somar(data, -((dow(data) + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => somar(seg, i));
};
export const gradeDe = data => GRADE[dow(data)] || null;
const curto = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * O que é um sábado ou domingo trabalhado, para uma pessoa.
 *   data         o dia
 *   marcas       { 'AAAA-MM-DD': situação } de Boletins diários
 *   trabalhados  dias da semana com boletim de horário (Set)
 *   faltas       dias com falta lançada (Set)
 *   marcados     dias de semana trabalhados com "Trabalhou no descanso" (Set): o
 *                descanso era ali e já é pago a 100%, então abate o sábado/domingo
 *   ehFeriado    fn(data) → bool
 * Devolve null (dia de semana, feriado ou antes de INICIO),
 * { estado:'trocado', com, texto } ou { estado:'trabalhado', texto, minDia, corte }.
 */
export function descansoDoDia({ data, marcas = {}, trabalhados = new Set(), faltas = new Set(), marcados = new Set(), ehFeriado = () => false }) {
  if (!vale(data) || !fimDeSemana(data) || ehFeriado(data)) return null;
  const dias = semanaDe(data);
  const uteis = dias.slice(0, 5).filter(d => vale(d) && !ehFeriado(d));
  const descansos = uteis.filter(d => marcados.has(d) || (marcas[d] === 'folga' && !trabalhados.has(d)));
  // Sábado vem antes do domingo: um descanso só abate o sábado.
  const fds = dias.slice(5).filter(d => !ehFeriado(d) && (d === data || trabalhados.has(d) || faltas.has(d)));
  const com = descansos[fds.indexOf(data)] || null;
  if (com) return { estado: 'trocado', com, texto: `Descanso trocado com ${NOMES[dow(com)]}, ${curto(com)}` };
  const faltou = uteis.find(d => marcas[d] === 'faltou' || faltas.has(d));
  const texto = descansos.length ? `Descanso de ${NOMES[dow(descansos[0])]} já abateu o sábado`
    : faltou ? `Faltou na ${NOMES[dow(faltou)]}: falta não abate`
    : 'Sem outro descanso na semana';
  // Domingo com o sábado também trabalhado sem troca: a semana ficou sem nenhum
  // descanso. É o 7º dia, que sai inteiro no excedente.
  const setimo = dow(data) === 0 && trabalhados.has(dias[5]) && !descansos.some(d => !marcados.has(d)) && !ehFeriado(dias[5]);
  return { estado: 'trabalhado', texto, minDia: MIN_DIA, corte: CORTE, ...(setimo ? { setimo: true } : {}) };
}

/** Descanso combinado num dia de semana e trabalhado (caixinha do Lançar). */
export const descansoMarcado = data => ({ estado: 'trabalhado', marcado: true, minDia: MIN_DIA, corte: CORTE,
  texto: `Descanso combinado na ${NOMES[dow(data)]}, marcado no lançamento` });

/* Falta não abate SOZINHA das horas (Guilherme, 23/12/2026): da competência de
   dezembro/2026 em diante, a não justificada vai ao DP e a justificada não
   desconta. Em 02/01/2027 voltou, como opcional, descontar em horas falta a
   falta no Abatimento de horas. Mês fechado antes disso continua como foi. */
export const faltaAbate = competencia => competencia < '2026-12-01';

/* Divisor do salário-hora: 220 até 15/12/2026 (44 h), 210 depois (42 h). */
export const divisor = data => vale(data) ? 210 : 220;

/* Dezembro/2026 tem as duas escalas: sai em dois Relatórios Horas Extras.
   Nos outros meses, null. */
export const periodosDe = competencia => competencia === '2026-12-01' ? [
  { k: 'a', ini: '2026-12-01', fim: '2026-12-15', rotulo: '01 a 15/12/2026', nota: 'escala de 44 h · hora = salário ÷ 220' },
  { k: 'b', ini: INICIO, fim: '2026-12-31', rotulo: '16 a 31/12/2026', nota: 'escala de 42 h · hora = salário ÷ 210' },
] : null;

/** Minutos a pagar (a 100%) num descanso trabalhado. */
export function minutosDoDescanso(trabalhado, minDia = MIN_DIA, corte = CORTE) {
  if (!trabalhado) return 0;
  return trabalhado >= minDia * corte ? minDia + Math.max(0, trabalhado - EXTRA_APOS) : trabalhado;
}
