import { describe, expect, it } from "vitest";
import { makeCard, makePrepayment, makePurchase } from "@/lib/test-fixtures";
import { invoicesInPeriod } from "./invoices";

describe("invoicesInPeriod", () => {
  it("coloca o ajuste de dezembro no vencimento e abate a antecipação", () => {
    const card = makeCard({
      id: "sams",
      name: "Sam`s Clube",
      due_day: 8,
      closing_day: 1,
    });
    const invoices = invoicesInPeriod(
      card,
      [
        makePurchase({
          id: "dez",
          credit_card_id: "sams",
          description: "Ajuste fatura dezembro",
          total_amount: 1500,
          installments: 1,
          purchase_date: "2026-11-15",
        }),
        makePurchase({
          id: "outro-cartao",
          credit_card_id: "c6",
          description: "Não entra",
          total_amount: 999,
          purchase_date: "2026-11-15",
        }),
      ],
      [],
      [
        makePrepayment({
          credit_card_id: "sams",
          invoice_due_date: "2026-12-08",
          amount: 200,
          description: "Antecipação",
        }),
      ],
      "2026-12-01",
      "2026-12-31"
    );

    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      due_date: "2026-12-08",
      gross: 1500,
      prepaid: 200,
      net: 1300,
    });
    expect(invoices[0].lines[0]).toMatchObject({
      description: "Ajuste fatura dezembro",
      amount: 1500,
      installment: "1/1",
      subscription: false,
    });
  });
});
