import { snapshot, withBank } from "@/lib/pluggy/server";

export function GET(request: Request) {
  return withBank(request, ctx => snapshot(ctx, true));
}
