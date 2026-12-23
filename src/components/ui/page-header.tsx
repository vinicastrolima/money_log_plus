import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  inlineActions?: boolean;
  className?: string;
}

export function PageHeader({
  title,
  description,
  actions,
  inlineActions = false,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex min-w-0 flex-col gap-[clamp(.625rem,1.85svh,1rem)] sm:flex-row sm:items-start sm:justify-between",
        inlineActions && "flex-row items-center justify-between gap-2 sm:items-center",
        className
      )}
    >
      <div className="min-w-0">
        <h1 className="text-[clamp(1.375rem,6.2vw,1.625rem)] leading-tight font-semibold tracking-[-0.03em] text-foreground sm:text-[clamp(1.625rem,2.2vw,2rem)]">
          {title}
        </h1>
        {description && (
          <p className={cn(
            "mt-1.5 max-w-2xl text-sm leading-snug text-pretty text-muted sm:leading-relaxed",
            inlineActions && "max-sm:sr-only"
          )}>
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className={cn(
          "flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end",
          inlineActions && "w-auto justify-end"
        )}>
          {actions}
        </div>
      )}
    </header>
  );
}
