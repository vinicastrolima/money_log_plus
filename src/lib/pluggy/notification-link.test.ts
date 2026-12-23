import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { updateSession } from "@/lib/supabase/middleware";
import { notificationDestination } from "./notification-link";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/ssr", () => ({createServerClient: () => ({auth:{getUser}})}));
const id = "f3872c80-d0e6-48c2-a9f1-be040325a808";
const origin = "https://money.example";

it.each(["compra", "pix"])("mantém a referência de %s na ida e na volta do login", async key => {
  const target = "/contas?" + key + "=" + id;
  getUser.mockResolvedValueOnce({data:{user:null}});
  const signedOut = await updateSession(new NextRequest(origin + target));
  const login = new URL(signedOut.headers.get("location")!);
  expect(login.pathname).toBe("/login");
  expect(notificationDestination(login.searchParams)).toBe(target);
  getUser.mockResolvedValueOnce({data:{user:{id:"u"}}});
  const signedIn = await updateSession(new NextRequest(login));
  expect(signedIn.headers.get("location")).toBe(origin + target);
});

it("aceita apenas um destino local com o identificador do movimento", () => {
  expect(notificationDestination(new URLSearchParams("compra=https://outro.test"))).toBe("/");
  expect(notificationDestination(new URLSearchParams("pix=inválido"))).toBe("/");
  expect(notificationDestination(new URLSearchParams("compra="+id+"&next=https://outro.test")))
    .toBe("/contas?compra="+id);
});
