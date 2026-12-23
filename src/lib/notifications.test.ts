import { describe, expect, it } from "vitest";
import {
  dueNotifications, notificationDetails, notificationStorageKey,
  parseNotificationState, pendingDeviceAlerts, updateNotificationState,
} from "./notifications";
import { makeCard, makeTransaction } from "./test-fixtures";
import type { Transaction } from "./types";

const tx = (id: string, date: string, fields: Partial<Transaction> = {}) =>
  makeTransaction({ id, date, credit_card_id: null, ...fields });

describe("vencimentos", () => {
  it("ordena atrasos, hoje e os três próximos dias, inclusive ao virar o ano", () => {
    const result = dueNotifications([
      tx("fora", "2027-01-04"),
      tx("limite", "2027-01-03"),
      tx("paga", "2026-12-09", { status: "concluido" }),
      tx("amanha", "2027-01-01", { direction: "in" }),
      tx("hoje", "2026-12-31", { recurrence_id: "rec-1" }),
      tx("pendente", "2026-12-30"),
      tx("atraso", "2026-12-12", { status: "atrasado" }),
      tx("outra", "2026-12-12", { user_id: "user-2" }),
    ], [], "user-1", "2026-12-31");
    expect(result.map(item => [item.transaction.id, item.period])).toEqual([
      ["atraso", "overdue"],
      ["pendente", "overdue"],
      ["hoje", "today"],
      ["amanha", "upcoming"],
      ["limite", "upcoming"],
    ]);
  });

  it("não cria avisos para cartões sem lançamento", () => {
    expect(dueNotifications([], [makeCard()], "user-1", "2026-08-10")).toEqual([]);
  });

  it("agrupa a fatura pelo vencimento, mesmo quando a sincronização muda o ID", () => {
    const bill = makeTransaction({ date: "2026-08-08" });
    const replaced = makeTransaction({ id: "tx-2" });
    const lookup = (rows: Transaction[]) => dueNotifications(rows, [makeCard()], "user-1", "2026-08-08");
    const first = lookup([bill]);
    expect(first).toMatchObject([{ dueDate: "2026-08-10", period: "upcoming" }]);
    expect(lookup([replaced])[0].id).toBe(first[0].id);
    expect(lookup([bill, replaced])).toHaveLength(1);
    const paid = makeTransaction({ status: "concluido", date: "2026-08-07" });
    expect(lookup([paid, bill])).toEqual([]);
    expect(lookup([bill, paid])).toEqual([]);
  });

  it("só renova o aviso na mudança de período ou no reagendamento", () => {
    const id = (today: string, date = "2026-08-10") =>
      dueNotifications([tx("tx", date)], [], "user-1", today)[0].id;
    expect(id("2026-08-08")).toBe(id("2026-08-09"));
    expect(id("2026-08-09")).not.toBe(id("2026-08-10"));
    expect(id("2026-08-10")).not.toBe(id("2026-08-11"));
    expect(id("2026-08-11")).toBe(id("2026-08-16"));
    expect(id("2026-08-09")).not.toBe(id("2026-08-09", "2026-08-11"));
  });
});

describe("leitura, privacidade e avisos no dispositivo", () => {
  it("substitui valores e descrições por informações genéricas no modo oculto", () => {
    const bill = makeTransaction({ description: "Cartão de teste", amount: 197.42 });
    expect(notificationDetails(bill, true)).toEqual({ title: "Fatura", amount: "***" });
    expect(notificationDetails({ ...bill, credit_card_id: null }, true).title).toBe("Despesa");
    expect(notificationDetails({ ...bill, direction: "in", credit_card_id: null }, true).title).toBe("Receita");
    expect(notificationDetails(bill, false).title).toContain(bill.description);
    expect(notificationDetails(bill, false).amount).toContain("197,42");
  });

  it("separa usuários e descarta dados indevidos ou inválidos do armazenamento", () => {
    expect(notificationStorageKey("a")).not.toBe(notificationStorageKey("b"));
    const empty = { read: [], sent: [], enabled: false };
    expect(parseNotificationState(null)).toEqual(empty);
    expect(parseNotificationState("{")).toEqual(empty);
    const raw = JSON.stringify({ read: [1, null, "a"], sent: {}, enabled: "true", tx: makeTransaction() });
    expect(parseNotificationState(raw)).toEqual({ ...empty, read: ["a"] });
  });

  it("marca uma ou todas como lidas sem guardar o conteúdo dos lançamentos", () => {
    const ids = ["a", "b"];
    const state = parseNotificationState(null);
    const first = updateNotificationState(state, ids, { read: ["a"] });
    expect(first.read).toEqual(["a"]);
    const all = updateNotificationState(first, ids, { read: ids });
    expect(all).toEqual({ read: ids, sent: [], enabled: false });
    expect(updateNotificationState(all, ["b"], { enabled: true }).read).toEqual(["b"]);
  });

  it("só envia avisos após ativação e ignora IDs lidos ou já avisados", () => {
    const ids = ["a", "b", "c"];
    const initial = parseNotificationState(null);
    expect(pendingDeviceAlerts(initial, ids)).toEqual([]);
    const on = updateNotificationState(initial, ids, { enabled: true, read: ["b"] });
    const pending = pendingDeviceAlerts(on, ids);
    expect(pending).toEqual(["a", "c"]);
    const sent = updateNotificationState(on, ids, { sent: pending });
    const saved = parseNotificationState(JSON.stringify(sent));
    expect(pendingDeviceAlerts(saved, ids)).toEqual([]);
    expect(pendingDeviceAlerts(saved, [...ids, "d"])).toEqual(["d"]);
    const off = updateNotificationState(saved, ids, { enabled: false });
    expect(pendingDeviceAlerts(off, ["d"])).toEqual([]);
  });
});
