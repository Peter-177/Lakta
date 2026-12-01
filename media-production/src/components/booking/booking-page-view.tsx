import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { DateTime } from 'luxon';
import { getAvailability } from '@/lib/slots/get-availability';
import { SlotCalendar } from '@/components/ui/slot-calendar';
import { FactStrip, studioFacts } from '@/components/studio/studio-facts';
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

  const facts = studioFacts(locale);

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

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
        <header className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-[2rem] font-bold text-text-primary sm:text-[2.5rem]">
              {isAr ? 'حجز جلسة استوديو' : 'Book a Studio Session'}
            </h1>
            <p className="max-w-[56ch] text-base text-text-secondary">
              {isAr
                ? 'اختار تحت كل يوم من الساعة كام لحد الساعة كام، وأكّد حجزك بعربون عبر إنستاباي.'
                : 'Choose your start and end time under each day, then secure it with an InstaPay deposit.'}
            </p>
          </div>
          <FactStrip facts={[facts.hours, facts.length, facts.deposit, facts.hold]} />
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
          <h2 className="text-xl font-bold text-text-primary">{isAr ? 'خطوات الحجز' : 'How booking works'}</h2>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-accent-violet text-sm font-semibold text-accent-violet"
                >
                  {(index + 1).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-text-primary">{step.title}</h3>
                  <p className="text-sm text-text-secondary">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
