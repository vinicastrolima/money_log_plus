import type { SupabaseClient } from "@supabase/supabase-js";

const PAGE = 1000;
const MAX_ROWS = 20_000;

export async function fetchAllRows<T>(
  run: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await run(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
  throw new Error("Limite de leitura excedido.");
}

export async function loadLookup(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  categories: Map<string, string>;
  cards: Map<string, string>;
}> {
  const [categories, cards] = await Promise.all([
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase
        .from("categories")
        .select("id,name")
        .eq("user_id", userId)
        .order("name")
        .range(from, to)
    ),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase
        .from("credit_cards")
        .select("id,name")
        .eq("user_id", userId)
        .order("name")
        .range(from, to)
    ),
  ]);

  return {
    categories: new Map(categories.map((category) => [category.id, category.name])),
    cards: new Map(cards.map((card) => [card.id, card.name])),
  };
}
