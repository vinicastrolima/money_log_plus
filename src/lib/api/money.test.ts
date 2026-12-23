import { describe, expect, it } from "vitest";
import { summarizeMonth } from "@/lib/budget";
import { makeTransaction } from "@/lib/test-fixtures";
import { buildPeriodSummary, toMoney } from "./money";

describe("toMoney", () => {
  it("arredonda string e número para centavos", () => {
    expect(toMoney("1325.4")).toBe(1325.4);
    expect(toMoney(10.005)).toBe(10.01);
    expect(toMoney("abc")).toBe(0);
  });
});

describe("buildPeriodSummary", () => {
  it("bate com o saldo da Lista e separa a fatura do cartão", () => {
    const rows = [
      {
        date: "2026-12-16",
        amount: 10920,
        direction: "in" as const,
        description: "Salário",
        creditCardId: null,
      },
      {
        date: "2026-12-10",
        amount: 8675.46,
        direction: "out" as const,
        description: "C6 Bank",
        status: "pendente",
        creditCardId: "c6",
        creditCardName: "C6 Bank",
      },
      {
        date: "2026-12-08",
        amount: 1500,
        direction: "out" as const,
        description: "Sam`s Clube",
        status: "pendente",
        creditCardId: "sams",
        creditCardName: "Sam`s Clube",
      },
    ];
    const summary = buildPeriodSummary(rows);
    const expected = summarizeMonth(
      rows.map((row) => makeTransaction({ amount: row.amount, direction: row.direction }))
    );

    expect(summary.income).toBe(toMoney(expected.income));
    expect(summary.expense).toBe(toMoney(expected.expense));
    expect(summary.balance).toBe(toMoney(expected.balance));
    expect(summary.balance).toBe(744.54);
    expect(summary.card_charges.map((charge) => charge.amount)).toEqual([1500, 8675.46]);
  });
});
