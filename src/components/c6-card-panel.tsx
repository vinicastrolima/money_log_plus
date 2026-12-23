"use client";

import { useMemo, useState } from "react";
import { ChevronRight, CreditCard } from "lucide-react";
import { bankTime } from "@/components/bank-summary";
import { inCardHistory, needsCardReview } from "@/components/c6-card-matches";
import { useData } from "@/components/data-provider";
import { Card } from "@/components/ui/card";
import { useHideValues } from "@/lib/hide-values";
import type { CardEntry, CardFeed } from "@/lib/pluggy/card";
import { cn, formatCurrency, formatDateBR } from "@/lib/utils";

const issues = {
  unavailable: "O cartão não apareceu na conexão. Confira no Pluggy Passport se o C6 compartilha os dados de crédito.",
  unmapped: "Confira em Cartões se há um único cartão com o nome C6 ou C6 Bank. Depois, sincronize novamente.",
  error: "A última consulta do cartão falhou. Os dados disponíveis podem estar desatualizados. Tente sincronizar novamente.",
};

export function C6CardPanel({ feed, disabled, open }: {
  feed: CardFeed;
  disabled: boolean;
  open: (entry: CardEntry) => void;
}) {
  const { hidden } = useHideValues();
  const { cardPurchases } = useData();
  const [filter, setFilter] = useState("recent");
  const byId = useMemo(() => new Map(cardPurchases
    .filter(p => p.credit_card_id === feed.cardId).map(p => [p.id, p])), [cardPurchases, feed.cardId]);
  const uncategorized = (e: CardEntry) => e.purchase_id && byId.get(e.purchase_id)?.category_id === null;
  const recent = feed.entries.filter(e => !inCardHistory(e));
  const review = recent.filter(needsCardReview);
  const category = recent.filter(uncategorized);
  const rows = filter === "history" ? feed.entries.filter(inCardHistory)
    : filter === "review" ? review : filter === "category" ? category : recent;
  const filters = [
    ["recent", "Recentes"], ["review", `A revisar (${review.length})`],
    ["category", `Sem categoria (${category.length})`], ["history", "Histórico"],
  ];
  return (
    <Card className="overflow-hidden p-0">
      <div className="space-y-3 border-b border-border p-(--panel-pad)">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-semibold"><CreditCard size={19} className="text-primary" /> Crédito C6 · 30 dias</h2>
            <p className="mt-1 text-xs text-muted">
              {filter === "history" ? "Compras anteriores e ignoradas. Você pode revisar cada item."
                : "Compras pendentes podem mudar até a confirmação do banco."}
            </p>
          </div>
          <div className="space-y-1 text-xs text-muted sm:text-right">
            {feed.updatedAt && <p>Dados de {bankTime(feed.updatedAt)}</p>}
            {feed.syncedAt && <p>Consulta em {bankTime(feed.syncedAt)}</p>}
          </div>
        </div>
        {feed.status !== "ok" && <p role="alert" className="text-sm text-expense">{issues[feed.status]}</p>}
        {feed.entries.length > 0 && (
          <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap" role="group" aria-label="Filtrar compras no crédito">
            {filters.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                className={cn("min-h-11 rounded-lg px-2 py-2 text-sm font-semibold sm:px-3",
                  filter === key ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-muted")}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {rows.length === 0 && (feed.status === "ok" || feed.entries.length > 0) && (
        <p className="p-6 text-center text-sm text-muted">{filter === "recent" && feed.entries.length
          ? "As compras anteriores e ignoradas estão em Histórico. Novas compras aparecerão aqui."
          : "Nenhuma compra nesta seleção."}</p>
      )}
      <ul className="divide-y divide-border">
        {rows.map(e => (
          <li key={e.id}>
            <button type="button" disabled={disabled} onClick={() => open(e)}
              className="flex w-full items-center gap-2 px-(--panel-pad) py-3.5 text-left enabled:hover:bg-surface sm:gap-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium sm:text-base">{e.description}</span>
                <span className="block text-xs text-muted">
                  {formatDateBR(e.date)}{e.installment > e.installments ? ` · Parcela ${e.installment}`
                    : e.installments > 1 && ` · ${e.installment}/${e.installments}`}
                  {e.status === "PENDING" && " · Pendente no banco"}
                </span>
              </span>
              <span className="min-w-0 max-w-[48%] text-right">
                <span className="block text-sm font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-base">
                  {formatCurrency(e.amount, hidden)}
                </span>
                <span className="block text-xs font-medium text-primary">
                  {e.decision === "ignore" ? "Ignorada" : e.reason === "changed" ? "Conferir alteração"
                    : uncategorized(e) ? "Categorizar" : !e.decision ? "Revisar"
                      : e.decision === "link" ? "Vinculada" : "Importada"}
                </span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
