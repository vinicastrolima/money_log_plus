"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { HideValuesToggle } from "@/components/hide-values-toggle";
import { MonthSwitcher } from "@/components/month-switcher";
import { TransactionModal } from "@/components/transaction-modal";
import { TransactionStatusBadge } from "@/components/transaction-status-badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { filterByMonth, summarizeMonth } from "@/lib/budget";
import { useHideValues } from "@/lib/hide-values";
import { TX_STATUS, TX_STATUS_ORDER } from "@/lib/transaction-status";
import { cn, formatCurrency, parseISODate, toISODate } from "@/lib/utils";
import type { Transaction } from "@/lib/types";

const dayLabel = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  month: "long",
  day: "numeric",
});

const initialFilters = { direction: "all", type: "all", category: "all", status: "all" };

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function selectMonth(year: number, month0: number) {
  const url = new URL(window.location.href);
  url.searchParams.set("mes", `${year}-${String(month0 + 1).padStart(2, "0")}`);
  window.history.replaceState(null, "", url);
}

export default function ListPage() {
  return (
    <React.Suspense fallback={<ListSkeleton />}>
      <TransactionList />
    </React.Suspense>
  );
}

function TransactionList() {
  const { loading, ledgerUnavailable, refresh, transactions, categories, categoryById } = useData();
  const { hidden } = useHideValues();
  const requestedMonth = useSearchParams().get("mes");
  const [today] = React.useState(() => toISODate(new Date()));
  const period = requestedMonth && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(requestedMonth)
    ? requestedMonth
    : today.slice(0, 7);
  const year = Number(period.slice(0, 4));
  const month0 = Number(period.slice(5)) - 1;
  const [expanded, setExpanded] = React.useState(false);
  const [filters, setFilters] = React.useState(initialFilters);
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState<Transaction | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);

  const filterCount = Object.values(filters).filter((value) => value !== "all").length;
  const query = normalize(search.trim());
  const narrowed = filterCount > 0 || query.length > 0;
  const filtered = React.useMemo(() => {
    return filterByMonth(transactions, year, month0).filter((t) =>
      (filters.direction === "all" || t.direction === filters.direction) &&
      (filters.type === "all" || t.type === filters.type) &&
      (filters.category === "all" || (t.category_id ?? "none") === filters.category) &&
      (filters.status === "all" || t.status === filters.status) &&
      (!query || normalize(t.description).includes(query))
    );
  }, [transactions, year, month0, filters, query]);
  const summary = summarizeMonth(filtered);

  function clearFilters() {
    setFilters(initialFilters);
    setSearch("");
  }

  function openEditor(transaction: Transaction | null) {
    setEditing(transaction);
    setModalOpen(true);
  }

  return (
    <div className="space-y-(--page-gap)">
      <PageHeader
        title="Transações"
        inlineActions
        actions={
          <>
            <HideValuesToggle className="size-11 text-muted" />
            <Button onClick={() => openEditor(null)} aria-label="Nova transação" className="px-3 sm:px-4">
              <Plus size={18} />
              <span>Nova<span className="hidden sm:inline"> transação</span></span>
            </Button>
          </>
        }
      />
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-center gap-3 sm:flex-nowrap">
          <MonthSwitcher className="max-sm:w-full" year={year} month0={month0} onChange={selectMonth} />
          <div className="flex w-full min-w-0 items-center gap-2 sm:ml-3 sm:flex-1">
            <div className="relative min-w-0 flex-1">
              <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar descrição"
                className="pl-10 sm:text-sm"
                aria-label="Buscar por descrição"
              />
            </div>
            <Button
              variant="outline"
              aria-expanded={expanded}
              aria-controls="transaction-filters"
              onClick={() => setExpanded((open) => !open)}
              className={cn("gap-1.5 px-3", (expanded || filterCount > 0) && "border-primary/30 bg-primary-soft text-primary")}
            >
              <SlidersHorizontal size={16} />
              <span className="max-[360px]:sr-only">Filtros</span>
              {filterCount > 0 && (
                <span className="grid h-5 w-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">
                  {filterCount}
                </span>
              )}
              <ChevronDown className={cn("hidden transition-transform sm:block", expanded && "rotate-180")} size={15} />
            </Button>
          </div>
        </div>

        <div id="transaction-filters" hidden={!expanded}>
          <Card className="grid grid-cols-2 gap-3 xl:grid-cols-4 [&>div]:min-w-0">
            <div>
              <Label htmlFor="direction">Movimentação</Label>
              <Select
                id="direction"
                value={filters.direction}
                onChange={(e) => setFilters({ ...filters, direction: e.target.value })}
              >
                <option value="all">Todas</option>
                <option value="in">Entradas</option>
                <option value="out">Saídas</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="type">Tipo</Label>
              <Select
                id="type"
                value={filters.type}
                onChange={(e) => setFilters({ ...filters, type: e.target.value })}
              >
                <option value="all">Todos</option>
                <option value="prevista">Previstas</option>
                <option value="diaria">Diárias</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="category">Categoria</Label>
              <Select
                id="category"
                value={filters.category}
                onChange={(e) => setFilters({ ...filters, category: e.target.value })}
              >
                <option value="all">Todas</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="none">Sem categoria</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="status">Status</Label>
              <Select
                id="status"
                value={filters.status}
                onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              >
                <option value="all">Todos</option>
                {TX_STATUS_ORDER.map((status) => (
                  <option key={status} value={status}>{TX_STATUS[status].label}</option>
                ))}
              </Select>
            </div>
          </Card>
        </div>
      </div>

      {loading ? (
        <ListSkeleton />
      ) : ledgerUnavailable ? (
        <EmptyState
          title="Não foi possível carregar as transações"
          action={<Button onClick={refresh}>Tentar novamente</Button>}
        />
      ) : (
        <>
          <Card className="grid grid-cols-2 gap-y-2 sm:grid-cols-3">
            <div className="min-w-0 pr-3">
              <p className="text-sm text-muted">Entradas</p>
              <p className="mt-1 font-semibold tabular-nums text-income [overflow-wrap:anywhere] sm:text-lg xl:text-xl">
                {formatCurrency(summary.income, hidden)}
              </p>
            </div>
            <div className="min-w-0 border-l border-border pl-3 sm:px-4 xl:px-6">
              <p className="text-sm text-muted">Saídas</p>
              <p className="mt-1 font-semibold tabular-nums text-expense [overflow-wrap:anywhere] sm:text-lg xl:text-xl">
                {formatCurrency(summary.expense, hidden)}
              </p>
            </div>
            <div className="col-span-2 flex items-center justify-between gap-2 border-t border-border pt-2 sm:col-span-1 sm:block sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0 xl:pl-6">
              <p className="shrink-0 text-sm text-muted">{narrowed ? "Saldo filtrado" : "Saldo do mês"}</p>
              <p className="min-w-0 font-semibold tabular-nums [overflow-wrap:anywhere] max-sm:text-right sm:mt-1 sm:text-lg xl:text-xl">
                {formatCurrency(summary.balance, hidden)}
              </p>
            </div>
          </Card>

          <section aria-label="Lançamentos do mês">
            <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
              <h2 className="text-sm font-semibold" aria-live="polite">
                {filtered.length} {filtered.length === 1 ? "transação" : "transações"}
              </h2>
              {narrowed && (
                <Button variant="ghost" size="sm" className="px-2 text-primary" onClick={clearFilters}>
                  Limpar filtros
                </Button>
              )}
            </div>
            {filtered.length === 0 ? (
              <EmptyState
                icon={Search}
                title={narrowed ? "Nenhuma transação encontrada" : "Nenhuma transação neste mês"}
                description={narrowed ? "Tente outra descrição ou ajuste os filtros." : undefined}
                action={!narrowed && (
                  <Button onClick={() => openEditor(null)}><Plus size={16} /> Nova transação</Button>
                )}
              />
            ) : (
              <Card className="overflow-hidden p-0">
                <ul className="divide-y divide-border">
                  {filtered.map((t, index) => {
                    const category = categoryById(t.category_id);
                    const income = t.direction === "in";
                    return (
                      <li key={t.id}>
                        {filtered[index - 1]?.date !== t.date && (
                          <h3 className="border-b border-border bg-surface px-(--panel-pad) py-2 text-xs font-semibold text-muted first-letter:uppercase sm:py-2.5">
                            <time dateTime={t.date}>{dayLabel.format(parseISODate(t.date))}</time>
                          </h3>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditor(t)}
                          className="flex w-full items-center gap-3 px-(--panel-pad) py-3.5 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 short-screen:py-2.5"
                        >
                          <span className={cn("hidden h-9 w-9 shrink-0 items-center justify-center rounded-full min-[375px]:flex",
                            income ? "bg-income-bg text-income" : "bg-expense-bg text-expense")}>
                            {income ? <ArrowUpRight size={17} /> : <ArrowDownRight size={17} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold sm:text-base">
                              {t.description || "Sem descrição"}
                            </span>
                            <span className="mt-1 block truncate text-xs text-muted">
                              {category && <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: category.color }} />}
                              {category?.name ?? "Sem categoria"}
                              {t.type === "diaria" && " · diário"}
                              {t.recurrence_id && " · recorrente"}
                            </span>
                          </span>
                          <TransactionStatusBadge status={t.status} className="hidden sm:inline-flex" />
                          <span className="flex min-w-0 max-w-[52%] flex-col items-end gap-1 sm:w-40 xl:w-44">
                            <span className={cn("text-right text-sm font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-base",
                              income ? "text-income" : "text-expense")}>
                              {income ? "+" : "−"}{formatCurrency(t.amount, hidden)}
                            </span>
                            <TransactionStatusBadge status={t.status} className="sm:hidden" />
                          </span>
                          <ChevronRight size={16} className="hidden shrink-0 text-muted sm:block" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </section>
        </>
      )}
      <TransactionModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        transaction={editing}
        defaultDate={today.startsWith(period) ? today : `${period}-01`}
      />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Carregando transações" className="space-y-(--page-gap)">
      <div className="card h-24 animate-pulse" />
      <div className="card divide-y divide-border">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex animate-pulse items-center gap-3 p-4">
            <div className="h-9 w-9 rounded-full bg-border" />
            <div className="h-4 w-2/5 rounded-full bg-border" />
            <div className="ml-auto h-5 w-20 rounded-full bg-border" />
          </div>
        ))}
      </div>
    </div>
  );
}
