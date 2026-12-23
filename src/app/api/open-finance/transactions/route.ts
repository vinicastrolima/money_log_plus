import { asObject, isUuid, jsonError, readJson } from "@/lib/api/http";
import { snapshot, withBank } from "@/lib/pluggy/server";

export function GET(request: Request) {
  return withBank(request, snapshot);
}

export function POST(request: Request) {
  return withBank(request, async ctx => {
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const { id, syncedAt, action, target, category, type } = asObject(body.value) ?? {};
    if (typeof id !== "string" || !isUuid(id) ||
        typeof syncedAt !== "string" || !Number.isFinite(Date.parse(syncedAt)) ||
        typeof action !== "string" || !["import", "link", "ignore", "restore"].includes(action) ||
        (action === "link" && (typeof target !== "string" || !isUuid(target))) ||
        (action === "import" && ((type !== "prevista" && type !== "diaria") ||
          (category != null && (typeof category !== "string" || !isUuid(category)))))) {
      return jsonError(400, "Revise os dados do lançamento.");
    }
    const { error } = await ctx.supabase.rpc("review_pluggy_entry", {
      p_entry: id, p_seen: syncedAt, p_action: action,
      p_target: action === "link" ? target : null,
      p_category: action === "import" ? category ?? null : null,
      p_type: action === "import" ? type : "prevista",
    });
    if (error) return jsonError(409,
      "O extrato mudou ou o lançamento já foi vinculado. Recarregue a página antes de tentar novamente.");
    return snapshot(ctx);
  });
}
