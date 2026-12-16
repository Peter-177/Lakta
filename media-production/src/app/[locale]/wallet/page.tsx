// AI-authored (Claude Code), feature 009.
import { notFound, redirect } from 'next/navigation';
import { sendAdminToAdminPages } from '@/lib/auth/admin-redirect';
import { currentUser } from '@/lib/auth/session';
import { getTranslations } from 'next-intl/server';
import { getMyWallet } from '@/lib/wallet/get-my-wallet';
import { walletEnabled } from '@/lib/wallet/enabled';
import { formatEgp } from '@/components/booking/session-list';
import { PageHeading } from '@/components/ui/page-heading';
import { TopUpSection } from '@/components/wallet/top-up-section';
import { HistoryList } from '@/components/wallet/history-list';
import { findStudio } from '@/lib/db/queries';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';
import type { Studio } from '@/lib/db/types';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';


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
  await sendAdminToAdminPages(locale);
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
      <PageHeading title={t('title')} />

      {!wallet.ok ? (
        // A balance that cannot be read is never shown as zero.
        <p role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
          {t('unavailable')}
        </p>
      ) : (
        <>
          <section className="relative overflow-hidden rounded-3xl bg-brand-gradient p-6 text-center text-white shadow-lift">
            <div aria-hidden="true" className="pointer-events-none absolute -end-12 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
            <p className="relative text-sm font-medium text-white/85">{t('balance-label')}</p>
            <p className="relative mt-1 font-heading text-4xl font-black">
              {formatEgp(wallet.balanceEgp, safeLocale)}
            </p>
            {/* The form below is long: this leads past it. */}
            {wallet.history.length > 0 && (
              <a
                href="#wallet-history"
                className="relative mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-white underline-offset-4 hover:underline"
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
