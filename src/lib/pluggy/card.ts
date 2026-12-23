/** Apenas IDs locais. Identificadores e metadados do provedor ficam no servidor. */
export type CardEntry = {
  id: string;
  date: string;
  description: string;
  amount: number;
  total_amount: number | null;
  installments: number;
  installment: number;
  status: "PENDING" | "POSTED";
  decision: "import" | "link" | "ignore" | null;
  purchase_id: string | null;
  reason: string | null;
  updated_at: string;
};

export type CardFeed = {
  status: "ok" | "unavailable" | "unmapped" | "error";
  syncedAt: string | null;
  updatedAt: string | null;
  cardId: string | null;
  entries: CardEntry[];
};
