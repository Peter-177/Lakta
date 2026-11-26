export const instant = false;

import Link from 'next/link';
import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getBooking } from '@/lib/booking/get-booking';
import { BookingSummary, PaymentShell } from '@/components/checkout/payment-shell';

export default async function SubmittedPage({
  params,
}: {
  params: Promise<{ locale: string; bookingId: string }>;
}) {
  const { locale, bookingId } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const user = await currentUser();
  if (!user) {
    redirect(`/${locale}/sign-in?redirect_url=/${locale}/booking/${bookingId}/submitted`);
  }

  const result = await getBooking(bookingId);
  if (!result.ok || result.booking.customerId !== user.id) {
    redirect(`/${locale}`);
  }

  const { booking } = result;

  // Only a receipt under review belongs here; the payment page handles every other state.
  if (booking.status !== 'proof_uploaded') {
    redirect(`/${locale}/booking/${bookingId}/checkout`);
  }

  const nextSteps = isAr
    ? [
        'فريق الاستوديو هيراجع الإيصال ويتأكد من وصول التحويل.',
        'لو كل حاجة تمام، حالة الحجز هتتغير لـ "مؤكد".',
        'لو فيه مشكلة في الإيصال، هيظهرلك السبب وتقدر ترفع إيصال جديد.',
      ]
    : [
        'The studio will check your receipt and that the transfer arrived.',
        'If everything matches, your booking changes to "Confirmed".',
        'If something is wrong, you will see the reason and can upload a new receipt.',
      ];

  return (
    <PaymentShell
      locale={safeLocale}
      step={3}
      title={isAr ? 'استلمنا الإيصال' : 'We received your receipt'}
      description={
        isAr
          ? 'حجزك تحت المراجعة. مواعيدك محجوزة ومش محتاج تعمل حاجة دلوقتي.'
          : 'Your booking is under review. Your times are held and there is nothing more to do now.'
      }
      summary={<BookingSummary booking={booking} locale={safeLocale} />}
    >
      <section className="flex flex-col items-center gap-3 rounded-3xl border border-success/40 bg-success/10 px-5 py-8 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-success/20">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-8 w-8 text-success">
            <path d="m5 12.5 4.5 4.5L19 7.500" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <p className="text-lg font-bold text-text-primary">{isAr ? 'تم رفع إثبات الدفع' : 'Payment proof submitted'}</p>
        <p className="rounded-full border border-warning/40 bg-warning/10 px-4 py-1 text-xs font-semibold text-warning">
          {isAr ? 'بانتظار المراجعة' : 'Awaiting review'}
        </p>
      </section>

      <section className="rounded-3xl border border-border-default bg-bg-elevated p-5 sm:p-6">
        <h2 className="mb-3 text-base font-bold text-text-primary">{isAr ? 'اللي هيحصل بعد كده' : 'What happens next'}</h2>
        <ol className="flex flex-col gap-3 text-sm text-text-secondary">
          {nextSteps.map((text, index) => (
            <li key={text} className="flex items-start gap-3">
              <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-violet/20 text-xs font-bold text-text-primary">
                {(index + 1).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
              </span>
              <span className="pt-0.5">{text}</span>
            </li>
          ))}
        </ol>
      </section>

      <Link
        href={`/${locale}/bookings`}
        className="rounded-full bg-accent-violet px-6 py-3.5 text-center text-sm font-bold text-white transition-colors hover:bg-accent-purple"
      >
        {isAr ? 'عرض حجوزاتي' : 'View my bookings'}
      </Link>
    </PaymentShell>
  );
}
