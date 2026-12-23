"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Landmark } from "lucide-react";
import { useHideValues } from "@/lib/hide-values";
import { formatCurrency } from "@/lib/utils";
import type { BankAccount } from "@/lib/pluggy/statement";

export function bankTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
  }).format(new Date(value));
}

export function BankSummary() {
  const { hidden } = useHideValues();
  const [account, setAccount] = useState<BankAccount | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/open-finance/accounts", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error();
        setAccount((await response.json()).account);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  return (
    <Link href="/contas" className="card flex items-center gap-3 p-4 hover:border-primary sm:px-5">
      <span className="rounded-xl bg-primary-soft p-2.5 text-primary"><Landmark size={20} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">C6 Bank · Conta corrente</p>
        <p className="text-xs text-muted">
          {failed ? "Saldo indisponível" : account
            ? account.updated_at ? "Dados de " + bankTime(account.updated_at) : "Consulta em " + bankTime(account.synced_at)
            : account === null ? "Sincronize seu extrato" : "Consultando saldo…"}
        </p>
      </div>
      {account && <strong className="max-w-[47%] break-words tabular-nums">{formatCurrency(account.balance, hidden)}</strong>}
      <ChevronRight size={18} className="shrink-0 text-muted" />
    </Link>
  );
}
