import { json, jsonError } from "@/lib/api/http";
import { buildPeriodSummary, toMoney, type LedgerRow } from "@/lib/api/money";
import { resolvePeriod } from "@/lib/api/period";
import { fetchAllRows, loadLookup } from "@/lib/api/query";
import { requireApiUser } from "@/lib/api/session";
import type { Direction } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SummaryRow {
  date: string;
  amount: unknown;
  direction: Direction;
  description: string | null;
  status: string | null;
  credit_card_id: string | null;
}

export async function GET(request: Request) {
  try {
    const auth = await requireApiUser(request);
    if ("response" in auth) return auth.response;

    const period = resolvePeriod(new URL(request.url).searchParams);
    if ("error" in period) return jsonError(400, period.error);

    const [lookup, rows] = await Promise.all([
      loadLookup(auth.supabase, auth.user.id),
      fetchAllRows<SummaryRow>((from, to) =>
        auth.supabase
          .from("transactions")
          .select("date,amount,direction,description,status,credit_card_id")
          .eq("user_id", auth.user.id)
          .gte("date", period.from)
          .lte("date", period.to)
          .order("date", { ascending: true })
          .range(from, to)
      ),
    ]);

    const ledger: LedgerRow[] = rows.map((row) => ({
      date: row.date,
      amount: toMoney(row.amount),
      direction: row.direction,
      description: row.description,
      status: row.status,
      creditCardId: row.credit_card_id,
      creditCardName: row.credit_card_id
        ? lookup.cards.get(row.credit_card_id) ?? null
        : null,
    }));

    return json({
      period,
      ...buildPeriodSummary(ledger),
    });
  } catch (error) {
    console.error("api summary", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível calcular o saldo.");
  }
}
