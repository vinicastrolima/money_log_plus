import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchCardStatement, fetchStatement, PluggyError } from "./provider";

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

describe("Cartão C6 no Pluggy Passport", () => {
  const card = {
    id: "cartao", itemId: config.itemId, type: "CREDIT", subtype: "CREDIT_CARD",
    currencyCode: "BRL", updatedAt: account.updatedAt,
  };
  const item = { id: config.itemId, connector: { id: 626 } };
  const purchase = {
    id: "loja", accountId: card.id, type: "DEBIT", amount: 33.33, currencyCode: "BRL",
    status: "PENDING", description: "Loja   Teste", date: "2026-03-03", operationType: "PAGAMENTO",
  };
  const fetchCard = (cardAccountId?: string) => fetchCardStatement(
    { ...config, accountId: account.id, cardAccountId }, "2026-03-01", "2026-03-31"
  );
  const cardPage = (...results: unknown[]) => respond(auth, { results: [card] }, item, { results, next: null });

  it("compartilha uma autenticação só durante a mesma consulta paralela", async () => {
    respond(auth, { results: [account] }, { results: [] }, { results: [tx], next: null });
    const [bank, credit] = await Promise.all([
      fetchStatement(config, "2026-03-01", "2026-03-31"),
      fetchCardStatement(config, "2026-03-01", "2026-03-31"),
    ]);
    expect(bank.transactions).toHaveLength(1);
    expect(credit).toBeNull();
    expect(mock.mock.calls.filter(([url]) => String(url).endsWith("/auth"))).toHaveLength(1);
    mock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(fetchCardStatement(config, "2026-03-01", "2026-03-31")).rejects.toThrow(/credenciais/);
  });

  it("seleciona o cartão em BRL pelo item e ID, aceita pendentes e pagina até o fim do dia local", async () => {
    respond(auth, { results: [account, card, { ...card, id: "outro" }] }, item,
      { results: [
        purchase,
        { ...purchase, id: "cedo", date: "2026-03-01T02:59:59Z" },
        { ...purchase, id: "futura", date: "2026-04-01T03:00:00Z" },
      ], next: "?accountId=outra&after=A%2BB%3D" },
      { results: [{ ...purchase, id: "exterior", status: "POSTED", currencyCode: "USD",
        amountInAccountCurrency: 176.87, date: "2026-04-01T02:59:59Z",
        merchant: { name: "Estabelecimento", cnpj: "privado" }, providerId: "banco" }], next: null }
    );
    expect(await fetchCard(card.id)).toEqual({
      accountId: card.id, updatedAt: "2026-04-05T17:00:00.000Z",
      transactions: [
        { externalId: "loja", providerId: null, date: "2026-03-03", description: "Loja   Teste",
          merchant: "Loja Teste", status: "PENDING", amount: 33.33, totalAmount: 33.33,
          installment: 1, installments: 1, purchaseDate: null, uncertain: false },
        { externalId: "exterior", providerId: "banco", date: "2026-03-31", description: "Loja   Teste",
          merchant: "Estabelecimento", status: "POSTED", amount: 176.87, totalAmount: 176.87,
          installment: 1, installments: 1, purchaseDate: null, uncertain: false },
      ],
    });
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      "https://api.pluggy.ai/auth",
      "https://api.pluggy.ai/accounts?itemId=c6&type=CREDIT",
      "https://api.pluggy.ai/items/c6",
      "https://api.pluggy.ai/v2/transactions?accountId=cartao&dateFrom=2026-03-01&dateTo=2026-04-01",
      "https://api.pluggy.ai/v2/transactions?accountId=cartao&dateFrom=2026-03-01&dateTo=2026-04-01&after=A%2BB%3D",
    ]);
  });

  it("preserva a parcela e a data original sem adivinhar o total ou repetir o ID já efetivado", async () => {
    const part = { ...purchase, description: "Loja - Parc 02/03 sem juros",
      creditCardMetadata: { installmentNumber: 2, totalInstallments: 3,
        purchaseDate: "2026-02-04T00:30:00Z", cardNumber: "0000" } };
    cardPage(part, { ...part, status: "POSTED" }, part,
      { ...part, id: "outra", creditCardMetadata: { ...part.creditCardMetadata, totalAmount: 100 } });
    expect((await fetchCard())?.transactions).toMatchObject([
      { externalId: "loja", status: "POSTED", merchant: "Loja", purchaseDate: "2026-02-03",
        amount: 33.33, totalAmount: null, installment: 2, installments: 3, uncertain: false },
      { externalId: "outra", status: "PENDING", totalAmount: 100, uncertain: false },
    ]);
  });

  it("reconhece o tipo de cobrança do Open Finance e sinaliza parcelamento sem numeração", async () => {
    const transactionDateTime = "2026-03-03T01:00:00Z";
    cardPage(
      { ...purchase, creditCardMetadata: { paymentType: "SINGLE", transactionDateTime } },
      { ...purchase, id: "a", creditCardMetadata: { paymentType: "INSTALLMENT" } },
      { ...purchase, id: "b", creditCardMetadata: {
        paymentType: "INSTALLMENT", installmentNumber: 1, totalInstallments: 6, transactionDateTime,
      } },
      { ...purchase, id: "c", creditCardMetadata: {
        paymentType: "SINGLE", installmentNumber: 2, totalInstallments: 6, transactionDateTime,
      } },
    );
    expect((await fetchCard())?.transactions).toMatchObject([
      { uncertain: false, purchaseDate: "2026-03-02", totalAmount: 33.33 },
      { uncertain: true, totalAmount: null },
      { uncertain: false, purchaseDate: "2026-03-02", installments: 6, totalAmount: null },
      { uncertain: true, purchaseDate: null },
    ]);
  });

  it("preserva indícios de parcelamento incerto para revisão sem importar como à vista", async () => {
    cardPage(
      { ...purchase, description: "Loja 02/06" },
      { ...purchase, id: "a", descriptionRaw: "Loja PARCELA 03 DE 06" },
      { ...purchase, id: "b", creditCardMetadata: { totalInstallments: 4 } },
      { ...purchase, id: "c", creditCardMetadata: { installmentNumber: 1, totalInstallments: 3, totalAmount: 33.33 } },
      { ...purchase, id: "d", creditCardMetadata: { installmentNumber: 1, totalInstallments: 99 } },
      { ...purchase, id: "e", operationType: "DESCONHECIDA" },
      { ...purchase, id: "f", description: "Loja 12x" },
      { ...purchase, id: "g", creditCardMetadata: { installmentNumber: 3 } },
    );
    const rows = (await fetchCard())!.transactions;
    expect(rows).toHaveLength(8);
    expect(rows[7].installment).toBe(3);
    expect(rows.every(row => row.uncertain && row.totalAmount === null)).toBe(true);
    expect(rows[0]).toMatchObject({ merchant: "Loja", installment: 2, installments: 6 });
    expect(rows[1]).toMatchObject({ installment: 3, installments: 6 });
  });

  it("exclui pagamentos, estornos, tarifas, créditos e lançamentos cancelados", async () => {
    cardPage(
      ...["PAGAMENTO_FATURA", "ESTORNO", "TARIFA", "CASHBACK", "OPERACOES_CREDITO_CONTRATADAS_CARTAO"]
        .map(operationType => ({ ...purchase, operationType })),
      { ...purchase, type: "CREDIT" }, { ...purchase, status: "CANCELLED" },
      { ...purchase, amount: -10 }, { ...purchase, amount: 0 },
      { ...purchase, description: "Pagamento da fatura" },
      { ...purchase, descriptionRaw: "Estorno compra" },
      { ...purchase, description: "Anuidade 02/12" },
      { ...purchase, creditCardMetadata: { feeType: "ANNUAL_FEE" } },
      { ...purchase, creditCardMetadata: { otherCreditsType: "BILL_INSTALLMENT" } },
    );
    expect((await fetchCard())?.transactions).toEqual([]);
  });

  it("recusa produto, titular, conector e conta inconsistentes antes de importar", async () => {
    respond(auth, { results: [account, { ...card, itemId: "outro" }, { ...card, subtype: "LOAN" },
      { ...card, currencyCode: "USD" }] });
    expect(await fetchCard()).toBeNull();
    respond(auth, { results: [card, { ...card, id: "outro" }] });
    await expect(fetchCard()).rejects.toThrow(/PLUGGY_CARD_ACCOUNT_ID/);
    respond(auth, { results: [card] }, { ...item, connector: { id: 601 } });
    await expect(fetchCard()).rejects.toThrow(/C6 Bank/);
    cardPage({ ...purchase, accountId: account.id });
    await expect(fetchCard()).rejects.toThrow(PluggyError);
  });
});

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
