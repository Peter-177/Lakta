export const instant = false;

import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export default async function BookingExpiredPage({
  params,
}: {
  params: Promise<{ locale: string; bookingId: string }>;
}) {
  const { locale } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const t = await getTranslations({ locale: safeLocale, namespace: 'booking' });

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-12 sm:px-6">
      <section className="flex flex-col items-center gap-3 rounded-3xl border border-warning/40 bg-warning/10 px-5 py-10 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-warning/20">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-8 w-8 text-warning">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3.500 2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <h1 className="text-2xl font-extrabold text-text-primary">{t('expired.title')}</h1>
        <p className="max-w-prose text-sm text-text-secondary">{t('expired.message')}</p>
      </section>

      <section className="rounded-3xl border border-border-default bg-bg-elevated p-5 text-sm text-text-secondary">
        <ul className="flex list-disc flex-col gap-2 ps-5">
          <li>
            {isAr
              ? 'مهلة رفع الإيصال خلصت، فمواعيد الطلب رجعت متاحة للحجز.'
              : 'The time to upload a receipt ran out, so the times in this order are open again.'}
          </li>
          <li>
            {isAr
              ? 'ممكن تحجز نفس المواعيد تاني لو لسه فاضية.'
              : 'You can book the same times again if they are still free.'}
          </li>
          <li>
            {isAr
              ? 'لو حوّلت العربون بالفعل، تواصل مع الاستوديو قبل ما تحوّل تاني.'
              : 'If you already sent the deposit, contact the studio before sending money again.'}
          </li>
        </ul>
      </section>

      <Link
        href={`/${locale}/book`}
        className="rounded-full bg-accent-magenta px-6 py-3.5 text-center text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 transition-colors hover:bg-cta-hover"
      >
        {t('expired.book-again')}
      </Link>
      <Link href={`/${locale}/bookings`} className="text-center text-sm text-accent-violet hover:underline">
        {isAr ? 'عرض حجوزاتي' : 'View my bookings'}
      </Link>
    </main>
  );
}
