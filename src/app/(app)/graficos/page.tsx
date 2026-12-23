"use client";

import * as React from "react";
import { ChartNoAxesColumn } from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import { useData } from "@/components/data-provider";
import { MonthSwitcher } from "@/components/month-switcher";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { filterByMonth, getExpenseByCategory, getExpenseTransactions } from "@/lib/budget";
import { daysInMonth, formatAxisCurrency, formatCurrency, parseISODate } from "@/lib/utils";

export default function ChartsPage() {
  const { loading, transactions, categories } = useData();
  const now = new Date();
  const [year, setYear] = React.useState(now.getFullYear());
  const [month0, setMonth0] = React.useState(now.getMonth());

  const monthTxs = React.useMemo(
    () => filterByMonth(transactions, year, month0),
    [transactions, year, month0]
  );

  const expenseTxs = React.useMemo(
    () => getExpenseTransactions(monthTxs),
    [monthTxs]
  );

  const byCategory = React.useMemo(
    () => getExpenseByCategory(monthTxs, categories),
    [monthTxs, categories]
  );

  // Gastos por dia (saidas)
  const byDay = React.useMemo(() => {
    const total = daysInMonth(year, month0);
    const arr = Array.from({ length: total }, (_, i) => ({
      dia: i + 1,
      Saídas: 0,
      Entradas: 0,
    }));
    for (const t of monthTxs) {
      const d = parseISODate(t.date).getDate();
      if (t.direction === "out") arr[d - 1].Saídas += t.amount;
      else arr[d - 1].Entradas += t.amount;
    }
    return arr;
  }, [monthTxs, year, month0]);

  // Prevista x diaria (apenas saidas)
  const prevVsDaily = React.useMemo(() => {
    let prevista = 0;
    let diaria = 0;
    for (const t of expenseTxs) {
      if (t.type === "diaria") diaria += t.amount;
      else prevista += t.amount;
    }
    return [
      { name: "Prevista", valor: prevista, color: "#6366f1" },
      { name: "Diária", valor: diaria, color: "#f59e0b" },
    ];
  }, [expenseTxs]);

  const totalExpense = byCategory.reduce((s, c) => s + c.total, 0);
  const hasExpenses = totalExpense > 0;

  return (
    <div className="@container/charts space-y-(--page-gap) [--chart-height:clamp(11rem,29svh,18rem)]">
      <PageHeader
        title="Gráficos"
        description="Entenda a distribuição e a evolução das suas movimentações."
        actions={
          <MonthSwitcher
            className="max-sm:w-full"
            year={year}
            month0={month0}
            onChange={(y, m) => {
              setYear(y);
              setMonth0(m);
            }}
          />
        }
      />

      {loading ? (
        <ChartsSkeleton />
      ) : !hasExpenses ? (
        <Card className="p-0">
          <EmptyState
            icon={ChartNoAxesColumn}
            title="Ainda não há dados para analisar"
            description="Registre saídas neste mês para visualizar categorias e tendências."
            className="border-0 py-12 shadow-none"
          />
        </Card>
      ) : (
        <>
          <div className="grid min-w-0 grid-cols-1 gap-(--page-gap) @2xl/charts:grid-cols-2">
            {/* Pizza por categoria */}
            <Card className="@container">
              <div className="mb-3">
                <h2 className="font-semibold">Gastos por categoria</h2>
                <p className="text-xs text-muted">Participação de cada categoria nas saídas</p>
              </div>
              <div className="grid items-center gap-3 @lg:grid-cols-[2fr_3fr]">
                <div className="h-(--chart-height) min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={byCategory}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius="90%"
                        innerRadius="52%"
                        paddingAngle={2}
                      >
                        {byCategory.map((c, i) => (
                          <Cell key={i} fill={c.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v) => formatCurrency(Number(v))}
                        contentStyle={TOOLTIP_STYLE}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="min-w-0 space-y-2">
                  {byCategory.map((c, i) => (
                    <li
                      key={i}
                      className="flex min-w-0 items-center justify-between gap-2 text-sm"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: c.color }}
                        />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="max-w-[65%] shrink-0 text-right font-medium tabular-nums [overflow-wrap:anywhere]">
                        {formatCurrency(c.total)}{" "}
                        <span className="text-muted">
                          ({Math.round((c.total / totalExpense) * 100)}%)
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>

            {/* Prevista x diaria */}
            <Card className="flex flex-col">
              <div className="mb-3">
                <h2 className="font-semibold">Prevista x diária</h2>
                <p className="text-xs text-muted">Contas planejadas comparadas aos gastos do dia a dia</p>
              </div>
              <div className="my-auto h-(--chart-height) max-h-96 min-w-0 grow">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={prevVsDaily} margin={{ left: 0, right: 8 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" fontSize={12} stroke="var(--muted)" />
                    <YAxis
                      fontSize={11}
                      stroke="var(--muted)"
                      tickFormatter={formatAxisCurrency}
                      width="auto"
                    />
                    <Tooltip
                      formatter={(v) => formatCurrency(Number(v))}
                      contentStyle={TOOLTIP_STYLE}
                    />
                    <Bar dataKey="valor" maxBarSize={100} radius={[6, 6, 0, 0]}>
                      {prevVsDaily.map((d, i) => (
                        <Cell key={i} fill={d.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Barras por dia */}
          <Card>
            <div className="mb-3">
              <h2 className="font-semibold">Movimentação por dia</h2>
              <p className="text-xs text-muted">Entradas e saídas ao longo do mês</p>
            </div>
            <div className="h-[clamp(13rem,32svh,20rem)] min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byDay} barCategoryGap="10%" barGap={1} margin={{ left: 0, right: 8 }}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="dia" fontSize={11} interval="preserveStartEnd" minTickGap={14} stroke="var(--muted)" />
                  <YAxis fontSize={11} tickFormatter={formatAxisCurrency} width="auto" stroke="var(--muted)" />
                  <Tooltip
                    formatter={(v) => formatCurrency(Number(v))}
                    labelFormatter={(l) => `Dia ${l}`}
                    contentStyle={TOOLTIP_STYLE}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Entradas" fill="var(--income)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Saídas" fill="var(--expense)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

const TOOLTIP_STYLE: React.CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 10,
  boxShadow: "0 8px 24px rgb(15 23 42 / 0.12)",
  fontSize: 12,
};

function ChartsSkeleton() {
  return (
    <div className="space-y-(--page-gap)" role="status" aria-label="Carregando gráficos">
      <div className="grid gap-(--page-gap) @2xl/charts:grid-cols-2">
        {Array.from({ length: 2 }, (_, index) => (
          <div key={index} className="card animate-pulse p-(--panel-pad)">
            <div className="h-5 w-40 rounded-full bg-border" />
            <div className="mt-2 h-3 w-56 max-w-full rounded-full bg-border" />
            <div className="mt-5 h-(--chart-height) rounded-xl bg-border" />
          </div>
        ))}
      </div>
      <div className="card animate-pulse p-(--panel-pad)">
        <div className="h-5 w-44 rounded-full bg-border" />
        <div className="mt-5 h-[clamp(13rem,32svh,20rem)] rounded-xl bg-border" />
      </div>
      <span className="sr-only">Carregando...</span>
    </div>
  );
}
