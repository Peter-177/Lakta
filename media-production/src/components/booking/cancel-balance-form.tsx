'use client';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { cancelBooking, type CancelBookingError } from '@/lib/booking/cancel-booking';
import type { CancellationAmounts } from '@/lib/db/types';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';
import { formatEgp } from './session-list';

interface Problem {
  text: string;
  /** Offers My Bookings, where the customer sees the booking as it is now. */
  checkBookings?: boolean;
}

/**
 * Cancels a booking paid from the balance. The amounts on screen and the amount sent are
 * the same state, so the customer can only accept what they can see.
 */
export function CancelBalanceForm({
  bookingId,
  locale,
  deadlineUtc,
  initialAmounts,
}: {
  bookingId: string;
  locale: 'ar' | 'en';
  /** Null when the booking never had a free-cancellation window. */
  deadlineUtc: string | null;
  initialAmounts: CancellationAmounts;
}) {
  const router = useRouter();
  const [amounts, setAmounts] = useState(initialAmounts);
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const isAr = locale === 'ar';
  const money = (amount: number) => formatEgp(amount, locale);
  // Nothing is kept only inside the free window.
  const inWindow = amounts.keptEgp === 0;

  const unknown: Problem = {
    text: isAr
      ? 'مقدرناش نتأكد إن الحجز اتلغى. راجع حجوزاتي قبل ما تحاول تاني.'
      : 'We could not tell whether the booking was cancelled. Check My Bookings before you try again.',
    checkBookings: true,
  };

  const problemFor = (error: CancelBookingError): Problem => {
    switch (error) {
      case 'AMOUNTS_CHANGED':
        return {
          text: isAr
            ? 'المبالغ اتغيرت، فمفيش حاجة اتلغت. راجع المبالغ الجديدة وأكد تاني.'
            : 'The amounts changed, so nothing was cancelled. Check the new amounts and confirm again.',
        };
      case 'SESSION_STARTED':
        return {
          text: isAr
            ? 'الجلسة بدأت ومينفعش تتلغي.'
            : 'The session has already started and cannot be cancelled.',
        };
      case 'BOOKING_NOT_CONFIRMED':
        return {
          text: isAr
            ? 'الحجز ده مينفعش يتلغي دلوقتي، وممكن يكون اتلغى قبل كده.'
            : 'This booking cannot be cancelled now. It may already be cancelled.',
          checkBookings: true,
        };
      case 'INTERNAL':
        return unknown;
      case 'NOT_AUTHENTICATED':
        return {
          text: isAr
            ? 'خرجت من حسابك. سجّل دخولك تاني علشان تلغي.'
            : 'You are signed out. Sign in again to cancel.',
          // My Bookings sends a signed-out visitor to sign in first.
          checkBookings: true,
        };
      default:
        return {
          text: isAr ? 'مقدرناش نلغي الحجز.' : 'The booking could not be cancelled.',
          checkBookings: true,
        };
    }
  };

  const handleCancel = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSubmitting(true);
    setProblem(null);

    try {
      const result = await cancelBooking({
        bookingId,
        acceptedReturnEgp: amounts.returnedEgp,
        reason: reason.trim() || undefined,
      });
      if (result.ok) {
        // Stays disabled while My Bookings loads.
        router.push(`/${locale}/bookings`);
        router.refresh();
        return;
      }
      // Nothing was cancelled. The new amounts need a new confirmation (009 FR-021).
      if (result.actualAmounts) setAmounts(result.actualAmounts);
      setProblem(problemFor(result.error));
    } catch {
      setProblem(unknown);
    }
    setIsSubmitting(false);
  };

  const windowText = inWindow
    ? isAr ? 'أنت في فترة الإلغاء المجاني' : 'You are within the free cancellation window'
    : deadlineUtc
      ? isAr ? 'فترة الإلغاء المجاني خلصت' : 'The free cancellation window has closed'
      : isAr ? 'الحجز ده مالوش فترة إلغاء مجاني' : 'This booking has no free cancellation window';
  const deadline = deadlineUtc && formatCairoTime(deadlineUtc, { locale, format: 'date-time' });

  const row = (id: string, label: string, amount: number) => (
    <div data-testid={id} className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-text-secondary">{label}</dt>
      <dd className="text-base font-bold text-text-primary">{money(amount)}</dd>
    </div>
  );

  return (
    <form onSubmit={handleCancel} className="space-y-4">
      <section
        className={`rounded-xl border p-5 ${
          inWindow ? 'border-success/40 bg-success/10' : 'border-error/40 bg-error/10'
        }`}
      >
        <p className={`font-semibold ${inWindow ? 'text-success' : 'text-error'}`}>{windowText}</p>
        {inWindow && deadline && (
          <p className="mt-1 text-sm text-text-secondary">
            {isAr
              ? `الغي قبل ${deadline} علشان المبلغ كله يرجع.`
              : `Cancel by ${deadline} to get the full amount back.`}
          </p>
        )}
        <dl className="mt-3 divide-y divide-border-subtle border-y border-border-subtle text-sm">
          {row('returned', isAr ? 'يرجع لرصيدك دلوقتي' : 'Returns to your balance now', amounts.returnedEgp)}
          {row('kept', isAr ? 'يتخصم' : 'Kept', amounts.keptEgp)}
        </dl>
        <p className="mt-3 text-xs text-text-secondary">
          {isAr
            ? 'الفلوس بترجع لرصيدك أول ما تأكد. مفيش أي تحويل.'
            : 'The money returns to your balance the moment you confirm. No transfer is made.'}
        </p>
      </section>

      {problem && (
        <div role="alert" className="rounded-lg border border-error/40 bg-error/10 p-3 text-sm text-error">
          <p>{problem.text}</p>
          {problem.checkBookings && (
            <Link href={`/${locale}/bookings`} className="mt-1 inline-block font-semibold underline">
              {isAr ? 'راجع حجوزاتي' : 'Check My Bookings'}
            </Link>
          )}
        </div>
      )}

      <div>
        <label htmlFor="cancel-reason" className="mb-1 block text-sm font-medium text-text-primary">
          {isAr ? 'سبب الإلغاء (اختياري)' : 'Reason for cancellation (optional)'}
        </label>
        <textarea
          id="cancel-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-border-default bg-bg-elevated shadow-card px-4 py-2 text-text-primary focus:border-accent-violet focus:outline-none"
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
            : amounts.returnedEgp > 0
              ? isAr
                ? `الغي الحجز ورجّع ${money(amounts.returnedEgp)} لرصيدي`
                : `Cancel and return ${money(amounts.returnedEgp)} to my balance`
              : isAr ? 'الغي الحجز، ومفيش حاجة هترجع' : 'Cancel the booking, nothing returns'}
        </button>
        <Link href={`/${locale}/bookings`} className="flex min-h-11 items-center justify-center text-center text-sm text-text-muted hover:text-text-primary">
          {isAr ? 'الرجوع بدون إلغاء' : 'Go back without cancelling'}
        </Link>
      </div>
    </form>
  );
}
