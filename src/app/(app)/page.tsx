"use client";

import * as React from "react";
import Link from "next/link";
import {
  Plus,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRight,
  ReceiptText,
  CreditCard,
  House,
  ShoppingBasket,
  Utensils,
  BriefcaseBusiness,
  Fuel,
  HeartPulse,
  Clapperboard,
  CircleAlert,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { MonthSwitcher } from "@/components/month-switcher";
import { BankSummary } from "@/components/bank-summary";
import { BudgetPanel } from "@/components/budget-panel";
import { MonthOverview } from "@/components/month-overview";
import { TransactionModal } from "@/components/transaction-modal";
import { TransactionStatusBadge } from "@/components/transaction-status-badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { computeDailyBudget, filterByMonth } from "@/lib/budget";
import { useHideValues } from "@/lib/hide-values";
import { formatCurrency, formatDateBR } from "@/lib/utils";
import type { Transaction } from "@/lib/types";

export default function DashboardPage() {
  const {
    loading,
    transactions,
    settings,
    categoryById,
    bankAccess,
    ledgerUnavailable,
    refresh,
  } = useData();
  const { hidden: hideValues } = useHideValues();
  const [now] = React.useState(() => new Date());
  const [year, setYear] = React.useState(now.getFullYear());
  const [month0, setMonth0] = React.useState(now.getMonth());
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Transaction | null>(null);

  const monthTxs = React.useMemo(
    () => filterByMonth(transactions, year, month0),
    [transactions, year, month0],
  );
  const budget = React.useMemo(
    () =>
      computeDailyBudget(
        monthTxs,
        year,
        month0,
        settings?.daily_target ?? 50,
        now,
      ),
    [monthTxs, year, month0, settings, now],
  );

  const recent = monthTxs.slice(0, 6);
  const period = year + "-" + String(month0 + 1).padStart(2, "0");
  const isTodayMonth = year === now.getFullYear() && month0 === now.getMonth();

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Visão geral"
        actions={
          <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:flex-nowrap">
            <MonthSwitcher
              year={year}
              month0={month0}
              onChange={(y, m) => {
                setYear(y);
                setMonth0(m);
              }}
            />
            <Button
              className="flex-1 sm:flex-none"
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              <Plus size={18} />
              <span className="sm:hidden">Nova</span>
              <span className="hidden sm:inline">Nova transação</span>
            </Button>
          </div>
        }
      />

      {loading ? (
        <DashboardSkeleton />
      ) : ledgerUnavailable ? (
        <EmptyState
          icon={CircleAlert}
          title="Não foi possível carregar o painel"
          description="Confira a conexão para atualizar os lançamentos."
          action={
            <Button onClick={() => void refresh()}>Tentar de novo</Button>
          }
        />
      ) : (
        <>
          {bankAccess === "ready" && <BankSummary />}
          <MonthOverview
            key={period}
            items={monthTxs}
            days={budget.daysInMonth}
            hidden={hideValues}
          />
          <div className="grid min-w-0 items-start gap-5 min-[1150px]:grid-cols-[minmax(0,1.9fr)_minmax(19rem,1fr)]">
            <Card className="min-w-0 overflow-hidden p-0">
              <div className="flex items-center justify-between gap-1 border-b border-border px-4 py-5 sm:px-6">
                <h2 className="font-semibold tracking-tight sm:text-lg">
                  Últimas transações
                </h2>
                <Link
                  href={"/lista?mes=" + period}
                  className="inline-flex items-center gap-1 rounded-md text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary sm:text-sm"
                >
                  Ver todas <ArrowRight size={15} />
                </Link>
              </div>
              {recent.length === 0 ? (
                <EmptyState
                  icon={ReceiptText}
                  title="Nenhuma transação neste mês"
                  description="Crie uma transação para começar a acompanhar seu resumo financeiro."
                  action={
                    <Button
                      onClick={() => {
                        setEditing(null);
                        setModalOpen(true);
                      }}
                    >
                      <Plus size={16} /> Nova transação
                    </Button>
                  }
                  className="border-0 py-10 shadow-none"
                />
              ) : (
                <ul className="divide-y divide-border">
                  {recent.map((t) => {
                    const cat = categoryById(t.category_id);
                    const Icon = t.credit_card_id
                      ? CreditCard
                      : categoryIcon(cat?.name, t.direction);
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(t);
                            setModalOpen(true);
                          }}
                          className="grid w-full grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 sm:flex sm:px-6 sm:py-3.5"
                        >
                          <div
                            className="grid size-10 shrink-0 place-items-center rounded-[.85rem] bg-surface-muted text-muted"
                            style={
                              cat
                                ? {
                                    backgroundColor:
                                      "color-mix(in srgb, " +
                                      cat.color +
                                      " 12%, var(--card))",
                                    color:
                                      "color-mix(in srgb, " +
                                      cat.color +
                                      " 70%, var(--foreground))",
                                  }
                                : undefined
                            }
                          >
                            <Icon size={18} aria-hidden />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold">
                              {t.description}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-muted">
                              {formatDateBR(t.date)}
                              {cat ? ` · ${cat.name}` : ""}
                              {t.type === "diaria" ? " · diário" : ""}
                              {t.recurrence_id ? " · recorrente" : ""}
                            </p>
                          </div>
                          <div className="hidden sm:block">
                            <TransactionStatusBadge status={t.status} />
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span
                              className={`min-w-20 text-right text-sm font-semibold tabular-nums xl:min-w-24 ${
                                t.direction === "in"
                                  ? "text-income"
                                  : "text-foreground"
                              }`}
                            >
                              {t.direction === "in" ? "+" : "−"}
                              {formatCurrency(t.amount, hideValues)}
                            </span>
                            <TransactionStatusBadge
                              status={t.status}
                              showLabel={false}
                              className="sm:hidden"
                            />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <BudgetPanel budget={budget} hideValues={hideValues} />
          </div>
        </>
      )}

      <TransactionModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        transaction={editing}
        defaultDate={isTodayMonth ? undefined : period + "-01"}
      />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Carregando painel">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {Array.from({ length: 3 }, (_, index) => (
          <div
            key={index}
            className={`card animate-pulse p-5 ${index === 0 ? "col-span-2 sm:col-span-1" : ""}`}
          >
            <div className="h-3 w-24 rounded-full bg-border" />
            <div className="mt-3 h-7 w-32 rounded-lg bg-border" />
          </div>
        ))}
      </div>
      <div className="card animate-pulse p-5">
        <div className="h-5 w-40 rounded-full bg-border" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="h-28 rounded-xl bg-border" />
          <div className="h-28 rounded-xl bg-border" />
        </div>
      </div>
      <div className="card animate-pulse p-5">
        <div className="h-5 w-44 rounded-full bg-border" />
        <div className="mt-5 space-y-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="h-12 rounded-xl bg-border" />
          ))}
        </div>
      </div>
      <span className="sr-only">Carregando...</span>
    </div>
  );
}

function categoryIcon(
  name: string | undefined,
  direction: Transaction["direction"],
) {
  switch (name?.toLowerCase()) {
    case "casa":
      return House;
    case "mercado":
      return ShoppingBasket;
    case "alimentação":
      return Utensils;
    case "carro":
      return Fuel;
    case "cartão":
      return CreditCard;
    case "salário":
      return BriefcaseBusiness;
    case "saúde":
      return HeartPulse;
    case "lazer":
      return Clapperboard;
    default:
      return direction === "in" ? ArrowDownLeft : ArrowUpRight;
  }
}
