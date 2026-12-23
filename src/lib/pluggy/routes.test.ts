import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as accounts } from "@/app/api/open-finance/accounts/route";
import { POST as sync } from "@/app/api/open-finance/sync/route";
import { GET as entries, POST as review } from "@/app/api/open-finance/transactions/route";
import { apiGate } from "@/lib/api/gate";
import { makeTransaction } from "@/lib/test-fixtures";
import { possibleMatches, statementPeriod } from "./statement";
import { fetchStatement, PluggyError } from "./provider";

vi.mock("server-only", () => ({}));
vi.mock("./provider", () => ({
  fetchStatement: vi.fn(),
  PluggyError: class extends Error {},
}));
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/session", () => ({ requireApiUser: auth }));

const owner = "12345678-1234-4123-8123-123456789abc";
const id = "f3872c80-d0e6-48c2-a9f1-be040325a808";
const syncedAt = "2026-03-31T03:00:00Z";
const row = { balance: 82.34, synced_at: syncedAt, updated_at: null, account_id: "private-id" };
const bank = {
  id, date: "2026-03-31", description: "Pix", direction: "out" as const,
  amount: 42, is_pix: true, decision: null, transaction_id: null,
};
const url = "https://money.example/api/open-finance/";
const post = (body: object = {}) => new Request(url, {
  method: "POST", body: JSON.stringify(body), headers: { "X-Money-Log": "1" },
});

function setup() {
  const db = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: row }),
    range: vi.fn().mockResolvedValue({ data: [] }),
    rpc: vi.fn().mockResolvedValue({ error: null }),
  };
  auth.mockResolvedValue({ user: { id: owner }, supabase: db });
  return db;
}

beforeEach(() => {
  vi.stubEnv("PLUGGY_CLIENT_ID", "client");
  vi.stubEnv("PLUGGY_CLIENT_SECRET", "private");
  vi.stubEnv("PLUGGY_OWNER_USER_ID", owner);
  vi.stubEnv("PLUGGY_ITEM_ID", "item");
  vi.stubEnv("PLUGGY_ACCOUNT_ID", "");
  vi.stubEnv("PLUGGY_AUTO_SYNC", "false");
  vi.stubEnv("PLUGGY_SCHEDULED_FOR", "");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-04-01T02:55:00Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Open Finance", () => {
  it("requer sessão e o UUID do titular mesmo com as chaves instaladas", async () => {
    expect(apiGate("/api/open-finance/sync", false, null)).toBe("unauthorized");
    auth.mockResolvedValue({ response: new Response(null, { status: 401 }) });
    expect((await sync(post())).status).toBe(401);
    const db = setup();
    vi.stubEnv("PLUGGY_OWNER_USER_ID", "outro");
    for (const route of [accounts, entries, sync, review]) {
      expect((await route(post())).status).toBe(403);
    }
    vi.stubEnv("PLUGGY_OWNER_USER_ID", "");
    expect((await sync(post())).status).toBe(503);
    expect(db.from).not.toHaveBeenCalled();
    expect(fetchStatement).not.toHaveBeenCalled();
  });

  it("rejeita envio de formulários e requisições externas", async () => {
    expect((await sync(new Request(url, { method: "POST" }))).status).toBe(403);
    const req = post();
    req.headers.set("sec-fetch-site", "cross-site");
    expect((await review(req)).status).toBe(403);
    expect(auth).not.toHaveBeenCalled();
  });

  it("a leitura usa somente dados locais, sem cache nem identificadores da Pluggy", async () => {
    const db = setup();
    const result = await accounts(new Request(url));
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual({
      account: { balance: 82.34, synced_at: syncedAt, updated_at: null },
    });
    expect(db.eq).toHaveBeenCalledWith("user_id", owner);
    expect(db.eq).toHaveBeenCalledWith("item_id", "item");
    vi.stubEnv("PLUGGY_AUTO_SYNC", "true");
    db.range.mockResolvedValueOnce({ data: [bank] })
      .mockResolvedValueOnce({ data: [{ transaction_id: "link-anterior" }] });
    expect(await (await entries(new Request(url))).json()).toMatchObject({
      entries: [bank], linkedTransactionIds: ["link-anterior"], autoSyncDue: false,
    });
    vi.setSystemTime(new Date("2026-04-01T03:00:00Z"));
    expect(await (await entries(new Request(url))).json()).toMatchObject({ autoSyncDue: true });
    expect(fetchStatement).not.toHaveBeenCalled();
  });

  it("não duplica a consulta ao abrir Contas se a VPS já agenda para o titular", async () => {
    const db = setup();
    db.maybeSingle.mockResolvedValue({ data: null });
    vi.stubEnv("PLUGGY_AUTO_SYNC", "true");
    vi.stubEnv("PLUGGY_SCHEDULED_FOR", owner);
    expect(await (await entries(new Request(url))).json()).toEqual({
      account: null, entries: [], linkedTransactionIds: [], scheduled: true, autoSyncDue: false,
    });
    vi.stubEnv("PLUGGY_SCHEDULED_FOR", "outro");
    expect(await (await entries(new Request(url))).json()).toMatchObject({
      scheduled: false, autoSyncDue: true,
    });
    expect(fetchStatement).not.toHaveBeenCalled();
  });

  it("a consulta agendada não devolve dados nem decide vínculos, mesmo com Pix", async () => {
    const db = setup();
    vi.mocked(fetchStatement).mockResolvedValueOnce({
      accountId: "private-id", updatedAt: null, balance: 82.34, transactions: [{
        externalId: "pix", date: bank.date, description: "Pix", amount: 42, direction: "out", isPix: true,
      }],
    });
    const req = post();
    req.headers.set("Prefer", "return=minimal");
    const result = await sync(req);
    expect(result.status).toBe(204);
    expect(await result.text()).toBe("");
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith("save_pluggy_statement",
      expect.objectContaining({ p_entries: [expect.objectContaining({ isPix: true })] }));
    expect(db.range).not.toHaveBeenCalled();
  });

  it("consulta 30 datas de Brasília e grava saldo e extrato juntos", async () => {
    const db = setup();
    vi.mocked(fetchStatement).mockResolvedValueOnce({
      accountId: "private-id", updatedAt: null, balance: 82.34, transactions: [],
    });
    const result = await sync(post({ itemId: "ignorar", userId: "outro" }));
    expect(result.status).toBe(200);
    expect(fetchStatement).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: "item" }), "2026-03-02", "2026-03-31"
    );
    expect(db.rpc).toHaveBeenCalledWith("save_pluggy_statement", expect.objectContaining({
      p_item: "item", p_account: "private-id", p_balance: 82.34, p_entries: [],
    }));
    expect(statementPeriod(new Date("2026-01-01T02:00:00Z"))).toEqual({
      from: "2025-12-02", to: "2025-12-31",
    });
  });

  it("preserva a última consulta quando a Pluggy falha e limita a frequência", async () => {
    const db = setup();
    vi.mocked(fetchStatement).mockRejectedValueOnce(new PluggyError("Indisponível"));
    expect((await sync(post())).status).toBe(502);
    db.maybeSingle.mockResolvedValue({ data: { ...row, synced_at: new Date().toISOString() } });
    expect((await sync(post())).status).toBe(429);
    expect(fetchStatement).toHaveBeenCalledTimes(1);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("a revisão recebe uma decisão, nunca o valor ou titular do cliente", async () => {
    const db = setup();
    expect((await review(post({ id, syncedAt, action: "link", target: "x" }))).status).toBe(400);
    expect((await review(post({ id, syncedAt, action: "import", type: "diaria", amount: 7 }))).status).toBe(200);
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith("review_pluggy_entry", {
      p_entry: id, p_seen: syncedAt, p_action: "import", p_type: "diaria", p_target: null, p_category: null,
    });
    db.rpc.mockResolvedValueOnce({ error: { message: "private" } });
    const result = await review(post({ id, syncedAt, action: "ignore" }));
    expect(result.status).toBe(409);
    expect(await result.text()).not.toContain("private");
  });

  it("sugere primeiro a data mais próxima e inclui faturas sem reutilizar vínculos", () => {
    const bill = makeTransaction({ date: "2026-03-01", amount: 42 });
    const near = { ...bill, id: "outro", date: bank.date, credit_card_id: null };
    expect(possibleMatches(bank, [
      bill, near, { ...bill, date: "2026-02-27" }, { ...bill, direction: "in" },
      { ...bill, id: "usado" }, { ...bill, amount: 42.01 },
    ], new Set(["usado"]))).toEqual([near, bill]);
  });
});
