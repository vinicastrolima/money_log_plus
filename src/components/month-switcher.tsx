"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, MONTH_NAMES_PT } from "@/lib/utils";

interface Props {
  year: number;
  month0: number;
  className?: string;
  onChange: (year: number, month0: number) => void;
}

export function MonthSwitcher({ year, month0, onChange, className }: Props) {
  function shift(delta: number) {
    const d = new Date(year, month0 + delta, 1);
    onChange(d.getFullYear(), d.getMonth());
  }

  return (
    <div
      className={cn(
        "inline-grid h-11 w-fit max-w-full grid-cols-[2.4rem_minmax(7.1rem,1fr)_2.4rem] items-center rounded-xl border bg-card shadow-xs",
        className
      )}
      role="group"
      aria-label="Selecionar mês"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => shift(-1)}
        className="mx-auto size-9 rounded-lg text-muted shadow-none"
        aria-label="Mês anterior"
      >
        <ChevronLeft size={18} />
      </Button>
      <div
        className="truncate text-center text-[13px] font-semibold text-foreground"
        aria-live="polite"
      >
        {MONTH_NAMES_PT[month0]} {year}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => shift(1)}
        className="mx-auto size-9 rounded-lg text-muted shadow-none"
        aria-label="Próximo mês"
      >
        <ChevronRight size={18} />
      </Button>
    </div>
  );
}
