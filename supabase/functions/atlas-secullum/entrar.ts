// Login no Secullum. Usuário e senha vêm dos segredos do Supabase; nada fica no código.
import { campo } from "./regras.mjs";

export class Falha extends Error {}
const AUTENTICADOR = "https://autenticador.secullum.com.br";

export async function entrar(): Promise<string> {
  const r = await fetch(AUTENTICADOR + "/Token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "password", username: Deno.env.get("SECULLUM_USUARIO")!, password: Deno.env.get("SECULLUM_SENHA")!, client_id: "3" }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => null);
  const token = campo(j, "access_token");
  if (!r.ok || !token) throw new Falha("O Secullum recusou o usuário ou a senha da integração (código " + r.status + ").");
  return String(token);
}
