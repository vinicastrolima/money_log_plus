import { aggregateByDueDate } from "@/lib/cards";
import type {
  CardInvoicePrepayment,
  CardPurchase,
  CardSubscription,
  CreditCard,
} from "@/lib/types";
import { toMoney } from "./money";

export interface InvoiceLineView {
  description: string;
  amount: number;
  installment: string | null;
  subscription: boolean;
}

export interface InvoiceView {
  due_date: string;
  gross: number;
  prepaid: number;
  net: number;
  lines: InvoiceLineView[];
  prepayments: Array<{ description: string; amount: number; payment_date: string }>;
}

export function invoicesInPeriod(
  card: CreditCard,
  purchases: CardPurchase[],
  subscriptions: CardSubscription[],
  prepayments: CardInvoicePrepayment[],
  from: string,
  to: string
): InvoiceView[] {
  const ownPurchases = purchases.filter((purchase) => purchase.credit_card_id === card.id);
  const ownSubscriptions = subscriptions.filter(
    (subscription) => subscription.credit_card_id === card.id
  );
  const ownPrepayments = prepayments.filter(
    (prepayment) => prepayment.credit_card_id === card.id
  );

  return aggregateByDueDate(ownPurchases, card, ownSubscriptions, ownPrepayments)
    .filter((invoice) => invoice.dueDate >= from && invoice.dueDate <= to)
    .map((invoice) => ({
      due_date: invoice.dueDate,
      gross: toMoney(invoice.grossTotal),
      prepaid: toMoney(invoice.prepaidTotal),
      net: toMoney(invoice.total),
      lines: invoice.lines
        .map((line) => ({
          description: line.purchaseDescription,
          amount: toMoney(line.amount),
          installment: line.isSubscription
            ? null
            : `${line.installmentNumber}/${line.installmentsTotal}`,
          subscription: Boolean(line.isSubscription),
        }))
        .sort((a, b) => b.amount - a.amount),
      prepayments: ownPrepayments
        .filter((prepayment) => prepayment.invoice_due_date.slice(0, 10) === invoice.dueDate)
        .map((prepayment) => ({
          description: prepayment.description,
          amount: toMoney(prepayment.amount),
          payment_date: prepayment.payment_date.slice(0, 10),
        })),
    }));
}
