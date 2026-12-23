"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  AlarmClock, Bell, BellRing, CalendarDays, Check, CheckCheck,
  ChevronRight, CircleAlert, CircleCheck, Eye, LoaderCircle, X,
} from "lucide-react";
import { useData } from "@/components/data-provider";
import { TransactionModal } from "@/components/transaction-modal";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { useHideValues } from "@/lib/hide-values";
import {
  dueNotifications, notificationAccess, notificationDetails, notificationStorageKey,
  parseNotificationState, pendingDeviceAlerts, shouldInvite, updateNotificationState,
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

function useNotificationState(key: string) {
  const raw = React.useSyncExternalStore(subscribe, () => snapshot(key), () => null);
  return React.useMemo(() => parseNotificationState(raw), [raw]);
}

function save(key: string, active: string[] | null, changes: Partial<NotificationState>) {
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
  return notificationAccess({
    secure: window.isSecureContext,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: ("standalone" in navigator && navigator.standalone === true)
      || window.matchMedia("(display-mode: standalone)").matches,
    permission: typeof window.Notification?.requestPermission === "function"
      ? window.Notification.permission : undefined,
  });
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

function useDeviceDelivery(storageKey: string, ids: string[], enabled: boolean) {
  const permission = React.useSyncExternalStore(subscribe, devicePermission, () => null);
  const [failed, setFailed] = React.useState(false);
  const active = enabled && permission === "granted";

  React.useEffect(() => {
    if (!active || !ids.length) return;
    let cancelled = false;
    async function notify() {
      if (cancelled || devicePermission() !== "granted") return;
      const pending = pendingDeviceAlerts(parseNotificationState(snapshot(storageKey)), ids);
      if (!pending.length) return;
      await showDeviceAlert();
      setFailed(false);
      save(storageKey, ids, { sent: pending });
    }
    // Releia os IDs dentro do bloqueio para evitar avisos duplicados entre abas.
    const task = navigator.locks
      ? navigator.locks.request(storageKey, notify)
      : Promise.resolve().then(notify);
    void task.catch(() => {
      if (!cancelled) {
        save(storageKey, null, { enabled: false });
        setFailed(true);
      }
    });
    return () => { cancelled = true; };
  }, [active, ids, storageKey]);
  return failed && !active;
}

const instructions = {
  "install-ios": "No Safari, toque em Compartilhar → Adicionar à Tela de Início. Abra pelo ícone e toque em Ativar.",
  "unsupported-ios": "Use o iOS ou iPadOS 16.4 ou posterior e abra o app pela Tela de Início.",
  "denied-ios": "Em Ajustes → Notificações → Money Log Plus, permita as notificações e volte ao app.",
  denied: "Permita notificações para este site nas configurações do navegador e volte ao app.",
  insecure: "Abra o site usando HTTPS para ativar as notificações.",
  unsupported: "Este navegador não oferece notificações. Você ainda pode consultar os avisos no sino.",
};

export function NotificationInvite({ userId }: { userId: string }) {
  const pathname = usePathname();
  return pathname === "/"
    ? <DeviceAlertSettings key={userId} storageKey={notificationStorageKey(userId)} invite />
    : null;
}

function DeviceAlertSettings({ storageKey, invite = false, failed = false }: {
  storageKey: string;
  invite?: boolean;
  failed?: boolean;
}) {
  const state = useNotificationState(storageKey);
  const permission = React.useSyncExternalStore(subscribe, devicePermission, () => null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  if (!permission || (invite && !shouldInvite(state, permission))) return null;
  const active = state.enabled && permission === "granted";
  const canToggle = permission === "default" || permission === "granted";

  async function toggle() {
    if (active) {
      save(storageKey, null, { enabled: false, inviteDismissed: true });
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = permission === "granted" ? permission : await Notification.requestPermission();
      if (result === "default") setError("Permissão pendente. Toque em Ativar e escolha Permitir.");
      save(storageKey, null, { enabled: result === "granted" });
    } catch {
      setError("Não foi possível ativar os avisos. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  const description = !canToggle ? instructions[permission]
    : error || (failed ? "O dispositivo não exibiu o aviso. Tente ativar novamente."
      : "Lembretes com o app aberto, sem exibir valores ou descrições.");
  return (
    <div className={cn(
      "flex flex-wrap items-center gap-2 rounded-2xl p-3.5 sm:gap-3",
      invite ? "mb-(--page-gap) border border-primary/25 bg-primary-soft" : "mb-4 bg-surface-muted",
    )}>
      <BellRing size={18} className="hidden shrink-0 text-primary sm:block" aria-hidden />
      <div className="min-w-0 flex-[1_1_11rem]">
        <p className="text-sm font-semibold">{invite ? "Avisos de vencimento" : "Avisos neste dispositivo"}</p>
        <p className="mt-1 text-xs leading-5 text-muted" role="status">{description}</p>
      </div>
      {(canToggle || invite) && (
        <div className="ml-auto flex items-center gap-1">
          {canToggle && (
            <Button
              type="button" size="sm" variant={active ? "outline" : "primary"}
              onClick={toggle} disabled={busy}
              aria-label={invite ? "Ativar avisos de vencimento"
                : active ? "Desativar avisos neste dispositivo" : "Ativar avisos neste dispositivo"}
            >
              {busy ? "Aguarde" : active ? "Desativar" : "Ativar"}
            </Button>
          )}
          {invite && (
            <Button
              type="button" size="icon" variant="ghost" disabled={busy}
              aria-label="Dispensar convite de notificações"
              onClick={() => save(storageKey, null, { inviteDismissed: true })}
            >
              <X size={18} aria-hidden />
            </Button>
          )}
        </div>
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
  const state = useNotificationState(storageKey);
  const alerts = React.useMemo(
    () => today && !loading && !ledgerUnavailable
      ? dueNotifications(transactions, creditCards, userId, today)
      : [],
    [today, loading, ledgerUnavailable, transactions, creditCards, userId]
  );
  const ids = React.useMemo(() => alerts.map(item => item.id), [alerts]);
  const deliveryFailed = useDeviceDelivery(storageKey, ids, state.enabled);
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
      {open && today && (
        <>
          <Modal
            open title="Notificações" className="max-w-xl"
            inactive={!!selected} onClose={() => { setOpen(false); setEditing(null); }}
          >
            <DeviceAlertSettings storageKey={storageKey} failed={deliveryFailed} />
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
          </Modal>
          <TransactionModal
            open={!!selected} transaction={selected} onClose={() => setEditing(null)}
          />
        </>
      )}
    </>
  );
}
