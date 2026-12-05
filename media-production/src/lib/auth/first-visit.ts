// AI-authored (Claude Code).
import { NextRequest } from 'next/server';

/** The pages anyone may read, with or without the language in front. */
const PUBLIC_PAGE = /^(\/(ar|en))?(\/(studio|book))?\/?$/;

const CLERK_COOKIE = /^(__session|__client_uat|__clerk|__refresh)/;

/**
 * With development keys, Clerk answers a page request that carries no Clerk cookie with a
 * redirect to clerk.accounts.dev. A client that keeps no cookies, such as a search engine, is
 * sent round for ever and never reads the page.
 *
 * Such a request for a public page is handed to Clerk as a plain request instead, so Clerk
 * treats it as signed out, which it is: it can only take sign-in away, never give it. A visitor
 * with any Clerk cookie or parameter goes through as before. It goes by what the request carries,
 * never by who sends it, so search engines see what people see.
 *
 * Production keys do not redirect such a visitor: remove this when the site has them.
 */
export function asFirstVisit(request: NextRequest): NextRequest {
  const { pathname, searchParams } = request.nextUrl;
  if (
    request.method !== 'GET' ||
    !PUBLIC_PAGE.test(pathname) ||
    request.headers.has('authorization') ||
    request.cookies.getAll().some(({ name }) => CLERK_COOKIE.test(name)) ||
    [...searchParams.keys()].some((key) => key.startsWith('__clerk'))
  ) {
    return request;
  }

  const headers = new Headers(request.headers);
  headers.set('accept', '*/*');
  headers.delete('sec-fetch-dest');
  return new NextRequest(request.url, { headers });
}
