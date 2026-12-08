import { auth, currentUser } from '@/lib/auth/session';

export type RequireAdminResult =
  | { ok: true; userId: string }
  | { ok: false; error: 'NOT_AUTHENTICATED' | 'NOT_AUTHORIZED' };

/**
 * The single server-side admin check (Constitution Principle IV).
 *
 * The role lives in the account's `app_metadata`, which only the owner can change
 * (see `session.ts`).
 */
export async function requireAdmin(): Promise<RequireAdminResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  const user = await currentUser();
  if (user?.publicMetadata.role === 'admin') return { ok: true, userId };

  return { ok: false, error: 'NOT_AUTHORIZED' };
}
