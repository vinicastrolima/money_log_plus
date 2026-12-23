import { loadCardBundle, presentCard } from "@/lib/api/cards";
import { isUuid, json, jsonError } from "@/lib/api/http";
import { resolvePeriod } from "@/lib/api/period";
import { requireApiUser } from "@/lib/api/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!isUuid(id)) return jsonError(400, "Cartão inválido.");

    const auth = await requireApiUser(request);
    if ("response" in auth) return auth.response;

    const period = resolvePeriod(new URL(request.url).searchParams);
    if ("error" in period) return jsonError(400, period.error);

    const bundle = await loadCardBundle(auth.supabase, auth.user.id, period);
    const card = bundle.cards.find((item) => item.id === id);
    if (!card) return jsonError(404, "Cartão não encontrado.");

    return json({
      period,
      card: presentCard(card, bundle, period),
    });
  } catch (error) {
    console.error("api card", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível ler o cartão.");
  }
}
