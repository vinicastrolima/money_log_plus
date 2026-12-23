import { presentCard, loadCardBundle } from "@/lib/api/cards";
import { json, jsonError } from "@/lib/api/http";
import { resolvePeriod } from "@/lib/api/period";
import { requireApiUser } from "@/lib/api/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireApiUser(request);
    if ("response" in auth) return auth.response;

    const period = resolvePeriod(new URL(request.url).searchParams);
    if ("error" in period) return jsonError(400, period.error);

    const bundle = await loadCardBundle(auth.supabase, auth.user.id, period);
    return json({
      period,
      cards: bundle.cards.map((card) => presentCard(card, bundle, period)),
    });
  } catch (error) {
    console.error("api cards", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível ler os cartões.");
  }
}
