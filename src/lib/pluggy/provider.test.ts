import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchStatement, PluggyError } from "./provider";

const config = { clientId: "client", clientSecret: "server-secret", itemId: "c6" };
const account = {
  id: "conta", itemId: "c6", type: "BANK", subtype: "CHECKING_ACCOUNT",
  balance: -18.36, currencyCode: "BRL", updatedAt: "2026-04-05T17:00:00Z",
  bankData: { transferNumber: "336/0001/00000-0" },
};
const tx = {
  id: "1", accountId: "conta", status: "POSTED", type: "DEBIT",
  amount: -20.55, currencyCode: "BRL", date: "2026-03-01T03:00:00Z",
  operationType: "PIX", description: "Transferência", paymentData: { taxNumber: "sensitive" },
};
const auth = { apiKey: "server-key" };
const mock = vi.fn<typeof fetch>();
const query = (accountId?: string) => fetchStatement({ ...config, accountId }, "2026-03-01", "2026-03-31");

function respond(...data: unknown[]) {
  for (const body of data) mock.mockResolvedValueOnce(Response.json(body));
}

beforeEach(() => {
  mock.mockReset();
  vi.stubGlobal("fetch", mock);
});
afterEach(() => vi.unstubAllGlobals());

describe("Pluggy Passport", () => {
  it("consulta somente a corrente em BRL, pagina com after e respeita o período em Brasília", async () => {
    respond(
      auth,
      { results: [account, { ...account, type: "CREDIT" }, { ...account, subtype: "SAVINGS_ACCOUNT" }] },
      {
        results: [
          tx,
          { ...tx, id: "antes", date: "2026-03-01T02:59:59.999Z" },
          { ...tx, id: "depois", date: "2026-04-01T03:00:00Z" },
          { ...tx, id: "pendente", status: "PENDING" },
          { ...tx, id: "zero", amount: 0 },
        ],
        next: "?accountId=conta&after=A%2BB%3D",
      },
      {
        results: [
          tx,
          { ...tx, id: "2", operationType: null, paymentData: { paymentMethod: "PIX" },
            type: "CREDIT", amount: 100, date: "2026-04-01T02:59:59.999Z" },
        ],
        next: null,
      }
    );
    expect(await query()).toEqual({
      accountId: "conta", balance: -18.36, updatedAt: "2026-04-05T17:00:00.000Z",
      transactions: [
        { externalId: "1", description: "Transferência", amount: 20.55, date: "2026-03-01",
          direction: "out", isPix: true },
        { externalId: "2", description: "Transferência", amount: 100, date: "2026-03-31",
          direction: "in", isPix: true },
      ],
    });
    expect(mock).toHaveBeenCalledTimes(4);
    expect(mock.mock.calls[0][1]).toMatchObject({
      method: "POST", body: JSON.stringify({ clientId: config.clientId, clientSecret: config.clientSecret }),
    });
    for (const [url, options] of mock.mock.calls) {
      expect(options).toMatchObject({ cache: "no-store", redirect: "error", signal: expect.any(AbortSignal) });
      expect(url).not.toContain("server-");
      if (!String(url).endsWith("/auth")) expect(options?.headers).toEqual({ "X-API-KEY": auth.apiKey });
    }
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      "https://api.pluggy.ai/auth",
      "https://api.pluggy.ai/accounts?itemId=c6&type=BANK",
      "https://api.pluggy.ai/v2/transactions?accountId=conta&dateFrom=2026-03-01&dateTo=2026-04-01",
      "https://api.pluggy.ai/v2/transactions?accountId=conta&dateFrom=2026-03-01&dateTo=2026-04-01&after=A%2BB%3D",
    ]);
  });

  it("seleciona por ID, confere o conector sem COMPE e identifica Pix no texto sem confundir palavras", async () => {
    const base = { ...tx, operationType: null, paymentData: null, date: "2026-03-02" };
    respond(
      auth,
      { results: [{ ...account, id: "outra" }, { ...account, bankData: null }] },
      { id: config.itemId, connector: { id: 626 } },
      {
        results: [
          { ...base, descriptionRaw: "Pix enviado" },
          { ...base, id: "2", description: "PIXEL", currencyCode: "USD", amountInAccountCurrency: -112.35 },
          { ...base, id: "3", description: "Pix Serviços", operationType: "BOLETO" },
        ],
        next: null,
      }
    );
    const result = await query(account.id);
    expect(result.transactions).toMatchObject([
      { date: "2026-03-02", isPix: true }, { isPix: false, amount: 112.35 }, { isPix: false },
    ]);
    expect(mock.mock.calls[2][0]).toBe("https://api.pluggy.ai/items/c6");
  });

  it.each([
    [account, { ...account, id: "outra" }],
    [{ ...account, bankData: { transferNumber: "001/0001/00000-0" } }],
    [{ ...account, itemId: "outra" }],
    [{ ...account, balance: null }],
    [{ ...account, currencyCode: "USD" }],
    [{ ...account, subtype: "SAVINGS_ACCOUNT" }],
  ])("bloqueia seleção ambígua ou inválida (%#)", async (...results) => {
    respond(auth, { results });
    await expect(query()).rejects.toThrow(PluggyError);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it.each([
    { ...tx, accountId: "outra" },
    { ...tx, date: "2026-02-29T03:00:00Z" },
    { ...tx, currencyCode: "USD" },
    { ...tx, type: null },
    { ...tx, status: null },
  ])("não salva extrato inconsistente (%#)", async (bad) => {
    respond(auth, { results: [account] }, { results: [tx, bad], next: null });
    await expect(query()).rejects.toThrow(PluggyError);
  });

  it("interrompe paginação cíclica sem devolver resultados parciais", async () => {
    const page = { results: [tx], next: "?after=ciclo" };
    respond(auth, { results: [account] }, page, page);
    await expect(query()).rejects.toThrow(PluggyError);
    expect(mock).toHaveBeenCalledTimes(4);
  });

  it("não repassa segredos de erros de rede ou do provedor", async () => {
    mock.mockRejectedValueOnce(new Error(config.clientSecret))
      .mockResolvedValueOnce(new Response(config.clientSecret, { status: 403 }))
      .mockResolvedValueOnce(new Response(config.clientSecret, { status: 429 }));
    await expect(query()).rejects.toThrow(/^Não foi possível obter os dados da Pluggy\. Tente novamente\.$/);
    await expect(query()).rejects.toThrow(/^Confira as credenciais e a autorização do C6 no Pluggy Passport\.$/);
    await expect(query()).rejects.toThrow(/^Limite da Pluggy atingido\. Tente novamente em um minuto\.$/);
  });
});
