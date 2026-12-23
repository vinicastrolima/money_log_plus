import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";
import { HideValuesToggle } from "@/components/hide-values-toggle";
import { summarizeMonth } from "@/lib/budget";
import type { Transaction } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";

function ActivityLine({ totals }: { totals: number[] }) {
  const max = Math.max(...totals);
  const points = totals.map((value, i) => [
    (i * 100) / (totals.length - 1),
    27 - (max ? (value / max) * 23 : 0),
  ]);
  const path = points.slice(1).reduce((d, [x, y], i) => {
    const [px, py] = points[i];
    const mid = (px + x) / 2;
    return d + " C " + [mid, py, mid, y, x, y].join(" ");
  }, "M 0 " + points[0][1]);

  return (
    <svg
      aria-hidden
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className="draw-line size-full overflow-visible"
    >
      <path fill="currentColor" opacity=".07" d={path + " V32 H0Z"} />
      <path
        d={path}
        stroke="currentColor"
        vectorEffect="non-scaling-stroke"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

export function MonthOverview({
  items,
  days,
  hidden,
}: {
  items: Transaction[];
  days: number;
  hidden: boolean;
}) {
  const { income, expense, balance } = summarizeMonth(items);
  return (
    <section
      aria-label="Resumo do mês"
      className="grid grid-cols-2 gap-3 sm:gap-4 @min-[39rem]/dashboard:grid-cols-[1.28fr_1fr_1fr] xl:gap-5"
    >
      <div className="@container relative isolate col-span-2 flex min-w-0 flex-col justify-between overflow-hidden rounded-[1.25rem] bg-linear-to-br from-[#391576] via-[#6028c0] to-[#9659fb] p-(--panel-pad) text-white shadow-sm @min-[39rem]/dashboard:col-span-1 xl:px-6">
        <svg
          className="absolute inset-0 -z-10 size-full"
          viewBox="0 0 400 200"
          preserveAspectRatio="none"
          aria-hidden
        >
          {Array.from({ length: 25 }, (_, i) => (
            <path
              key={i}
              d={`M${50 + i * 9} 230 C ${247 + i * 6} ${128 + i * 2} ${273 + i * 6} ${264 - i * 9} 435 ${-40 + i * 8}`}
              fill="none"
              stroke="#eacaff"
              strokeOpacity=".25"
              strokeWidth=".9"
            />
          ))}
        </svg>
        <div className="flex items-center gap-2 text-sm font-medium">
          <Wallet size={18} /> Resultado do mês
          <HideValuesToggle className="-my-2 -mr-1 ml-auto size-11 text-white/85 hover:bg-white/15 hover:text-white" />
        </div>
        <p className="my-[clamp(.75rem,2svh,1.25rem)] text-[clamp(1.5rem,10cqw,2.25rem)] leading-tight font-semibold tracking-[-.045em] tabular-nums [overflow-wrap:anywhere]">
          {formatCurrency(balance, hidden)}
        </p>
        <p className="text-xs text-white/80">Inclui lançamentos pendentes</p>
      </div>
      {(["in", "out"] as const).map((direction) => {
        const incoming = direction === "in";
        const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
        const daily = Array<number>(days).fill(0);
        for (const entry of items) {
          if (entry.direction === direction)
            daily[Number(entry.date.slice(-2)) - 1] += entry.amount;
        }
        const sum = incoming ? income : expense;
        return (
          <div
            key={direction}
            className="card @container flex min-w-0 flex-col justify-between gap-3 p-(--panel-pad) short-screen:gap-2 max-[359px]:px-3 xl:px-6"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-muted">
              <span
                className={cn(
                  "grid size-8 place-items-center rounded-full",
                  incoming
                    ? "bg-income-bg text-income"
                    : "bg-expense-bg text-expense",
                )}
              >
                <Icon size={18} />
              </span>
              {incoming ? "Entradas" : "Saídas"}
            </div>
            <p className="text-[clamp(1rem,12.5cqw,1.7rem)] leading-tight font-semibold tracking-[-.04em] tabular-nums [overflow-wrap:anywhere]">
              {formatCurrency(sum, hidden)}
            </p>
            <div
              className={cn(
                "flex h-[clamp(2rem,4.5svh,2.75rem)] items-end",
                incoming ? "text-income" : "text-expense",
              )}
            >
              {hidden ? (
                <span className="text-xs text-muted">Valores ocultos</span>
              ) : sum ? (
                <ActivityLine totals={daily} />
              ) : (
                <span className="text-xs text-muted">Sem lançamentos</span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
