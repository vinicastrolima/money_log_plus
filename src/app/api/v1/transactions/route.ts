import { escapeLike, isUuid, json, jsonError } from "@/lib/api/http";
import { buildPeriodSummary, toMoney, type LedgerRow } from "@/lib/api/money";
import { resolvePeriod } from "@/lib/api/period";
import { fetchAllRows, loadLookup } from "@/lib/api/query";
import { requireApiUser } from "@/lib/api/session";
import type { Direction, TxStatus, TxType } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DIRECTIONS = new Set<Direction>(["in", "out"]);
const TYPES = new Set<TxType>(["prevista", "diaria"]);
const STATUSES = new Set<TxStatus>(["concluido", "pendente", "atrasado"]);

interface TxRow {
  id: string;
  date: string;
  description: string;
  amount: unknown;
  direction: Direction;
  type: TxType;
  status: TxStatus;
  category_id: string | null;
  credit_card_id: string | null;
}

interface Filters {
  direction: Direction | null;
  type: TxType | null;
  status: TxStatus | null;
  categoryId: string | "none" | null;
  creditCardId: string | null;
  q: string | null;
  limit: number;
  offset: number;
}

function parseChoice<T extends string>(
  value: string | null,
  allowed: Set<T>,
  label: string
): T | null | { error: string } {
  if (!value || value === "all") return null;
  if (!allowed.has(value as T)) return { error: `${label} inválido.` };
  return value as T;
}

function parseFilters(params: URLSearchParams): Filters | { error: string } {
  const direction = parseChoice(params.get("direction"), DIRECTIONS, "direction");
  if (direction && typeof direction === "object") return direction;
  const type = parseChoice(params.get("type"), TYPES, "type");
  if (type && typeof type === "object") return type;
  const status = parseChoice(params.get("status"), STATUSES, "status");
  if (status && typeof status === "object") return status;

  const categoryParam = params.get("category_id");
  let categoryId: string | "none" | null = null;
  if (categoryParam && categoryParam !== "all") {
    if (categoryParam === "none") categoryId = "none";
    else if (!isUuid(categoryParam)) return { error: "category_id inválido." };
    else categoryId = categoryParam;
  }

  const cardParam = params.get("credit_card_id");
  if (cardParam && !isUuid(cardParam)) return { error: "credit_card_id inválido." };

  const q = params.get("q")?.trim() ?? "";
  if (q.length > 80) return { error: "q aceita no máximo 80 caracteres." };

  const limit = Number(params.get("limit") ?? "100");
  const offset = Number(params.get("offset") ?? "0");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    return { error: "limit deve ser um inteiro de 1 a 500." };
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) {
    return { error: "offset inválido." };
  }

  return {
    direction,
    type,
    status,
    categoryId,
    creditCardId: cardParam,
    q: q || null,
    limit,
    offset,
  };
}

export async function GET(request: Request) {
  try {
    const auth = await requireApiUser(request);
    if ("response" in auth) return auth.response;

    const params = new URL(request.url).searchParams;
    const period = resolvePeriod(params);
    if ("error" in period) return jsonError(400, period.error);
    const filters = parseFilters(params);
    if ("error" in filters) return jsonError(400, filters.error);
    const { limit, offset } = filters;

    interface TxQuery {
      eq(column: string, value: string): TxQuery;
      gte(column: string, value: string): TxQuery;
      lte(column: string, value: string): TxQuery;
      ilike(column: string, value: string): TxQuery;
      is(column: string, value: null): TxQuery;
      order(column: string, options: { ascending: boolean }): TxQuery;
      range(
        from: number,
        to: number
      ): PromiseLike<{ data: TxRow[] | null; error: { message: string } | null }>;
    }

    const apply = (query: TxQuery): TxQuery => {
      let next = query
        .eq("user_id", auth.user.id)
        .gte("date", period.from)
        .lte("date", period.to);
      if (filters.direction) next = next.eq("direction", filters.direction);
      if (filters.type) next = next.eq("type", filters.type);
      if (filters.status) next = next.eq("status", filters.status);
      if (filters.categoryId === "none") next = next.is("category_id", null);
      else if (filters.categoryId) next = next.eq("category_id", filters.categoryId);
      if (filters.creditCardId) next = next.eq("credit_card_id", filters.creditCardId);
      if (filters.q) next = next.ilike("description", `%${escapeLike(filters.q)}%`);
      return next;
    };

    const filtered = (columns: string) =>
      apply(
        auth.supabase.from("transactions").select(columns) as unknown as TxQuery
      );

    const [lookup, allRows, page] = await Promise.all([
      loadLookup(auth.supabase, auth.user.id),
      fetchAllRows<Pick<TxRow, "date" | "amount" | "direction" | "description" | "status" | "credit_card_id">>(
        (from, to) =>
          filtered("date,amount,direction,description,status,credit_card_id")
            .order("date", { ascending: true })
            .range(from, to)
      ),
      filtered("id,date,description,amount,direction,type,status,category_id,credit_card_id")
        .order("date", { ascending: true })
        .order("description", { ascending: true })
        .range(offset, offset + limit - 1),
    ]);

    if (page.error) throw new Error(page.error.message);
    const pageRows = (page.data ?? []) as TxRow[];
    const ledger: LedgerRow[] = allRows.map((row) => ({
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
    const summary = buildPeriodSummary(ledger);

    return json({
      period,
      count: summary.count,
      limit,
      offset,
      income: summary.income,
      expense: summary.expense,
      balance: summary.balance,
      transactions: pageRows.map((row) => ({
        id: row.id,
        date: row.date,
        description: row.description,
        amount: toMoney(row.amount),
        direction: row.direction,
        type: row.type,
        status: row.status,
        category_id: row.category_id,
        category_name: row.category_id
          ? lookup.categories.get(row.category_id) ?? null
          : null,
        credit_card_id: row.credit_card_id,
        credit_card_name: row.credit_card_id
          ? lookup.cards.get(row.credit_card_id) ?? null
          : null,
      })),
    });
  } catch (error) {
    console.error("api transactions", error instanceof Error ? error.message : "erro");
    return jsonError(500, "Não foi possível ler as transações.");
  }
}
