import { json, jsonError } from "@/lib/api/http";
import { fetchAllRows } from "@/lib/api/query";
import { requireApiUser, type ApiContext } from "@/lib/api/session";
import { fetchStatement, PluggyError } from "./provider";
import { statementPeriod, type BankEntry } from "./statement";
import { notifyPix } from "./push";
import { bankAccess } from "./access";

const storageError = () => jsonError(503,
  "Não foi possível acessar o extrato. Confira a conexão e a migração da Pluggy no Supabase.");

export async function withBank(request: Request, handler: (ctx: ApiContext) => Promise<Response>) {
  try {
    if (request.method === "POST" && (request.headers.get("x-money-log") !== "1" ||
      request.headers.get("sec-fetch-site") === "cross-site")) {
      return jsonError(403, "Origem não permitida.");
    }
    const ctx = await requireApiUser(request);
    if ("response" in ctx) return ctx.response;
    const access = bankAccess(ctx.user.id);
    if (access === "forbidden") return jsonError(403, "Conta bancária indisponível.");
    if (access === "setup") return jsonError(503, "Configure a Pluggy no servidor.");
    return await handler(ctx);
  } catch (e) {
    if (e instanceof PluggyError) return jsonError(502, e.message);
    return storageError();
  }
}

async function currentAccount({ supabase, user }: ApiContext) {
  let query = supabase.from("pluggy_accounts")
    .select("account_id,balance,updated_at,synced_at")
    .eq("user_id", user.id).eq("item_id", process.env.PLUGGY_ITEM_ID!.trim());
  const accountId = process.env.PLUGGY_ACCOUNT_ID?.trim();
  if (accountId) query = query.eq("account_id", accountId);
  const { data, error } = await query.order("synced_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

export async function snapshot(ctx: ApiContext, summaryOnly = false) {
  const row = await currentAccount(ctx);
  const account = row && {
    balance: row.balance, updated_at: row.updated_at, synced_at: row.synced_at,
  };
  if (summaryOnly) return json({ account });
  // Um vínculo continua reservado mesmo depois de sair da janela de 30 dias.
  const [entries, linked] = row ? await Promise.all([
    fetchAllRows<BankEntry>((from, to) =>
      ctx.supabase.from("pluggy_entries")
        .select("id,date,description,amount,direction,is_pix,decision,transaction_id")
        .eq("user_id", ctx.user.id).eq("account_id", row.account_id)
        .eq("seen_at", row.synced_at)
        .order("date", { ascending: false }).order("id").range(from, to)
    ),
    fetchAllRows<{ transaction_id: string }>((from, to) =>
      ctx.supabase.from("pluggy_entries").select("transaction_id")
        .eq("user_id", ctx.user.id).not("transaction_id", "is", null)
        .order("transaction_id").range(from, to)
    ),
  ]) : [[], []];
  const linkedTransactionIds = linked.map(link => link.transaction_id);
  const scheduled = process.env.PLUGGY_SCHEDULED_FOR === ctx.user.id;
  const autoSyncDue = !scheduled && process.env.PLUGGY_AUTO_SYNC === "true" &&
    (!row || statementPeriod(new Date(row.synced_at)).to !== statementPeriod(new Date()).to);
  return json({ account, entries, linkedTransactionIds, autoSyncDue, scheduled });
}

export async function syncStatement(ctx: ApiContext, minimal = false) {
  const previous = await currentAccount(ctx);
  const now = new Date();
  if (previous && now.getTime() - Date.parse(previous.synced_at) < 60000) {
    return jsonError(429, "Aguarde um minuto entre consultas à Pluggy.");
  }
  const { from, to } = statementPeriod(now);
  const itemId = process.env.PLUGGY_ITEM_ID!.trim();
  const result = await fetchStatement({
    clientId: process.env.PLUGGY_CLIENT_ID!.trim(),
    clientSecret: process.env.PLUGGY_CLIENT_SECRET!.trim(),
    itemId,
    accountId: process.env.PLUGGY_ACCOUNT_ID?.trim() || undefined,
  }, from, to);
  const { error } = await ctx.supabase.rpc("save_pluggy_statement", {
    p_item: itemId, p_account: result.accountId, p_balance: result.balance,
    p_updated: result.updatedAt, p_synced: now.toISOString(), p_entries: result.transactions,
  });
  if (error) return storageError();
  await notifyPix(ctx).catch(() => console.warn("Falha ao processar avisos de Pix."));
  if (minimal) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  return snapshot(ctx);
}
