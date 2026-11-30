// AI-authored (Claude Code), feature 009.
import { notFound, redirect } from 'next/navigation';
import { walletEnabled } from '@/lib/wallet/enabled';

export const instant = false;

/** The form moved into "My Balance". This address stays for old links. */
export default async function TopUpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!walletEnabled()) notFound();
  redirect(`/${locale === 'ar' ? 'ar' : 'en'}/wallet`);
}
