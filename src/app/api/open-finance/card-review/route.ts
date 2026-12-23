import { asObject, isUuid, jsonError, readJson } from "@/lib/api/http";
import { cardsEnabled, snapshot, withBank } from "@/lib/pluggy/server";

export function POST(request: Request) {
  return withBank(request, async ctx => {
    if (!cardsEnabled()) return jsonError(404, "Sincronização do cartão desativada.");
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const { id, updatedAt, action, target, category, totalAmount, installments } = asObject(body.value) ?? {};
    if (typeof id !== "string" || !isUuid(id) ||
        typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt)) ||
        typeof action !== "string" || !["import", "link", "ignore", "restore"].includes(action) ||
        (action === "link" && (typeof target !== "string" || !isUuid(target))) ||
        (action === "import" && (
          typeof totalAmount !== "number" || !(totalAmount > 0 && totalAmount < 1e12) ||
          Math.round(totalAmount * 100) / 100 !== totalAmount ||
          typeof installments !== "number" || !Number.isInteger(installments) ||
          installments < 1 || installments > 48 ||
          (category != null && (typeof category !== "string" || !isUuid(category)))
        ))) {
      return jsonError(400, "Confira a compra, o valor total e o número de parcelas.");
    }
    const { error } = await ctx.supabase.rpc("review_pluggy_card", {
      p_item: process.env.PLUGGY_ITEM_ID!.trim(),
      p_entry: id, p_version: updatedAt, p_action: action,
      p_target: action === "link" ? target : null,
      p_category: action === "import" ? category ?? null : null,
      p_total: action === "import" ? totalAmount : null,
      p_count: action === "import" ? installments : null,
    });
    if (error) return jsonError(409,
      "A compra mudou ou já tem vínculo. Atualize os dados e confira os valores antes de tentar novamente.");
    return snapshot(ctx);
  });
}
