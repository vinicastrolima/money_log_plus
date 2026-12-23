import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

const script = readFileSync("public/sw.js", "utf8");
const uuid = "f3872c80-d0e6-48c2-a9f1-be040325a808";
const origin = "https://money.example";

function worker() {
  const handlers:Record<string,(event:unknown)=>void> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue([]);
  const self = {
    location:{origin}, registration:{showNotification}, clients:{openWindow,matchAll},
    addEventListener:(name:string,fn:(event:unknown)=>void) => { handlers[name]=fn; },
  };
  runInNewContext(script,{self,URL});
  function dispatch(name:string, event:object) {
    const waitUntil = vi.fn();
    handlers[name]({...event,waitUntil});
    return waitUntil.mock.calls[0]?.[0];
  }
  const receive = (payload:object) => dispatch("push",{data:{json:()=>payload}});
  const click = (data:object) => dispatch("notificationclick",{notification:{data,close:vi.fn()}});
  return {showNotification,openWindow,matchAll,receive,click};
}

it("avisa sem dados da compra e abre o lançamento com o app fechado", async () => {
  const {showNotification,openWindow,receive,click} = worker();
  await receive({purchaseId:uuid,description:"privada",amount:12});
  const options = showNotification.mock.calls[0][1];
  expect(options.data).toEqual({purchaseId:uuid});
  expect(options.body).toContain("cartão");
  expect(options.body).not.toContain("privada");
  expect(options.body).not.toContain("12");
  await click(options.data);
  expect(openWindow).toHaveBeenCalledExactlyOnceWith("/contas?compra="+uuid);
});

it("navega até a compra na janela atual e recupera o foco",async()=>{
  const {matchAll,openWindow,click} = worker();
  const focus = vi.fn();
  const navigate = vi.fn().mockResolvedValue({focus});
  matchAll.mockResolvedValue([{url:origin+"/cartoes",navigate}]);
  await click({purchaseId:uuid});
  expect(navigate).toHaveBeenCalledWith("/contas?compra="+uuid);
  expect(focus).toHaveBeenCalledTimes(1);
  expect(openWindow).not.toHaveBeenCalled();
});

it("mantém o caminho de Pix mesmo que a janela anterior tenha sido fechada",async()=>{
  const {matchAll,openWindow,showNotification,receive,click} = worker();
  matchAll.mockResolvedValue([{url:origin+"/",navigate:vi.fn().mockRejectedValue(Error())}]);
  await receive({id:uuid});
  const options = showNotification.mock.calls[0][1];
  expect(options.body).toContain("Pix");
  await click(options.data);
  expect(openWindow).toHaveBeenCalledWith("/contas?pix="+uuid);
});

it("não abre destinos arbitrários recebidos no push",async()=>{
  const {showNotification,receive,click,openWindow} = worker();
  const data = {purchaseId:"https://outro.test/"};
  await receive(data);
  expect(showNotification).not.toHaveBeenCalled();
  await click(data);
  expect(openWindow).toHaveBeenCalledWith("/");
});
