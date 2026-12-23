import { apiGate } from "@/lib/api/gate";
import { NO_STORE_HEADERS } from "@/lib/api/http";
import { notificationDestination } from "@/lib/pluggy/notification-link";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthRoute = request.nextUrl.pathname.startsWith("/login");
  const gate = apiGate(
    request.nextUrl.pathname,
    Boolean(user),
    request.headers.get("authorization")
  );

  if (gate === "public" || gate === "allow") return supabaseResponse;
  if (gate === "unauthorized") {
    return NextResponse.json(
      { error: "Não autenticado. Envie Authorization: Bearer <access_token>." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!user && !isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && isAuthRoute) {
    const target = notificationDestination(request.nextUrl.searchParams);
    return NextResponse.redirect(new URL(target, request.url));
  }

  return supabaseResponse;
}
