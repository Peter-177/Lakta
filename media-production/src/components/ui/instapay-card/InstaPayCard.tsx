'use client';

import { CopyButton } from '@/components/ui/copy-button';
import { LtrField } from '@/components/ui/ltr-field';

interface InstaPayCardProps {
  accountNumber: string;
  accountHolder?: string | null;
  /** A fixed amount to transfer. Without it the customer chooses the amount. */
  depositAmount?: string;
  locale: 'ar' | 'en';
  labels: {
    instructionsHeading: string;
    depositAmountLabel?: string;
    uploadCta?: string;
  };
  /** Without it there is no button: the upload is on the same page. */
  onUploadClick?: () => void;
  /** Replaces the booking steps. */
  steps?: string[];
}

export function InstaPayCard({
  accountNumber,
  accountHolder,
  depositAmount,
  locale,
  labels,
  onUploadClick,
  steps,
}: InstaPayCardProps) {
  const isAr = locale === 'ar';

  return (
    <section className="flex flex-col gap-5 rounded-3xl border border-border-default bg-bg-elevated p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-text-primary">{labels.instructionsHeading}</h2>
        <span className="shrink-0 rounded-full border border-accent-violet/40 bg-accent-violet/15 px-3 py-0.5 text-xs font-bold text-text-primary">
          InstaPay
        </span>
      </div>

      {depositAmount && (
      <div className="rounded-2xl border border-success/30 bg-success/10 p-4 text-center">
        <p className="text-xs font-medium text-text-secondary">{labels.depositAmountLabel}</p>
        <p className="mt-1 text-4xl font-extrabold text-success">{depositAmount}</p>
        <p className="mt-1 text-xs text-text-secondary">
          {isAr ? 'حوّل المبلغ ده بالظبط' : 'Transfer exactly this amount'}
        </p>
      </div>
      )}

      <div className="rounded-2xl border border-border-subtle bg-bg-base/80 p-4">
        <p className="text-xs font-medium text-text-secondary">
          {isAr ? 'حوّل على حساب إنستاباي' : 'Send it to this InstaPay account'}
        </p>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <LtrField as="div" className="min-w-0 break-all font-mono text-xl font-bold text-text-primary">
            {accountNumber}
          </LtrField>
          <CopyButton value={accountNumber} label={isAr ? 'حساب إنستاباي' : 'InstaPay account'} locale={locale} />
        </div>
        {accountHolder && (
          <p className="mt-3 border-t border-border-subtle pt-3 text-sm text-text-secondary">
            {isAr ? 'تأكد إن اسم المستلم: ' : 'Check that the recipient is: '}
            <bdi className="font-semibold text-text-primary">{accountHolder}</bdi>
          </p>
        )}
      </div>

      <ol className="flex flex-col gap-2.5 text-sm text-text-secondary">
        {(steps ??
          (isAr
            ? ['حوّل المبلغ من تطبيق إنستاباي.', 'خد screenshot لشاشة نجاح التحويل.', 'ارفع الصورة هنا قبل ما المهلة تخلص.']
            : ['Send the amount from your InstaPay app.', 'Take a screenshot of the success screen.', 'Upload it here before the time runs out.'])
        ).map((step, index) => (
          <li key={step} className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-violet/20 text-xs font-bold text-text-primary"
            >
              {(index + 1).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>

      {onUploadClick && (
      <button
        type="button"
        onClick={onUploadClick}
        className="rounded-full bg-accent-magenta px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 transition-colors hover:bg-cta-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-magenta"
      >
        {labels.uploadCta}
      </button>
      )}
    </section>
  );
}
