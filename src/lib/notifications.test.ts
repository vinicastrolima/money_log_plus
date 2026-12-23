import { describe, expect, it } from "vitest";
import {
  dueNotifications, notificationAccess, notificationDetails, notificationStorageKey,
  parseNotificationState, pendingDeviceAlerts, shouldInvite, updateNotificationState,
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
    const empty = { read: [], sent: [], enabled: false, inviteDismissed: false };
    expect(parseNotificationState(null)).toEqual(empty);
    expect(parseNotificationState("{")).toEqual(empty);
    const raw = JSON.stringify({ read: [1, null, "a"], sent: {}, enabled: "true", inviteDismissed: 1, tx: makeTransaction() });
    expect(parseNotificationState(raw)).toEqual({ ...empty, read: ["a"] });
  });

  it("marca uma ou todas como lidas sem guardar o conteúdo dos lançamentos", () => {
    const ids = ["a", "b"];
    const state = parseNotificationState(null);
    const first = updateNotificationState(state, ids, { read: ["a"] });
    expect(first.read).toEqual(["a"]);
    const all = updateNotificationState(first, ids, { read: ids });
    expect(all).toEqual({ read: ids, sent: [], enabled: false, inviteDismissed: false });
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

describe("ativação dos avisos", () => {
  const browser = { secure: true, userAgent: "Chrome", maxTouchPoints: 0, standalone: false };

  it("oferece ativação sem depender de vencimentos e respeita a preferência por conta", () => {
    const empty = parseNotificationState(null);
    expect(shouldInvite(empty, "default")).toBe(true);
    expect(shouldInvite(empty, "granted")).toBe(true);
    expect(shouldInvite({ ...empty, enabled: true }, "granted")).toBe(false);
    const dismissed = updateNotificationState(empty, null, { inviteDismissed: true });
    const saved = parseNotificationState(JSON.stringify(dismissed));
    expect(shouldInvite(saved, "default")).toBe(false);
    expect(shouldInvite(saved, "install-ios")).toBe(false);
    expect(shouldInvite(saved, "granted")).toBe(false);
    expect(shouldInvite(empty, "default")).toBe(true);
  });

  it("mantém leituras e envios antigos ao dispensar ou ativar antes de carregar a lista", () => {
    const previous = parseNotificationState('{"read":["a"],"sent":["b"],"enabled":false}');
    const dismissed = updateNotificationState(previous, null, { inviteDismissed: true });
    const enabled = updateNotificationState(dismissed, null, { enabled: true });
    expect(enabled).toEqual({ read: ["a"], sent: ["b"], inviteDismissed: true, enabled: true });
    expect(pendingDeviceAlerts(enabled, ["a", "b", "c"])).toEqual(["c"]);
    expect(updateNotificationState(enabled, ["c"], { read: ["c"] }).inviteDismissed).toBe(true);
  });

  it("distingue a instalação no iPhone e iPad do app já aberto pela Tela de Início", () => {
    const iphone = { ...browser, userAgent: "iPhone", maxTouchPoints: 5 };
    expect(notificationAccess(iphone)).toBe("install-ios");
    expect(shouldInvite(parseNotificationState(null), "install-ios")).toBe(true);
    expect(notificationAccess({ ...iphone, userAgent: "Macintosh" })).toBe("install-ios");
    const installed = { ...iphone, standalone: true };
    expect(notificationAccess(installed)).toBe("unsupported-ios");
    expect(notificationAccess({ ...installed, permission: "denied" })).toBe("denied-ios");
    expect(notificationAccess({ ...installed, permission: "default" })).toBe("default");
    expect(notificationAccess({ ...installed, permission: "granted" })).toBe("granted");
    expect(notificationAccess({ ...browser, userAgent: "Macintosh", permission: "default" })).toBe("default");
  });

  it("não oferece ativação sem suporte, sem HTTPS ou após recusa", () => {
    expect(notificationAccess(browser)).toBe("unsupported");
    expect(notificationAccess({ ...browser, secure: false, permission: "default" })).toBe("insecure");
    expect(notificationAccess({ ...browser, permission: "denied" })).toBe("denied");
    for (const access of ["unsupported", "insecure", "denied", "denied-ios", "unsupported-ios"] as const) {
      expect(shouldInvite(parseNotificationState(null), access)).toBe(false);
    }
  });
});
