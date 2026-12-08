// AI-authored (Claude Code), feature 010. Google sends the visitor back here.
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { RETURN_COOKIE, safeReturnPath } from '@/lib/auth/return-path';
import { createSessionClient } from '@/lib/auth/session';

/**
 * A path, not a whole address: the browser resolves it against the address it is on, which the
 * server behind a proxy does not always know.
 */
const goTo = (path: string) => new Response(null, { status: 303, headers: { Location: path } });

export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const store = await cookies();
  const returnTo = safeReturnPath(store.get(RETURN_COOKIE)?.value, origin, '/ar');
  store.delete(RETURN_COOKIE);

  // No code means the visitor cancelled at Google, or Google refused.
  const code = searchParams.get('code');
  if (code) {
    const client = await createSessionClient();
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) return goTo(returnTo);
    console.error('[auth] code exchange failed:', error.message);
  }

  const locale = /^\/en(\/|$|\?)/.test(returnTo) ? 'en' : 'ar';
  return goTo(`/${locale}/sign-in?error=google&redirect_url=${encodeURIComponent(returnTo)}`);
}
