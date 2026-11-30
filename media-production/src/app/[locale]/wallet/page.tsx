// AI-authored (Claude Code), feature 009.
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@clerk/nextjs/server';
import { getTranslations } from 'next-intl/server';
import { getMyWallet } from '@/lib/wallet/get-my-wallet';
import { walletEnabled } from '@/lib/wallet/enabled';
import { formatEgp } from '@/components/booking/session-list';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';

export const instant = false;

export default async function WalletPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  if (!walletEnabled()) notFound();

  const user = await currentUser();
  if (!user) {
    redirect(`/${safeLocale}/sign-in?redirect_url=/${safeLocale}/wallet`);
  }

  const [t, wallet] = await Promise.all([
    getTranslations({ locale: safeLocale, namespace: 'wallet' }),
    getMyWallet(),
  ]);

  const request = wallet.ok ? wallet.latestTopUp : null;
  const waiting = request?.status === 'pending';
  const rejected = request?.status === 'rejected';
  const approved = request?.status === 'approved' ? request.receivedAmountEgp : null;

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold text-text-primary sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-text-secondary">{t('intro')}</p>
      </header>

      {!wallet.ok ? (
        // A balance that cannot be read is never shown as zero.
        <p role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
          {t('unavailable')}
        </p>
      ) : (
        <>
          <section className="rounded-3xl border border-accent-violet/50 bg-accent-violet/10 p-6 text-center">
            <p className="text-sm font-medium text-text-secondary">{t('balance-label')}</p>
            <p className="mt-1 text-4xl font-extrabold text-text-primary">
              {formatEgp(wallet.balanceEgp, safeLocale)}
            </p>
          </section>

          {waiting && request && (
            <section className="rounded-3xl border border-warning/40 bg-warning/10 p-5">
              <h2 className="text-base font-bold text-text-primary">{t('pending-title')}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {t('pending-body', {
                  amount: formatEgp(request.declaredAmountEgp, safeLocale),
                  date: formatCairoTime(request.createdAtUtc, { locale: safeLocale, format: 'date-only' }),
                })}
              </p>
            </section>
          )}

          {rejected && request && (
            <section className="rounded-3xl border border-error/40 bg-error/10 p-5">
              <h2 className="text-base font-bold text-error">{t('rejected-title')}</h2>
              <p className="mt-1 text-sm text-text-primary">
                {t('rejected-reason')}:{' '}
                <span dir="auto" className="whitespace-pre-line">{request.rejectionReason}</span>
              </p>
            </section>
          )}

          {approved !== null && request && (
            <section className="rounded-3xl border border-success/40 bg-success/10 p-5">
              <h2 className="text-base font-bold text-text-primary">{t('approved-title')}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {t('approved-body', { amount: formatEgp(approved, safeLocale) })}
              </p>
              {approved !== request.declaredAmountEgp && (
                <p className="mt-1 text-sm font-medium text-text-primary">
                  {t('approved-differs', { declared: formatEgp(request.declaredAmountEgp, safeLocale) })}
                </p>
              )}
            </section>
          )}

          {!waiting && (
            <Link
              href={`/${safeLocale}/wallet/top-up`}
              className="rounded-full bg-accent-magenta px-6 py-3.5 text-center text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 transition-colors hover:bg-cta-hover"
            >
              {rejected ? t('top-up-again') : t('top-up')}
            </Link>
          )}
        </>
      )}
    </main>
  );
}
