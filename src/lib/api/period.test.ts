import { describe, expect, it } from "vitest";
import { monthBounds, resolvePeriod } from "./period";

describe("resolvePeriod", () => {
  it("usa o mês informado", () => {
    expect(resolvePeriod(new URLSearchParams("month=2026-12"))).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("recusa mês e intervalo juntos", () => {
    const result = resolvePeriod(
      new URLSearchParams("month=2026-12&from=2026-12-01&to=2026-12-31")
    );
    expect(result).toEqual({ error: "Use month ou from/to, não os dois." });
  });

  it("recusa data invertida e data inexistente", () => {
    expect(resolvePeriod(new URLSearchParams("from=2026-12-10&to=2026-12-01"))).toEqual({
      error: "from não pode ser depois de to.",
    });
    expect(resolvePeriod(new URLSearchParams("from=2026-02-31&to=2026-03-01"))).toEqual({
      error: "Datas inválidas. Use YYYY-MM-DD.",
    });
  });

  it("cai no mês atual de Maceió quando não há filtro", () => {
    const now = new Date("2026-11-21T22:00:00.000Z");
    expect(resolvePeriod(new URLSearchParams(), now, "America/Maceio")).toEqual(
      monthBounds("2026-11")
    );
  });
});
