import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/session';

/**
 * An admin works in the admin pages only: a customer page sends them there. This decides what is
 * shown, not who may do what; every admin page and action checks the role itself (`requireAdmin`).
 */
export async function sendAdminToAdminPages(locale: string): Promise<void> {
  if ((await currentUser())?.publicMetadata.role === 'admin') redirect(`/${locale}/admin`);
}
