import { clerkMiddleware } from "@clerk/nextjs/server";
import createMiddleware from "next-intl/middleware";
import type { NextFetchEvent, NextRequest } from "next/server";
import { asFirstVisit } from "@/lib/auth/first-visit";

const intlMiddleware = createMiddleware({
  locales: ["ar", "en"],
  defaultLocale: "ar",
  localePrefix: "always",
  localeDetection: true,
  // The pages name their own language versions. This header named a redirect as the default one.
  alternateLinks: false,
});

const withClerk = clerkMiddleware(async (auth, request) => {
  // API routes have no locale prefix; Clerk still runs for them.
  if (request.nextUrl.pathname.startsWith("/api")) return;
  return intlMiddleware(request);
});

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  return withClerk(asFirstVisit(request), event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|txt|xml)).*)",
    "/(api|trpc)(.*)",
  ],
};
