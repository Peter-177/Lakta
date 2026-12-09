'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { cancelBooking, type CancellationAcceptedOutcome } from '@/lib/booking/cancel-booking';
import Link from 'next/link';

interface CancelBookingFormProps {
  bookingId: string;
  expectedOutcome: CancellationAcceptedOutcome;
  locale: 'ar' | 'en';
}

export function CancelBookingForm({
  bookingId,
  expectedOutcome,
  locale,
}: CancelBookingFormProps) {
  const router = useRouter();
  const [instapayDestination, setInstapayDestination] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAr = locale === 'ar';

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await cancelBooking({
        bookingId,
        acceptedOutcome: expectedOutcome,
        instapayDestination: expectedOutcome === 'refundable' ? instapayDestination : undefined,
        reason: reason.trim() || undefined,
      });

      if (!result.ok) {
        if (result.error === 'OUTCOME_CHANGED') {
          setError(
            isAr
              ? 'تغيرت شروط الاسترداد الخاصة بالحجز. يرجى تحديث الصفحة والمحاولة مرة أخرى.'
              : 'The cancellation refund terms have changed. Please refresh and try again.',
          );
        } else if (result.error === 'SESSION_STARTED') {
          setError(
            isAr
              ? 'بدأت الجلسة بالفعل ولا يمكن إلغاؤها الآن.'
              : 'The session has already started and cannot be cancelled.',
          );
        } else if (result.error === 'INSTAPAY_DESTINATION_REQUIRED' || result.error === 'INVALID_INSTAPAY_DESTINATION') {
          setError(
            isAr
              // ⁦ and ⁩ keep "@instapay" left to right inside Arabic text.
              ? 'اكتب رقم موبايل مصري، أو اسم حساب إنستاباي من غير ⁦@instapay⁩ (من ٣ لـ ٢٠ حرف إنجليزي أو رقم أو _).'
              : 'Enter an Egyptian mobile number, or your InstaPay username without @instapay (3 to 20 English letters, digits or _).',
          );
        } else {
          setError(
            isAr
              ? 'حدث خطأ أثناء إلغاء الحجز. يرجى المحاولة مرة أخرى.'
              : 'An error occurred while cancelling the booking.',
          );
        }
        return;
      }

      router.push(`/${locale}/bookings`);
      router.refresh();
    } catch {
      setError(
        isAr
          ? 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.'
          : 'An unexpected error occurred. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleCancel} className="space-y-4">
      {error && (
        <div className="rounded-lg border border-error/40 bg-error/10 p-3 text-sm text-error">
          {error}
        </div>
      )}

      {expectedOutcome === 'refundable' && (
        <div>
          <label className="mb-1 block text-sm font-medium text-text-primary">
            {isAr ? 'حساب إنستاباي لاسترداد العربون (مطلوب)' : 'InstaPay destination for refund (required)'}
          </label>
          <input
            type="text"
            required
            value={instapayDestination}
            onChange={(e) => setInstapayDestination(e.target.value)}
            placeholder={isAr ? '01xxxxxxxxx أو username' : '01xxxxxxxxx or username'}
            className="w-full rounded-lg border border-border-default bg-bg-elevated shadow-card px-4 py-2.5 text-text-primary placeholder:text-text-muted focus:border-accent-violet focus:outline-none"
            dir="ltr"
          />
          <p className="mt-1 text-xs text-text-muted">
            {isAr ? 'رقم موبايل، أو اسم حساب إنستاباي من غير ' : 'A mobile number, or your InstaPay username without '}
            <bdi dir="ltr">@instapay</bdi>.
          </p>
        </div>
      )}

      <div>
        <label className="mb-1 block text-sm font-medium text-text-primary">
          {isAr ? 'سبب الإلغاء (اختياري)' : 'Reason for cancellation (optional)'}
        </label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={isAr ? 'سبب الإلغاء لمساعدتنا في تحسين خدماتنا' : 'Tell us why you are cancelling...'}
          rows={3}
          className="w-full rounded-lg border border-border-default bg-bg-elevated shadow-card px-4 py-2 text-text-primary placeholder:text-text-muted focus:border-accent-violet focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-3 pt-2">
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-lg bg-error px-6 py-3 font-semibold text-white transition-colors hover:bg-error/90 disabled:opacity-50"
        >
          {isSubmitting
            ? isAr ? 'جارٍ الإلغاء...' : 'Cancelling...'
            : isAr ? 'تأكيد الإلغاء' : 'Confirm Cancellation'}
        </button>

        <Link
          href={`/${locale}/bookings`}
          className="flex min-h-11 items-center justify-center text-center text-sm text-text-muted hover:text-text-primary"
        >
          {isAr ? 'الرجوع بدون إلغاء' : 'Go back without cancelling'}
        </Link>
      </div>
    </form>
  );
}
