import { addDays } from "date-fns";
import { cardClosingDay, invoiceDateKey, invoiceDueDateForPayment } from "./cards";
import type { CreditCard, Transaction } from "./types";
import { formatCurrency, parseISODate, toISODate } from "./utils";

export type DuePeriod = "overdue" | "today" | "upcoming";

export interface DueNotification {
  id: string;
  period: DuePeriod;
  dueDate: string;
  transaction: Transaction;
}

export function dueNotifications(
  transactions: Transaction[],
  cards: CreditCard[],
  userId: string,
  today: string
): DueNotification[] {
  const lastDay = toISODate(addDays(parseISODate(today), 3));
  const byCard = new Map(cards.filter(c => c.user_id === userId).map(c => [c.id, c]));
  const items = new Map<string, DueNotification>();
  const paid = new Set<string>();

  for (const tx of transactions) {
    if (tx.user_id !== userId) continue;
    const cardId = tx.direction === "out" ? tx.credit_card_id : null;
    if (!cardId && tx.status === "concluido") continue;
    const card = cardId && byCard.get(cardId);
    const date = invoiceDateKey(tx.date);
    const dueDate = card
      ? toISODate(invoiceDueDateForPayment(date, card.due_day, cardClosingDay(card)))
      : date;

    // A sincronização pode recriar o lançamento sem alterar a fatura.
    const key = cardId ? `card:${cardId}:${dueDate}` : `tx:${tx.id}:${dueDate}`;
    if (tx.status === "concluido") {
      paid.add(key);
      items.delete(key);
      continue;
    }
    if (paid.has(key) || items.get(key)?.period === "overdue") continue;
    const overdue = tx.status === "atrasado" || dueDate < today;
    if (!overdue && dueDate > lastDay) continue;
    const period = overdue ? "overdue" : dueDate === today ? "today" : "upcoming";
    items.set(key, { id: `${key}:${period}`, period, dueDate, transaction: tx });
  }

  const priority = { overdue: 0, today: 1, upcoming: 2 };
  return [...items.values()].sort((a, b) =>
    priority[a.period] - priority[b.period] || a.dueDate.localeCompare(b.dueDate)
  );
}

export function notificationDetails(tx: Transaction, hidden: boolean) {
  const kind = tx.direction === "in" ? "Receita" : tx.credit_card_id ? "Fatura" : "Despesa";
  return {
    title: hidden ? kind : tx.credit_card_id ? `Fatura · ${tx.description}` : tx.description,
    amount: formatCurrency(tx.amount, hidden),
  };
}

export interface NotificationState {
  read: string[];
  sent: string[];
  enabled: boolean;
  inviteDismissed: boolean;
}

export function notificationStorageKey(userId: string) {
  return `money-log:notifications:${userId}`;
}

export function parseNotificationState(raw: string | null): NotificationState {
  const ids = (list: unknown) =>
    Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
  try {
    const saved = raw && JSON.parse(raw);
    return {
      read: ids(saved?.read), sent: ids(saved?.sent),
      enabled: saved?.enabled === true, inviteDismissed: saved?.inviteDismissed === true,
    };
  } catch {
    return { read: [], sent: [], enabled: false, inviteDismissed: false };
  }
}

export function notificationAccess(device: {
  secure: boolean;
  userAgent: string;
  maxTouchPoints: number;
  standalone: boolean;
  permission?: NotificationPermission;
}) {
  if (!device.secure) return "insecure";
  const ios = /iPad|iPhone|iPod/.test(device.userAgent)
    || (/Macintosh/.test(device.userAgent) && device.maxTouchPoints > 1);
  if (ios && !device.standalone) return "install-ios";
  if (ios && !device.permission) return "unsupported-ios";
  if (ios && device.permission === "denied") return "denied-ios";
  return device.permission ?? "unsupported";
}

export function shouldInvite(
  state: NotificationState,
  access: ReturnType<typeof notificationAccess>,
) {
  if (state.inviteDismissed) return false;
  return access === "install-ios" || access === "default"
    || (access === "granted" && !state.enabled);
}

export function pendingDeviceAlerts(state: NotificationState, active: string[]) {
  if (!state.enabled) return [];
  const seen = new Set([...state.read, ...state.sent]);
  return active.filter(id => !seen.has(id));
}

/** Guarda apenas IDs de avisos e preferências de leitura e envio. */
export function updateNotificationState(
  state: NotificationState,
  active: string[] | null,
  changes: Partial<NotificationState>
): NotificationState {
  // Preferências podem mudar antes de os vencimentos carregarem.
  const keep = active === null ? null : new Set(active);
  const merge = (previous: string[], added: string[] = []) =>
    [...new Set([...previous, ...added])].filter(id => !keep || keep.has(id));
  return {
    read: merge(state.read, changes.read),
    sent: merge(state.sent, changes.sent),
    enabled: changes.enabled ?? state.enabled,
    inviteDismissed: changes.inviteDismissed ?? state.inviteDismissed,
  };
}
