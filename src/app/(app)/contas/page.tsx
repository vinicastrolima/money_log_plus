"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, ExternalLink, Landmark, RefreshCw } from "lucide-react";
import { useData } from "@/components/data-provider";
import { BankReview } from "@/components/bank-review";
import { bankTime } from "@/components/bank-summary";
import { HideValuesToggle } from "@/components/hide-values-toggle";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { useHideValues } from "@/lib/hide-values";
import { possibleMatches, type BankEntry, type Review, type Statement } from "@/lib/pluggy/statement";
import { cn, formatCurrency, formatDateBR } from "@/lib/utils";

const passport = "https://passport.pluggy.ai";
const decisions = { import: "Importado", link: "Vinculado", ignore: "Ignorado" };

async function fetchBank(path: "transactions" | "sync", body?: object, signal?: AbortSignal): Promise<Statement> {
  const res = await fetch("/api/open-finance/" + path, {
    cache: "no-store", signal, method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json", "X-Money-Log": "1" } : {},
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) throw new Error("Sessão expirada. Entre novamente.");
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "Não foi possível consultar o extrato.");
  return result;
}

function message(e: unknown) {
  return e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError)
    ? e.message : "Falha na conexão. Recarregue a página e tente novamente.";
}

export default function AccountsPage() {
  const { bankAccess } = useData();
  if (bankAccess === "forbidden") return <PageHeader title="Contas indisponíveis" />;
  if (bankAccess === "setup") return (
    <div className="space-y-(--page-gap)">
      <PageHeader title="Contas" description="Acompanhe o saldo e revise as movimentações do C6 Bank." />
      <Card className="grid gap-4 sm:p-7 short-screen:gap-2 xl:grid-cols-[1fr_2fr] xl:gap-x-8">
        <div className="flex items-center gap-3 xl:flex-col xl:items-start">
          <Landmark className="shrink-0 text-primary" size={26} />
          <h2 className="text-lg font-semibold">Conectar o C6 pelo Open Finance</h2>
        </div>
        <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 short-screen:space-y-2 xl:row-span-2">
          <li>Abra o Pluggy Passport e autorize a leitura da conta corrente no app do C6.</li>
          <li>Em <strong>Acesso via API</strong>, selecione a conexão do C6 e crie o acesso.</li>
          <li>Configure no servidor as credenciais da Pluggy, o identificador da conexão e o ID do titular no Supabase. Após reiniciar o servidor, volte aqui para sincronizar.</li>
        </ol>
        <a href={passport} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-semibold text-primary hover:underline">
          Abrir Pluggy Passport <ExternalLink size={16} />
        </a>
      </Card>
    </div>
  );
  return <BankStatement />;
}

function BankStatement() {
  const { loading, ledgerUnavailable, transactions, refresh } = useData();
  const { hidden } = useHideValues();
  const [data, setData] = useState<Statement>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [active, setActive] = useState<BankEntry | null>(null);
  const account = data?.account;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const current = await fetchBank("transactions", undefined, signal);
        setData(current);
        if (current.autoSyncDue && !signal.aborted) setData(await fetchBank("sync", {}, signal));
      } catch (e) {
        if (!signal.aborted) setError(message(e));
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function submit(review?: Review) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (review && active && account) {
        const result = await fetchBank("transactions", { id: active.id, syncedAt: account.synced_at, ...review });
        setData(result);
        setActive(null);
        if (review.action === "link" || review.action === "import") await refresh();
        setNotice(review.action === "restore" ? "Movimento devolvido à revisão." : "Revisão salva.");
      } else if (!review) {
        setData(await fetchBank("sync", {}));
        setNotice("Extrato sincronizado. Revise os movimentos antes de importar.");
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const matches = useMemo(() => {
    const linked = new Set((data?.entries ?? []).map(e => e.transaction_id ?? ""));
    return new Map(data?.entries.filter(e => !e.decision)
      .map(e => [e.id, possibleMatches(e, transactions, linked)]));
  }, [transactions, data]);
  const rows = data?.entries.filter(e => filter === "all" ||
    (filter === "pix" ? e.is_pix : !e.decision)) ?? [];

  return (
    <div className="space-y-(--page-gap)">
      <PageHeader title="Contas" description="Consulte o extrato e escolha o que entra no orçamento."
        inlineActions
        actions={<>
          <HideValuesToggle className="size-11" />
          <Button className="max-sm:px-3" disabled={busy} onClick={() => submit()}>
            <RefreshCw size={16} className={busy && !active ? "animate-spin" : ""} />
            {busy && !active ? "Consultando…" : "Sincronizar"}
          </Button>
        </>} />
      <Card className="grid items-center gap-3 sm:grid-cols-2 sm:p-6">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold sm:mb-3">
            <Landmark size={19} className="text-primary" /> C6 Bank · Conta corrente
          </div>
          <p className="text-sm text-muted">Saldo informado pelo banco</p>
          <p className="text-2xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-3xl">
            {account ? formatCurrency(account.balance, hidden) : "—"}
          </p>
        </div>
        <div className="space-y-1 text-xs text-muted sm:text-right sm:text-sm">
          {account?.updated_at && <p>Dados de {bankTime(account.updated_at)}</p>}
          <p>{account ? "Consulta em " + bankTime(account.synced_at) : busy ? "Consultando…" : "Sem consulta disponível"}</p>
          <a href={passport} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            Gerenciar no Passport <ExternalLink size={14} />
          </a>
        </div>
      </Card>
      {!active && error && <p role="alert" className="text-sm text-expense">{error}</p>}
      {notice && <p role="status" className="text-sm text-income">{notice}</p>}
      {ledgerUnavailable && <p role="alert">Recarregue a página para consultar os lançamentos existentes antes de importar.</p>}
      {!account ? (
        <EmptyState title={busy ? "Carregando extrato…" : "Nenhuma sincronização concluída"}
          description="Sincronize para consultar os últimos 30 dias. O orçamento só muda após sua revisão." />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-(--panel-pad) short-screen:gap-1">
            <div>
              <h2 className="font-semibold">Extrato · 30 dias</h2>
              <p className="text-xs text-muted">Somente movimentações efetivadas até a consulta</p>
            </div>
            <div className="flex w-full gap-1 sm:w-auto" role="group" aria-label="Filtrar extrato">
              {[["all", "Tudo"], ["pix", "Pix"], ["review", "A revisar (" + matches.size + ")"]].map(([key, label]) =>
                <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
                  className={cn("min-h-11 grow rounded-lg px-2 py-2 text-sm font-semibold sm:px-3", filter === key
                    ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-muted")}>{label}</button>
              )}
            </div>
          </div>
          {rows.length === 0 && <p className="p-6 text-center text-sm text-muted">Nenhum movimento nesta seleção.</p>}
          <ul className="divide-y divide-border">
            {rows.map(e => {
              const income = e.direction === "in";
              const Icon = income ? ArrowDownLeft : ArrowUpRight;
              const canReview = !e.decision || e.decision === "ignore";
              return (
                <li key={e.id}>
                  <button type="button" disabled={!canReview || busy || loading || ledgerUnavailable}
                    onClick={() => { setActive(e); setError(""); setNotice(""); }}
                    className="flex w-full items-center gap-2 px-(--panel-pad) py-3.5 text-left enabled:hover:bg-surface sm:gap-3 short-screen:py-2.5">
                    <span className={cn("hidden rounded-full p-2 sm:block", income ? "bg-income-bg text-income" : "bg-expense-bg text-expense")}><Icon size={18} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium sm:text-base">{e.description}</span>
                      <span className="block text-xs text-muted">
                        {formatDateBR(e.date)}{e.is_pix ? " · Pix" : ""}
                        {Boolean(matches.get(e.id)?.length) && <span className="text-warning"> · Possível duplicata</span>}
                      </span>
                    </span>
                    <span className="min-w-0 max-w-[47%] text-right">
                      <span className={cn("block text-sm font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-base", income ? "text-income" : "text-expense")}>
                        {income ? "+" : "−"}{formatCurrency(e.amount, hidden)}
                      </span>
                      <span className={cn("block text-xs", canReview ? "text-primary" : "text-muted")}>
                        {e.decision ? decisions[e.decision] : "Revisar"}
                      </span>
                    </span>
                    {canReview && <ChevronRight size={15} className="shrink-0 text-muted" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {active && <BankReview entry={active} matches={matches.get(active.id) ?? []}
        error={error} busy={busy} save={submit} close={() => { setActive(null); setError(""); }} />}
    </div>
  );
}
