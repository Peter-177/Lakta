'use server';
// AI-authored (Claude Code), feature 010.
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requestOrigin, RETURN_COOKIE, safeReturnPath } from './return-path';
import { createSessionClient } from './session';

const localeOf = (form: FormData) => (form.get('locale') === 'en' ? 'en' : 'ar');

/** Sends the visitor to Google; it comes back to /api/auth/callback. */
export async function signInWithGoogle(form: FormData): Promise<void> {
  const locale = localeOf(form);
  const origin = requestOrigin(await headers());
  const returnTo = safeReturnPath(form.get('redirect_url'), origin, `/${locale}`);

  const client = await createSessionClient();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${origin}/api/auth/callback` },
  });
  if (error || !data.url) {
    console.error('[auth] could not start Google sign-in:', error?.message);
    redirect(`/${locale}/sign-in?error=google&redirect_url=${encodeURIComponent(returnTo)}`);
  }

  (await cookies()).set(RETURN_COOKIE, returnTo, {
    httpOnly: true,
    sameSite: 'lax',
    secure: origin.startsWith('https://'),
    maxAge: 600,
    path: '/',
  });
  redirect(data.url);
}

/** Ends this browser's session only. */
export async function signOut(form: FormData): Promise<void> {
  const client = await createSessionClient();
  await client.auth.signOut({ scope: 'local' });
  redirect(`/${localeOf(form)}`);
}
