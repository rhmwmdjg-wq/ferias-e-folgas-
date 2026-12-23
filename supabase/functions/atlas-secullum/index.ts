// Atlas Saúde — integração com o ponto eletrônico Secullum RH. SÓ LEITURA.
//
// • Quem aciona: o administrador logado; ou um sistema com a chave API_KEY (x-api-key),
//   caso do assistente Duet; ou o próprio banco, com o token interno (x-secullum-token).
//   Por chave só dá para buscar as batidas do dia e ler o relatório.
// • Não fala com o Secullum enquanto a autorização não estiver registrada e ligada.
// • Usuário e senha ficam nos segredos SECULLUM_USUARIO e SECULLUM_SENHA do Supabase.
// • No Secullum só existem consultas (GET); não há código que inclua, altere ou exclua.
// • Só é guardado quem está no cadastro do Atlas. O motivo do afastamento não é copiado.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { afastamentos, batidas, campo, digitos, hojeBrasilia, horarios, indice, periodoOk, vinculos } from "./regras.mjs";
import { entrar, Falha } from "./entrar.ts";

const AUTENTICADOR = "https://autenticador.secullum.com.br";
const API = "https://pontowebintegracaoexterna.secullum.com.br/IntegracaoExterna/";
const ORIGEM = "https://ferias-e-folgas.vercel.app";
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;

async function consultar(token: string, banco: string, rota: string, filtros: Record<string, string> = {}) {
  const u = new URL(API + rota);
  Object.entries(filtros).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, {
    method: "GET", signal: AbortSignal.timeout(90000),
    headers: { Authorization: "Bearer " + token, secullumidbancoselecionado: banco, "Accept-Language": "pt-BR" },
  });
  return { status: r.status, corpo: r.ok ? await r.json().catch(() => null) : null };
}
async function lista(token: string, banco: string, rota: string, filtros: Record<string, string> = {}): Promise<Obj[]> {
  const r = await consultar(token, banco, rota, filtros);
  if (r.status === 404) return [];
  if (r.status === 401 || r.status === 403) throw new Falha("O usuário entrou, mas não tem permissão para consultar " + rota + ". Confira se ele está marcado em Manutenções > Integração com Sistemas.");
  if (r.status === 429) throw new Falha("O Secullum limitou as consultas. Tente de novo mais tarde.");
  if (r.status < 200 || r.status > 299) throw new Falha("O Secullum respondeu com erro " + r.status + " em " + rota + ".");
  if (Array.isArray(r.corpo)) return r.corpo;
  if (r.corpo && typeof r.corpo === "object") return [r.corpo];
  return [];
}
/** Escolhe o banco do município e descobre qual identificador a API aceita. */
async function abrirBanco(token: string) {
  const r = await fetch(AUTENTICADOR + "/ContasSecullumExterno/ListarBancos", { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(30000) });
  const todos = r.ok ? await r.json().catch(() => []) : [];
  let b: Obj[] = (Array.isArray(todos) ? todos : []).filter((x) => String(campo(x, "clienteId")) === "3");
  if (b.length > 1) b = b.filter((x) => /ITACARAMBI/i.test(String(campo(x, "nome")) + String(campo(x, "razaoSocial"))));
  if (b.length !== 1) throw new Falha(b.length ? "Há mais de um banco do município nesta conta." : "Esta conta não enxerga o banco de dados do município no Secullum.");
  const opcoes = [String(campo(b[0], "id") ?? ""), String(campo(b[0], "identificador") ?? "").replace(/[^a-zA-Z0-9]/g, "")].filter(Boolean);
  let ultimo = 0;
  for (const o of opcoes) { const t = await consultar(token, o, "Justificativas"); if (t.status === 200) return o; ultimo = t.status; }
  throw new Falha("O usuário entrou, mas a integração não liberou o banco (código " + ultimo + "). Confira se ele está marcado em Manutenções > Integração com Sistemas.");
}

async function iguais(a: string, b: string) {
  if (!a || !b) return false;
  const h = async (t: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

Deno.serve(async (req) => {
  const cab = {
    "Access-Control-Allow-Origin": ORIGEM, "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { ...cab, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cab });
  if (req.method !== "POST") return json(405, { erro: "Use POST." });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let quem = "", maquina = false;
  if (await iguais(req.headers.get("x-api-key") || "", Deno.env.get("API_KEY") || "")) { quem = "chave de API"; maquina = true; }
  else if (req.headers.get("x-secullum-token")) {
    const { data } = await db.from("secullum_chave").select("token").eq("id", 1).maybeSingle();
    if (await iguais(req.headers.get("x-secullum-token")!, String(data?.token || ""))) { quem = "banco"; maquina = true; }
  } else {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data } = jwt ? await db.auth.getUser(jwt) : { data: null };
    if (data?.user) {
      if (data.user.app_metadata?.atlas_role !== "admin") return json(403, { erro: "Só o administrador usa a integração com o ponto." });
      quem = String(data.user.app_metadata?.atlas_id || data.user.id);
    }
  }
  if (!quem) return json(401, { erro: "Acesso não autorizado. Entre de novo no Atlas ou confira a chave." });

  const p: Obj = await req.json().catch(() => ({}));
  const temAcesso = !!(Deno.env.get("SECULLUM_USUARIO") && Deno.env.get("SECULLUM_SENHA"));
  if (p.acao === "status") return json(200, { acesso: temAcesso });
  if (!["testar", "sincronizar", "relatorio"].includes(p.acao)) return json(400, { erro: "Pedido inválido. Use acao: relatorio ou sincronizar." });
  const querRelatorio = p.acao === "relatorio";
  if (querRelatorio) p.acao = "sincronizar";                       // busca antes e devolve o relatório
  if (maquina || querRelatorio) { p.fim = hojeBrasilia(); p.inicio = hojeBrasilia(new Date(Date.now() - 3 * 86400000)); }  // 3 dias antes: pega correções

  const { data: cfg } = await db.from("secullum_config").select("*").eq("id", 1).maybeSingle();
  if (!cfg?.ativo) return json(409, { erro: "A integração está desligada. Registre a autorização e ligue primeiro." });
  if (!temAcesso) return json(409, { erro: "Falta cadastrar o usuário e a senha da integração no Supabase." });
  const sinc = p.acao === "sincronizar", teste = cfg.modo !== "completo";
  if (sinc && !periodoOk(p.inicio, p.fim)) return json(400, { erro: "Escolha um período de até 31 dias." });
  if (sinc && teste && !cfg.servidoresTeste.length) return json(400, { erro: "Escolha de 1 a 3 servidores para o teste." });

  const registrar = (ok: boolean, resumo: Obj, erro: string | null) => db.from("secullum_sync").insert({
    acao: p.acao, modo: cfg.modo, inicio: sinc ? p.inicio : null, fim: sinc ? p.fim : null, ok, resumo, erro, por: quem,
  });
  const conferir = (r: { error: { message: string } | null }) => { if (r.error) { console.error(r.error.message); throw new Falha("Não foi possível gravar no banco do Atlas."); } };

  const relatorio = async () => { const { data, error } = await db.rpc("secullum_relatorio"); if (error) { console.error(error.message); throw new Falha("Não foi possível montar o relatório."); } return data; };

  try {
    if (maquina && !teste) {                                       // pedido repetido em menos de 2 minutos usa a busca recente
      const { data: rec } = await db.from("secullum_sync").select("resumo").eq("acao", "sincronizar").eq("modo", "completo").eq("ok", true)
        .lte("inicio", p.inicio).gte("fim", p.fim).gte("criadoEm", new Date(Date.now() - 120000).toISOString()).limit(1);
      if (rec?.length) return json(200, { ok: true, resumo: rec[0].resumo, ...(querRelatorio ? { relatorio: await relatorio() } : {}) });
    }
    const token = await entrar();
    const banco = await abrirBanco(token);
    if (!sinc) { await registrar(true, {}, null); return json(200, { ok: true }); }

    let q = db.from("servidores").select("id,cpf,pis").limit(5000);
    if (teste) q = q.in("id", cfg.servidoresTeste);
    const { data: srvs, error } = await q;
    if (error || !srvs) throw new Falha("Não foi possível ler o cadastro do Atlas.");
    const achar = indice(srvs);
    const comeco = new Date().toISOString();
    const datas = { dataInicio: p.inicio, dataFim: p.fim };

    let funcs: Obj[] = [], fonte: Obj[] = [], afast: Obj[] = [];
    if (teste) {
      for (const s of srvs) {
        const cpf = digitos(s.cpf); if (cpf.length !== 11) continue;
        funcs = funcs.concat(await lista(token, banco, "Funcionarios/Cpf", { cpf }));
        fonte = fonte.concat(await lista(token, banco, "FonteDados", { ...datas, funcionarioCpf: cpf }));
        afast = afast.concat(await lista(token, banco, "FuncionariosAfastamentos/Cpf", { ...datas, funcionarioCpf: cpf }));
      }
    } else {
      funcs = await lista(token, banco, "Funcionarios");
      fonte = await lista(token, banco, "FonteDados", datas);
      afast = await lista(token, banco, "FuncionariosAfastamentos", datas);
    }
    const hor = horarios(await lista(token, banco, "Horarios"));
    const v = vinculos(funcs, achar, hor), b = batidas(fonte, achar), a = afastamentos(afast, achar);
    const agora = new Date().toISOString();
    // deno-lint-ignore no-explicit-any
    const gravar = async (tabela: string, linhas: any[], conflito: string) => {
      for (let i = 0; i < linhas.length; i += 500) {
        conferir(await db.from(tabela).upsert(linhas.slice(i, i + 500).map((l) => ({ ...l, sincronizadoEm: agora })), { onConflict: conflito }));
      }
    };
    await gravar("secullum_horarios", hor.map(({ id: _id, ...h }: Obj) => h), "numero");
    await gravar("secullum_vinculos", v, "srvId");
    await gravar("secullum_batidas", b.linhas, "id");
    await gravar("secullum_afastamentos", a, "srvId,inicio,fim,justificativa");
    // Tira da cópia o que saiu do Secullum no período. Resposta vazia não apaga nada.
    const ids = v.map((x) => x.srvId);
    for (let i = 0; i < ids.length; i += 100) {
      const lote = ids.slice(i, i + 100);
      if (b.linhas.length) conferir(await db.from("secullum_batidas").delete().in("srvId", lote).gte("data", p.inicio).lte("data", p.fim).lt("sincronizadoEm", comeco));
      if (a.length) conferir(await db.from("secullum_afastamentos").delete().in("srvId", lote).gte("inicio", p.inicio).lte("fim", p.fim).lt("sincronizadoEm", comeco));
    }
    const resumo = { servidoresAtlas: srvs.length, encontrados: v.length, batidas: b.linhas.length, afastamentos: a.length, ignoradas: b.ignoradas, foraDoAtlas: b.semServidor, comHorario: v.filter((x) => x.horario !== null).length };
    await registrar(true, resumo, null);
    return json(200, { ok: true, resumo, ...(querRelatorio ? { relatorio: await relatorio() } : {}) });
  } catch (err) {
    const msg = err instanceof Falha ? err.message : (err as Error)?.name === "TimeoutError" ? "O Secullum demorou demais para responder." : "Falha inesperada na integração.";
    if (!(err instanceof Falha)) console.error((err as Error)?.name);
    await registrar(false, {}, msg);
    return json(502, { erro: msg });
  }
});
