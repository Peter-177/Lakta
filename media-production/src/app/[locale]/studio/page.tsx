import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

const DEFAULT_STUDIO_ID = '00000000-0000-0000-0000-000000000001';

export const instant = false;

export default async function StudioInfoPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';

  const t = await getTranslations({ locale: safeLocale, namespace: 'common' });
  void t;

  const isAr = safeLocale === 'ar';

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="mb-2 text-3xl font-bold text-text-primary">
        {isAr ? 'لقطة للإنتاج الإعلامي' : 'Lakta Media Production'}
      </h1>
      <p className="mb-10 text-text-secondary">
        {isAr
          ? 'استوديو تسجيل وإنتاج إعلامي متكامل في القاهرة'
          : 'Full-service recording and media production studio in Cairo'}
      </p>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="rounded-xl border border-border-default bg-bg-elevated p-6">
          <h2 className="mb-3 font-semibold text-text-primary">
            {isAr ? '📍 الموقع' : '📍 Location'}
          </h2>
          <p className="text-sm text-text-secondary">
            {isAr ? 'القاهرة، مصر' : 'Cairo, Egypt'}
          </p>
        </div>

        <div className="rounded-xl border border-border-default bg-bg-elevated p-6">
          <h2 className="mb-3 font-semibold text-text-primary">
            {isAr ? '🕐 ساعات العمل' : '🕐 Hours'}
          </h2>
          <p className="text-sm text-text-secondary">
            {isAr
              ? 'السبت – الخميس: ٨ص – ٢ص (بتوقيت القاهرة)'
              : 'Sat – Thu: 8 AM – 2 AM (Cairo Time)'}
          </p>
          <p className="mt-1 text-sm text-text-secondary">
            {isAr ? 'الجمعة: مغلق' : 'Friday: Closed'}
          </p>
        </div>

        <div className="rounded-xl border border-border-default bg-bg-elevated p-6">
          <h2 className="mb-3 font-semibold text-text-primary">
            {isAr ? '💰 العربون' : '💰 Deposit'}
          </h2>
          <p className="text-sm text-text-secondary">
            {isAr
              ? '٢٠٠ ج.م عربون لكل ساعتين، مسبقاً عبر إنستاباي'
              : '200 EGP deposit per 2 hours, paid ahead via InstaPay'}
          </p>
          <p className="mt-1 text-sm text-text-secondary">
            {isAr ? 'الحجز بالساعة، وأقل مدة ساعتين' : 'Booked by the hour, 2 hours minimum'}
          </p>
        </div>

        <div className="rounded-xl border border-border-default bg-bg-elevated p-6">
          <h2 className="mb-3 font-semibold text-text-primary">
            {isAr ? '📋 طريقة الحجز' : '📋 How to Book'}
          </h2>
          <ol className="list-decimal list-inside space-y-1 text-sm text-text-secondary" dir={isAr ? 'rtl' : 'ltr'}>
            <li>{isAr ? 'اختر موعداً متاحاً' : 'Pick an available slot'}</li>
            <li>{isAr ? 'ادفع العربون عبر إنستاباي' : 'Pay deposit via InstaPay'}</li>
            <li>{isAr ? 'ارفع إثبات الدفع' : 'Upload payment proof'}</li>
            <li>{isAr ? 'انتظر تأكيد الحجز' : 'Wait for booking confirmation'}</li>
          </ol>
        </div>
      </div>

      <div className="mt-10 flex justify-center">
        <Link
          href={`/${locale}/studio/${DEFAULT_STUDIO_ID}`}
          className="rounded-lg bg-accent-violet px-8 py-3 font-semibold text-white transition-colors hover:bg-accent-purple active:scale-95"
        >
          {isAr ? 'احجز جلستك الآن' : 'Book a Session Now'}
        </Link>
      </div>
    </main>
  );
}
