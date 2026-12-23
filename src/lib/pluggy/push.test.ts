import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHmac } from "node:crypto";
import { sendNotification } from "web-push";
vi.mock("web-push", async importOriginal => ({...await importOriginal<typeof import("web-push")>(), sendNotification:vi.fn()}));
import { deviceSettings, notifyCards, notifyPix, validDevice } from "./push";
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

function pushFixture() {
  dir = mkdtempSync(tmpdir()+"/push-");
  vi.stubEnv("MONEY_PUSH_DIR",dir);
  vi.stubEnv("PLUGGY_ITEM_ID","demo");
  const pix = [{id:"pix-anterior",decision:"import"}];
  const cards = [{id:"compra-anterior"}];
  const cardQuery = {
    select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(),
    range:vi.fn().mockResolvedValue({data:cards}),
  };
  const bankQuery = {
    select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(),
    limit:vi.fn().mockReturnThis(), maybeSingle:async()=>({data:{account_id:"account",synced_at:"today"}}),
    range:async()=>({data:pix}),
  };
  const db = {from:(name:string) => name === "pluggy_card_entries" ? cardQuery : bankQuery};
  const ctx = {user:{id:"u"},supabase:db} as unknown as ApiContext;
  const send = vi.mocked(sendNotification).mockResolvedValue({statusCode:201,headers:{},body:""});
  return {ctx,pix,cards,cardQuery,send};
}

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

it("avisa cada dispositivo só sobre as compras novas desde a sua inscrição",async()=>{
  const {ctx,cards,cardQuery,send} = pushFixture();
  const other = {...subscription,endpoint:"https://web.push.apple.com/other"};
  await deviceSettings(ctx,{subscription,action:"on"});
  expect(cardQuery.select).toHaveBeenCalledWith("id");
  expect(cardQuery.eq).toHaveBeenCalledWith("user_id","u");
  expect(cardQuery.eq).toHaveBeenCalledWith("item_id","demo");
  expect(cardQuery.eq).toHaveBeenCalledWith("notify",true);
  expect(cardQuery.order).toHaveBeenCalledWith("created_at",{ascending:false});

  cards.unshift({id:"nova"});
  await deviceSettings(ctx,{subscription:other,action:"on"});
  await Promise.all([notifyCards(ctx),notifyCards(ctx)]);
  expect(send).toHaveBeenCalledExactlyOnceWith(subscription,JSON.stringify({purchaseId:"nova"}),expect.anything());
  cards.unshift({id:"outra"});
  await notifyCards(ctx);
  expect(send).toHaveBeenCalledTimes(3);
  expect(send).toHaveBeenCalledWith(other,JSON.stringify({purchaseId:"outra"}),expect.anything());

  await deviceSettings(ctx,{subscription,action:"off"});
  cards.unshift({id:"final"});
  await notifyCards(ctx);
  expect(send).toHaveBeenCalledTimes(4);
  expect(send).toHaveBeenLastCalledWith(other,JSON.stringify({purchaseId:"final"}),expect.anything());
});

it("preserva o histórico de Pix dos dispositivos antigos e separa os avisos por tipo",async()=>{
  const {ctx,pix,cards,send} = pushFixture();
  cards.length = 0;
  await deviceSettings(ctx,{subscription,action:"on"});
  const file = dir+"/"+readdirSync(dir).find(name => name !== "vapid.json");
  const device = JSON.parse(readFileSync(file,"utf8"));
  delete device.seenCards;
  writeFileSync(file,JSON.stringify(device));

  cards.push({id:"mesmo-id"});
  pix.push({id:"mesmo-id",decision:"import"});
  await Promise.all([notifyCards(ctx),notifyPix(ctx),notifyCards(ctx),notifyPix(ctx)]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][1]).toBe(JSON.stringify({purchaseId:"mesmo-id"}));
  expect(send.mock.calls[1][1]).toBe(JSON.stringify({id:"mesmo-id"}));
  expect(send.mock.calls[0][2]?.topic).not.toBe(send.mock.calls[1][2]?.topic);
});

it("repete a entrega de compra após falha temporária e remove inscrições expiradas",async()=>{
  const {ctx,cards,send} = pushFixture();
  vi.spyOn(console,"warn").mockImplementation(()=>{});
  await deviceSettings(ctx,{subscription,action:"on"});
  cards.push({id:"nova"});
  send.mockRejectedValueOnce({statusCode:503});
  await notifyCards(ctx);
  await notifyCards(ctx);
  await notifyCards(ctx);
  expect(send).toHaveBeenCalledTimes(2);
  cards.push({id:"expirada"});
  send.mockRejectedValueOnce({statusCode:410});
  await notifyCards(ctx);
  const status = await deviceSettings(ctx,{subscription,action:"status"});
  expect(await status.json()).toEqual({registered:false});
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
