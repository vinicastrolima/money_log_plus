import { describe, expect, it } from "vitest";
import { apiGate } from "./gate";

describe("apiGate", () => {
  it("libera login e refresh sem sessão", () => {
    expect(apiGate("/api/v1/auth/login", false, null)).toBe("public");
    expect(apiGate("/api/v1/auth/refresh", false, null)).toBe("public");
  });

  it("pede Bearer nas rotas de dados e deixa o app seguir o cookie", () => {
    expect(apiGate("/api/v1/summary", false, null)).toBe("unauthorized");
    expect(apiGate("/api/v1/summary", false, "Bearer token")).toBe("allow");
    expect(apiGate("/api/v1/summary", true, null)).toBe("allow");
    expect(apiGate("/calendario", false, null)).toBe("app");
    expect(apiGate("/api/v1/summary", false, "Bearer ")).toBe("unauthorized");
  });
});
