"use client";

import * as React from "react";
import { Plus, ArrowUpRight, ArrowDownRight, CalendarDays } from "lucide-react";
import { useData } from "@/components/data-provider";
import { HideValuesToggle } from "@/components/hide-values-toggle";
import { MonthSwitcher } from "@/components/month-switcher";
import { TransactionModal } from "@/components/transaction-modal";
import { TransactionStatusBadge } from "@/components/transaction-status-badge";
import { dominantStatus, TX_STATUS, TX_STATUS_ORDER } from "@/lib/transaction-status";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { filterByMonth } from "@/lib/budget";
import { useHideValues } from "@/lib/hide-values";
import {
  daysInMonth,
  formatCurrency,
  parseISODate,
  toISODate,
  WEEKDAYS_PT,
  formatDateBR,
  cn,
} from "@/lib/utils";
import type { Transaction, TxStatus } from "@/lib/types";

interface DayAgg {
  income: number;
  expense: number;
  daily: boolean;
  txs: Transaction[];
}

export default function CalendarPage() {
  const { loading, transactions, categoryById } = useData();
  const { hidden: hideValues } = useHideValues();
  const now = new Date();
  const [year, setYear] = React.useState(now.getFullYear());
  const [month0, setMonth0] = React.useState(now.getMonth());

  const [selectedDate, setSelectedDate] = React.useState<string | null>(null);
  const [txModalOpen, setTxModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Transaction | null>(null);

  const monthTxs = React.useMemo(
    () => filterByMonth(transactions, year, month0),
    [transactions, year, month0]
  );

  const byDay = React.useMemo(() => {
    const map = new Map<number, DayAgg>();
    for (const t of monthTxs) {
      const day = parseISODate(t.date).getDate();
      const agg =
        map.get(day) ?? { income: 0, expense: 0, daily: false, txs: [] };
      if (t.direction === "in") agg.income += t.amount;
      else {
        agg.expense += t.amount;
        if (t.type === "diaria") agg.daily = true;
      }
      agg.txs.push(t);
      map.set(day, agg);
    }
    return map;
  }, [monthTxs]);

  const totalDays = daysInMonth(year, month0);
  const firstWeekday = new Date(year, month0, 1).getDay();
  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const todayStr = toISODate(now);
  const selectedAgg = selectedDate
    ? byDay.get(parseISODate(selectedDate).getDate())
    : undefined;

  return (
    <div className="flex grow flex-col gap-(--page-gap) max-sm:short-screen:gap-2 lg:landscape:max-h-[56rem]">
      <PageHeader
        title="Calendário"
        description="Selecione um dia para ver ou adicionar transações."
        className="gap-3 [@media(height<44rem)]:[&_p]:sr-only max-sm:short-screen:[&>div:first-child]:sr-only"
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <MonthSwitcher
              className="max-sm:flex-1"
              year={year}
              month0={month0}
              onChange={(y, m) => {
                setYear(y);
                setMonth0(m);
              }}
            />
            <HideValuesToggle className="max-sm:size-11" />
          </div>
        }
      />

      <div className="card flex grow shrink-0 flex-col overflow-hidden">
        <div className="grid grid-cols-7 border-b border-border bg-surface">
          {WEEKDAYS_PT.map((weekday) => (
            <div
              key={weekday}
              className="py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-muted max-sm:short-screen:py-2 sm:py-3 sm:text-xs"
            >
              {weekday}
            </div>
          ))}
        </div>
        <div
          className="grid grow auto-rows-[minmax(2.75rem,1fr)] grid-cols-7 gap-px bg-border md:auto-rows-[minmax(4rem,1fr)] lg:auto-rows-[minmax(6rem,1fr)]"
          role="group"
          aria-label="Dias do mês"
          aria-busy={loading}
        >
          {cells.map((day, i) => {
            if (day === null || loading) {
              return (
                <div
                  key={i}
                  className={cn(
                    "bg-surface",
                    loading && "motion-safe:animate-pulse"
                  )}
                />
              );
            }
            const iso = toISODate(new Date(year, month0, day));
            const agg = byDay.get(day);
            const isToday = iso === todayStr;
            const status = agg && dominantStatus(agg.txs.map((t) => t.status));
            const count = agg?.txs.length ?? 0;

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDate(iso)}
                aria-haspopup="dialog"
                aria-label={[
                  formatDateBR(iso),
                  count === 1 ? "1 transação" : count ? `${count} transações` : "sem transações",
                  status && TX_STATUS[status].label,
                  agg?.daily && "com gasto diário",
                ].filter(Boolean).join(", ")}
                aria-current={isToday ? "date" : undefined}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center transition-colors hover:bg-primary-soft focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary lg:items-start lg:justify-start lg:p-2.5",
                  isToday ? "bg-surface" : "bg-card"
                )}
              >
                <span className="flex w-full flex-col items-center lg:flex-row lg:justify-between">
                  <span className={cn(
                    "grid size-7 place-items-center rounded-full text-sm font-semibold tabular-nums lg:text-[13px]",
                    isToday && "bg-primary text-primary-foreground"
                  )}>
                    {day}
                  </span>
                  <span className="flex h-3.5 items-center gap-1.5 lg:pr-1" aria-hidden>
                    {status && <DayMarker kind={status} />}
                    {agg?.daily && <DayMarker kind="daily" />}
                  </span>
                </span>
                {agg && (
                  <span className="mt-1 hidden w-full space-y-1 pl-1.5 text-left text-xs font-semibold tabular-nums lg:block">
                    {agg.income > 0 && (
                      <span className="block truncate text-income">+{formatCurrency(agg.income, hideValues)}</span>
                    )}
                    {agg.expense > 0 && (
                      <span className="block truncate text-expense">−{formatCurrency(agg.expense, hideValues)}</span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2.5 sm:px-5 sm:py-3">
          {loading ? (
            <span role="status" className="text-xs text-muted">Carregando calendário…</span>
          ) : (
            <div
              className="grid min-w-0 grid-cols-[auto_auto] gap-x-3 gap-y-2 text-xs text-muted max-[359px]:gap-x-1.5 max-[359px]:text-[11px] sm:flex sm:flex-wrap sm:gap-x-4"
              role="group"
              aria-label="Legenda do calendário"
            >
              {TX_STATUS_ORDER.map((status) => (
                <span key={status} className="flex items-center gap-1.5">
                  <DayMarker kind={status} /> {TX_STATUS[status].label}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <DayMarker kind="daily" /> Gasto diário
              </span>
            </div>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            aria-haspopup="dialog"
            onClick={() => {
              const today = new Date();
              setYear(today.getFullYear());
              setMonth0(today.getMonth());
              setSelectedDate(toISODate(today));
            }}
          >
            <CalendarDays size={15} aria-hidden /> Hoje
          </Button>
        </div>
      </div>

      {/* Modal do dia */}
      <Modal
        open={!!selectedDate}
        inactive={txModalOpen}
        onClose={() => setSelectedDate(null)}
        title={selectedDate ? formatDateBR(selectedDate) : ""}
      >
        <div className="space-y-3">
          {selectedAgg && selectedAgg.txs.length > 0 ? (
            <>
              <dl className="grid grid-cols-2 gap-3 rounded-xl bg-surface px-4 py-3 text-sm text-muted">
                <div>
                  <dt>Entradas</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-income [overflow-wrap:anywhere] sm:text-base">
                    {formatCurrency(selectedAgg.income, hideValues)}
                  </dd>
                </div>
                <div>
                  <dt>Saídas</dt>
                  <dd className="mt-1 font-semibold tabular-nums text-expense [overflow-wrap:anywhere] sm:text-base">
                    {formatCurrency(selectedAgg.expense, hideValues)}
                  </dd>
                </div>
              </dl>
              <ul className="divide-y divide-border">
                {selectedAgg.txs.map((t) => {
                  const cat = categoryById(t.category_id);
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => {
                          setEditing(t);
                          setTxModalOpen(true);
                        }}
                        className="grid w-full grid-cols-[32px_minmax(0,1fr)_fit-content(46%)] items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:flex"
                      >
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                            t.direction === "in"
                              ? "bg-income-bg text-income"
                              : "bg-expense-bg text-expense"
                          }`}
                        >
                          {t.direction === "in" ? (
                            <ArrowUpRight size={16} />
                          ) : (
                            <ArrowDownRight size={16} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {t.description}
                          </p>
                          <p className="truncate text-xs text-muted">
                            {cat ? cat.name : "Sem categoria"}
                            {t.type === "diaria" ? " · diário" : ""}
                            {t.recurrence_id ? " · recorrente" : ""}
                          </p>
                        </div>
                        <div className="flex min-w-0 flex-col items-end gap-1">
                          <span
                            className={`text-right text-sm font-semibold tabular-nums [overflow-wrap:anywhere] ${
                              t.direction === "in" ? "text-income" : "text-expense"
                            }`}
                          >
                            {t.direction === "in" ? "+" : "−"}
                            {formatCurrency(t.amount, hideValues)}
                          </span>
                          <TransactionStatusBadge status={t.status} />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="Nenhuma transação neste dia"
              description="Adicione uma movimentação para acompanhar este dia no calendário."
              className="py-5"
            />
          )}

          <Button
            className="w-full"
            type="button"
            aria-haspopup="dialog"
            onClick={() => {
              setEditing(null);
              setTxModalOpen(true);
            }}
          >
            <Plus size={18} /> Adicionar neste dia
          </Button>
        </div>
      </Modal>

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        transaction={editing}
        defaultDate={selectedDate ?? undefined}
      />
    </div>
  );
}

// Formas diferentes permitem ler a legenda mesmo sem distinguir as cores.
const markers = {
  concluido: "size-2 rounded-full bg-income",
  pendente: "size-2.5 rounded-full border-2 border-warning",
  atrasado: "size-2 rotate-45 rounded-[1px] bg-expense",
  daily: "h-1 w-2.5 rounded-full bg-muted",
};

function DayMarker({ kind }: { kind: TxStatus | "daily" }) {
  return <span aria-hidden className={cn("shrink-0", markers[kind])} />;
}
