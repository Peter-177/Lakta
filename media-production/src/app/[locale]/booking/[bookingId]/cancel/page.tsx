export const instant = false;

import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getCancellationPreview } from '@/lib/booking/get-cancellation-preview';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';
import { CancelBookingForm } from '@/components/booking/cancel-booking-form';
import { CancelBalanceForm } from '@/components/booking/cancel-balance-form';
import { SessionList, formatEgp } from '@/components/booking/session-list';
import Link from 'next/link';

export default async function CancelBookingPage({
  params,
}: {
  params: Promise<{ locale: string; bookingId: string }>;
}) {
  const { locale, bookingId } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const user = await currentUser();
  if (!user) {
    redirect(`/${locale}/sign-in?redirect_url=/${locale}/booking/${bookingId}/cancel`);
  }

  const result = await getCancellationPreview({ bookingId });

  if (!result.ok) {
    const errorMessages: Record<string, { ar: string; en: string }> = {
      NOT_FOUND: { ar: 'الحجز غير موجود', en: 'Booking not found' },
      NOT_AUTHORIZED: { ar: 'غير مصرح لك', en: 'Not authorized' },
      NOT_CONFIRMED: { ar: 'لا يمكن إلغاء هذا الحجز في وضعه الحالي', en: 'Booking cannot be cancelled in its current state' },
      SESSION_STARTED: { ar: 'لا يمكن إلغاء حجز بعد بدء الجلسة', en: 'Cannot cancel a booking after the session has started' },
      INTERNAL: { ar: 'خطأ داخلي', en: 'Internal error' },
    };
    const msg = errorMessages[result.error] ?? { ar: result.error, en: result.error };
    return (
      <main className="mx-auto w-full max-w-lg px-4 py-10 sm:px-6">
        <div className="rounded-xl border border-error/40 bg-error/10 p-6 text-center">
          <p className="text-error">{isAr ? msg.ar : msg.en}</p>
          <Link href={`/${locale}/bookings`} className="mt-4 block text-sm text-accent-violet hover:underline">
            {isAr ? 'العودة إلى حجوزاتي' : 'Back to My Bookings'}
          </Link>
        </div>
      </main>
    );
  }

  const { preview } = result;
  const { balance } = preview;
  const isRefundable = preview.outcome === 'refundable';

  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10 sm:px-6">
      <h1 className="mb-6 text-2xl font-bold text-text-primary">
        {isAr ? 'إلغاء الحجز' : 'Cancel Booking'}
      </h1>

      {/* Slot info */}
      <div className="mb-6 rounded-xl border border-border-default bg-bg-elevated p-5">
        <p className="mb-2 text-xs text-text-muted">
          {isAr ? 'سيتم إلغاء كل مواعيد الطلب' : 'Every session in this order will be cancelled'}
        </p>
        <SessionList sessions={preview.sessions} locale={safeLocale} />
        <p className="mt-2 text-sm text-text-secondary">
          {balance
            ? isAr ? 'اتدفع من رصيدك' : 'Paid from your balance'
            : isAr ? 'العربون' : 'Deposit'}
          : {formatEgp(balance ? balance.totalPaidEgp : preview.depositEgp, safeLocale)}
        </p>
      </div>

      {/* A balance booking returns money to the balance; a receipt booking to InstaPay. */}
      {balance ? (
        <CancelBalanceForm
          bookingId={bookingId}
          locale={safeLocale}
          deadlineUtc={preview.freeCancellationDeadlineUtc}
          initialAmounts={{ returnedEgp: balance.returnedEgp, keptEgp: balance.keptEgp }}
        />
      ) : (
        <>
          {/* Outcome */}
          {isRefundable ? (
            <div className="mb-6 rounded-xl border border-success/40 bg-success/10 p-5">
              <p className="mb-2 font-semibold text-success">
                {isAr ? '✓ أنت ضمن نافذة الإلغاء المجاني' : '✓ You are within the free cancellation window'}
              </p>
              {preview.freeCancellationDeadlineUtc && (
                <p className="text-sm text-text-secondary">
                  {isAr ? 'ينتهي خيار الاسترداد في: ' : 'Refund window closes at: '}
                  <strong>
                    {formatCairoTime(preview.freeCancellationDeadlineUtc, {
                      locale: safeLocale,
                      format: 'date-time',
                    })}
                  </strong>
                </p>
              )}
              <p className="mt-2 text-sm text-text-secondary">
                {isAr
                  ? `سيتم استرداد مبلغ ${formatEgp(preview.depositEgp, 'ar')} إلى حساب إنستاباي الذي ستحدده.`
                  : `You will receive a full refund of ${formatEgp(preview.depositEgp, 'en')} to the InstaPay account you specify.`}
              </p>
            </div>
          ) : (
            <div className="mb-6 rounded-xl border border-error/40 bg-error/10 p-5">
              <p className="mb-2 font-bold text-error">
                {isAr ? '⚠ العربون غير قابل للاسترداد' : '⚠ Your deposit is non-refundable'}
              </p>
              <p className="text-sm text-text-secondary">
                {isAr
                  ? `انتهت نافذة الإلغاء المجاني. إذا أكملت الإلغاء، لن يتم استرداد مبلغ ${formatEgp(preview.depositEgp, 'ar')}.`
                  : `The free cancellation window has closed. If you proceed, the ${formatEgp(preview.depositEgp, 'en')} deposit will not be refunded.`}
              </p>
            </div>
          )}

          {/* Cancellation form */}
          <CancelBookingForm
            bookingId={bookingId}
            expectedOutcome={preview.outcome}
            locale={safeLocale}
          />
        </>
      )}
    </main>
  );
}
