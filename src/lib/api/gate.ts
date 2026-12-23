const PUBLIC_API_PATHS = new Set([
  "/api/open-finance/webhook",
  "/api/v1/auth/login",
  "/api/v1/auth/refresh",
]);

export type ApiGate = "public" | "allow" | "unauthorized" | "app";

/** Decide se a rota da API segue sem cookie, exige Bearer ou cai no app. */
export function apiGate(
  pathname: string,
  hasUser: boolean,
  authorization: string | null
): ApiGate {
  if (PUBLIC_API_PATHS.has(pathname)) return "public";
  if (!pathname.startsWith("/api/v1/") && pathname !== "/api/v1" &&
      !pathname.startsWith("/api/open-finance/")) return "app";
  if (hasUser) return "allow";
  if (/^Bearer\s+\S+/.test(authorization ?? "")) return "allow";
  return "unauthorized";
}
