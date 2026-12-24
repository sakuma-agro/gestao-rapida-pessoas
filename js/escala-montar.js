// escala-montar.js — monta a Escala de descansos (24/12/2026)
//
// Puro: não importa nada do app, não lê banco. Recebe a equipe, o mínimo de
// pessoas por dia da semana e o período; devolve os dias de descanso de cada um.
//
// Regras (Ministério do Trabalho, EC 141/2026, e decisões de 23/12/2026):
//   • 2 descansos por semana (segunda a domingo) para cada pessoa;
//   • no máximo 6 dias seguidos de trabalho;
//   • o mínimo de pessoas de cada dia tem de estar trabalhando;
//   • homem descansa ao menos 1 domingo a cada 4; mulher não trabalha dois
//     domingos seguidos (CLT, art. 386);
//   • quem tem atividade na Programação Campo não descansa naquele dia;
//   • férias e afastamento: a pessoa não conta naqueles dias.

import { somar, semanaDe, dow } from './jornada-escala.js';

export const MAX_SEGUIDOS = 6;
export const POR_SEMANA = 2;

/** Todos os dias do período: `semanas` semanas a partir da segunda de `inicio`. */
export function diasDe(inicio, semanas) {
  const seg = semanaDe(inicio)[0];
  return Array.from({ length: semanas * 7 }, (_, i) => somar(seg, i));
}

/** Quantas pessoas a equipe precisa ter para cobrir a semana com 2 descansos cada. */
export function precisaDe(minimos) {
  const vagas = [0, 1, 2, 3, 4, 5, 6].reduce((s, d) => s + (Number(minimos[d]) || 0), 0);
  return Math.max(Math.ceil(vagas / (7 - POR_SEMANA)), ...[0, 1, 2, 3, 4, 5, 6].map(d => Number(minimos[d]) || 0));
}

/* gerador com semente: a mesma semente dá sempre a mesma escala */
const sorteio = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const PARES = [];
for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) PARES.push([a, b]);

/**
 * @param pessoas  [{ id, sexo, fora:Set(dias de férias/afastamento), fixos:Set(dias com atividade),
 *                    antes: dias seguidos já trabalhados na escala anterior }]
 * @param minimos  { 0..6: pessoas trabalhando } (0 = domingo)
 * @returns { id: ['AAAA-MM-DD', …] } — os descansos
 */
export function montar({ pessoas, minimos, inicio, semanas = 4, semente = 1 }) {
  const dias = diasDe(inicio, semanas), n = pessoas.length, N = dias.length;
  if (!n) return {};
  const rnd = sorteio(semente);
  const min = dias.map(d => Number(minimos[dow(d)]) || 0);
  const fora = pessoas.map(p => dias.map(d => !!p.fora?.has(d)));
  const fixo = pessoas.map(p => dias.map(d => !!p.fixos?.has(d)));
  const par = pessoas.map(() => Array.from({ length: semanas }, () => Math.floor(rnd() * PARES.length)));
  const off = pessoas.map((_, i) => { const v = new Uint8Array(N); par[i].forEach((k, w) => PARES[k].forEach(x => { v[w * 7 + x] = 1; })); return v; });
  const pres = new Int16Array(N);
  for (let d = 0; d < N; d++) for (let i = 0; i < n; i++) if (!off[i][d] && !fora[i][d]) pres[d]++;

  const custoDia = d => {
    const falta = min[d] - pres[d];
    if (falta > 0) return falta * 400;
    // Fim de semana: quem passa do mínimo descansa. Dia útil: espalha os descansos.
    if (d % 7 > 4) return -falta * 12;
    const parado = n - pres[d];
    return parado * parado * 1.5;
  };
  const custoPessoa = i => {
    let c = 0, seg = pessoas[i].antes || 0, domTrab = 0, sabTrab = 0;
    const doms = [];
    for (let d = 0; d < N; d++) {
      const descansa = off[i][d] || fora[i][d];
      if (descansa) seg = 0; else if (++seg > MAX_SEGUIDOS) c += 300;
      if (off[i][d] && fixo[i][d] && !fora[i][d]) c += 200;
      if (d % 7 === 5 && !descansa) sabTrab++;
      if (d % 7 === 6) { doms.push(!!descansa); if (!descansa) domTrab++; }
      if (d && off[i][d] && off[i][d - 1]) c -= d % 7 === 6 ? 5 : 2;      // descansos juntos
    }
    if (pessoas[i].sexo === 'F') { for (let w = 1; w < doms.length; w++) if (!doms[w] && !doms[w - 1]) c += 300; }
    else for (let w = 3; w < doms.length; w++) if (!doms[w] && !doms[w - 1] && !doms[w - 2] && !doms[w - 3]) c += 300;
    return c + domTrab * domTrab * 6 + sabTrab * sabTrab * 4;              // rodízio justo
  };
  const cd = Array.from({ length: N }, (_, d) => custoDia(d));
  const cp = pessoas.map((_, i) => custoPessoa(i));
  let atual = cd.reduce((a, b) => a + b, 0) + cp.reduce((a, b) => a + b, 0), melhor = atual;
  let guarda = off.map(v => v.slice());
  const PASSOS = 40000 + n * semanas * 1500;
  const trocar = (i, w, k) => {
    PARES[par[i][w]].forEach(x => { const d = w * 7 + x; off[i][d] = 0; if (!fora[i][d]) pres[d]++; });
    par[i][w] = k;
    PARES[k].forEach(x => { const d = w * 7 + x; off[i][d] = 1; if (!fora[i][d]) pres[d]--; });
  };
  for (let p = 0; p < PASSOS; p++) {
    const T = 60 * Math.pow(0.004, p / PASSOS);
    const w = Math.floor(rnd() * semanas), i = Math.floor(rnd() * n);
    let j = n > 1 && rnd() < 0.4 ? Math.floor(rnd() * n) : -1;
    if (j === i) j = -1;
    const ki = par[i][w], kj = j >= 0 ? par[j][w] : 0;
    trocar(i, w, j >= 0 ? kj : Math.floor(rnd() * PARES.length));
    if (j >= 0) trocar(j, w, ki);
    let novo = atual - cp[i] - (j >= 0 ? cp[j] : 0);
    const ni = custoPessoa(i), nj = j >= 0 ? custoPessoa(j) : 0;
    novo += ni + nj;
    const nd = [];
    for (let x = 0; x < 7; x++) { const d = w * 7 + x; nd[x] = custoDia(d); novo += nd[x] - cd[d]; }
    if (novo <= atual || rnd() < Math.exp((atual - novo) / T)) {
      atual = novo; cp[i] = ni; if (j >= 0) cp[j] = nj;
      for (let x = 0; x < 7; x++) cd[w * 7 + x] = nd[x];
      if (atual < melhor - 1e-9) { melhor = atual; guarda = off.map(v => v.slice()); }
    } else { if (j >= 0) trocar(j, w, kj); trocar(i, w, ki); }
  }
  return Object.fromEntries(pessoas.map((p, i) => [p.id, dias.filter((_, d) => guarda[i][d])]));
}

/**
 * Confere uma escala (montada ou mexida à mão). Devolve a lista de problemas:
 * [{ tipo, id?, data?, texto }]. Lista vazia = tudo certo.
 */
export function conferir({ pessoas, minimos, inicio, semanas = 4, descansos }) {
  const dias = diasDe(inicio, semanas), fora = [];
  const br = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const nd = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const off = Object.fromEntries(pessoas.map(p => [p.id, new Set(descansos[p.id] || [])]));
  const parado = (p, d) => off[p.id].has(d) || !!p.fora?.has(d);
  dias.forEach(d => {
    const m = Number(minimos[dow(d)]) || 0, t = pessoas.filter(p => !parado(p, d)).length;
    if (t < m) fora.push({ tipo: 'cobertura', data: d, texto: `${nd[dow(d)]}, ${br(d)}: ${t || 'nenhuma'} ${t > 1 ? 'pessoas' : 'pessoa'}, e o mínimo é ${m}` });
  });
  pessoas.forEach(p => {
    for (let w = 0; w < semanas; w++) {
      const s = dias.slice(w * 7, w * 7 + 7), q = s.filter(d => parado(p, d)).length;
      if (q < POR_SEMANA) fora.push({ tipo: 'descanso', id: p.id, data: s[0], texto: `${p.nome}: ${q || 'nenhum'} descanso na semana de ${br(s[0])}` });
    }
    let seg = p.antes || 0;
    dias.forEach((d, i) => {
      seg = parado(p, d) ? 0 : seg + 1;
      if (seg > MAX_SEGUIDOS && (i === dias.length - 1 || parado(p, dias[i + 1]))) fora.push({ tipo: 'seguidos', id: p.id, data: d, texto: `${p.nome}: ${seg} dias seguidos de trabalho até ${br(d)}` });
      if (off[p.id].has(d) && p.fixos?.has(d) && !p.fora?.has(d)) fora.push({ tipo: 'atividade', id: p.id, data: d, texto: `${p.nome}: descansa em ${br(d)}, mas tem atividade na Programação Campo` });
    });
    const doms = dias.filter(d => dow(d) === 0);
    const jan = p.sexo === 'F' ? 2 : 4;
    for (let i = jan - 1; i < doms.length; i++) {
      if (doms.slice(i - jan + 1, i + 1).every(d => !parado(p, d))) {
        fora.push({ tipo: 'domingo', id: p.id, data: doms[i], texto: `${p.nome}: ${jan} domingos seguidos de trabalho até ${br(doms[i])}` }); break;
      }
    }
  });
  return fora;
}
