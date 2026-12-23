// Mostra somente capacidades. Não registra chaves, saldos ou identificadores.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

async function check() {
  const env = parseEnv(readFileSync("/etc/money-log-plus.env", "utf8"));
  const api = "https://api.pluggy.ai";
  const options = { redirect: "error", signal: AbortSignal.timeout(20000) };
  const auth = await fetch(api + "/auth", {
    ...options, method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET }),
  });
  if (!auth.ok) throw Error();
  const { apiKey } = await auth.json();
  if (!apiKey || !env.PLUGGY_ITEM_ID) throw Error();
  const get = path => fetch(api + path, { ...options, headers: { "X-API-KEY": apiKey } });
  const hooks = await get("/webhooks");
  console.log("Leitura de webhooks via API — HTTP", hooks.status);
  if (hooks.ok) {
    const { results } = await hooks.json();
    console.log("Webhook para o Money Log encontrado:", results.some(h =>
      h.url?.startsWith("https://moneylog.vcldev.com.br/") && !h.disabled));
  }
  const cards = await get("/accounts?" + new URLSearchParams({itemId: env.PLUGGY_ITEM_ID, type:"CREDIT"}));
  if (!cards.ok) throw Error();
  console.log("Cartão disponível na conexão:", (await cards.json()).results.some(
    a => a.itemId === env.PLUGGY_ITEM_ID && a.type === "CREDIT" && a.subtype === "CREDIT_CARD"));
}
check().catch(() => { console.error("Não foi possível concluir a consulta."); process.exitCode = 1; });
