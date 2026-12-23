export const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

export function jsonError(status: number, error: string) {
  return json({ error }, status);
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export async function readJson(
  request: Request,
  maxBytes = 8_192
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, response: jsonError(413, "Corpo da requisição grande demais.") };
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, response: jsonError(400, "Não foi possível ler o corpo.") };
  }
  if (text.length > maxBytes) {
    return { ok: false, response: jsonError(413, "Corpo da requisição grande demais.") };
  }
  if (!text.trim()) {
    return { ok: false, response: jsonError(400, "Envie um JSON.") };
  }

  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: jsonError(400, "JSON inválido.") };
  }
}

export function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
