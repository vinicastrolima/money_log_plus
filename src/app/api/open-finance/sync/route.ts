import { syncStatement, withBank } from "@/lib/pluggy/server";

export function POST(request: Request) {
  return withBank(request, ctx => syncStatement(ctx, request.headers.get("prefer") === "return=minimal"));
}
