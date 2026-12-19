import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";

export async function middleware(request) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        get(name) {
          return request.cookies.get(name)?.value;
        },
        set(name, value, options) {
          response.cookies.set({ name, value, ...options });
        },
        remove(name, options) {
          response.cookies.set({ name, value: "", ...options });
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isProtected =
    path.startsWith("/admin") ||
    path.startsWith("/proprietaire") ||
    path.startsWith("/profil") ||
    path.startsWith("/mes-reservations");

  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/login";
    url.searchParams.set("redirect", path);
    return NextResponse.redirect(url);
  }

  // Client connecté dont l'email n'est pas encore vérifié : on l'envoie saisir son code.
  // Les propriétaires et les admins ne sont pas concernés (ils n'ont pas de ligne dans "clients").
  if (user && (path.startsWith("/profil") || path.startsWith("/mes-reservations"))) {
    const { data: client } = await supabase
      .from("clients")
      .select("email_verifie_at")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (client && !client.email_verifie_at) {
      const url = request.nextUrl.clone();
      url.pathname = "/auth/verifier";
      url.search = "";
      url.searchParams.set("redirect", path);
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/proprietaire/:path*",
    "/profil/:path*",
    "/mes-reservations/:path*",
  ],
};