"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  AlarmClock, Bell, BellRing, CalendarDays, Check, CheckCheck,
  ChevronRight, CircleAlert, CircleCheck, Eye, LoaderCircle,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { TransactionModal } from "@/components/transaction-modal";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { useHideValues } from "@/lib/hide-values";
import {
  dueNotifications, notificationDetails, notificationStorageKey,
  parseNotificationState, pendingDeviceAlerts, updateNotificationState,
  type DuePeriod, type NotificationState,
} from "@/lib/notifications";
import { cn, formatDateBR, toISODate } from "@/lib/utils";

const changeEvent = "money-log:notifications-change";
const memory = new Map<string, string>();

function subscribe(onChange: () => void) {
  const events = ["storage", "focus", changeEvent];
  events.forEach(event => window.addEventListener(event, onChange));
  return () => events.forEach(event => window.removeEventListener(event, onChange));
}

function snapshot(key: string) {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, active: string[], changes: Partial<NotificationState>) {
  const next = updateNotificationState(parseNotificationState(snapshot(key)), active, changes);
  const raw = JSON.stringify(next);
  try {
    localStorage.setItem(key, raw);
    memory.delete(key);
  } catch {
    memory.set(key, raw);
  }
  window.dispatchEvent(new Event(changeEvent));
}

function subscribeDay(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000);
  window.addEventListener("focus", onChange);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", onChange);
  };
}

function devicePermission() {
  return window.isSecureContext && typeof window.Notification?.requestPermission === "function"
    ? window.Notification.permission
    : "unsupported";
}

async function showDeviceAlert() {
  const title = "Money Log Plus";
  const options = {
    body: "Você tem novos lembretes. Abra o aplicativo para conferir.",
    tag: "money-log-reminders",
  };
  const worker = await navigator.serviceWorker?.getRegistration();
  if (worker?.active && worker.showNotification) {
    await worker.showNotification(title, options);
  } else {
    new Notification(title, options);
  }
}

function useDeviceAlerts(storageKey: string, ids: string[], enabled: boolean) {
  const permission = React.useSyncExternalStore(subscribe, devicePermission, () => "unsupported");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const active = enabled && permission === "granted";

  React.useEffect(() => {
    if (!active || !ids.length) return;
    let cancelled = false;
    async function notify() {
      if (cancelled || devicePermission() !== "granted") return;
      const pending = pendingDeviceAlerts(parseNotificationState(snapshot(storageKey)), ids);
      if (!pending.length) return;
      await showDeviceAlert();
      save(storageKey, ids, { sent: pending });
    }
    // Releia os IDs dentro do bloqueio para evitar avisos duplicados entre abas.
    const task = navigator.locks
      ? navigator.locks.request(storageKey, notify)
      : Promise.resolve().then(notify);
    void task.catch(() => {
      if (!cancelled) {
        save(storageKey, ids, { enabled: false });
        setError(true);
      }
    });
    return () => { cancelled = true; };
  }, [active, ids, storageKey]);

  async function toggle() {
    setError(false);
    setBusy(true);
    try {
      const granted = !active && (permission === "granted" ||
        await Notification.requestPermission() === "granted");
      save(storageKey, ids, { enabled: granted });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  if (permission === "unsupported") return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface-muted p-3.5">
      <BellRing size={18} className="hidden shrink-0 text-primary sm:block" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Avisos neste dispositivo</p>
        <p className="mt-1 text-xs leading-5 text-muted" role="status">
          {permission === "denied" ? "Permita notificações nas configurações do navegador."
            : error ? "Não foi possível ativar os avisos. Tente novamente."
            : "Com o app aberto, sem exibir valores ou descrições."}
        </p>
      </div>
      {permission !== "denied" && (
        <Button
          type="button" size="sm" variant={active ? "outline" : "primary"}
          onClick={toggle} disabled={busy}
          aria-label={active ? "Desativar avisos neste dispositivo" : "Ativar avisos neste dispositivo"}
        >
          {busy ? "Aguarde" : active ? "Desativar" : "Ativar"}
        </Button>
      )}
    </div>
  );
}

const periods = {
  overdue: { label: "Em atraso", icon: CircleAlert, style: "bg-expense-bg text-expense" },
  today: { label: "Hoje", icon: AlarmClock, style: "bg-primary-soft text-primary" },
  upcoming: { label: "Próximos 3 dias", icon: CalendarDays, style: "bg-income-bg text-income" },
};
const filters = ["all", "overdue", "today", "upcoming"] as const;

export function NotificationCenter({ userId }: { userId: string }) {
  const pathname = usePathname();
  return <Center key={`${userId}:${pathname}`} userId={userId} />;
}

function Center({ userId }: { userId: string }) {
  const { transactions, creditCards, loading, ledgerUnavailable, refresh } = useData();
  const { hidden } = useHideValues();
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<DuePeriod | "all">("all");
  const [retrying, setRetrying] = React.useState(false);
  const today = React.useSyncExternalStore(subscribeDay, () => toISODate(new Date()), () => "");
  const storageKey = notificationStorageKey(userId);
  const raw = React.useSyncExternalStore(subscribe, () => snapshot(storageKey), () => null);
  const state = React.useMemo(() => parseNotificationState(raw), [raw]);
  const alerts = React.useMemo(
    () => today && !loading && !ledgerUnavailable
      ? dueNotifications(transactions, creditCards, userId, today)
      : [],
    [today, loading, ledgerUnavailable, transactions, creditCards, userId]
  );
  const ids = React.useMemo(() => alerts.map(item => item.id), [alerts]);
  const deviceAlerts = useDeviceAlerts(storageKey, ids, state.enabled);
  const read = new Set(state.read);
  const count = ids.filter(id => !read.has(id)).length;
  const unread = count === 1 ? "1 não lida" : `${count} não lidas`;
  const visible = filter === "all" ? alerts : alerts.filter(item => filter === item.period);
  const selected = alerts.find(item => item.transaction.id === editing)?.transaction;
  const markRead = (read: string[]) => save(storageKey, ids, { read });

  return (
    <>
      <Button
        type="button" variant="outline" size="icon"
        className="relative border-border bg-card text-foreground shadow-none"
        aria-label={count ? `Notificações, ${unread}` : "Notificações"}
        aria-expanded={open} aria-haspopup="dialog" title="Notificações"
        onClick={() => { setFilter("all"); setOpen(true); }}
      >
        <Bell size={19} strokeWidth={1.9} aria-hidden />
        {count > 0 && (
          <span aria-hidden className="absolute -right-1.5 -top-1.5 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#f87164] px-1 text-[10px] font-bold text-[#381111] ring-2 ring-card">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Button>
      {open && today && createPortal(
        <>
          <Modal
            open title="Notificações" className="max-w-xl"
            inactive={!!selected} onClose={() => { setOpen(false); setEditing(null); }}
          >
            {loading ? (
              <p className="flex items-center gap-2 py-6 text-sm text-muted" role="status">
                <LoaderCircle size={16} className="animate-spin" aria-hidden />
                Carregando vencimentos…
              </p>
            ) : ledgerUnavailable ? (
              <EmptyState
                icon={CircleAlert} title="Não foi possível consultar os vencimentos"
                action={<Button
                  type="button" size="sm" disabled={retrying}
                  onClick={() => {
                    setRetrying(true);
                    void refresh().catch(() => undefined).finally(() => setRetrying(false));
                  }}
                >{retrying ? "Atualizando…" : "Tentar novamente"}</Button>}
              />
            ) : !alerts.length ? (
              <EmptyState
                icon={CircleCheck} title="Tudo em dia"
                description="Nenhum atraso ou vencimento para hoje e os próximos 3 dias."
              />
            ) : (
              <>
                <div role="group" aria-label="Filtrar notificações" className="grid grid-cols-2 gap-1.5 min-[410px]:flex">
                  {filters.map(value => (
                    <button
                      key={value} type="button" aria-pressed={value === filter}
                      onClick={() => setFilter(value)}
                      className={cn(
                        "min-h-10 rounded-xl px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring sm:px-3.5",
                        value === filter ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-muted"
                      )}
                    >
                      {value === "all" ? "Todas" : periods[value].label}
                    </button>
                  ))}
                </div>
                <div className="my-2 flex flex-wrap items-center justify-between gap-1">
                  <span role="status" className="text-xs font-medium text-muted">
                    {count ? unread : "Todas lidas"}
                  </span>
                  <Button
                    type="button" variant="ghost" size="sm"
                    className="px-1.5 text-xs text-primary"
                    disabled={!count} onClick={() => markRead(ids)}
                  >
                    <CheckCheck size={16} aria-hidden /> Marcar todas como lidas
                  </Button>
                </div>
                {!visible.length && (
                  <p className="py-8 text-center text-sm text-muted" role="status">
                    Nenhum lançamento neste período.
                  </p>
                )}
                <ul className="divide-y divide-border">
                  {visible.map(({ id, period, dueDate, transaction }) => {
                    const { label, style, icon: Icon } = periods[period];
                    const { title, amount } = notificationDetails(transaction, hidden);
                    const isRead = read.has(id);
                    return (
                      <li key={id} className="flex items-center gap-2 py-2">
                        <button
                          type="button" aria-haspopup="dialog"
                          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2 text-left hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring"
                          onClick={() => { markRead([id]); setEditing(transaction.id); }}
                        >
                          <span className={cn("relative flex size-10 shrink-0 items-center justify-center rounded-xl", style)}>
                            <Icon size={18} aria-hidden />
                            {!isRead && (
                              <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-[#f87164] ring-2 ring-card">
                                <span className="sr-only">Não lida</span>
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs text-muted">
                              {label} · <time dateTime={dueDate}>{formatDateBR(dueDate)}</time>
                            </span>
                            <span className={cn("mt-1 block truncate text-sm", isRead ? "font-medium" : "font-bold")}>{title}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                              <span className="font-medium tabular-nums text-muted">{amount}</span>
                              <span className="inline-flex items-center gap-1 font-semibold text-primary">
                                {hidden && <Eye size={13} aria-hidden />}
                                {hidden ? "Revelar e editar" : "Ver e editar"}
                                <ChevronRight size={13} aria-hidden />
                              </span>
                            </span>
                          </span>
                        </button>
                        <Button
                          type="button" size="icon" variant="ghost"
                          aria-label={isRead ? "Lida" : `Marcar como lida, ${title}, ${formatDateBR(dueDate)}`}
                          title={isRead ? "Lida" : "Marcar como lida"}
                          disabled={isRead} onClick={() => markRead([id])}
                          className={isRead ? "text-primary" : "border border-border"}
                        >
                          {isRead ? <CheckCheck size={17} aria-hidden /> : <Check size={17} aria-hidden />}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {deviceAlerts && !loading && !ledgerUnavailable && (
              <div className="mt-4">{deviceAlerts}</div>
            )}
          </Modal>
          <TransactionModal
            open={!!selected} transaction={selected} onClose={() => setEditing(null)}
          />
        </>, document.body
      )}
    </>
  );
}
