'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { markRefundComplete, type MarkRefundCompleteError } from '@/lib/admin/mark-refund-complete';

type Locale = 'ar' | 'en';

const ERRORS: Partial<Record<MarkRefundCompleteError, Record<Locale, string>>> = {
  REFERENCE_REQUIRED: {
    ar: 'اكتب رقم مرجع التحويل.',
    en: 'Enter the transfer reference.',
  },
  ALREADY_COMPLETED: {
    ar: 'الاسترداد ده متسجّل قبل كده.',
    en: 'This refund was already recorded.',
  },
  REFUND_NOT_FOUND: {
    ar: 'الاسترداد ده مش موجود.',
    en: 'This refund was not found.',
  },
  NOT_AUTHENTICATED: {
    ar: 'سجّل الدخول من جديد.',
    en: 'Sign in again.',
  },
  NOT_AUTHORIZED: {
    ar: 'غير مصرح لك بهذا الإجراء.',
    en: 'You are not allowed to do this.',
  },
};

const UNKNOWN: Record<Locale, string> = {
  ar: 'مقدرناش نتأكد إن الاسترداد اتسجّل. حدّث الصفحة قبل ما تحاول تاني.',
  en: 'We could not tell whether the refund was recorded. Refresh the page before you try again.',
};

/** Records a transfer the admin has already sent by hand. Sends no money. */
export function RecordRefundForm({
  refundId,
  bookingRef,
  amountLabel,
  locale,
}: {
  refundId: string;
  bookingRef: string;
  amountLabel: string;
  locale: Locale;
}) {
  const router = useRouter();
  const inputId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [reference, setReference] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<MarkRefundCompleteError | null>(null);
  const isAr = locale === 'ar';
  const openLabel = isAr ? 'تسجيل الاسترداد' : 'Record refund';

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`${openLabel}: ${bookingRef}`}
        className="w-full rounded-full border border-border-default px-5 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:border-accent-violet hover:bg-accent-violet/15 sm:w-auto"
      >
        {openLabel}
      </button>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const adminReference = reference.trim();
    if (!adminReference) {
      setError('REFERENCE_REQUIRED');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await markRefundComplete({ refundId, adminReference });
      if (result.ok) {
        // Stays disabled until the reloaded list no longer has this refund.
        router.refresh();
        return;
      }
      setError(result.error);
    } catch {
      setError('INTERNAL');
    }
    setIsSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
      <p className="text-sm text-text-primary">
        {isAr
          ? `سجّل بعد ما تبعت ${amountLabel} للعميل من إنستاباي. التسجيل مابيبعتش فلوس، ومينفعش الرجوع فيه.`
          : `Record this only after you have sent ${amountLabel} through InstaPay. Recording does not send money, and it cannot be undone.`}
      </p>

      <div>
        <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-text-primary">
          {isAr ? 'رقم مرجع التحويل في إنستاباي' : 'InstaPay transfer reference'}
        </label>
        <input
          id={inputId}
          type="text"
          dir="ltr"
          maxLength={100}
          autoComplete="off"
          autoFocus
          value={reference}
          onChange={(e) => {
            setReference(e.target.value);
            if (error === 'REFERENCE_REQUIRED') setError(null);
          }}
          className="w-full rounded-lg border border-border-default bg-bg-surface px-4 py-2.5 font-mono text-text-primary focus:border-accent-violet focus:outline-none"
        />
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm text-error">
          <span>{ERRORS[error]?.[locale] ?? UNKNOWN[locale]}</span>
          {error !== 'REFERENCE_REQUIRED' && (
            <button type="button" className="shrink-0 font-semibold underline" onClick={() => router.refresh()}>
              {isAr ? 'تحديث' : 'Refresh'}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-full bg-accent-magenta px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-cta-hover disabled:opacity-50"
        >
          {isSubmitting
            ? isAr ? 'جارٍ التسجيل...' : 'Recording...'
            : isAr ? 'تأكيد التسجيل' : 'Confirm record'}
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => {
            setIsOpen(false);
            setReference('');
            setError(null);
          }}
          className="px-3 py-2 text-sm font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
        >
          {isAr ? 'رجوع' : 'Back'}
        </button>
      </div>
    </form>
  );
}
