// AI-authored (Claude Code), feature 009.
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@clerk/nextjs/server';
import { getTranslations } from 'next-intl/server';
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';
import { TopUpForm } from '@/components/wallet/top-up-form';
import { getMyWallet } from '@/lib/wallet/get-my-wallet';
import { walletEnabled } from '@/lib/wallet/enabled';
import { findStudio } from '@/lib/db/queries';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';
import type { Studio } from '@/lib/db/types';

export const instant = false;

async function studioOrNull(): Promise<Studio | null> {
  try {
    return await findStudio(DEFAULT_STUDIO_ID);
  } catch (err) {
    console.error('[top-up page] could not read the studio:', err);
    return null;
  }
}

export default async function TopUpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  if (!walletEnabled()) notFound();

  const user = await currentUser();
  if (!user) {
    redirect(`/${safeLocale}/sign-in?redirect_url=/${safeLocale}/wallet/top-up`);
  }

  const wallet = await getMyWallet();
  // One waiting request at a time: show it instead of a second form (US1 scenario 3).
  if (wallet.ok && wallet.latestTopUp?.status === 'pending') {
    redirect(`/${safeLocale}/wallet`);
  }

  const [t, tWallet, tProof] = await Promise.all([
    getTranslations({ locale: safeLocale, namespace: 'wallet.topup' }),
    getTranslations({ locale: safeLocale, namespace: 'wallet' }),
    getTranslations({ locale: safeLocale, namespace: 'checkout.proof' }),
  ]);
  const studio = wallet.ok ? await studioOrNull() : null;
  // Never substitute a made-up account: money would go to the wrong place.
  const account = studio?.instapay_destination;

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-extrabold text-text-primary">{t('title')}</h1>

      {!wallet.ok || !account ? (
        <p role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
          {wallet.ok ? t('no-details') : tWallet('unavailable')}
        </p>
      ) : (
        <>
          {/* Shown before the transfer details, so it is read before money moves (FR-011). */}
          <section className="rounded-3xl border border-warning/40 bg-warning/10 p-5">
            <h2 className="text-base font-bold text-text-primary">{t('terms-title')}</h2>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-sm text-text-primary">
              <li>{t('terms-use')}</li>
              <li>{t('terms-payback')}</li>
              <li>{t('terms-review')}</li>
            </ul>
          </section>

          <InstaPayCard
            accountNumber={account}
            accountHolder={studio.instapay_account_holder}
            locale={safeLocale}
            labels={{ instructionsHeading: t('instapay-heading') }}
            steps={[t('step-send'), t('step-screenshot'), t('step-upload')]}
          />

          <section className="rounded-3xl border border-border-default bg-bg-elevated p-5 sm:p-6">
            <TopUpForm
              locale={safeLocale}
              labels={{
                amountLabel: t('amount-label'),
                amountHint: t('amount-hint'),
                invalidAmount: t('error-amount'),
                notSignedIn: t('error-sign-in'),
                storage: t('error-storage'),
                closed: t('error-closed'),
                internal: t('error-internal'),
                uploader: {
                  dragDropTitle: t('upload-title'),
                  acceptedFormats: tProof('accepted-formats'),
                  maxSize: tProof('max-size'),
                  invalidType: tProof('error.invalid-type'),
                  tooLarge: tProof('error.too-large'),
                  empty: tProof('error.empty'),
                },
              }}
            />
          </section>
        </>
      )}

      <Link href={`/${safeLocale}/wallet`} className="self-start text-sm text-text-secondary hover:text-text-primary">
        {t('back')}
      </Link>
    </main>
  );
}
