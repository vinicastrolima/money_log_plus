import { createHmac, timingSafeEqual } from "node:crypto";
import { writeFile } from "node:fs/promises";

export async function POST(request: Request) {
  const secret = process.env.PLUGGY_WEBHOOK_SECRET;
  const dir = process.env.MONEY_PUSH_DIR;
  if (!secret || !dir || !process.env.PLUGGY_ITEM_ID) return new Response(null, {status:404});
  const signature = /^t=(\d+),\s*v1=([a-f0-9]{64})$/i.exec(request.headers.get("x-pluggy-signature") ?? "");
  if (!signature || Math.abs(Date.now()/1000 - Number(signature[1])) > 300) {
    return new Response(null, {status:401});
  }
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 262144) return new Response(null, {status:413});
  const mac = createHmac("sha256",secret).update(signature[1]+".").update(raw).digest();
  if (!timingSafeEqual(mac,Buffer.from(signature[2],"hex"))) return new Response(null,{status:401});
  const data = JSON.parse(raw.toString());
  // O evento só acorda a consulta autenticada. Nunca seguimos links do payload.
  if (data?.itemId === process.env.PLUGGY_ITEM_ID &&
      ["transactions/created","transactions/updated","item/updated"].includes(data.event)) {
    await writeFile(dir + "/sync-request", "", {mode:0o600});
  }
  return new Response(null,{status:200});
}
