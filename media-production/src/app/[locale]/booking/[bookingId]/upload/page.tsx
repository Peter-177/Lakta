export const instant = false;

import { getTranslations } from 'next-intl/server';
import { currentUser } from '@clerk/nextjs/server';
import { redirect, notFound } from 'next/navigation';
import { getBooking } from '@/lib/booking/get-booking';
import { ProofUploadForm } from '@/components/checkout/proof-upload-form';
import { HoldCountdown } from '@/components/checkout/hold-countdown';
import { BookingSummary, PaymentShell, RejectionNotice } from '@/components/checkout/payment-shell';
import { formatEgp } from '@/components/booking/session-list';
import Link from 'next/link';

export default async function UploadProofPage({
  params,
}: {
  params: Promise<{ locale: string; bookingId: string }>;
}) {
  const { locale, bookingId } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const user = await currentUser();
  if (!user) {
    redirect(`/${locale}/sign-in?redirect_url=/${locale}/booking/${bookingId}/upload`);
  }

  const result = await getBooking(bookingId);
  if (!result.ok) {
    if (result.error === 'NOT_FOUND') notFound();
    redirect(`/${locale}`);
  }

  const { booking } = result;

  // Authorization check (Constitution Principle IV)
  if (booking.customerId !== user.id) {
    redirect(`/${locale}`);
  }

  // getBooking has already expired holds that are past the 60-second grace.
  if (booking.status === 'expired') {
    redirect(`/${locale}/booking/${bookingId}/expired`);
  }

  if (booking.status === 'proof_uploaded') {
    redirect(`/${locale}/booking/${bookingId}/submitted`);
  }

  // If already confirmed or cancelled, redirect to bookings
  if (booking.status !== 'awaiting_payment') {
    redirect(`/${locale}/bookings`);
  }

  const t = await getTranslations({ locale: safeLocale, namespace: 'checkout' });
  const amount = formatEgp(booking.depositAmountEgp, safeLocale);
  const checks = isAr
    ? [`المبلغ المحوّل: ${amount}`, 'حساب أو اسم المستلم', 'تاريخ ووقت التحويل، وإن التحويل تم بنجاح']
    : [`The amount sent: ${amount}`, "The recipient's account or name", 'The date and time, and that the transfer succeeded'];

  return (
    <PaymentShell
      locale={safeLocale}
      step={2}
      title={t('proof.upload-title')}
      description={
        isAr
          ? 'ارفع صورة واضحة لإيصال التحويل. بعدها هنراجعها ونأكد حجزك.'
          : 'Upload a clear image of your transfer receipt. We will review it and confirm your booking.'
      }
      summary={<BookingSummary booking={booking} locale={safeLocale} />}
    >
      {booking.lastRejectionReason && (
        <RejectionNotice reason={booking.lastRejectionReason} locale={safeLocale} />
      )}

      {booking.expiresAtUtc && (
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
      )}

      <section className="flex flex-col gap-4 rounded-3xl border border-border-default bg-bg-elevated p-5 sm:p-6">
        <div>
          <h2 className="text-base font-bold text-text-primary">
            {isAr ? 'تأكد إن الصورة باين فيها' : 'Make sure the image shows'}
          </h2>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm text-text-secondary">
            {checks.map((check) => (
              <li key={check} className="flex items-start gap-2">
                <span aria-hidden="true" className="text-success">✓</span>
                <span>{check}</span>
              </li>
            ))}
          </ul>
        </div>

        <ProofUploadForm
          bookingId={bookingId}
          locale={safeLocale}
          labels={{
            dragDropTitle: t('proof.upload-title'),
            acceptedFormats: t('proof.accepted-formats'),
            maxSize: t('proof.max-size'),
            invalidType: t('proof.error.invalid-type'),
            tooLarge: t('proof.error.too-large'),
            empty: t('proof.error.empty'),
          }}
        />
      </section>

      <Link
        href={`/${locale}/booking/${bookingId}/checkout`}
        className="inline-flex min-h-11 items-center self-start text-sm text-text-secondary transition-colors hover:text-text-primary"
      >
        {isAr ? 'العودة لتعليمات الدفع' : 'Back to payment instructions'}
      </Link>
    </PaymentShell>
  );
}
