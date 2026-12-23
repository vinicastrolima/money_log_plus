import type { Direction, Transaction, TxType } from "@/lib/types";
import type { CardFeed } from "./card";

export interface BankAccount {
  balance: number;
  synced_at: string;
  updated_at: string | null;
}

export interface BankEntry {
  id: string;
  date: string;
  description: string;
  amount: number;
  direction: Direction;
  is_pix: boolean;
  decision: "link" | "import" | "ignore" | null;
  transaction_id: string | null;
}

export interface Statement {
  card?: CardFeed;
  account: BankAccount | null;
  entries: BankEntry[];
  linkedTransactionIds: string[];
  autoSyncDue: boolean;
  scheduled: boolean;
}

export type Review =
  | { action: "import"; type: TxType; category: string | null }
  | { action: "link"; target: string }
  | { action: "ignore" | "restore" };

export function statementPeriod(now: Date) {
  const to = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(now);
  const start = new Date(to + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 29);
  return { from: start.toISOString().slice(0, 10), to };
}

// Mesmo valor e direção são sugestões. Dois Pix iguais podem ser legítimos.
export function possibleMatches(entry: BankEntry, transactions: Transaction[], linked: Set<string>) {
  const distance = (t: Transaction) => Math.abs(Date.parse(t.date) - Date.parse(entry.date));
  return transactions.filter(t =>
    !linked.has(t.id) && t.direction === entry.direction &&
    t.amount === entry.amount && distance(t) <= 31 * 86400000
  ).sort((a, b) => distance(a) - distance(b));
}
