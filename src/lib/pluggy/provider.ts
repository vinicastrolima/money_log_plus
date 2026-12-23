export class PluggyError extends Error {}

type Config = {
  clientId: string;
  clientSecret: string;
  itemId: string;
  accountId?: string;
  cardAccountId?: string;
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

async function checkC6(get: Get, itemId: string, compe?: string) {
  let isC6 = compe === "336";
  if (!compe) {
    const item = await get(`/items/${encodeURIComponent(itemId)}`);
    const connector = record(item.connector);
    isC6 = item.id === itemId && (connector.id === 626 || connector.id === 726);
  }
  if (!isC6) throw new PluggyError("Confira se o item selecionado no Passport é do C6 Bank.");
}

function accountData(account: Record<string, unknown>) {
  return {
    accountId: requiredString(account.id),
    updatedAt: typeof account.updatedAt === "string" && Number.isFinite(Date.parse(account.updatedAt))
      ? new Date(account.updatedAt).toISOString() : null,
  };
}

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
  const compe = typeof transfer === "string" ? /^(\d{3})\/[^/]+\//.exec(transfer)?.[1] : undefined;
  await checkC6(get, itemId, compe);
  return { ...accountData(account), balance: money(account.balance) };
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

// Conta e cartão recebem o mesmo objeto na execução em paralelo. Compartilhe
// só o pedido de autenticação em curso, sem guardar chaves entre consultas.
const pendingAuth = new WeakMap<Config, Promise<Get>>();

async function authenticate(config: Config, from: string, to: string): Promise<Get> {
  if (!isoDay(from) || !isoDay(to) || from > to) throw new PluggyError("Período inválido.");
  const { clientId, clientSecret, itemId } = config;
  if (!clientId || !clientSecret || !itemId) throw new PluggyError("Configure a Pluggy no servidor.");
  const pending = pendingAuth.get(config);
  if (pending) return pending;
  const auth = connect(clientId, clientSecret).finally(() => pendingAuth.delete(config));
  pendingAuth.set(config, auth);
  return auth;
}

async function connect(clientId: string, clientSecret: string): Promise<Get> {
  const signal = AbortSignal.timeout(25_000);
  const auth = await request("/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
    signal,
  });
  const headers = { "X-API-KEY": requiredString(auth.apiKey) };
  return (path) => request(path, { headers, signal });
}

async function* transactions(get: Get, accountId: string, from: string, to: string, includePending: boolean) {
  // As últimas horas de um dia em Brasília já pertencem ao dia seguinte em UTC.
  const dateTo = new Date(Date.parse(to) + 86_400_000).toISOString().slice(0, 10);
  const query = new URLSearchParams({ accountId, dateFrom: from, dateTo });
  const cursors = new Set<string>();
  while (true) {
    const page = await get(`/v2/transactions?${query}`);
    for (const row of rows(page.results)) {
      if (row.accountId !== accountId) throw new PluggyError(invalid);
      const status = requiredString(row.status);
      if (status !== "POSTED" && !(includePending && status === "PENDING")) continue;
      const date = postedDate(requiredString(row.date));
      if (date < from || date > to) continue;
      yield { row, date, status } as const;
    }
    if (page.next === null) break;
    // next é uma query string. Reaproveitar só o cursor mantém origem, conta e filtros fixos.
    const after = new URLSearchParams(requiredString(page.next)).get("after");
    if (!after || cursors.has(after) || cursors.size >= 99) throw new PluggyError(invalid);
    cursors.add(after);
    query.set("after", after);
  }
}

export async function fetchStatement(config: Config, from: string, to: string) {
  const get = await authenticate(config, from, to);
  const account = await checkingAccount(get, config);
  const entries = new Map<string, Entry>();
  for await (const { row, date } of transactions(get, account.accountId, from, to, false)) {
    const tx = entry(row, date);
    if (tx.amount > 0) entries.set(tx.externalId, tx);
  }
  return { ...account, transactions: [...entries.values()] };
}

export type CardMovement = {
  externalId: string;
  providerId: string | null;
  date: string;
  description: string;
  merchant: string;
  amount: number;
  totalAmount: number | null;
  installments: number;
  installment: number;
  purchaseDate: string | null;
  status: "PENDING" | "POSTED";
  uncertain: boolean;
};

const nonPurchases = new Set([
  "PAGAMENTO_FATURA", "TARIFA", "OPERACOES_CREDITO_CONTRATADAS_CARTAO", "ESTORNO", "CASHBACK", "SAQUE",
]);
const nonPurchaseText = /^(?:juros|encargos)\b|\b(?:fatura|estorno|reembolso|devolu[çc][aã]o|cashback|anuidade|tarifa|iof|saque|pagamento recebido)\b/i;
const suffix = /(?:^|[\s*\-(])(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\)?(?:\s+sem\s+juros)?$/i;
const installmentHint = /\b(?:parc|parcela(?:d[ao]|mento)?|\d{1,2}\s*x)\b|\d+\s*\/\s*\d+/i;

function validInstallment(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 48;
}

function optionalText(value: unknown) {
  return typeof value === "string" ? value.trim() || null : null;
}

function cardMovement(row: Record<string, unknown>, date: string, status: CardMovement["status"]): CardMovement | null {
  // No crédito, PAGAMENTO é uma compra. Já PAGAMENTO_FATURA é a quitação.
  const operation = optionalText(row.operationType);
  if (row.type !== "DEBIT" || (operation && nonPurchases.has(operation))) return null;
  const meta = record(row.creditCardMetadata ?? {});
  if (meta.feeType || meta.otherCreditsType) return null;
  const foreign = row.currencyCode && row.currencyCode !== "BRL";
  const amount = money(foreign ? row.amountInAccountCurrency : row.amount);
  if (amount <= 0) return null;
  const description = requiredString(row.description || row.descriptionRaw);
  const raw = optionalText(row.descriptionRaw) ?? "";
  if (nonPurchaseText.test(description) || nonPurchaseText.test(raw)) return null;

  const seller = record(row.merchant ?? {});
  const name = optionalText(seller.name) ?? optionalText(seller.businessName) ?? description;
  const merchant = name.replace(suffix, "").trimEnd().replace(/[-*]$/, "").replace(/\s+/g, " ").trim() || name;

  // Um sufixo como 01/10 também pode ser uma data. Ajuda a revisar, mas sozinho
  // nunca autoriza criar dez parcelas. Mantemos o texto original do lançamento.
  const hint = description.match(suffix) ?? raw.match(suffix);
  const number = meta.installmentNumber ?? (hint ? Number(hint[1]) : 1);
  const total = meta.totalInstallments ?? (hint ? Number(hint[2]) : 1);
  const installments = validInstallment(total) ? total : 1;
  // Número posterior sem total confiável jamais pode virar uma primeira parcela.
  const installment = Number.isSafeInteger(number) && Number(number) > 0 && Number(number) < 10000
    ? Number(number) : 1;
  const complete = validInstallment(meta.installmentNumber) && validInstallment(meta.totalInstallments);
  const hasParts = meta.installmentNumber != null || meta.totalInstallments != null || hint !== null
    || installmentHint.test(description) || installmentHint.test(raw);
  const expectedType = installments > 1 ? "INSTALLMENT" : "SINGLE";
  let uncertain = (operation !== null && operation !== "PAGAMENTO" && operation !== "OUTROS")
    || (meta.paymentType != null && meta.paymentType !== expectedType)
    || (hasParts && !complete && !(meta.paymentType === "SINGLE" && !hint && number === 1 && total === 1))
    || number !== installment || total !== installments || installment > installments
    || (hint !== null && (Number(hint[1]) !== installment || Number(hint[2]) !== installments));

  // O Open Finance pode omitir o total. Não inventamos o arredondamento da última parcela.
  let totalAmount = installments === 1 && !uncertain ? amount : null;
  if (!foreign && meta.totalAmount != null) {
    const supplied = money(meta.totalAmount);
    if (supplied <= 0 || Math.abs(Math.round(supplied * 100) - Math.round(amount * 100) * installments) >= installments) {
      uncertain = true;
      totalAmount = null;
    } else {
      totalAmount = supplied;
    }
  }
  let purchaseDate: string | null = null;
  const purchased = meta.purchaseDate ?? (installment === 1 ? meta.transactionDateTime : null);
  if (purchased != null) {
    const original = postedDate(requiredString(purchased));
    if (original > date) uncertain = true;
    else purchaseDate = original;
  }
  return {
    externalId: requiredString(row.id), providerId: optionalText(row.providerId),
    date, description, merchant, amount, totalAmount, installments, installment,
    purchaseDate, status, uncertain,
  };
}

export async function fetchCardStatement(config: Config, from: string, to: string) {
  const get = await authenticate(config, from, to);
  const { itemId, cardAccountId } = config;
  const params = new URLSearchParams({ itemId, type: "CREDIT" });
  const page = await get("/accounts?" + params);
  if (Number(page.totalPages) > 1) throw new PluggyError(invalid);
  const cards = rows(page.results).filter(row =>
    row.itemId === itemId && row.type === "CREDIT" && row.subtype === "CREDIT_CARD"
    && row.currencyCode === "BRL" && (!cardAccountId || row.id === cardAccountId)
  );
  if (!cards.length) return null;
  if (cards.length > 1) {
    throw new PluggyError("Há vários cartões. Configure PLUGGY_CARD_ACCOUNT_ID no servidor.");
  }
  await checkC6(get, itemId);
  const account = accountData(cards[0]);
  const entries = new Map<string, CardMovement>();
  for await (const { row, date, status } of transactions(get, account.accountId, from, to, true)) {
    const tx = cardMovement(row, date, status);
    if (tx && entries.get(tx.externalId)?.status !== "POSTED") entries.set(tx.externalId, tx);
  }
  return { ...account, transactions: [...entries.values()] };
}
