import { json, jsonError } from "@/lib/api/http";
import { requireApiUser } from "@/lib/api/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireApiUser(request);
    if ("response" in auth) return auth.response;
    return json({ id: auth.user.id, email: auth.user.email });
  } catch (error) {
    console.error("api me", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível ler a conta.");
  }
}
