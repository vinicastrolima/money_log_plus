import { syncStatement, withBank } from "@/lib/pluggy/server";

export function POST(request: Request) {
  return withBank(request, syncStatement);
}
