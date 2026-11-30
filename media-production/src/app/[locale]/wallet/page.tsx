// AI-authored (Claude Code), feature 009.
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@clerk/nextjs/server';
import { getTranslations } from 'next-intl/server';
import { getMyWallet } from '@/lib/wallet/get-my-wallet';
import { walletEnabled } from '@/lib/wallet/enabled';
import { formatEgp } from '@/components/booking/session-list';
import { TopUpSection } from '@/components/wallet/top-up-section';
import { HistoryList } from '@/components/wallet/history-list';
import { findStudio } from '@/lib/db/queries';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';
import type { Studio } from '@/lib/db/types';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';

export const instant = false;

async function studioOrNull(): Promise<Studio | null> {
  try {
    return await findStudio(DEFAULT_STUDIO_ID);
  } catch (err) {
    console.error('[wallet page] could not read the studio:', err);
    return null;
  }
}

export default async function WalletPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  if (!walletEnabled()) notFound();

  const user = await currentUser();
  if (!user) {
    redirect(`/${safeLocale}/sign-in?redirect_url=/${safeLocale}/wallet`);
  }

  const [t, tHistory, wallet] = await Promise.all([
    getTranslations({ locale: safeLocale, namespace: 'wallet' }),
    getTranslations({ locale: safeLocale, namespace: 'wallet.history' }),
    getMyWallet(),
  ]);

  const request = wallet.ok ? wallet.latestTopUp : null;
  const waiting = request?.status === 'pending';
  const rejected = request?.status === 'rejected';
  const approved = request?.status === 'approved' ? request.receivedAmountEgp : null;
  // One waiting request at a time: no account and no form until it is decided (US1 scenario 3).
  const topUp =
    wallet.ok && !waiting
      ? await Promise.all([
          studioOrNull(),
          getTranslations({ locale: safeLocale, namespace: 'wallet.topup' }),
          getTranslations({ locale: safeLocale, namespace: 'checkout.proof' }),
        ])
      : null;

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
            {/* The form below is long: this leads past it. */}
            {wallet.history.length > 0 && (
              <a
                href="#wallet-history"
                className="mt-2 inline-block py-1 text-sm font-semibold text-accent-violet hover:underline"
              >
                {tHistory('see')}
              </a>
            )}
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

          {topUp && (
            <TopUpSection
              locale={safeLocale}
              heading={rejected ? t('top-up-again') : t('top-up')}
              studio={topUp[0]}
              t={topUp[1]}
              tProof={topUp[2]}
            />
          )}

          <HistoryList locale={safeLocale} history={wallet.history} t={tHistory} />
        </>
      )}
    </main>
  );
}
