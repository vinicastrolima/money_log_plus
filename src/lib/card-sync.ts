import type { SupabaseClient } from "@supabase/supabase-js";
import {
  aggregateByDueDate,
  cardClosingDay,
  invoiceDateKey,
  invoiceDueDateForPayment,
} from "./cards";
import type {
  CardInvoicePrepayment,
  CardPurchase,
  CardSubscription,
  CreditCard,
  TxStatus,
} from "./types";
import { toISODate } from "./utils";

export async function syncCreditCardTransactions(
  supabase: SupabaseClient,
  card: CreditCard,
  purchases: CardPurchase[],
  subscriptions: CardSubscription[],
  cartaoCategoryId: string,
  userId: string,
  prepayments: CardInvoicePrepayment[] = []
) {
  const today = toISODate(new Date());
  const closingDay = cardClosingDay(card);

  const { data: existing, error: existingError } = await supabase
    .from("transactions")
    .select("id, date, status")
    .eq("credit_card_id", card.id)
    .eq("user_id", userId);
  if (existingError) throw existingError;

  const preservedByDue = new Map<string, { status: TxStatus; date: string }>();
  const idsToDelete: string[] = [];
  for (const row of existing ?? []) {
    if (row.status !== "concluido" && row.status !== "pendente" && row.status !== "atrasado") {
      continue;
    }
    const dueDate = toISODate(
      invoiceDueDateForPayment(invoiceDateKey(row.date), card.due_day, closingDay)
    );
    if (dueDate < today) continue;

    const paymentDate = invoiceDateKey(row.date);
    const previous = preservedByDue.get(dueDate);
    if (
      !previous ||
      row.status === "concluido" ||
      (previous.status !== "concluido" && paymentDate >= previous.date)
    ) {
      preservedByDue.set(dueDate, { status: row.status, date: paymentDate });
    }
    idsToDelete.push(row.id);
  }

  if (idsToDelete.length > 0) {
    const { error: deleteError } = await supabase
      .from("transactions")
      .delete()
      .in("id", idsToDelete);
    if (deleteError) throw deleteError;
  }

  const aggs = aggregateByDueDate(purchases, card, subscriptions, prepayments).filter(
    (agg) => agg.dueDate >= today && agg.total > 0
  );
  if (aggs.length === 0) return;

  const rows = aggs.map((agg) => ({
    user_id: userId,
    date: preservedByDue.get(agg.dueDate)?.date ?? agg.dueDate,
    description: card.name,
    amount: Math.round(agg.total * 100) / 100,
    direction: "out" as const,
    category_id: cartaoCategoryId,
    type: "prevista" as const,
    status: preservedByDue.get(agg.dueDate)?.status ?? ("pendente" as const),
    credit_card_id: card.id,
  }));

  const { error } = await supabase.from("transactions").insert(rows);
  if (error) throw error;
}
