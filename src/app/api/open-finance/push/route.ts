import { withBank } from "@/lib/pluggy/server";
import { deviceSettings } from "@/lib/pluggy/push";
import { readJson, asObject, jsonError } from "@/lib/api/http";

export function GET(request: Request) {
  return withBank(request, ctx => deviceSettings(ctx, null));
}

export function POST(request: Request) {
  return withBank(request, async ctx => {
    const input = await readJson(request);
    if (!input.ok) return input.response;
    const body = asObject(input.value);
    return body ? deviceSettings(ctx, body) : jsonError(400, "Dados inválidos.");
  });
}
