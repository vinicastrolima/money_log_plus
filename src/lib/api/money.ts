import { summarizeMonth } from "@/lib/budget";
import type { Direction, Transaction } from "@/lib/types";

export function toMoney(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100) / 100;
}

export interface LedgerRow {
  date: string;
  amount: number;
  direction: Direction;
  description?: string | null;
  status?: string | null;
  creditCardId?: string | null;
  creditCardName?: string | null;
}

export interface MonthTotal {
  month: string;
  income: number;
  expense: number;
  balance: number;
  count: number;
}

export interface CardCharge {
  date: string;
  credit_card_id: string;
  name: string | null;
  description: string | null;
  amount: number;
  status: string | null;
}

export interface PeriodSummary {
  income: number;
  expense: number;
  balance: number;
  count: number;
  by_month: MonthTotal[];
  card_charges: CardCharge[];
}

function totals(rows: LedgerRow[]) {
  const summary = summarizeMonth(
    rows.map(
      (row) =>
        ({
          amount: row.amount,
          direction: row.direction,
        }) as Transaction
    )
  );
  return {
    income: toMoney(summary.income),
    expense: toMoney(summary.expense),
    balance: toMoney(summary.balance),
    count: rows.length,
  };
}

/** Mesmos totais da Lista e do Painel: entradas, saídas e saldo. */
export function buildPeriodSummary(rows: LedgerRow[]): PeriodSummary {
  const byMonth = new Map<string, LedgerRow[]>();
  const cardCharges: CardCharge[] = [];

  for (const row of rows) {
    const month = row.date.slice(0, 7);
    const list = byMonth.get(month) ?? [];
    list.push(row);
    byMonth.set(month, list);
    if (row.direction === "out" && row.creditCardId) {
      cardCharges.push({
        date: row.date,
        credit_card_id: row.creditCardId,
        name: row.creditCardName ?? null,
        description: row.description ?? null,
        amount: toMoney(row.amount),
        status: row.status ?? null,
      });
    }
  }

  return {
    ...totals(rows),
    by_month: [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, monthRows]) => ({ month, ...totals(monthRows) })),
    card_charges: cardCharges.sort((a, b) =>
      a.date === b.date ? a.name?.localeCompare(b.name ?? "") ?? 0 : a.date.localeCompare(b.date)
    ),
  };
}
