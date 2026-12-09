// AI-authored (Claude Code), feature 009.
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';
import { TopUpForm } from '@/components/wallet/top-up-form';
import type { Studio } from '@/lib/db/types';

type Translate = (key: string) => string;

/**
 * Everything a customer needs to add money: the terms, where to send it, then the
 * amount and the receipt. `t` reads "wallet.topup"; `tProof` reads "checkout.proof".
 */
export function TopUpSection({
  locale,
  heading,
  studio,
  t,
  tProof,
}: {
  locale: 'ar' | 'en';
  heading: string;
  /** Null when it could not be read. */
  studio: Studio | null;
  t: Translate;
  tProof: Translate;
}) {
  // Never substitute a made-up account: money would go to the wrong place.
  const account = studio?.instapay_destination;

  return (
    <section aria-labelledby="top-up-heading" className="flex flex-col gap-5">
      <h2 id="top-up-heading" className="text-lg font-bold text-text-primary">
        {heading}
      </h2>

      {!account ? (
        <p role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
          {t('no-details')}
        </p>
      ) : (
        <>
          {/* Shown before the transfer details, so it is read before money moves (FR-011). */}
          <div className="rounded-3xl border border-warning/40 bg-warning/10 p-5">
            <h3 className="text-base font-bold text-text-primary">{t('terms-title')}</h3>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-sm text-text-primary">
              <li>{t('terms-use')}</li>
              <li>{t('terms-payback')}</li>
              <li>{t('terms-review')}</li>
            </ul>
          </div>

          <InstaPayCard
            accountNumber={account}
            accountHolder={studio.instapay_account_holder}
            locale={locale}
            labels={{ instructionsHeading: t('instapay-heading') }}
            steps={[t('step-send'), t('step-screenshot'), t('step-upload')]}
          />

          <div className="rounded-3xl border border-border-default bg-bg-elevated shadow-card p-5 sm:p-6">
            <TopUpForm
              locale={locale}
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
          </div>
        </>
      )}
    </section>
  );
}
