export class PluggyError extends Error {}

type Config = {
  clientId: string;
  clientSecret: string;
  itemId: string;
  accountId?: string;
};

type Entry = {
  externalId: string;
  date: string;
  description: string;
  amount: number;
  direction: "in" | "out";
  isPix: boolean;
};

const bankDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
const invalid = "A Pluggy retornou dados incompletos. Tente sincronizar novamente.";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PluggyError(invalid);
  return value as Record<string, unknown>;
}

function rows(value: unknown) {
  if (!Array.isArray(value)) throw new PluggyError(invalid);
  return value.map(record);
}

function requiredString(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new PluggyError(invalid);
  return value.trim();
}

function money(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) >= 1e12) {
    throw new PluggyError(invalid);
  }
  return Math.round(value * 100) / 100;
}

function isoDay(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().startsWith(value);
}

function postedDate(value: string) {
  if (isoDay(value)) return value;
  if (!isoDay(value.slice(0, 10)) || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) throw new PluggyError(invalid);
  return bankDay.format(new Date(value));
}

async function request(path: string, options: RequestInit) {
  try {
    const response = await fetch(`https://api.pluggy.ai${path}`, {
      ...options,
      cache: "no-store",
      redirect: "error",
    });
    if ([401, 403, 404].includes(response.status)) {
      throw new PluggyError("Confira as credenciais e a autorização do C6 no Pluggy Passport.");
    }
    if (response.status === 429) {
      throw new PluggyError("Limite da Pluggy atingido. Tente novamente em um minuto.");
    }
    if (!response.ok) throw new PluggyError("Falha ao consultar a Pluggy. Tente novamente mais tarde.");
    return record(await response.json());
  } catch (error) {
    // Nem o corpo dos erros HTTP nem exceções de rede devem chegar ao usuário.
    if (error instanceof PluggyError) throw error;
    throw new PluggyError("Não foi possível obter os dados da Pluggy. Tente novamente.");
  }
}

type Get = (path: string) => ReturnType<typeof request>;

async function checkingAccount(get: Get, { itemId, accountId }: Config) {
  const params = new URLSearchParams({ itemId, type: "BANK" });
  const page = await get(`/accounts?${params}`);
  if (Number(page.totalPages) > 1) throw new PluggyError(invalid);
  const candidates = rows(page.results).filter((row) =>
    row.itemId === itemId && row.type === "BANK" && row.subtype === "CHECKING_ACCOUNT"
    && row.currencyCode === "BRL" && (!accountId || row.id === accountId)
  );
  if (!candidates.length) {
    throw new PluggyError("Confira se a conta corrente em reais está autorizada no Pluggy Passport.");
  }
  if (candidates.length > 1) {
    throw new PluggyError("Há várias contas correntes. Configure PLUGGY_ACCOUNT_ID no servidor.");
  }
  const account = candidates[0];
  // transferNumber pode vir sem o COMPE. Nesse caso, confira o conector do item.
  const transfer = record(account.bankData ?? {}).transferNumber;
  const compe = typeof transfer === "string" && /^(\d{3})\/[^/]+\//.exec(transfer)?.[1];
  let isC6 = compe === "336";
  if (!compe) {
    const item = await get(`/items/${encodeURIComponent(itemId)}`);
    const connector = record(item.connector);
    isC6 = item.id === itemId && (connector.id === 626 || connector.id === 726);
  }
  if (!isC6) throw new PluggyError("Confira se o item selecionado no Passport é do C6 Bank.");
  return {
    accountId: requiredString(account.id),
    balance: money(account.balance),
    updatedAt: typeof account.updatedAt === "string" && Number.isFinite(Date.parse(account.updatedAt))
      ? new Date(account.updatedAt).toISOString() : null,
  };
}

function entry(row: Record<string, unknown>, date: string): Entry {
  if (row.type !== "CREDIT" && row.type !== "DEBIT") throw new PluggyError(invalid);
  const description = requiredString(row.description || row.descriptionRaw);
  const method = record(row.paymentData ?? {}).paymentMethod;
  const isPix = row.operationType === "PIX" || method === "PIX" || (
    !method && (!row.operationType || row.operationType === "OUTROS") &&
    [description, row.descriptionRaw].some((text) => typeof text === "string" && /\bpix\b/i.test(text))
  );
  const amount = row.currencyCode && row.currencyCode !== "BRL"
    ? row.amountInAccountCurrency : row.amount;
  return {
    externalId: requiredString(row.id),
    date,
    description,
    amount: Math.abs(money(amount)),
    direction: row.type === "CREDIT" ? "in" : "out",
    isPix,
  };
}

export async function fetchStatement(config: Config, from: string, to: string) {
  if (!isoDay(from) || !isoDay(to) || from > to) throw new PluggyError("Período inválido.");
  const { clientId, clientSecret, itemId } = config;
  if (!clientId || !clientSecret || !itemId) throw new PluggyError("Configure a Pluggy no servidor.");
  const signal = AbortSignal.timeout(25_000);
  const auth = await request("/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
    signal,
  });
  const headers = { "X-API-KEY": requiredString(auth.apiKey) };
  const get: Get = (path) => request(path, { headers, signal });
  const account = await checkingAccount(get, config);
  // As últimas horas de um dia em Brasília já pertencem ao dia seguinte em UTC.
  const dateTo = new Date(Date.parse(to) + 86_400_000).toISOString().slice(0, 10);
  const query = new URLSearchParams({ accountId: account.accountId, dateFrom: from, dateTo });
  const entries = new Map<string, Entry>();
  const cursors = new Set<string>();
  while (true) {
    const page = await get(`/v2/transactions?${query}`);
    for (const row of rows(page.results)) {
      if (row.accountId !== account.accountId) throw new PluggyError(invalid);
      if (requiredString(row.status) !== "POSTED") continue;
      const date = postedDate(requiredString(row.date));
      if (date < from || date > to) continue;
      const tx = entry(row, date);
      if (tx.amount > 0) entries.set(tx.externalId, tx);
    }
    if (page.next === null) break;
    // next é uma query string. Reaproveitar só o cursor mantém origem, conta e filtros fixos.
    const after = new URLSearchParams(requiredString(page.next)).get("after");
    if (!after || cursors.has(after) || cursors.size >= 99) throw new PluggyError(invalid);
    cursors.add(after);
    query.set("after", after);
  }
  return { ...account, transactions: [...entries.values()] };
}
