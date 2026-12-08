import { createServerClient } from "@supabase/ssr";
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { isSessionCookie, supabaseAuthEnv } from "@/lib/auth/supabase-env";

const intlMiddleware = createMiddleware({
  locales: ["ar", "en"],
  defaultLocale: "ar",
  localePrefix: "always",
  localeDetection: true,
  // The pages name their own language versions. This header named a redirect as the default one.
  alternateLinks: false,
});

export default async function proxy(request: NextRequest) {
  // API routes have no locale prefix and refresh their own session.
  if (request.nextUrl.pathname.startsWith("/api")) return NextResponse.next();

  // A visitor with no session, and a search engine, cost no call to Supabase.
  if (!request.cookies.getAll().some(({ name }) => isSessionCookie(name))) {
    return intlMiddleware(request);
  }

  const written: { name: string; value: string; options?: object }[] = [];
  let cacheHeaders: Record<string, string> = {};
  const { url, key } = supabaseAuthEnv();
  const client = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        // On the request too, so the page rendered now reads the new session.
        for (const { name, value } of list) request.cookies.set(name, value);
        written.push(...list);
        cacheHeaders = { ...cacheHeaders, ...headers };
      },
    },
  });
  // Refreshes an expired session. Pages and actions check the user again themselves.
  await client.auth.getClaims();

  const response = intlMiddleware(request);
  for (const { name, value, options } of written) response.cookies.set(name, value, options);
  for (const [header, value] of Object.entries(cacheHeaders)) response.headers.set(header, value);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|txt|xml)).*)",
    "/(api|trpc)(.*)",
  ],
};
