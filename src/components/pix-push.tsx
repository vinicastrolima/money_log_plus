"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";

const api = "/api/open-finance/push";
export function PixPush({ credit = false }: { credit?: boolean }) {
  const [key, setKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    async function load() {
    if (!("PushManager" in window && "serviceWorker" in navigator && "Notification" in window)) {
      setError("No iPhone, instale o app na Tela de Início e abra pelo ícone para ativar.");
      return;
    }
      const response = await fetch(api, {cache:"no-store"});
      if (!response.ok) throw Error();
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription && Notification.permission === "granted") {
        const status = await fetch(api, {method:"POST",headers:{"Content-Type":"application/json","X-Money-Log":"1"},
          body:JSON.stringify({subscription,action:"status"})});
        setEnabled(status.ok && (await status.json()).registered);
      }
      setKey((await response.json()).publicKey);
    }
    void load().catch(() => setError("Não foi possível consultar o serviço de avisos."));
  }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (!enabled && await Notification.requestPermission() !== "granted") {
        setError("Permita notificações nas configurações deste dispositivo.");
        return;
      }
      const worker = await navigator.serviceWorker.ready;
      let subscription = await worker.pushManager.getSubscription();
      if (!enabled && !subscription) subscription = await worker.pushManager.subscribe({
        userVisibleOnly:true, applicationServerKey:key,
      });
      if (subscription) {
        const response = await fetch(api, {
          method:"POST", headers:{"Content-Type":"application/json","X-Money-Log":"1"},
          body: JSON.stringify({subscription, action: enabled ? "off" : "on"}),
        });
        if (!response.ok) throw Error();
        if (enabled) await subscription.unsubscribe();
      }
      setEnabled(!enabled);
    } catch {
      setError("Não foi possível alterar os avisos. Tente novamente.");
    } finally { setBusy(false); }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/25 bg-primary-soft p-4">
      <BellRing className="text-primary" size={19} aria-hidden />
      <div className="min-w-0 flex-[1_1_12rem]">
        <p className="text-sm font-semibold">Avisos de Pix{credit && " e compras no crédito"} {enabled && "· Ativos"}</p>
        <p role="status" className="mt-1 text-xs leading-5 text-muted">{error ||
          "Receba avisos após a sincronização, mesmo com o app fechado. Toque para revisar."}</p>
      </div>
      {key && <Button disabled={busy} onClick={toggle} size="sm" variant={enabled?"outline":"primary"}>
        {busy ? "Aguarde…" : enabled ? "Desativar" : "Ativar avisos"}
      </Button>}
    </div>
  );
}
