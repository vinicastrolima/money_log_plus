"use client";

import Link from "next/link";
import { EyeOff, Pencil, Target } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { DailyBudget } from "@/lib/budget";
import { cn, formatCurrency } from "@/lib/utils";

function percentageLabel(percent: number) {
  if (percent > 999) return ">999%";
  if (percent > 0 && percent < 1) return "<1%";
  return `${Math.round(percent)}%`;
}

export function BudgetPanel({
  budget,
  hideValues = false,
}: {
  budget: DailyBudget;
  hideValues?: boolean;
}) {
  const future = budget.daysElapsed === 0;
  const past = budget.daysRemaining === 0;
  // Antes de o mês começar, compare os lançamentos com a meta do mês inteiro.
  const limit = future ? budget.target * budget.daysInMonth : budget.allowedSoFar;
  const percent = limit > 0 ? (budget.spentDaily / limit) * 100 : 0;
  const over = !hideValues && budget.spentDaily > limit;
  const days = future ? budget.daysInMonth : budget.daysElapsed;
  const dailyBasis = past ? budget.daysInMonth : budget.daysRemaining;
  const amount = future ? limit : Math.abs(budget.envelope);
  let amountLabel = past ? "Sobra do mês" : "Disponível até hoje";
  if (over) amountLabel = "Acima da meta";
  if (hideValues) amountLabel = "Saldo da meta";
  if (future) amountLabel = "Meta para o mês";
  const money = (value: number) => formatCurrency(value, hideValues);

  return (
    <Card className="@container">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold tracking-tight">
          <Target size={17} className="text-primary" aria-hidden />
          Orçamento diário
        </h2>
        <Link
          href="/categorias#target"
          aria-label="Editar meta diária"
          title="Editar meta diária"
          className="-m-2 grid size-11 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-primary-soft hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Pencil size={15} aria-hidden />
        </Link>
      </div>

      <div className="mt-4 grid items-center gap-4 @lg:grid-cols-[2fr_3fr]">
        <div className="min-w-0">
          <div className="relative mx-auto grid size-[clamp(8rem,17svh,10rem)] place-items-center">
            <svg
              viewBox="0 0 120 120"
              className="absolute inset-0 size-full -rotate-90"
              fill="none"
              strokeWidth={9}
              aria-hidden
            >
              <circle cx="60" cy="60" r="54" stroke="var(--surface-strong)" />
              {!hideValues && percent > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r="54"
                  pathLength={100}
                  stroke={over ? "var(--expense)" : "var(--primary)"}
                  strokeLinecap="round"
                  strokeDasharray={100}
                  strokeDashoffset={100 - Math.min(percent, 100)}
                  className="ease-out motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700 starting:[stroke-dashoffset:100]"
                />
              )}
            </svg>
            {hideValues ? (
              <EyeOff size={24} className="text-muted" aria-label="Valores ocultos" />
            ) : (
              <p className="text-center">
                <span className="block text-[clamp(1.625rem,3.5svh,1.875rem)] font-semibold leading-tight tracking-[-0.045em] tabular-nums">
                  {limit > 0 ? percentageLabel(percent) : "—"}
                </span>
                <span className="block text-xs text-muted">
                  {limit <= 0 ? "meta zero" : future ? "planejado" : "da meta usada"}
                </span>
              </p>
            )}
          </div>

          <div className="mt-3 text-center">
            <p className={cn(
              "text-2xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]",
              over && !future && "text-expense"
            )}>
              {money(amount)}
            </p>
            <p className="mt-0.5 text-sm text-muted">{amountLabel}</p>
          </div>
        </div>
        <dl className="grid gap-2.5 border-t border-border pt-4 text-[13px] leading-5 @lg:border-t-0 @lg:border-l @lg:pt-0 @lg:pl-5">
          <Metric label="Meta diária" value={money(budget.target)} />
          {future ? (
            <Metric label="Dias do mês" value={String(days)} />
          ) : (
            <Metric
              label={`Meta acumulada · ${days} ${days === 1 ? "dia" : "dias"}`}
              value={money(limit)}
            />
          )}
          <Metric label={future ? "Gastos diários previstos" : "Gastos diários"} value={money(budget.spentDaily)} />
          <Metric
            label={past ? "Saldo médio por dia" : "Saldo por dia"}
            value={money(budget.dailyDynamic)}
            hint={`Resultado do mês dividido por ${dailyBasis} ${dailyBasis === 1 ? "dia" : "dias"}`}
          />
        </dl>
      </div>
    </Card>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted" title={hint}>{label}</dt>
      <dd className="max-w-[60%] text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}
