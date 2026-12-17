// LOP - Gestão Rápida — aplicar o horímetro do Agro sozinho (17/12/2026).
//
// Por que existe: a tela de importar foi usada UMA vez, em 28/10/2026, e
// nunca mais. As máquinas ficaram paradas em outubro enquanto o Agro já
// tinha número de dezembro. Não adianta o arquivo chegar de 2 em 2 horas se
// alguém precisa abrir a tela e apertar Gravar.
//
// O que isto faz é o mesmo que manutencoes/js/horimetro.js faz no navegador
// (gravarImportacao), com as mesmas chaves. Grava em três tabelas e só:
//
//   importacoes     — o registro da importação
//   usos_implemento — um por implemento puxado em cada lançamento
//   leituras        — uma por máquina, a mais recente do arquivo
//
// Quem atualiza a máquina e soma os contadores são os gatilhos do banco
// (trg_atualiza_leitura e trg_soma_contador), não este arquivo. É isso que
// faz os dois caminhos — este e o do navegador — darem no mesmo resultado.
//
// ATENÇÃO ao mexer: o id de cada linha é calculado do próprio conteúdo, com
// a mesma receita do navegador (uuidEstavel). Se as duas receitas saírem do
// passo, a mesma linha entra duas vezes e os contadores sobem errado.
// Qualquer mudança aqui tem de ser feita lá também.

type Linha = Record<string, unknown>;
type Db = (caminho: string, init?: RequestInit, schema?: string) => Promise<any>;

/* ─────────── as mesmas conversões do navegador ─────────── */

// "4546.7000" -> 4546.7 ; "1.136,6" -> 1136.6
export function numeroBR(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  let s = String(v).trim();
  if (!s) return null;
  s = s.replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return isNaN(n) ? null : n;
}

// "09/11/2026" -> "2026-11-09"
export function dataISO(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    let a = m[3];
    if (a.length === 2) a = "20" + a;
    return `${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

// Mesma "chave" do navegador: sem acento, em caixa alta.
const chave = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();

// "T.01 - Trator John Deere 6170j - 170cv*" -> "T.01"
const codigoDe = (s: string) => chave(String(s).split(" - ")[0]);

// A MESMA receita do navegador. Não mexer de um lado só.
export async function uuidEstavel(texto: string): Promise<string> {
  const b = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)),
  );
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-5" + h.slice(13, 16) + "-a" +
         h.slice(17, 20) + "-" + h.slice(20, 32);
}

/* ─────────── leitura do arquivo ─────────── */

// O relatório vem assim: o bem, depois os lançamentos dele, e debaixo de
// cada lançamento os implementos que foram puxados naquele uso.
//
//   Bem: T.01 - Trator John Deere 6170j - 170cv*;;;...
//   ;;;;09/11/2026;;;;;71595;;;;;4546.7000;;;;4549.9000;3.2000
//   A.13 - Adubadeira Frontal 3,6m;;;...
//   S.47 - Rotoencanteiradeira Hennipman;;;...
export interface Lancamento {
  codigo: string; data: string; documento: string;
  inicio: number | null; fim: number | null; quantidade: number | null;
  implementos: string[];
}

export function lerRelatorio(texto: string): Lancamento[] {
  const lanc: Lancamento[] = [];
  let maquina: string | null = null;
  let atual: Lancamento | null = null;

  for (const bruta of String(texto).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!bruta.trim()) continue;
    const col = bruta.split(";");
    const c0 = (col[0] || "").trim();

    if (/^Bem:/.test(c0)) {
      maquina = codigoDe(c0.replace(/^Bem:\s*/, ""));
      atual = null;
      continue;
    }
    if (/^Total geral/i.test(c0)) { maquina = null; atual = null; continue; }

    const data = dataISO((col[4] || "").trim());
    if (data) {
      if (!maquina) { atual = null; continue; }
      atual = {
        codigo: maquina, data,
        documento: (col[9] || "").trim(),
        inicio: numeroBR(col[14]),
        fim: numeroBR(col[18]),
        quantidade: numeroBR(col[19]),
        implementos: [],
      };
      lanc.push(atual);
      continue;
    }
    // Linha com texto na primeira coluna e sem data: é implemento do de cima.
    if (c0 && atual) atual.implementos.push(codigoDe(c0));
  }
  return lanc;
}

/* ─────────── gravação ─────────── */

const unidadeDoBem = (e: Linha) =>
  e.unidade_controle === "HODOMETRO" ? "HODOMETRO"
  : e.unidade_controle === "ACUMULADO" ? (e.rege_preventiva === "KM" ? "HODOMETRO" : "HORIMETRO")
  : "HORIMETRO";

async function emLotes(db: Db, tabela: string, linhas: Linha[], tamanho = 400) {
  let novas = 0;
  for (let i = 0; i < linhas.length; i += tamanho) {
    const r = await db(`${tabela}?on_conflict=id`, {
      method: "POST",
      body: JSON.stringify(linhas.slice(i, i + tamanho)),
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    }, "manutencao");
    novas += (r || []).length;
  }
  return novas;
}

export interface Resultado {
  aplicada: boolean;
  lancamentos: number;
  bens: number;
  leiturasNovas: number;
  usosNovos: number;
  usosJaGravados: number;
  semCadastro: string[];
  naoSubiram: number;
  // Para o painel "Última atualização" (17/12/2026): quem não subiu, quem
  // deu salto grande e até que dia o Agro tem lançamento.
  naoSubiramLista: Linha[];
  saltos: Linha[];
  agroAte: string | null;
  erro?: string;
}

// Mais que isto por dia, desde a última leitura, é salto grande. Só avisa:
// o horímetro sobe mesmo assim.
const SALTO_POR_DIA = 16;

const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(ate + "T00:00:00Z") - Date.parse(de + "T00:00:00Z")) / 86400000);

export async function importarDoAgro(
  db: Db, conteudo: string, nomeArquivo: string,
): Promise<Resultado> {
  const vazio: Resultado = {
    aplicada: false, lancamentos: 0, bens: 0, leiturasNovas: 0,
    usosNovos: 0, usosJaGravados: 0, semCadastro: [], naoSubiram: 0,
    naoSubiramLista: [], saltos: [], agroAte: null,
  };

  const lanc = lerRelatorio(conteudo);
  if (!lanc.length) return { ...vazio, erro: "arquivo sem lançamentos" };

  // Os bens do app, pelo código. As duas fazendas de uma vez: a tela importa
  // uma por vez, aqui não precisa escolher.
  const bens: Linha[] = await db(
    "equipamentos?select=id,codigo,codigo_importacao,unidade_controle," +
    "rege_preventiva,leitura_atual,leitura_data,descricao,status,ativo" +
    "&ativo=not.is.false&status=not.in.(VENDIDO,BAIXADO)",
    {}, "manutencao",
  );
  const porCodigo = new Map<string, Linha>();
  for (const b of bens) {
    if (b.codigo) porCodigo.set(chave(b.codigo), b);
    if (b.codigo_importacao) porCodigo.set(chave(b.codigo_importacao), b);
  }

  const semCadastro = new Set<string>();
  const leituraPorBem = new Map<string, { bem: Linha; data: string; valor: number }>();
  const usos: Linha[] = [];
  const vistos = new Set<string>();
  const datas: string[] = [];

  for (const l of lanc) {
    const bem = porCodigo.get(l.codigo);
    if (!bem) { semCadastro.add(l.codigo); continue; }
    datas.push(l.data);

    // A leitura da máquina: a mais recente do arquivo.
    if (l.fim != null) {
      const atual = leituraPorBem.get(String(bem.id));
      if (!atual || l.data > atual.data || (l.data === atual.data && l.fim > atual.valor)) {
        leituraPorBem.set(String(bem.id), { bem, data: l.data, valor: l.fim });
      }
    }

    // Os usos de implemento daquele lançamento.
    for (const codImp of l.implementos) {
      const imp = porCodigo.get(codImp);
      if (!imp) { semCadastro.add(codImp); continue; }
      const k = [l.documento, bem.id, imp.id, l.data, l.inicio, l.fim, l.quantidade].join("|");
      if (vistos.has(k)) continue;
      vistos.add(k);
      usos.push({
        id: await uuidEstavel(k),
        implemento_id: imp.id, equipamento_pai_id: bem.id,
        data_uso: l.data, documento: l.documento,
        inicio: l.inicio, fim: l.fim,
        quantidade: l.quantidade ?? 0,
        unidade: unidadeDoBem(bem),
      });
    }
  }

  const agroAte = datas.length ? [...datas].sort()[datas.length - 1] : null;

  // Leitura não anda para trás — a mesma trava do navegador.
  let naoSubiram = 0;
  const naoSubiramLista: Linha[] = [];
  const saltos: Linha[] = [];
  const leituras: Linha[] = [];
  for (const x of leituraPorBem.values()) {
    const atualV = x.bem.leitura_atual != null ? Number(x.bem.leitura_atual) : null;
    const quem = { codigo: x.bem.codigo, descricao: x.bem.descricao ?? null,
                   valor: x.valor, atual: atualV, data: x.data };
    if (atualV != null && x.valor < atualV) {
      naoSubiram++;
      naoSubiramLista.push(quem);
      continue;
    }
    // Salto grande: só horímetro (km de carro anda muito mais por dia).
    const ld = x.bem.leitura_data ? String(x.bem.leitura_data).slice(0, 10) : null;
    if (atualV != null && ld && unidadeDoBem(x.bem) === "HORIMETRO" && x.valor > atualV) {
      const dias = Math.max(1, diasEntre(ld, x.data));
      const porDia = (x.valor - atualV) / dias;
      if (porDia > SALTO_POR_DIA) {
        saltos.push({ ...quem, dias, por_dia: Math.round(porDia * 10) / 10 });
      }
    }
    leituras.push({
      id: await uuidEstavel(x.bem.id + "|" + x.data + "|" + x.valor),
      uuid_dispositivo: crypto.randomUUID(),
      equipamento_id: x.bem.id, data_leitura: x.data, valor: x.valor,
      origem: "IMPORTACAO", troca_aparelho: false,
      registrado_em: new Date().toISOString(),
    });
  }

  if (!usos.length && !leituras.length) {
    return { ...vazio, lancamentos: lanc.length, bens: leituraPorBem.size,
             semCadastro: [...semCadastro], naoSubiram, naoSubiramLista, saltos, agroAte };
  }

  datas.sort();
  const imp = {
    id: crypto.randomUUID(),
    arquivo_nome: nomeArquivo + " · automática",
    arquivo_hash: null,
    formato: "CSV",
    periodo_inicio: datas[0] ?? null,
    periodo_fim: datas[datas.length - 1] ?? null,
    qtd_bens: leituraPorBem.size,
    qtd_lancamentos: lanc.length,
    importado_em: new Date().toISOString(),
    importado_por: null,          // null = foi a rotina, não uma pessoa
  };
  await db("importacoes", {
    method: "POST", body: JSON.stringify(imp),
  }, "manutencao");

  let usosNovos = 0, leiturasNovas = 0;
  try {
    usosNovos = await emLotes(db, "usos_implemento",
      usos.map(u => ({ ...u, importacao_id: imp.id })));
    leiturasNovas = await emLotes(db, "leituras",
      leituras.map(l => ({ ...l, importacao_id: imp.id })), 200);
  } catch (e) {
    return { ...vazio, lancamentos: lanc.length, bens: leituraPorBem.size,
             semCadastro: [...semCadastro], naoSubiram, naoSubiramLista, saltos, agroAte,
             erro: String((e as Error).message || e) };
  }

  if (!usosNovos && !leiturasNovas) {
    // Nada de novo: não deixa registro de importação só para dizer que nada
    // mudou — senão o histórico enche de linha vazia, 12 vezes por dia.
    await db(`importacoes?id=eq.${imp.id}`, { method: "DELETE" }, "manutencao");
    return { ...vazio, lancamentos: lanc.length, bens: leituraPorBem.size,
             usosJaGravados: usos.length, semCadastro: [...semCadastro], naoSubiram, naoSubiramLista, saltos, agroAte };
  }

  await db(`importacoes?id=eq.${imp.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      qtd_usos_novos: usosNovos,
      qtd_usos_ignorados: usos.length - usosNovos,
    }),
  }, "manutencao");

  return {
    aplicada: true,
    lancamentos: lanc.length,
    bens: leituraPorBem.size,
    leiturasNovas,
    usosNovos,
    usosJaGravados: usos.length - usosNovos,
    semCadastro: [...semCadastro],
    naoSubiram,
    naoSubiramLista,
    saltos,
    agroAte,
  };
}
