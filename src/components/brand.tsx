import { cn } from "@/lib/utils";

export function Brand({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 40 40" className="size-10 shrink-0" aria-hidden="true">
        <rect width="40" height="40" rx="13" fill="#7c42e5" />
        <path
          d="M8 26V15l8 8 8-8v11"
          fill="none"
          stroke="white"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M31 10v9m-4.5-4.5h9"
          stroke="#edd9ff"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>
      <span
        className={cn(
          "whitespace-nowrap text-[1.22rem] font-bold tracking-[-.055em]",
          compact && "md:hidden lg:inline",
        )}
      >
        Money Log<span className="text-primary">+</span>
      </span>
    </span>
  );
}
