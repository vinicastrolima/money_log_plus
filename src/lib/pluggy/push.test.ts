import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHmac } from "node:crypto";
import { sendNotification } from "web-push";
vi.mock("web-push", async importOriginal => ({...await importOriginal<typeof import("web-push")>(), sendNotification:vi.fn()}));
import { deviceSettings, notifyPix, validDevice } from "./push";
import { POST } from "@/app/api/open-finance/webhook/route";
import type { ApiContext } from "@/lib/api/session";

let dir = "";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (dir) rmSync(dir,{recursive:true,force:true});
});
const subscription = {endpoint:"https://web.push.apple.com/fake",
  keys:{auth:Buffer.alloc(16).toString("base64url"),p256dh:Buffer.alloc(65).toString("base64url")}};

it("ignora histórico, serializa envios simultâneos e respeita desativação", async () => {
  dir = mkdtempSync(tmpdir()+"/pix-");
  vi.stubEnv("MONEY_PUSH_DIR",dir);
  vi.stubEnv("PLUGGY_ITEM_ID","demo");
  const rows = [{id:"anterior",decision:"import"}];
  const db = {from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),
    maybeSingle:async()=>({data:{account_id:"account",synced_at:"today"}}),range:async()=>({data:rows})};
  const ctx = {user:{id:"u"},supabase:db} as unknown as ApiContext;
  const send = vi.mocked(sendNotification).mockResolvedValue({statusCode:201,headers:{},body:""});
  expect(validDevice({...subscription,endpoint:"https://127.0.0.1/"})).toBe(false);
  expect((await deviceSettings(ctx,{subscription,action:"on"})).ok).toBe(true);
  rows.push({id:"novo",decision:"import"},{id:"ignorado",decision:"ignore"});
  await Promise.all([notifyPix(ctx),notifyPix(ctx)]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][1]).toBe(JSON.stringify({id:"novo"}));
  await deviceSettings(ctx,{subscription,action:"off"});
  rows.push({id:"outro",decision:"import"});
  await notifyPix(ctx);
  expect(send).toHaveBeenCalledTimes(1);
});

it("só aciona a consulta para evento assinado e conexão configurada",async()=>{
  dir = mkdtempSync(tmpdir()+"/pix-");
  vi.stubEnv("MONEY_PUSH_DIR",dir);
  vi.stubEnv("PLUGGY_ITEM_ID","demo");
  vi.stubEnv("PLUGGY_WEBHOOK_SECRET","test");
  const send = (itemId:string, secret:string) => {
    const body=JSON.stringify({itemId,event:"transactions/created"});
    const t=Math.floor(Date.now()/1000);
    const sig=createHmac("sha256",secret).update(t+"."+body).digest("hex");
    return POST(new Request("https://example.org",{method:"POST",body,headers:{"X-Pluggy-Signature":"t="+t+",v1="+sig}}));
  };
  expect((await send("demo","invalid")).status).toBe(401);
  await send("outro","test");
  expect(existsSync(dir+"/sync-request")).toBe(false);
  await send("demo","test");
  expect(existsSync(dir+"/sync-request")).toBe(true);
});
