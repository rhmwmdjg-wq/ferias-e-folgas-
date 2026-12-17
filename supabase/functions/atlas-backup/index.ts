// Atlas Saúde — backup automático do banco.
//
// Copia todas as tabelas do sistema para um arquivo JSON compactado (.json.gz) na
// pasta PRIVADA "backups" do Storage. Mantém os 12 backups mais recentes.
//
// Quem pode acionar:
//   • o agendamento semanal do próprio banco (pg_cron), com o token guardado na
//     tabela interna atlas_backup_config (sem acesso pelo site);
//   • o administrador logado no Atlas (botão "Gerar backup agora").
//
// As colunas "senha" (senhas antigas) nunca entram no arquivo.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const TABELAS = [
  "servidores", "gestores", "programacoes", "autorizacoes", "folgas", "banco_horas",
  "solicitacoes", "configuracoes", "eventos", "veiculos", "cargos", "credenciados",
  "destinatarios", "emissores", "ferias", "itens_protocolo", "protocolos_entrega",
  "notificacoes", "oficios", "ponto_folhas", "ponto_historico", "ponto_mensal", "logs",
];
const MANTER = 12;
const BUCKET = "backups";
const ORIGEM = "https://ferias-e-folgas.vercel.app";

const cors = {
  "Access-Control-Allow-Origin": ORIGEM,
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info, x-backup-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function iguais(a: string, b: string) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const ua = new Uint8Array(x), ub = new Uint8Array(y);
  let d = 0; for (let i = 0; i < ua.length; i++) d |= ua[i] ^ ub[i];
  return d === 0 && a.length > 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { erro: "Use POST" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(url, servico, { auth: { persistSession: false } });

  // ---- quem está pedindo? ----
  let origem = "";
  const token = req.headers.get("x-backup-token") || "";
  if (token) {
    const { data } = await db.from("atlas_backup_config").select("token").eq("id", 1).maybeSingle();
    if (data && await iguais(token, String(data.token))) origem = "agendamento";
  }
  if (!origem) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (jwt) {
      const { data } = await db.auth.getUser(jwt);
      const papel = data?.user?.app_metadata?.atlas_role;
      if (papel === "admin") origem = "admin:" + (data!.user!.app_metadata?.atlas_id || data!.user!.id);
    }
  }
  if (!origem) return json(401, { erro: "Não autorizado" });

  // ---- copia as tabelas ----
  const copia: Record<string, unknown[]> = {};
  const contagem: Record<string, number> = {};
  for (const t of TABELAS) {
    const linhas: Record<string, unknown>[] = [];
    for (let de = 0; de < 200000; de += 1000) {
      const { data, error } = await db.from(t).select("*").range(de, de + 999);
      if (error) { if (de === 0) contagem[t] = -1; break; }
      (data || []).forEach((l: Record<string, unknown>) => { delete l.senha; linhas.push(l); });
      if (!data || data.length < 1000) break;
    }
    if (contagem[t] !== -1) { copia[t] = linhas; contagem[t] = linhas.length; }
  }
  const agora = new Date();
  const arquivo = {
    sistema: "Atlas Saúde", tipo: "backup-automatico", geradoEm: agora.toISOString(), origem,
    contagem, tabelas: copia,
  };

  // ---- compacta e grava ----
  const bruto = new TextEncoder().encode(JSON.stringify(arquivo));
  const gz = new Uint8Array(await new Response(new Blob([bruto]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const nome = agora.toISOString().slice(0, 10) + "_" + agora.toISOString().slice(11, 16).replace(":", "h") + ".json.gz";
  const up = await db.storage.from(BUCKET).upload(nome, gz, { contentType: "application/gzip", upsert: true });
  if (up.error) return json(500, { erro: "Falha ao gravar: " + up.error.message });

  // ---- mantém só os mais recentes ----
  const { data: lista } = await db.storage.from(BUCKET).list("", { limit: 1000, sortBy: { column: "name", order: "desc" } });
  const antigos = (lista || []).filter((f) => f.name.endsWith(".json.gz")).slice(MANTER).map((f) => f.name);
  if (antigos.length) await db.storage.from(BUCKET).remove(antigos);

  await db.from("logs").insert({
    id: crypto.randomUUID(), acao: "Backup", detalhes: "Backup automático gerado (" + nome + ", " + Math.round(gz.length / 1024) + " KB)",
    tabela: "backups", registroId: nome, criadoEm: agora.toISOString(), usuarioNome: origem === "agendamento" ? "Agendamento semanal" : "Administrador",
    usuarioId: origem === "agendamento" ? "sistema" : origem.replace(/^admin:/, ""), usuarioRole: origem === "agendamento" ? "sistema" : "admin",
  }).then(() => {}, () => {});

  return json(200, { ok: true, arquivo: nome, tamanhoKB: Math.round(gz.length / 1024), contagem, removidos: antigos.length });
});
