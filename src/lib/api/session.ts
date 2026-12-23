import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { createClient as createCookieClient } from "@/lib/supabase/server";
import { jsonError } from "./http";

export interface ApiUser {
  id: string;
  email: string | null;
}

export type ApiContext = {
  supabase: SupabaseClient;
  user: ApiUser;
};

function supabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("Supabase não configurado.");
  }
  return { url, key };
}

export function createAuthClient() {
  const { url, key } = supabaseEnv();
  return createSupabaseClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function createBearerClient(accessToken: string): SupabaseClient {
  const { url, key } = supabaseEnv();
  return createSupabaseClient(url, key, {
    accessToken: async () => accessToken,
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

async function userFromAccessToken(accessToken: string): Promise<ApiUser | null> {
  const { url, key } = supabaseEnv();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { id?: unknown; email?: unknown };
  if (typeof body.id !== "string") return null;
  return {
    id: body.id,
    email: typeof body.email === "string" ? body.email : null,
  };
}

export function sessionPayload(session: {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  token_type?: string;
}, user: { id: string; email?: string | null }) {
  return {
    token_type: "bearer",
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in ?? null,
    expires_at: session.expires_at ?? null,
    user: {
      id: user.id,
      email: user.email ?? null,
    },
  };
}

export async function requireApiUser(
  request: Request
): Promise<ApiContext | { response: Response }> {
  const token = bearerToken(request);
  if (token) {
    const user = await userFromAccessToken(token);
    if (!user) {
      return {
        response: jsonError(401, "Token inválido ou expirado. Faça login de novo."),
      };
    }
    return { supabase: createBearerClient(token), user };
  }

  const supabase = await createCookieClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return {
      response: jsonError(
        401,
        "Não autenticado. Envie Authorization: Bearer <access_token>."
      ),
    };
  }
  return {
    supabase,
    user: { id: data.user.id, email: data.user.email ?? null },
  };
}
