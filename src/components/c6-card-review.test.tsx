import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CardEntry, CardFeed } from "@/lib/pluggy/card";
import type { CardPurchase } from "@/lib/types";
import { cardAmount, cardCandidates, matchesCardTotal } from "./c6-card-matches";
import { C6CardPanel } from "./c6-card-panel";
import { C6CardReview } from "./c6-card-review";

vi.mock("@/components/data-provider", () => ({
  useData: () => ({ cardPurchases: [manual], categories: [] }),
}));
vi.mock("@/lib/hide-values", () => ({ useHideValues: () => ({ hidden: true }) }));
vi.mock("@/components/ui/modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => children,
}));

const manual: CardPurchase = {
  id: "existing", user_id: "test", description: "Compra manual", credit_card_id: "c6",
  purchase_date: "2026-01-02", total_amount: 300.05, installments: 3, category_id: null,
  created_at: "2026-01-02T08:00:00Z",
};
const entry: CardEntry = {
  id: "line", date: "2026-01-03", description: "Loja teste", amount: 100.03, total_amount: null,
  installments: 3, installment: 3, status: "PENDING", decision: null, purchase_id: null,
  reason: "installment", updated_at: "2026-03-10T15:00:00Z",
};

describe("Revisão das compras do C6", () => {
  it("sugere o total e valores de parcela, inclusive a última, sem misturar cartões", () => {
    const total = { ...manual, id: "full", total_amount: 777, installments: 1, purchase_date: "2025-12-10" };
    const other = { ...manual, id: "other", total_amount: 12 };
    const items = [total, other, manual, { ...manual, credit_card_id: "other" }];
    expect(cardCandidates({ ...entry, total_amount: 777 }, items, "c6")).toEqual({
      suggestions: [manual, total], others: [other],
    });
    expect(cardCandidates(entry, items, null)).toEqual({ suggestions: [], others: [] });
  });

  it("distingue centavos do separador de milhar e rejeita valores imprecisos", () => {
    expect(cardAmount("1.234,56")).toBe(1234.56);
    expect(cardAmount("1234.56")).toBe(1234.56);
    expect(cardAmount("1234,5")).toBe(1234.5);
    for (const value of ["1,234", "2.001", "-1", "12e2", ""]) expect(cardAmount(value)).toBeNaN();
  });

  it("valida o plano completo antes de habilitar a importação", () => {
    const first = { ...entry, installment: 1, amount: 100.01, reason: "duplicate" };
    expect(matchesCardTotal(first, 300.05, 3)).toBe(true);
    expect(matchesCardTotal(first, 300.07, 3)).toBe(false);
    expect(matchesCardTotal(first, 400.04, 4)).toBe(false);
    expect(matchesCardTotal({ ...first, reason: "uncertain" }, 400.04, 4)).toBe(true);
    expect(matchesCardTotal({ ...first, reason: "uncertain" }, 4900.49, 49)).toBe(false);
    expect(matchesCardTotal(entry, 300.09, 3)).toBe(false);
  });

  it("mostra uma parcela posterior como sugestão, sem pré-selecionar ou permitir uma nova compra", () => {
    const html = renderToStaticMarkup(<C6CardReview entry={entry} cardId="c6"
      busy={false} error="" save={vi.fn()} close={vi.fn()} />);
    expect(html).toContain("Compra manual");
    expect(html).toContain("Pendente no banco");
    expect(html).not.toMatch(/100,03|300,05|Confirmar vínculo|É uma nova compra|Importar compra/);
  });

  it("oferece a categoria da compra vinculada sem abrir outro fluxo de importação", () => {
    const linked = { ...entry, purchase_id: manual.id, decision: "link" as const, reason: "changed" };
    const html = renderToStaticMarkup(<C6CardReview entry={linked} cardId="c6"
      busy={false} error="" save={vi.fn()} close={vi.fn()} />);
    expect(html).toContain("Salvar categoria");
    expect(html).toContain("A cobrança mudou ou deixou de aparecer");
    expect(html).toContain("O registro original foi preservado");
    expect(html).not.toMatch(/Ignorar|É uma nova compra|100,03|300,05/);
  });

  it("exibe as novidades sem revelar valores nem misturar a primeira consulta e compras ignoradas", () => {
    const feed: CardFeed = {
      cardId: "c6", status: "ok", updatedAt: null, syncedAt: entry.updated_at,
      entries: [
        entry,
        { ...entry, id: "other", reason: "baseline", description: "Histórica" },
        { ...entry, id: "ignored", decision: "ignore", description: "Repetida" },
      ],
    };
    const html = renderToStaticMarkup(<C6CardPanel feed={feed} disabled={false} open={vi.fn()} />);
    expect(html).toContain("A revisar (1)");
    expect(html).toContain("Loja teste");
    expect(html).not.toMatch(/Histórica|Repetida|100,03/);
  });
});
