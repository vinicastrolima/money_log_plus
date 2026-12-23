"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarDays,
  CreditCard,
  Ellipsis,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  List,
  LogOut,
  PieChart,
  Tags,
  type LucideIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { openCurrentTutorial } from "@/components/app-tutorial";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { FinancialAssistant } from "@/components/financial-assistant/financial-assistant";
import { NotificationCenter } from "@/components/notification-center";
import { Modal } from "@/components/ui/modal";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const links: NavItem[] = [
  { href: "/", label: "Painel", icon: LayoutDashboard },
  { href: "/calendario", label: "Calendário", icon: CalendarDays },
  { href: "/lista", label: "Transações", icon: List },
  { href: "/contas", label: "Contas", icon: Landmark },
  { href: "/graficos", label: "Gráficos", icon: PieChart },
  { href: "/cartoes", label: "Cartões", icon: CreditCard },
  { href: "/categorias", label: "Categorias", icon: Tags },
];

const mobileLinks = links.filter((link) =>
  ["/", "/calendario", "/lista", "/cartoes"].includes(link.href),
);

interface NavProps {
  userId: string;
  showBank: boolean;
  userEmail?: string | null;
}

function isLinkActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

function UserAvatar({ email }: { email?: string | null }) {
  const initial = email?.trim().charAt(0).toUpperCase() || "M";
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">
      {initial}
    </span>
  );
}

export function Nav({ userId, userEmail, showBank }: NavProps) {
  const visibleLinks = links.filter(
    (link) => showBank || link.href !== "/contas",
  );
  const moreLinks = visibleLinks.filter((link) => !mobileLinks.includes(link));
  const pathname = usePathname();
  const router = useRouter();
  const supabase = React.useMemo(() => createClient(), []);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const moreActive = moreLinks.some((link) =>
    isLinkActive(pathname, link.href),
  );

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await supabase.auth.signOut();
      setMoreOpen(false);
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  function handleOpenTips() {
    setMoreOpen(false);
    window.requestAnimationFrame(() => openCurrentTutorial());
  }

  return (
    <>
      <aside className="sticky top-0 z-30 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-border bg-sidebar/95 px-(--page-x) pt-[calc(var(--safe-top)+var(--bar-y))] pb-(--bar-y) backdrop-blur-xl max-md:short-screen:relative md:flex md:h-dvh md:w-[4.75rem] md:flex-col md:items-stretch md:gap-0 md:border-r md:border-b-0 md:px-0 md:pt-(--safe-top) md:pb-(--safe-bottom) md:short-screen:overflow-y-auto lg:w-[15rem] xl:w-[16rem]">
        <div className="contents md:flex md:shrink-0 md:flex-col md:items-center md:justify-between md:gap-3 md:px-3 md:pt-6 md:pb-3 md:short-screen:py-2 lg:flex-row lg:px-5 lg:pt-7 lg:pb-6">
          <Link
            href="/"
            className="flex rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
            aria-label="Money Log Plus, ir ao painel"
          >
            <Brand
              compact
              className="max-[364px]:gap-1.5 max-[364px]:[&>span]:text-base max-[335px]:[&>svg]:size-9 max-[310px]:[&>span]:hidden"
            />
          </Link>
          <div className="col-start-3 row-start-1 flex items-center gap-2">
            <NotificationCenter userId={userId} />
            <button
              type="button"
              className="rounded-full focus-visible:outline-2 focus-visible:outline-ring md:hidden"
              onClick={() => setMoreOpen(true)}
              aria-label="Abrir conta e mais opções"
            >
              <UserAvatar email={userEmail} />
            </button>
          </div>
        </div>
        <div className="hidden min-h-0 flex-1 flex-col overflow-y-auto px-3 py-5 md:flex md:short-screen:flex-none md:short-screen:overflow-visible md:short-screen:py-2 lg:px-4">
          <p className="mb-3 hidden px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-muted/80 lg:block">
            Menu
          </p>
          <nav
            className="flex flex-col gap-1.5"
            aria-label="Navegação principal"
          >
            {visibleLinks.map((link) => {
              const active = isLinkActive(pathname, link.href);
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  title={link.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center justify-center gap-3.5 rounded-xl px-3 text-[.92rem] font-medium transition-all motion-safe:hover:translate-x-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:justify-start",
                    active
                      ? "bg-primary-soft font-semibold text-primary"
                      : "text-muted hover:bg-surface-muted hover:text-foreground",
                  )}
                >
                  <Icon
                    size={20}
                    className="shrink-0"
                    strokeWidth={active ? 2.2 : 1.9}
                  />
                  <span className="hidden truncate lg:block">{link.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <FinancialAssistant />
        <div className="hidden shrink-0 border-t border-border p-3 md:block lg:p-4">
          <button
            type="button"
            onClick={handleOpenTips}
            className="mb-2 flex h-11 w-full items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:hidden"
            aria-label="Ver dicas desta tela"
            title="Dicas"
          >
            <HelpCircle size={19} />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex h-11 w-full items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-muted hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:hidden"
            aria-label="Sair da conta"
            title="Sair"
          >
            <LogOut size={19} />
          </button>

          <div className="hidden items-center gap-2 py-1 lg:flex">
            <UserAvatar email={userEmail} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-foreground">Sua conta</p>
              <p className="truncate text-xs text-muted">
                {userEmail || "Money Log"}
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenTips}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Ver dicas desta tela"
              title="Dicas"
            >
              <HelpCircle size={17} />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-muted hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Sair da conta"
              title="Sair"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      <nav
        className="sticky bottom-0 z-40 order-last shrink-0 border-t border-border bg-sidebar/95 px-2 pt-1.5 pb-[max(.5rem,var(--safe-bottom))] shadow-[0_-10px_32px_rgba(15,23,42,0.06)] backdrop-blur-xl md:hidden"
        aria-label="Navegação principal mobile"
      >
        <div className="mx-auto grid min-h-(--tab-height) max-w-lg grid-cols-5 gap-0.5">
          {mobileLinks.map((link) => {
            const active = isLinkActive(pathname, link.href);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary-soft font-semibold text-primary"
                    : "text-muted",
                )}
              >
                <Icon size={20} strokeWidth={active ? 2.3 : 1.9} />
                <span>{link.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={cn(
              "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              moreActive || moreOpen
                ? "bg-primary-soft font-semibold text-primary"
                : "text-muted",
            )}
          >
            <Ellipsis size={20} />
            <span>Mais</span>
          </button>
        </div>
      </nav>

      <Modal
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Mais opções"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-surface p-3.5">
            <UserAvatar email={userEmail} />
            <div className="min-w-0">
              <p className="text-sm font-semibold">Sua conta</p>
              <p className="truncate text-xs text-muted">
                {userEmail || "Money Log"}
              </p>
            </div>
          </div>

          <nav className="grid grid-cols-2 gap-2" aria-label="Mais páginas">
            {moreLinks.map((link) => {
              const active = isLinkActive(pathname, link.href);
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMoreOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-24 flex-col items-start justify-between rounded-2xl border p-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    active
                      ? "border-primary/25 bg-primary-soft font-semibold text-primary"
                      : "border-border bg-card text-foreground hover:bg-surface",
                  )}
                >
                  <Icon size={21} />
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={handleOpenTips}
          >
            <HelpCircle size={17} />
            Ver dica desta tela
          </Button>

          <Button
            type="button"
            variant="outline"
            className="w-full text-expense hover:bg-expense-bg"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            <LogOut size={17} />
            {loggingOut ? "Saindo..." : "Sair da conta"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
