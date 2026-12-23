"use client";

import { useState } from "react";
import Link from "next/link";
import { canAdjustCount, cardAmount, cardCandidates, matchesCardTotal } from "@/components/c6-card-matches";
import { useData } from "@/components/data-provider";
import { HideValuesToggle } from "@/components/hide-values-toggle";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useHideValues } from "@/lib/hide-values";
import type { CardEntry } from "@/lib/pluggy/card";
import type { CardPurchase } from "@/lib/types";
import { formatCurrency, formatDateBR } from "@/lib/utils";

export type CardAction =
  | { action: "ignore" | "restore" }
  | { action: "link"; target: string }
  | { action: "import"; totalAmount: number; installments: number; category: string | null }
  | { action: "category"; purchase: CardPurchase; category: string | null };

const reasons: Record<string, string> = {
  baseline: "Esta compra faz parte do histórico. Confira se já está na fatura.",
  duplicate: "Encontramos um possível lançamento em duplicidade. Confira a compra antes de vincular.",
  installment: "Vincule esta parcela à compra original para preservar as demais parcelas.",
  subscription: "Pode ser uma assinatura. Se ela já estiver em Cartões, ignore esta cobrança.",
  uncertain: "Confira no comprovante o valor total e o número de parcelas.",
  changed: "A cobrança mudou ou deixou de aparecer no extrato. Confira a fatura do C6 antes de ajustar a compra em Cartões. O registro original foi preservado.",
  estimated: "O total foi estimado a partir do valor da parcela. Confira o comprovante e ajuste em Cartões, se necessário.",
  pending: "Aguardando confirmação do banco. Confira os detalhes antes de registrar.",
};

interface Props {
  entry: CardEntry;
  cardId: string | null;
  busy: boolean;
  error: string;
  save: (action: CardAction) => void;
  close: () => void;
}

export function C6CardReview({ entry, cardId, busy, error, save, close }: Props) {
  const { categories, cardPurchases } = useData();
  const { hidden } = useHideValues();
  const purchase = cardPurchases.find(p => p.id === entry.purchase_id && p.credit_card_id === cardId);
  const [category, setCategory] = useState(purchase?.category_id ?? "");
  const [target, setTarget] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [total, setTotal] = useState(entry.total_amount?.toFixed(2).replace(".", ",") ?? "");
  const [count, setCount] = useState(String(entry.installments));
  const totalAmount = cardAmount(total);
  const installments = Number(count);
  const valid = matchesCardTotal(entry, totalAmount, installments);
  const { suggestions, others } = cardCandidates(entry, cardPurchases, cardId);
  const selected = [...suggestions, ...others].find(p => p.id === target);
  const reason = entry.reason && (!entry.decision || entry.reason === "changed" || entry.reason === "estimated")
    && reasons[entry.reason];
  const currency = (value: number) => formatCurrency(value, hidden);
  const summarize = (p: CardPurchase) =>
    `${formatDateBR(p.purchase_date)} · ${p.description} · ${currency(p.total_amount)} em ${p.installments}x`;
  const categoryField = (
    <div>
      <Label htmlFor="card-category">Categoria da compra</Label>
      <Select id="card-category" disabled={busy} value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">Sem categoria</option>
        {categories.filter(c => c.kind !== "income").map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
    </div>
  );

  return (
    <Modal open onClose={() => { if (!busy) close(); }} title="Compra no crédito">
      <div className="space-y-4 text-sm short-screen:space-y-3">
        <div className="rounded-xl bg-surface p-(--panel-pad) [overflow-wrap:anywhere]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted">C6 Bank · {formatDateBR(entry.date)} · {entry.status === "PENDING" ? "Pendente no banco" : "Confirmada"}</span>
            <HideValuesToggle />
          </div>
          <p className="mb-1 font-medium">{entry.description}</p>
          <strong className="text-base tabular-nums">{currency(entry.amount)}</strong>
          {entry.installment > entry.installments ? <p className="mt-1 text-muted">Parcela {entry.installment}, quantidade a conferir</p>
          : entry.installments > 1 && <p className="mt-1 text-muted">
            Parcela {entry.installment}/{entry.installments}
            {entry.total_amount != null && <> · Total {currency(entry.total_amount)}</>}
          </p>}
        </div>
        {entry.decision === "ignore" ? (
          <>
            <p>Devolver a compra à revisão? A fatura ficará como está.</p>
            <Button disabled={busy} onClick={() => save({ action: "restore" })}>Voltar à revisão</Button>
          </>
        ) : (
          <>
            {reason && <p className="rounded-xl bg-primary-soft p-3">{reason}</p>}
            {purchase ? (
              <>
                <p className="[overflow-wrap:anywhere]">Na fatura · {summarize(purchase)}</p>
                {categoryField}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href="/cartoes" className="py-3 font-semibold text-primary hover:underline">Ver cartões</Link>
                  <Button disabled={busy || (category || null) === purchase.category_id}
                    onClick={() => save({ action: "category", purchase, category: category || null })}>
                    {busy ? "Salvando…" : "Salvar categoria"}
                  </Button>
                </div>
              </>
            ) : entry.decision || !cardId ? (
              <p>Compra indisponível para edição. Confira os lançamentos em Cartões.</p>
            ) : creating ? (
              <>
                {hidden ? <p>Mostre os valores para conferir o total antes de importar.</p> : (
                  <>
                    <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
                      <div>
                        <Label htmlFor="card-total">Total da compra (R$)</Label>
                        <Input id="card-total" inputMode="decimal" placeholder="0,00" disabled={busy}
                          value={total} onChange={e => { setTotal(e.target.value); setConfirmed(false); }} />
                      </div>
                      <div>
                        <Label htmlFor="card-count">Parcelas</Label>
                        <Input id="card-count" inputMode="numeric" maxLength={2} disabled={busy || !canAdjustCount(entry)}
                          value={count} onChange={e => { setCount(e.target.value); setConfirmed(false); }} />
                      </div>
                    </div>
                    {!valid && <p className="text-muted">Confira se o total corresponde ao valor cobrado em 1 a 48 parcelas.</p>}
                    {categoryField}
                    <label className="flex items-start gap-3 rounded-xl bg-surface p-3">
                      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" disabled={busy || !valid}
                        checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
                      <span>Conferi que esta compra e suas parcelas ainda não estão na fatura.</span>
                    </label>
                  </>
                )}
                <div className="flex flex-wrap justify-end gap-2 max-sm:[&>button]:grow">
                  <Button variant="outline" disabled={busy} onClick={() => { setCreating(false); setConfirmed(false); }}>Voltar</Button>
                  <Button disabled={busy || hidden || !valid || !confirmed}
                    onClick={() => save({ action: "import", totalAmount, installments, category: category || null })}>
                    {busy ? "Salvando…" : "Importar compra"}
                  </Button>
                </div>
              </>
            ) : (
              <>
                {suggestions.length + others.length > 0 && (
                  <div>
                    <Label htmlFor="card-target">Vincular a uma compra já lançada</Label>
                    <Select id="card-target" value={target} onChange={e => setTarget(e.target.value)} disabled={busy}>
                      <option value="">{suggestions.length ? "Ver sugestões de vínculo" : "Selecione a compra original"}</option>
                      {suggestions.length > 0 && <optgroup label="Valor total ou parcela compatível">
                        {suggestions.map(p => <option key={p.id} value={p.id}>{summarize(p)}</option>)}
                      </optgroup>}
                      {others.length > 0 && <optgroup label="Outras compras do cartão">
                        {others.map(p => <option key={p.id} value={p.id}>{summarize(p)}</option>)}
                      </optgroup>}
                    </Select>
                    {selected ? (
                      <p role="status" className="mt-2 rounded-xl bg-primary-soft p-3 [overflow-wrap:anywhere]">
                        {summarize(selected)}. O vínculo preserva os valores e as parcelas dessa compra.
                      </p>
                    ) : suggestions.length > 0 && (
                      <p className="mt-2 text-muted [overflow-wrap:anywhere]">
                        {suggestions.length === 1 ? `Possível vínculo · ${summarize(suggestions[0])}`
                          : `${suggestions.length} compras com total ou parcela compatível. Confira o vínculo antes de importar.`}
                      </p>
                    )}
                  </div>
                )}
                {entry.installment > 1 && <p className="text-muted">Apenas a primeira parcela pode gerar uma compra nova.</p>}
                <div className="flex flex-wrap items-center justify-end gap-2 max-sm:[&>button]:grow">
                  <Button variant="outline" disabled={busy} onClick={() => save({ action: "ignore" })}>Ignorar</Button>
                  {selected ? (
                    <Button disabled={busy} onClick={() => save({ action: "link", target })}>Confirmar vínculo</Button>
                  ) : entry.installment === 1 && (
                    <Button variant="secondary" disabled={busy} onClick={() => setCreating(true)}>É uma nova compra</Button>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {error && <p role="alert" className="text-expense">{error}</p>}
      </div>
    </Modal>
  );
}
