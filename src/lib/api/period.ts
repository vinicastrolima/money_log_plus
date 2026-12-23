import { daysInMonth } from "@/lib/utils";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const MAX_SPAN_DAYS = 800;

export interface Period {
  from: string;
  to: string;
}

export function parseIsoDate(value: string): string | null {
  const match = DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month - 1)) return null;
  return value;
}

export function monthBounds(month: string): Period | null {
  const match = MONTH_RE.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  const last = daysInMonth(year, monthNumber - 1);
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, "0")}`,
  };
}

export function currentMonthKey(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).format(now);
  return parts.slice(0, 7);
}

function spanDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function resolvePeriod(
  params: URLSearchParams,
  now = new Date(),
  timeZone = "America/Maceio"
): Period | { error: string } {
  const month = params.get("month");
  const fromParam = params.get("from");
  const toParam = params.get("to");
  if (month && (fromParam || toParam)) {
    return { error: "Use month ou from/to, não os dois." };
  }

  let period: Period | null = null;
  if (month) {
    period = monthBounds(month);
    if (!period) return { error: "month deve ser YYYY-MM." };
  } else if (fromParam || toParam) {
    if (!fromParam || !toParam) {
      return { error: "Informe from e to juntos, no formato YYYY-MM-DD." };
    }
    const from = parseIsoDate(fromParam);
    const to = parseIsoDate(toParam);
    if (!from || !to) return { error: "Datas inválidas. Use YYYY-MM-DD." };
    if (from > to) return { error: "from não pode ser depois de to." };
    period = { from, to };
  } else {
    period = monthBounds(currentMonthKey(now, timeZone));
  }

  if (!period) return { error: "Período inválido." };
  if (spanDays(period.from, period.to) > MAX_SPAN_DAYS) {
    return { error: "O intervalo máximo é de 800 dias." };
  }
  return period;
}
