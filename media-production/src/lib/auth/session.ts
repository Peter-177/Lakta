// AI-authored (Claude Code), feature 010. Server only.
import { createServerClient } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { isSessionCookie, supabaseAuthEnv } from './supabase-env';

/** What the app reads about the person signed in. */
export interface SessionUser {
  id: string;
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddress: { emailAddress: string } | null;
  emailAddresses: { emailAddress: string }[];
  /** Google gives no phone number; a booking asks for one. */
  primaryPhoneNumber: { phoneNumber: string } | null;
  /** From `app_metadata`, which only the owner can change. Never from `user_metadata`. */
  publicMetadata: { role?: 'admin' };
}

/** The client that holds the visitor's session. Booking data uses the other, server-key client. */
export async function createSessionClient() {
  const store = await cookies();
  const { url, key } = supabaseAuthEnv();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // A page cannot write cookies; proxy.ts has already refreshed the session.
        }
      },
    },
  });
}

/** Sign-in is by Google only: an account made any other way counts as signed out. */
export function toSessionUser(user: User): SessionUser | null {
  const providers: unknown[] = user.app_metadata.providers ?? [user.app_metadata.provider];
  if (!providers.includes('google')) return null;

  const fullName = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? '').trim();
  const [first, ...rest] = fullName.split(/\s+/);
  const email = user.email ? { emailAddress: user.email } : null;

  return {
    id: user.id,
    firstName: first || null,
    lastName: rest.join(' ') || null,
    primaryEmailAddress: email,
    emailAddresses: email ? [email] : [],
    primaryPhoneNumber: null,
    publicMetadata: user.app_metadata.role === 'admin' ? { role: 'admin' } : {},
  };
}

/**
 * The person signed in, or null. `getUser()` asks Supabase, so a forged or revoked session is
 * refused and a role just given counts at once. A visitor with no session cookie costs nothing.
 */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  if (!store.getAll().some(({ name }) => isSessionCookie(name))) return null;

  const client = await createSessionClient();
  const { data, error } = await client.auth.getUser();
  return error || !data.user ? null : toSessionUser(data.user);
});

export async function auth(): Promise<{ userId: string | null }> {
  return { userId: (await currentUser())?.id ?? null };
}
