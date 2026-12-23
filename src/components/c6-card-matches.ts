import { splitInstallments } from "@/lib/cards";
import type { CardEntry } from "@/lib/pluggy/card";
import type { CardPurchase } from "@/lib/types";

export function inCardHistory(entry: CardEntry) {
  return entry.decision === "ignore" || (!entry.decision && entry.reason === "baseline");
}

export function needsCardReview(entry: CardEntry) {
  return !inCardHistory(entry) && (!entry.decision || entry.reason === "changed");
}

export function cardAmount(value: string) {
  const raw = value.trim();
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(raw)) return Number(raw.replaceAll(".", "").replace(",", "."));
  return /^\d+(?:[.,]\d{1,2})?$/.test(raw) ? Number(raw.replace(",", ".")) : NaN;
}

const cents = (value: number) => Math.round(value * 100);

// Mantenha a validação alinhada à função review_pluggy_card do banco.
export function canAdjustCount(entry: CardEntry) {
  return entry.reason === "uncertain" || entry.reason === "baseline" || entry.reason === "changed";
}

export function matchesCardTotal(entry: CardEntry, total: number, count: number) {
  if (entry.installment !== 1 || !Number.isInteger(count) || count < 1 || count > 48 ||
      !Number.isFinite(total) || cents(total) < count || total >= 1e12) return false;
  if (!canAdjustCount(entry) && count !== entry.installments) return false;
  return total === entry.total_amount || total === entry.amount ||
    Math.abs(cents(total) - cents(entry.amount) * count) <= count;
}

// Sugestões apenas. Duas compras do mesmo valor podem ser distintas, e o
// lançamento manual pode ter menos parcelas se o usuário cadastrou só o saldo.
export function cardCandidates(entry: CardEntry, purchases: CardPurchase[], cardId: string | null) {
  const suggestions: CardPurchase[] = [];
  const others: CardPurchase[] = [];
  const line = cents(entry.amount);
  for (const p of purchases) {
    if (p.credit_card_id !== cardId) continue;
    const total = cents(p.total_amount);
    const sameTotal = total === line || (entry.total_amount != null && cents(entry.total_amount) === total);
    const samePayment = p.installments > 1 && splitInstallments(p.total_amount, p.installments)
      .some(value => Math.abs(cents(value) - line) <= 1);
    if (sameTotal || samePayment) suggestions.push(p);
    else others.push(p);
  }
  const distance = (p: CardPurchase) => Math.abs(Date.parse(p.purchase_date) - Date.parse(entry.date));
  suggestions.sort((a, b) => distance(a) - distance(b));
  return { suggestions, others };
}
