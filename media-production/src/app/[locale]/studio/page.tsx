import Link from 'next/link';
import { studioFacts } from '@/components/studio/studio-facts';
import { publicPageMetadata } from '@/lib/seo/metadata';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';

export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return publicPageMetadata(locale, 'studio', '/studio');
}

export default async function StudioInfoPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';
  const facts = studioFacts(safeLocale);

  const rows = [
    {
      term: isAr ? 'المكان' : 'Location',
      value: isAr ? 'القاهرة، مصر' : 'Cairo, Egypt',
      note: undefined,
    },
    facts.hours,
    facts.length,
    facts.deposit,
    facts.hold,
  ];

  const steps = isAr
    ? ['اختار ميعاد متاح', 'ادفع العربون عبر إنستاباي', 'ارفع إثبات الدفع', 'استنى تأكيد الحجز']
    : ['Pick an available time', 'Pay the deposit via InstaPay', 'Upload the payment receipt', 'Wait for the booking to be confirmed'];

  const bookHref = `/${locale}/studio/${DEFAULT_STUDIO_ID}`;
  const bookLabel = isAr ? 'احجز جلسة' : 'Book a session';

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="text-[2rem] font-bold text-text-primary sm:text-[2.75rem]">
          {isAr ? 'لقطة للإنتاج الإعلامي' : 'Lakta Media Production'}
        </h1>
        <p className="max-w-[52ch] text-lg text-text-secondary">
          {isAr
            ? 'استوديو تسجيل وإنتاج إعلامي في القاهرة، بتحجزه بالساعة.'
            : 'A recording and media production studio in Cairo that you book by the hour.'}
        </p>
      </header>

      {/* Term on one side, value on the other, a hairline between rows. */}
      <dl className="divide-y divide-border-default border-y border-border-default">
        {rows.map((row) => (
          <div key={row.term} className="grid gap-1 py-5 sm:grid-cols-[14rem_1fr] sm:gap-8">
            <dt className="text-text-muted">{row.term}</dt>
            <dd className="font-heading text-lg font-semibold text-text-primary">
              {row.value}
              {row.note && <span className="block font-sans text-base font-normal text-text-secondary">{row.note}</span>}
            </dd>
          </div>
        ))}
      </dl>

      <section className="flex flex-col gap-6">
        <h2 className="text-2xl font-bold text-text-primary">{isAr ? 'طريقة الحجز' : 'How to book'}</h2>
        {/* The order matters here, so the steps are numbered along one line. */}
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step} className="flex flex-col gap-2 border-t-2 border-border-strong pt-4">
              <span aria-hidden="true" className="font-heading text-3xl font-semibold text-accent-violet">
                {(index + 1).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
              </span>
              <span className="text-text-primary">{step}</span>
            </li>
          ))}
        </ol>
        <Link href={bookHref} className="btn btn-primary min-h-12 self-stretch px-7 text-base sm:self-start">
          {bookLabel}
        </Link>
      </section>
    </main>
  );
}
