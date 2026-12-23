"use client";

import { useState } from "react";
import { useData } from "@/components/data-provider";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Label, Select } from "@/components/ui/input";
import { useHideValues } from "@/lib/hide-values";
import type { BankEntry, Review } from "@/lib/pluggy/statement";
import type { Transaction, TxType } from "@/lib/types";
import { formatCurrency, formatDateBR } from "@/lib/utils";

interface Props {
  entry: BankEntry;
  matches: Transaction[];
  busy: boolean;
  error: string;
  close: () => void;
  save: (review: Review) => void;
}

export function BankReview({ entry, matches, busy, error, close, save }: Props) {
  const { hidden } = useHideValues();
  const { categories } = useData();
  const [category, setCategory] = useState("");
  const [type, setType] = useState<TxType>(entry.direction === "out" ? "diaria" : "prevista");
  const [target, setTarget] = useState(matches.length ? "" : "new");
  const selected = matches.find(t => t.id === target);
  const income = entry.direction === "in";
  const restored = entry.decision === "ignore";

  return (
    <Modal open onClose={() => { if (!busy) close(); }} title="Revisar movimentação">
      <div className="space-y-4 short-screen:space-y-3">
        <div className="rounded-xl bg-surface p-(--panel-pad)">
          <p className="text-xs text-muted">{formatDateBR(entry.date)} · {entry.is_pix ? "Pix" : "C6 Bank"}</p>
          <p className="my-1 break-words font-medium">{entry.description}</p>
          <strong className={`tabular-nums [overflow-wrap:anywhere] ${income ? "text-income" : "text-expense"}`}>
            {income ? "+" : "−"}{formatCurrency(entry.amount, hidden)}
          </strong>
        </div>
        {restored ? (
          <p className="text-sm">Voltar para a fila de revisão sem alterar o orçamento?</p>
        ) : (
          <>
            {matches.length > 0 && (
              <div>
                <Label htmlFor="target">Sugestões de vínculo</Label>
                <p id="target-hint" className="mb-2 text-sm text-muted">
                  {income ? "Entradas" : "Saídas"} do mesmo valor com até 31 dias de diferença.
                  Confira a data e a descrição antes de vincular.
                </p>
                <Select id="target" aria-describedby="target-hint" disabled={busy} value={target} onChange={e => setTarget(e.target.value)}>
                  <option value="">Escolha como registrar</option>
                  {matches.map(t => (
                    <option key={t.id} value={t.id}>
                      Vincular · {formatDateBR(t.date)} · {t.credit_card_id ? "Fatura " : ""}{t.description}
                    </option>
                  ))}
                  <option value="new">Importar como nova transação</option>
                </Select>
                {selected && (
                  <div role="status" className="mt-2 rounded-xl bg-primary-soft p-3 text-sm">
                    <p className="break-words font-semibold">
                      {formatDateBR(selected.date)} · {selected.credit_card_id ? "Fatura " : ""}{selected.description}
                    </p>
                    <p className="mt-1">
                      Ao confirmar, este lançamento ficará concluído com a data e a categoria originais.
                    </p>
                  </div>
                )}
              </div>
            )}
            {target === "new" && (
              <div className="grid gap-3 min-[390px]:grid-cols-2">
                <div className={income ? "col-span-full" : "min-w-0"}>
                  <Label htmlFor="category">Categoria</Label>
                  <Select id="category" value={category} onChange={e => setCategory(e.target.value)}>
                    <option value="">Sem categoria</option>
                    {categories.filter(c => c.kind === "both" || c.kind === (income ? "income" : "expense"))
                      .map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </div>
                {!income && (
                  <div className="min-w-0">
                    <Label htmlFor="budget">Tipo de saída</Label>
                    <Select id="budget" value={type} onChange={e => setType(e.target.value as TxType)}>
                      <option value="prevista">Prevista</option>
                      <option value="diaria">Gasto diário</option>
                    </Select>
                  </div>
                )}
              </div>
            )}
            <p className="text-sm text-muted">Ignore transferências próprias ou pagamentos já contabilizados.</p>
          </>
        )}
        {error && <p role="alert" className="text-sm text-expense">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 max-sm:[&>button]:grow">
          {restored ? (
            <Button disabled={busy} onClick={() => save({ action: "restore" })}>Voltar à revisão</Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => save({ action: "ignore" })}>Ignorar</Button>
              <Button disabled={busy || (target !== "new" && !selected)} onClick={() => save(target === "new"
                ? { action: "import", type, category: category || null }
                : { action: "link", target })}>
                {busy ? "Salvando…" : target === "new" ? "Importar" : "Confirmar vínculo"}
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
