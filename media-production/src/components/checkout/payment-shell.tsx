import { SessionList, formatEgp, formatHours } from '@/components/booking/session-list';
import { CopyButton } from '@/components/ui/copy-button';
import { totalHours } from '@/lib/booking/sessions';
import type { BookingForCheckout } from '@/lib/booking/get-booking';

type Locale = 'ar' | 'en';

/** Where the customer is: pay, upload the receipt, wait for review. */
function PaymentSteps({ current, locale }: { current: 1 | 2 | 3; locale: Locale }) {
  const isAr = locale === 'ar';
  const steps = isAr
    ? ['التحويل', 'رفع الإيصال', 'المراجعة والتأكيد']
    : ['Transfer', 'Upload receipt', 'Review and confirm'];
  return (
    <ol aria-label={isAr ? 'خطوات إتمام الحجز' : 'Booking progress'} className="flex items-start gap-2">
      {steps.map((step, index) => {
        const number = index + 1;
        const done = number < current;
        const active = number === current;
        return (
          <li key={step} aria-current={active ? 'step' : undefined} className="flex flex-1 flex-col gap-2">
            <span className={`h-1.5 rounded-full ${done ? 'bg-success' : active ? 'bg-accent-violet' : 'bg-neutral-800'}`} />
            <span className={`text-xs ${active ? 'font-bold text-text-primary' : 'text-text-muted'}`}>
              {done ? '✓ ' : `${number.toLocaleString(isAr ? 'ar-EG' : 'en-US')}. `}
              {step}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function BookingSummary({ booking, locale }: { booking: BookingForCheckout; locale: Locale }) {
  const isAr = locale === 'ar';
  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-border-default bg-bg-elevated shadow-card p-5">
      <h2 className="text-base font-bold text-text-primary">{isAr ? 'ملخص الحجز' : 'Booking summary'}</h2>
      {booking.referenceCode && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-base/80 px-4 py-3">
          <div>
            <p className="text-xs text-text-muted">{isAr ? 'رمز الحجز' : 'Booking reference'}</p>
            <p className="font-mono text-lg font-bold tracking-wider text-text-primary">
              <span dir="ltr">{booking.referenceCode}</span>
            </p>
          </div>
          <CopyButton value={booking.referenceCode} label={isAr ? 'رمز الحجز' : 'booking reference'} locale={locale} />
        </div>
      )}
      <SessionList sessions={booking.sessions} locale={locale} />
      <dl className="divide-y divide-border-subtle border-t border-border-subtle text-sm">
        <div className="flex justify-between gap-3 py-2.5">
          <dt className="text-text-muted">{isAr ? 'إجمالي المدة' : 'Total time'}</dt>
          <dd className="font-semibold text-text-primary">{formatHours(totalHours(booking.sessions), locale)}</dd>
        </div>
        <div className="flex justify-between gap-3 pt-2.5">
          <dt className="text-text-muted">
            {booking.paidFromBalanceEgp !== null
              ? isAr ? 'اتدفع من رصيدك' : 'Paid from your balance'
              : isAr ? 'العربون' : 'Deposit'}
          </dt>
          <dd className="font-bold text-success">
            {formatEgp(booking.paidFromBalanceEgp ?? booking.depositAmountEgp, locale)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function RejectionNotice({ reason, locale }: { reason: string; locale: Locale }) {
  return (
    <div role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-4 text-sm">
      <p className="font-bold text-error">
        {locale === 'ar'
          ? 'تم رفض الإيصال. ارفع إيصالاً جديداً قبل انتهاء المهلة.'
          : 'Your receipt was rejected. Upload a new one before the deadline.'}
      </p>
      <p dir="auto" className="mt-1 whitespace-pre-line text-text-primary">{reason}</p>
    </div>
  );
}

/** Shared layout of the payment and upload pages. */
export function PaymentShell({
  locale,
  step,
  title,
  description,
  summary,
  children,
}: {
  locale: Locale;
  step: 1 | 2 | 3;
  title: string;
  description: string;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <PaymentSteps current={step} locale={locale} />
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-text-primary sm:text-3xl">{title}</h1>
        <p className="max-w-prose text-sm text-text-secondary">{description}</p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-5">{children}</div>
        <aside className="lg:sticky lg:top-20">{summary}</aside>
      </div>
    </main>
  );
}
