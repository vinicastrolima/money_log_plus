import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as ask } from "@/app/api/financial-assistant/route";
import { POST as purge } from "@/app/api/financial-assistant/purge/route";
import { isAssistantOriginAllowed } from "./financial-assistant-origin";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));

const internal = "http://127.0.0.1:3217";
const external = "https://money.example";

function post(origin?: string, base = internal) {
  const headers = new Headers();
  if (origin !== undefined) headers.set("Origin", origin);
  return new Request(base + "/api/financial-assistant", { method: "POST", headers });
}

afterEach(() => vi.unstubAllEnvs());

describe("Origem do assistente financeiro", () => {
  it.each(["http://localhost:3000", "https://preview.vercel.app"])(
    "preserva o comportamento sem configuração em %s",
    (base) => {
      vi.stubEnv("MONEY_LOG_ORIGIN", undefined);
      expect(isAssistantOriginAllowed(post(base, base))).toBe(true);
      expect(isAssistantOriginAllowed(post(undefined, base))).toBe(true);
      expect(isAssistantOriginAllowed(post(external, base))).toBe(false);
    }
  );

  it("aceita a origem pública nos dois POSTs e mantém as validações seguintes", async () => {
    vi.stubEnv("MONEY_LOG_ORIGIN", external + ":443/");
    expect((await ask(post(external))).status).toBe(415); // Sem JSON.
    expect((await purge(post(external))).status).toBe(401); // Sem sessão.
  });

  it.each([internal, "null", external + ".invalid", external + ":4433", "http://money.example"])(
    "recusa %s mesmo com cabeçalhos de proxy",
    async (origin) => {
      vi.stubEnv("MONEY_LOG_ORIGIN", external);
      const request = post(origin);
      request.headers.set("X-Forwarded-Host", origin.split("://").at(-1)!);
      request.headers.set("X-Forwarded-Proto", "https");
      expect((await ask(request)).status).toBe(403);
      expect((await purge(request)).status).toBe(403);
    }
  );

  it.each(["money.example", "https://user@money.example", external + "/path", "https://[", "file:///"])(
    "recusa configuração inválida sem liberar o endereço interno (%s)",
    (invalid) => {
      vi.stubEnv("MONEY_LOG_ORIGIN", invalid);
      expect(isAssistantOriginAllowed(post(internal))).toBe(false);
    }
  );
});
