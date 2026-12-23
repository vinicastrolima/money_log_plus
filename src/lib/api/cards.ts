import type { SupabaseClient } from "@supabase/supabase-js";
import { invoicesInPeriod, type InvoiceView } from "@/lib/api/invoices";
import { toMoney } from "@/lib/api/money";
import { fetchAllRows } from "@/lib/api/query";
import type { Period } from "@/lib/api/period";
import type {
  CardInvoicePrepayment,
  CardPurchase,
  CardSubscription,
  CreditCard,
  TxStatus,
} from "@/lib/types";

interface CalendarRow {
  date: string;
  description: string;
  amount: unknown;
  status: TxStatus;
  credit_card_id: string;
}

export interface CardBundle {
  cards: CreditCard[];
  purchases: CardPurchase[];
  subscriptions: CardSubscription[];
  prepayments: CardInvoicePrepayment[];
  calendar: CalendarRow[];
}

function moneyCard(card: CreditCard): CreditCard {
  return {
    ...card,
    credit_limit: card.credit_limit == null ? null : toMoney(card.credit_limit),
  };
}

export async function loadCardBundle(
  supabase: SupabaseClient,
  userId: string,
  period: Period
): Promise<CardBundle> {
  const [cards, purchases, subscriptions, prepayments, calendar] = await Promise.all([
    fetchAllRows<CreditCard>((from, to) =>
      supabase
        .from("credit_cards")
        .select("id,user_id,name,due_day,closing_day,color_start,color_end,credit_limit,created_at")
        .eq("user_id", userId)
        .order("name")
        .range(from, to)
    ),
    fetchAllRows<CardPurchase>((from, to) =>
      supabase
        .from("card_purchases")
        .select("id,user_id,credit_card_id,description,total_amount,installments,purchase_date,category_id,created_at")
        .eq("user_id", userId)
        .order("purchase_date")
        .range(from, to)
    ),
    fetchAllRows<CardSubscription>((from, to) =>
      supabase
        .from("card_subscriptions")
        .select("id,user_id,credit_card_id,description,amount,category_id,start_date,active,created_at")
        .eq("user_id", userId)
        .order("description")
        .range(from, to)
    ),
    fetchAllRows<CardInvoicePrepayment>((from, to) =>
      supabase
        .from("card_invoice_prepayments")
        .select("id,user_id,credit_card_id,invoice_due_date,amount,payment_date,description,created_at")
        .eq("user_id", userId)
        .order("invoice_due_date")
        .range(from, to)
    ),
    fetchAllRows<CalendarRow>((from, to) =>
      supabase
        .from("transactions")
        .select("date,description,amount,status,credit_card_id")
        .eq("user_id", userId)
        .not("credit_card_id", "is", null)
        .gte("date", period.from)
        .lte("date", period.to)
        .order("date")
        .range(from, to)
    ),
  ]);

  return {
    cards: cards.map(moneyCard),
    purchases: purchases.map((purchase) => ({
      ...purchase,
      total_amount: toMoney(purchase.total_amount),
      installments: Number(purchase.installments),
    })),
    subscriptions: subscriptions.map((subscription) => ({
      ...subscription,
      amount: toMoney(subscription.amount),
      active: Boolean(subscription.active),
    })),
    prepayments: prepayments.map((prepayment) => ({
      ...prepayment,
      amount: toMoney(prepayment.amount),
      invoice_due_date: prepayment.invoice_due_date.slice(0, 10),
      payment_date: prepayment.payment_date.slice(0, 10),
    })),
    calendar: calendar.map((row) => ({
      ...row,
      amount: toMoney(row.amount),
      date: row.date.slice(0, 10),
    })),
  };
}

export function presentCard(card: CreditCard, bundle: CardBundle, period: Period) {
  const invoices = invoicesInPeriod(
    card,
    bundle.purchases,
    bundle.subscriptions,
    bundle.prepayments,
    period.from,
    period.to
  );
  const charges = bundle.calendar.filter((row) => row.credit_card_id === card.id);
  const matchedDates = new Set(invoices.map((invoice) => invoice.due_date));

  return {
    id: card.id,
    name: card.name,
    due_day: card.due_day,
    closing_day: card.closing_day ?? null,
    credit_limit: card.credit_limit ?? null,
    invoices: invoices.map((invoice) => withCalendar(invoice, charges)),
    calendar_outside_invoice: charges
      .filter((charge) => !matchedDates.has(charge.date))
      .map(presentCharge),
  };
}

function presentCharge(charge: CalendarRow) {
  return {
    date: charge.date,
    description: charge.description,
    amount: toMoney(charge.amount),
    status: charge.status,
  };
}

function withCalendar(invoice: InvoiceView, charges: CalendarRow[]) {
  const matched = charges.filter((charge) => charge.date === invoice.due_date);
  const calendarAmount = matched.reduce((sum, charge) => sum + toMoney(charge.amount), 0);
  return {
    ...invoice,
    calendar_amount: matched.length ? toMoney(calendarAmount) : null,
    calendar: matched.map(presentCharge),
  };
}
