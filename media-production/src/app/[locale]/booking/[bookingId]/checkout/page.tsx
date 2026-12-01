export const instant = false;

import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@clerk/nextjs/server';
import { getTranslations } from 'next-intl/server';
import { getBooking, type BookingStatus } from '@/lib/booking/get-booking';
import { CheckoutView } from '@/components/checkout/checkout-view';
import { HoldCountdown } from '@/components/checkout/hold-countdown';
import { BookingSummary, PaymentShell, RejectionNotice } from '@/components/checkout/payment-shell';
import { formatEgp } from '@/components/booking/session-list';
import { describeReturn } from '@/components/booking/cancellation-amounts';
import type { CancellationAmounts } from '@/lib/db/types';

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ locale: string; bookingId: string }>;
}) {
  const { locale, bookingId } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  // T104: Require auth — redirect to sign-in preserving destination
  const user = await currentUser();
  if (!user) {
    redirect(`/${locale}/sign-in?redirect_url=/${locale}/booking/${bookingId}/checkout`);
  }

  const t = await getTranslations({ locale: safeLocale, namespace: 'checkout' });
  const result = await getBooking(bookingId);

  if (!result.ok) {
    if (result.error === 'NOT_FOUND') notFound();
    return <Notice locale={safeLocale} message={isAr ? 'تعذّر تحميل الحجز. يرجى تحديث الصفحة.' : 'Could not load your booking. Please refresh the page.'} />;
  }

  const { booking } = result;

  // Ownership check — only the booking owner may view checkout
  if (booking.customerId !== user.id) {
    redirect(`/${locale}`);
  }

  // Redirect to expired page when status is expired or expires_at has passed
  const isExpired =
    booking.status === 'expired' ||
    (booking.expiresAtUtc !== null && new Date(booking.expiresAtUtc) < new Date());

  if (isExpired) {
    redirect(`/${locale}/booking/${bookingId}/expired`);
  }

  if (booking.status === 'proof_uploaded') {
    redirect(`/${locale}/booking/${bookingId}/submitted`);
  }

  // Payment instructions are only for a booking that is still waiting to be paid.
  if (booking.status !== 'awaiting_payment' || !booking.expiresAtUtc) {
    return (
      <SettledBooking
        locale={safeLocale}
        status={booking.status}
        paidFromBalanceEgp={booking.paidFromBalanceEgp}
        balanceCancellation={booking.balanceCancellation}
        summary={<BookingSummary booking={booking} locale={safeLocale} />}
      />
    );
  }

  // Never substitute a made-up account: money would go to the wrong place.
  if (!booking.studioInstapayDestination) {
    return <Notice locale={safeLocale} message={isAr ? 'بيانات الدفع غير متاحة حالياً. تواصل مع الاستوديو قبل التحويل.' : 'Payment details are not available right now. Contact the studio before sending any money.'} />;
  }

  return (
    <PaymentShell
      locale={safeLocale}
      step={1}
      title={isAr ? 'إتمام الحجز' : 'Complete your booking'}
      description={
        isAr
          ? 'مواعيدك محجوزة مؤقتاً. حوّل العربون وارفع الإيصال قبل ما المهلة تخلص.'
          : 'Your times are held for now. Send the deposit and upload the receipt before the time runs out.'
      }
      summary={<BookingSummary booking={booking} locale={safeLocale} />}
    >
      {booking.lastRejectionReason && (
        <RejectionNotice reason={booking.lastRejectionReason} locale={safeLocale} />
      )}
      <HoldCountdown
        expiresAtUtc={booking.expiresAtUtc}
        locale={safeLocale}
        labels={{
          label: t('countdown.label'),
          expired: t('countdown.expired'),
          minutesLabel: t('countdown.minutes-label'),
          secondsLabel: t('countdown.seconds-label'),
        }}
      />
      <CheckoutView
        locale={safeLocale}
        depositAmountDisplay={formatEgp(booking.depositAmountEgp, safeLocale)}
        instapayAccount={booking.studioInstapayDestination}
        instapayAccountHolder={booking.studioInstapayAccountHolder}
        uploadPath={`/${locale}/booking/${bookingId}/upload`}
        labels={{
          instructionsHeading: t('instapay.instructions-heading'),
          depositAmountLabel: t('instapay.deposit-amount'),
          uploadCta: t('instapay.upload-cta'),
        }}
      />
    </PaymentShell>
  );
}

function Notice({ locale, message }: { locale: 'ar' | 'en'; message: string }) {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-10 sm:px-6">
      <p role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
        {message}
      </p>
      <Link href={`/${locale}/bookings`} className="flex min-h-11 items-center justify-center text-center text-sm text-accent-violet hover:underline">
        {locale === 'ar' ? 'حجوزاتي' : 'My bookings'}
      </Link>
    </main>
  );
}

/** A confirmed or cancelled booking: its status and details, with no payment request. */
function SettledBooking({
  locale,
  status,
  paidFromBalanceEgp,
  balanceCancellation,
  summary,
}: {
  locale: 'ar' | 'en';
  status: BookingStatus;
  paidFromBalanceEgp: number | null;
  balanceCancellation: CancellationAmounts | null;
  summary: React.ReactNode;
}) {
  const isAr = locale === 'ar';
  const isConfirmed = status === 'confirmed';
  const paid = paidFromBalanceEgp === null ? null : formatEgp(paidFromBalanceEgp, locale);
  const thanks =
    paid === null
      ? isAr ? 'تم استلام العربون. نشوفك في الاستوديو.' : 'We received your deposit. See you at the studio.'
      : isAr
        ? `اتدفع ${paid} من رصيدك. نشوفك في الاستوديو.`
        : `You paid ${paid} from your balance. See you at the studio.`;
  const title = isConfirmed
    ? isAr ? 'حجزك مؤكد' : 'Your booking is confirmed'
    : status.startsWith('cancelled')
      ? isAr ? 'الحجز ملغي' : 'This booking is cancelled'
      : isAr ? 'لا يوجد دفع مطلوب حالياً' : 'No payment is due right now';

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-10 sm:px-6">
      <div
        className={`rounded-3xl border p-6 text-center ${
          isConfirmed ? 'border-success/40 bg-success/10' : 'border-border-default bg-bg-elevated'
        }`}
      >
        <h1 className="text-2xl font-bold text-text-primary">{title}</h1>
        {isConfirmed && (
          <p className="mt-2 text-sm text-text-secondary">{thanks}</p>
        )}
        {balanceCancellation && (
          <p className="mt-2 text-sm text-text-secondary">
            {describeReturn(balanceCancellation, locale)}
          </p>
        )}
      </div>
      {summary}
      <Link href={`/${locale}/bookings`} className="flex min-h-11 items-center justify-center text-center text-sm text-accent-violet hover:underline">
        {isAr ? 'العودة إلى حجوزاتي' : 'Back to my bookings'}
      </Link>
    </main>
  );
}
