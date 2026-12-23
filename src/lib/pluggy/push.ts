import { createHash } from "node:crypto";
import { readFile, writeFile, rename, readdir, rm } from "node:fs/promises";
import { generateVAPIDKeys, sendNotification, type PushSubscription } from "web-push";
import type { ApiContext } from "@/lib/api/session";
import { fetchAllRows } from "@/lib/api/query";
import { json, jsonError } from "@/lib/api/http";

type Device = { subscription: PushSubscription; seen: string[]; seenCards?: string[] };
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const directory = () => process.env.MONEY_PUSH_DIR;
const prefix = (ctx: ApiContext) => hash(ctx.user.id + ":" + process.env.PLUGGY_ITEM_ID) + "-";
let queue = Promise.resolve();
function exclusive<T>(task: () => Promise<T>) {
  const next = queue.then(task);
  queue = next.then(() => {}, () => {});
  return next;
}

export function validDevice(s: PushSubscription) {
  try {
    const url = new URL(s.endpoint);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)?push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname)) return false;
    return typeof s.keys.auth === "string" && typeof s.keys.p256dh === "string"
      && Buffer.from(s.keys.auth, "base64url").length === 16
      && Buffer.from(s.keys.p256dh, "base64url").length === 65;
  } catch { return false; }
}

async function keys() {
  const file = directory() + "/vapid.json";
  try {
    await writeFile(file, JSON.stringify(generateVAPIDKeys()), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return JSON.parse(await readFile(file, "utf8")) as {publicKey: string; privateKey: string};
}

async function save(file: string, device: Device) {
  await writeFile(file + ".tmp", JSON.stringify(device), {mode: 0o600});
  await rename(file + ".tmp", file);
}

async function pendingPix(ctx: ApiContext) {
  let query = ctx.supabase.from("pluggy_accounts").select("account_id,synced_at")
    .eq("user_id", ctx.user.id).eq("item_id", process.env.PLUGGY_ITEM_ID!.trim());
  if (process.env.PLUGGY_ACCOUNT_ID?.trim()) query = query.eq("account_id", process.env.PLUGGY_ACCOUNT_ID.trim());
  const { data, error } = await query.order("synced_at", {ascending:false}).limit(1).maybeSingle();
  if (error || !data) throw Error();
  return (await fetchAllRows<{id:string;decision:string|null}>((from,to) => ctx.supabase.from("pluggy_entries")
    .select("id,decision").eq("user_id", ctx.user.id).eq("account_id", data.account_id)
    .eq("seen_at", data.synced_at).eq("is_pix", true)
    .order("id").range(from,to))).filter(row => !row.decision || row.decision === "import").map(row => row.id);
}

async function pendingCards(ctx: ApiContext) {
  // O banco marca só compras novas, inclusive as que precisam de revisão.
  const {data, error} = await ctx.supabase.from("pluggy_card_entries").select("id")
    .eq("user_id", ctx.user.id).eq("item_id", process.env.PLUGGY_ITEM_ID!.trim())
    .eq("notify", true).order("created_at", {ascending:false}).order("id").range(0, 499);
  // A ativação dos avisos de Pix continua disponível antes da migração do cartão.
  if (error?.code === "42P01" || error?.code === "PGRST205") return [];
  if (error) throw error;
  return (data ?? []).map(row => row.id as string);
}

export function deviceSettings(ctx: ApiContext, body: Record<string,unknown> | null) {
  return exclusive(async () => {
    if (!directory()) return jsonError(503, "Push indisponível.");
    const {publicKey} = await keys();
    if (!body) return json({publicKey});
    const s = body.subscription as PushSubscription;
    if (!validDevice(s)) return jsonError(400,"Dispositivo inválido.");
    const file = directory() + "/" + prefix(ctx) + hash(s.endpoint) + ".json";
    if (body.action === "status") {
      const registered = (await readdir(directory()!)).includes(file.split("/").pop()!);
      return json({registered});
    }
    if (body.action === "off") await rm(file, {force:true});
    else if (body.action === "on") {
      const subscription = {endpoint:s.endpoint, keys:{auth:s.keys.auth,p256dh:s.keys.p256dh}};
      const [seen, seenCards] = await Promise.all([pendingPix(ctx), pendingCards(ctx)]);
      await save(file, {subscription, seen, seenCards});
    } else return jsonError(400,"Ação inválida.");
    return json({ok:true});
  });
}

export function notifyPix(ctx: ApiContext) {
  return notify(ctx, "pix");
}

export function notifyCards(ctx: ApiContext) {
  return notify(ctx, "card");
}

async function notify(ctx: ApiContext, kind: "pix" | "card") {
  if (!directory()) return;
  await exclusive(async () => {
    const files = (await readdir(directory()!)).filter(f => f.startsWith(prefix(ctx)) && f.endsWith(".json"));
    if (!files.length) return;
    const ids = await (kind === "card" ? pendingCards(ctx) : pendingPix(ctx));
    if (!ids.length) return;
    const vapidDetails = {subject:"https://moneylog.vcldev.com.br", ...await keys()};
    const field = kind === "card" ? "seenCards" : "seen";
    for (const name of files) {
      const file = directory() + "/" + name;
      const device: Device = JSON.parse(await readFile(file,"utf8"));
      // Inscrições anteriores ao cartão já têm o histórico de Pix em "seen".
      const seen = new Set(device[field] ?? []);
      for (const id of ids.filter(id => !seen.has(id)).slice(0, 10)) {
        const payload = kind === "card" ? {purchaseId:id} : {id};
        const topic = hash(kind === "card" ? "card:" + id : id).slice(0,32);
        try {
          await sendNotification(device.subscription, JSON.stringify(payload),
            {vapidDetails, TTL:86400, timeout:5000, urgency:"high", topic});
        } catch (e) {
          if ([404,410].includes((e as {statusCode:number}).statusCode)) await rm(file,{force:true});
          else console.warn("Aviso pendente para nova tentativa.");
          break;
        }
        seen.add(id);
        device[field] = [...seen].slice(-20000);
        await save(file, device);
      }
    }
  });
}
