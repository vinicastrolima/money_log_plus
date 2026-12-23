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
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Calendário"
        description="Selecione um dia para consultar ou adicionar transações."
        actions={
          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:flex-nowrap">
            <HideValuesToggle />
            <MonthSwitcher
              year={year}
              month0={month0}
              onChange={(y, m) => {
                setYear(y);
                setMonth0(m);
              }}
            />
          </div>
        }
      />

      <div className="card overflow-hidden">
        <div className="grid grid-cols-7 border-b border-border bg-surface">
          {WEEKDAYS_PT.map((weekday) => (
            <div
              key={weekday}
              className="py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-muted sm:text-xs"
            >
              {weekday}
            </div>
          ))}
        </div>
        <div
          className="grid grid-cols-7 gap-px bg-border"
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
                    "min-h-14 bg-surface sm:min-h-16 lg:min-h-24",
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
                  "flex min-h-14 min-w-0 flex-col items-center justify-center transition-colors hover:bg-primary-soft focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:min-h-16 lg:min-h-24 lg:items-start lg:justify-start lg:p-2.5",
                  isToday ? "bg-surface" : "bg-card"
                )}
              >
                <span className="flex w-full flex-col items-center lg:flex-row lg:justify-between">
                  <span className={cn(
                    "grid size-7 place-items-center rounded-full text-[13px] font-semibold tabular-nums",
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
        <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-3 sm:px-5">
          {loading ? (
            <span role="status" className="text-xs text-muted">Carregando calendário…</span>
          ) : (
            <div
              className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-2 text-xs text-muted sm:flex sm:flex-wrap sm:gap-x-4"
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
