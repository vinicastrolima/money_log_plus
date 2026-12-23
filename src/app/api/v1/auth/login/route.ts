import { asObject, json, jsonError, readJson } from "@/lib/api/http";
import { createAuthClient, sessionPayload } from "@/lib/api/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const record = asObject(body.value);
  const email = typeof record?.email === "string" ? record.email.trim() : "";
  const password = typeof record?.password === "string" ? record.password : "";

  if (!EMAIL_RE.test(email) || email.length > 320 || password.length < 1 || password.length > 200) {
    return jsonError(400, "Informe e-mail e senha.");
  }

  try {
    const supabase = createAuthClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) {
      return jsonError(401, "E-mail ou senha inválidos.");
    }
    return json(sessionPayload(data.session, data.user));
  } catch (error) {
    console.error("api login", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível entrar.");
  }
}
