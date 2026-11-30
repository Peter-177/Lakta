import Image from 'next/image';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { DateTime } from 'luxon';
import { getAvailability } from '@/lib/slots/get-availability';
import { SlotCalendar } from '@/components/ui/slot-calendar';
import type { BalancePaymentLabels } from '@/components/wallet/balance-payment';
import { walletEnabled } from '@/lib/wallet/enabled';

const CAIRO_TZ = 'Africa/Cairo';

export async function BookingPageView({ locale, studioId }: { locale: 'ar' | 'en'; studioId: string }) {
  const isAr = locale === 'ar';
  const t = await getTranslations({ locale, namespace: 'booking' });
  // Only the texts: this page can be cached, so no balance is ever rendered here.
  const balanceLabels = walletEnabled()
    ? ((await getTranslations({ locale, namespace: 'wallet' })).raw('pay') as BalancePaymentLabels)
    : undefined;

  // Starts yesterday so its after-midnight slots stay visible. getAvailability caps the range at 30 days.
  const today = DateTime.now().setZone(CAIRO_TZ);
  const result = await getAvailability({
    studioId,
    fromDate: today.minus({ days: 1 }).toISODate()!,
    toDate: today.plus({ days: 29 }).toISODate()!,
  });

  if (!result.ok && result.error === 'STUDIO_NOT_FOUND') {
    notFound();
  }

  const facts = isAr
    ? [
        { term: 'مدة الميعاد', value: 'من ساعتين وأنت طالع' },
        { term: 'العربون', value: '٢٠٠ ج.م لكل ساعتين' },
        { term: 'مهلة رفع الإيصال', value: '١٢ ساعة' },
        { term: 'أيام العمل', value: 'السبت – الخميس' },
      ]
    : [
        { term: 'Session length', value: '2 hours or more' },
        { term: 'Deposit', value: '200 EGP per 2 hours' },
        { term: 'Time to upload proof', value: '12 hours' },
        { term: 'Open days', value: 'Sat – Thu' },
      ];

  const steps = isAr
    ? [
        { title: 'اختر مواعيدك', text: 'حدد من وإلى تحت اليوم، وتقدر تختار أكتر من يوم.' },
        { title: 'سجّل هاتفك', text: 'نحجز لك المواعيد مؤقتاً لمدة ١٢ ساعة.' },
        { title: 'حوّل العربون', text: 'حوّل إجمالي العربون لحساب الاستوديو عبر إنستاباي.' },
        { title: 'ارفع الإيصال', text: 'بعد مراجعة الإيصال يتم تأكيد جلستك.' },
      ]
    : [
        { title: 'Pick your times', text: 'Set from and to under a day. You can choose more than one day.' },
        { title: 'Add your phone', text: 'We hold your sessions for 12 hours.' },
        { title: 'Pay the deposit', text: 'Send the total deposit to the studio via InstaPay.' },
        { title: 'Upload the receipt', text: 'Your session is confirmed after we review it.' },
      ];

  return (
    // overflow-clip (not hidden) lets the selection bar stay sticky.
    <main className="relative min-h-[calc(100vh-3.5rem)] overflow-clip bg-bg-base">

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {/* Decorative: the studio name is written beside it. */}
          <Image src="/logo.jpg" alt="" width={80} height={80} loading="eager" className="h-20 w-20 shrink-0 rounded-full" />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-text-secondary">
              {isAr ? 'لقطة للإنتاج الإعلامي • القاهرة' : 'Lakta Media Production • Cairo'}
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-text-primary">
              {isAr ? 'حجز جلسة استوديو' : 'Book a Studio Session'}
            </h1>
            <p className="max-w-prose text-sm leading-relaxed text-text-secondary">
              {isAr
                ? 'اختار تحت كل يوم من الساعة كام لحد الساعة كام، وأكّد حجزك بعربون عبر إنستاباي.'
                : 'Choose your start and end time under each day, then secure it with an InstaPay deposit.'}
            </p>
            <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-2">
              {facts.map((fact) => (
                <div key={fact.term} className="flex items-baseline gap-1.5">
                  <dt className="text-xs text-text-muted">{fact.term}:</dt>
                  <dd className="text-sm font-semibold text-text-primary">{fact.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </header>

        {result.ok ? (
          <SlotCalendar
            slots={result.slots}
            locale={locale}
            studioId={studioId}
            signInUrl={`/${locale}/sign-in`}
            balanceLabels={balanceLabels}
            labels={{
              available: t('slot.available'),
              reserved: t('slot.reserved'),
              past: t('slot.past'),
              operatingDay: t('slot.operating-day'),
              sessionTime: t('slot.session-time'),
              noSlots: t('slot.no-slots'),
              book: t('slot.book'),
              phoneLabel: t('phone.label'),
              phonePlaceholder: t('phone.placeholder'),
              phoneSubmit: t('phone.submit'),
              conflict: t('phone.conflict'),
              existing: t('phone.existing'),
              viewExisting: t('phone.view-existing'),
              errorGeneric: t('phone.error-generic'),
            }}
          />
        ) : (
          <div role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
            {isAr
              ? 'تعذّر تحميل المواعيد المتاحة حالياً. يرجى إعادة تحديث الصفحة أو المحاولة لاحقاً.'
              : 'Could not load available studio slots. Please refresh the page or try again later.'}
          </div>
        )}

        <section className="flex flex-col gap-4 border-t border-border-subtle pt-8">
          <h2 className="text-lg font-bold text-text-primary">{isAr ? 'خطوات الحجز' : 'How booking works'}</h2>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-violet/20 text-xs font-bold text-text-primary"
                >
                  {(index + 1).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-text-primary">{step.title}</h3>
                  <p className="text-xs leading-relaxed text-text-secondary">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
