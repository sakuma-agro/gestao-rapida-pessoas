// LOP - Gestão Rápida — horímetro do Agro (11/12/2026).
//
// Pedido do Guilherme: um botão no LOP que traga o horímetro sem procurar
// arquivo na pasta. O caminho direto (a página falando com um programa da
// própria máquina) não passa: o Chrome barra site público de alcançar a
// máquina. Então o sakumasrv manda o arquivo para cá, e o botão lê daqui —
// e aí funciona de qualquer aparelho, celular incluído.
//
// Quem lê: a tela Horímetros > Matriz (Manutenções) e a Conferência de
// horímetros (Custo Base), esta pela visão public.agro_arquivo.
//
// Quem manda: a rotina em ferramentas/agro-horimetro, de 2 em 2 horas,
// logo depois de gerar o arquivo.
//
// Autenticação: cabeçalho x-sync-token, conferido pelo sha-256 na tabela
// public.sync_tokens — mesmo padrão da função "onedrive-sync" (sem login de
// pessoa). Roda com service_role.
//
// Esta função só ESCREVE. Quem lê é o app, na tabela
// manutencao.agro_arquivo, que tem RLS liberando só quem está logado.

import { importarDoAgro } from "./importar.ts";

const URL_BASE = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICO  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const MAX_BYTES = 5 * 1024 * 1024;

// Quantos arquivos de cada tipo ficam guardados. Isto conta ARQUIVOS, não
// dias: a rotina passou a rodar de 2 em 2 horas (17/12/2026), então o "dia"
// chega umas 12 vezes por dia — 40 cobre uns 3 dias. O "conferencia" sai uma
// vez por dia só, e pesa mais de 500 KB, por isso guarda menos.
const GUARDAR: Record<string, number> = { dia: 40, conferencia: 5 };

// O botão "Atualizar agora" chama daqui de dentro do app (navegador).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-sync-token, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });

const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

/* ─────────── banco (service_role) ─────────── */
async function db(caminho: string, init: RequestInit = {}, schema?: string) {
  const extra: Record<string, string> = {};
  if (schema) {
    extra["Accept-Profile"] = schema;
    extra["Content-Profile"] = schema;
  }
  const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, {
    ...init,
    headers: {
      apikey: SERVICO,
      Authorization: `Bearer ${SERVICO}`,
      "Content-Type": "application/json",
      ...extra,
      ...(init.headers || {}),
    },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`banco ${r.status}: ${t}`);
  return t ? JSON.parse(t) : null;
}

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function tokenValido(t: string) {
  if (!t || t.length < 20) return false;
  const h = await sha256(t);
  const r = await db(`sync_tokens?select=nome&hash=eq.${h}`);
  if (!r?.length) return false;
  db(`sync_tokens?nome=eq.${encodeURIComponent(r[0].nome)}`, {
    method: "PATCH",
    body: JSON.stringify({ ultimo_uso: new Date().toISOString() }),
  }).catch(() => {});
  return true;
}

/* ─────────── pessoa logada (botão "Atualizar agora") ─────────── */

// Devolve o e-mail se quem chamou é administrador de Manutenções; senão null.
// Pergunta ao próprio banco, com o login da pessoa: a mesma regra do app.
async function adminLogado(req: Request): Promise<string | null> {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth) || !ANON) return null;
  const u = await fetch(`${URL_BASE}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } });
  if (!u.ok) return null;
  const email = (await u.json())?.email ?? null;
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/eh_administrador`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json",
               "Content-Profile": "manutencao", "Accept-Profile": "manutencao" },
    body: "{}",
  });
  if (!r.ok) return null;
  return (await r.json()) === true ? (email || "administrador") : null;
}

/* ─────────── registro de cada rodada (painel "Última atualização") ─────────── */

// deno-lint-ignore no-explicit-any
async function registrar(res: any, como: string, arquivo: string,
                         geradoEm: string | null, pedidoPor: string | null) {
  try {
    await db("agro_execucoes", {
      method: "POST",
      body: JSON.stringify({
        como, pedido_por: pedidoPor, arquivo, arquivo_gerado_em: geradoEm,
        agro_ate: res?.agroAte ?? null,
        lancamentos: res?.lancamentos ?? 0, bens: res?.bens ?? 0,
        leituras_novas: res?.leiturasNovas ?? 0, usos_novos: res?.usosNovos ?? 0,
        nao_subiram: res?.naoSubiramLista ?? [], saltos: res?.saltos ?? [],
        sem_cadastro: res?.semCadastro ?? [], erro: res?.erro ?? null,
      }),
    }, "manutencao");
  } catch {
    // o registro é para o painel; não derruba a atualização
  }
}

// "Atualizar agora": aplica o arquivo "dia" mais recente que já está guardado.
async function atualizarAgora(email: string) {
  const a = await db(
    "agro_arquivo?select=nome,conteudo,gerado_em&tipo=eq.dia&order=gerado_em.desc&limit=1",
    {}, "manutencao",
  );
  if (!a?.length || !a[0].conteudo) return json({ erro: "sem-arquivo" }, 404);
  let res;
  try {
    res = await importarDoAgro(db, a[0].conteudo, a[0].nome);
  } catch (e) {
    res = { aplicada: false, erro: String((e as Error).message || e) };
  }
  await registrar(res, "manual", a[0].nome, a[0].gerado_em, email);
  return json({ ok: true, importacao: res });
}

/* ─────────── ajudantes ─────────── */

// "03/12/2026" -> "2026-12-03"; qualquer outra coisa vira null.
function data(br: unknown): string | null {
  const s = String(br ?? "").trim();
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function inteiro(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/* ─────────── servidor ─────────── */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);

  // Sem token da rotina: pode ser o botão "Atualizar agora" do app.
  if (!req.headers.get("x-sync-token")) {
    const email = await adminLogado(req);
    if (!email) return json({ erro: "sem-acesso" }, 401);
    return atualizarAgora(email);
  }

  if (!(await tokenValido(req.headers.get("x-sync-token") || ""))) {
    return json({ erro: "sem-acesso" }, 401);
  }

  let corpo: Record<string, unknown>;
  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "corpo-invalido" }, 400);
  }

  const conteudo = String(corpo.conteudo ?? "");
  const nome = String(corpo.nome ?? "").slice(0, 200);
  if (!conteudo.trim()) return json({ erro: "arquivo-vazio" }, 400);
  if (!nome) return json({ erro: "sem-nome" }, 400);

  const bytes = new TextEncoder().encode(conteudo).length;
  if (bytes > MAX_BYTES) return json({ erro: "arquivo-grande", bytes }, 413);

  // Confere que é mesmo o relatório da Realtec, e não outra coisa qualquer.
  if (!/^Bem:\s*/m.test(conteudo)) {
    return json({ erro: "nao-parece-o-relatorio" }, 400);
  }

  // Dois arquivos, com alcances diferentes: "dia" alimenta a importação de
  // Manutenções, "conferencia" a tela do Custo Base.
  const tipo = corpo.tipo === "conferencia" ? "conferencia" : "dia";

  const linha = {
    nome,
    tipo,
    conteudo,
    bytes,
    gerado_em: String(corpo.gerado_em ?? new Date().toISOString()),
    lancamentos: inteiro(corpo.lancamentos),
    maquinas: inteiro(corpo.maquinas),
    primeira_data: data(corpo.primeira_data),
    ultima_data: data(corpo.ultima_data),
    ultimo_lancamento: data(corpo.ultimo_lancamento),
    fora_sem_codigo: inteiro(corpo.fora_sem_codigo),
  };

  let gravado;
  try {
    gravado = await db("agro_arquivo", {
      method: "POST",
      body: JSON.stringify(linha),
      headers: { Prefer: "return=representation" },
    }, "manutencao");
  } catch (e) {
    return json({ erro: "nao-gravou", detalhe: String(e) }, 500);
  }

  // Deixa só os últimos: isto aqui não é arquivo morto.
  let apagados = 0;
  try {
    // Por tipo: senão os arquivos largos empurrariam os diários para fora.
    const antigos = await db(
      `agro_arquivo?select=id&tipo=eq.${tipo}&order=gerado_em.desc` +
      `&offset=${GUARDAR[tipo] ?? 10}`,
      {}, "manutencao",
    );
    if (antigos?.length) {
      const ids = antigos.map((a: { id: string }) => a.id).join(",");
      await db(`agro_arquivo?id=in.(${ids})`, { method: "DELETE" }, "manutencao");
      apagados = antigos.length;
    }
  } catch {
    // limpeza é secundária: se falhar, o arquivo do dia já está gravado
  }

  // Aplicar as leituras sozinho (17/12/2026). A tela de importar foi usada
  // uma vez, em 28/10, e nunca mais — as máquinas ficaram paradas em outubro
  // com o Agro já em dezembro. Só o arquivo curto: o largo é da conferência.
  //
  // Nunca derruba o envio: se a importação falhar, o arquivo já está gravado
  // e o botão "Buscar do Agro" continua servindo.
  let importacao = null;
  if (tipo === "dia") {
    try {
      importacao = await importarDoAgro(db, conteudo, nome);
    } catch (e) {
      importacao = { aplicada: false, erro: String((e as Error).message || e) };
    }
    await registrar(importacao, "automatica", nome, linha.gerado_em, null);
  }

  return json({
    ok: true,
    id: gravado?.[0]?.id ?? null,
    tipo,
    bytes,
    lancamentos: linha.lancamentos,
    apagados,
    importacao,
  });
});
