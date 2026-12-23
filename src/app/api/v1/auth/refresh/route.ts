import { asObject, json, jsonError, readJson } from "@/lib/api/http";
import { createAuthClient, sessionPayload } from "@/lib/api/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const record = asObject(body.value);
  const refreshToken =
    typeof record?.refresh_token === "string" ? record.refresh_token.trim() : "";

  if (refreshToken.length < 20 || refreshToken.length > 4096) {
    return jsonError(400, "Informe o refresh_token.");
  }

  try {
    const supabase = createAuthClient();
    const { data, error } = await supabase.auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (error || !data.session || !data.user) {
      return jsonError(401, "Sessão expirada. Faça login de novo.");
    }
    return json(sessionPayload(data.session, data.user));
  } catch (error) {
    console.error("api refresh", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível renovar a sessão.");
  }
}
