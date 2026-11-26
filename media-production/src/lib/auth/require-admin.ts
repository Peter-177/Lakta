import { auth, currentUser } from '@clerk/nextjs/server';

export type RequireAdminResult =
  | { ok: true; userId: string }
  | { ok: false; error: 'NOT_AUTHENTICATED' | 'NOT_AUTHORIZED' };

type RoleHolder = { role?: string } | null | undefined;

/**
 * The single server-side admin check (Constitution Principle IV).
 *
 * The role lives in Clerk publicMetadata. The session token only carries it if the
 * Clerk dashboard has been customised to add a `metadata` claim, so when the claim
 * is absent we read the user record instead.
 */
export async function requireAdmin(): Promise<RequireAdminResult> {
  const { userId, sessionClaims } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  if ((sessionClaims?.metadata as RoleHolder)?.role === 'admin') {
    return { ok: true, userId };
  }

  const user = await currentUser();
  if ((user?.publicMetadata as RoleHolder)?.role === 'admin') {
    return { ok: true, userId };
  }

  return { ok: false, error: 'NOT_AUTHORIZED' };
}
