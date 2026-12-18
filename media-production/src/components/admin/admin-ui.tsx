import Link from 'next/link';
import { DateTime } from 'luxon';
import { PageHeading } from '@/components/ui/page-heading';
import { StatusBadge } from '@/components/ui/status-badge/StatusBadge';
import { describeSession, formatHours } from '@/components/booking/session-list';
import { totalHours, type TimeRange } from '@/lib/booking/sessions';
import type { BookingStatus } from '@/lib/db/types';

type Locale = 'ar' | 'en';

const STATUS_LABELS: Record<BookingStatus, Record<Locale, string>> = {
  awaiting_payment: { ar: 'بانتظار الدفع', en: 'Awaiting payment' },
  proof_uploaded: { ar: 'بانتظار المراجعة', en: 'Awaiting review' },
  confirmed: { ar: 'مؤكد', en: 'Confirmed' },
  expired: { ar: 'منتهي', en: 'Expired' },
  cancelled_refundable: { ar: 'ملغى مع استرداد', en: 'Cancelled, refundable' },
  cancelled_forfeited: { ar: 'ملغى بدون استرداد', en: 'Cancelled, forfeited' },
};

function cairo(utcIso: string, locale: Locale) {
  return DateTime.fromISO(utcIso, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(locale === 'ar' ? 'ar-EG' : 'en-US');
}

export const formatTime = (utc: string, locale: Locale) =>
  cairo(utc, locale).toLocaleString(DateTime.TIME_SIMPLE);

export const formatStamp = (utc: string, locale: Locale) =>
  `${cairo(utc, locale).toFormat('d LLL')} · ${formatTime(utc, locale)}`;

export function formatMoney(amount: number, locale: Locale): string {
  return locale === 'ar' ? `${amount.toLocaleString('ar-EG')} ج.م` : `${amount} EGP`;
}

export function formatCount(count: number, locale: Locale): string {
  return count.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US');
}

/**
 * A cancelled balance booking gets one label. "Refundable" would invite an InstaPay
 * refund of money that is already back in the customer's balance.
 */
const CANCELLED_BALANCE: Record<Locale, string> = {
  ar: 'ملغى، حجز رصيد',
  en: 'Cancelled, paid from balance',
};

export function BookingStatusBadge({
  status,
  locale,
  size = 'sm',
  paidFromBalance = false,
}: {
  status: string;
  locale: Locale;
  size?: 'sm' | 'md';
  paidFromBalance?: boolean;
}) {
  const known = status as BookingStatus;
  const label =
    paidFromBalance && status.startsWith('cancelled')
      ? CANCELLED_BALANCE[locale]
      : (STATUS_LABELS[known]?.[locale] ?? status);
  return <StatusBadge status={known} label={label} size={size} />;
}

/** Presentation only. Every admin page performs its own server-side admin check. */
export function AdminShell({
  locale,
  active,
  title,
  children,
}: {
  locale: Locale;
  active: 'queue' | 'top-ups' | 'reels' | 'dashboard' | 'refunds';
  title: string;
  children: React.ReactNode;
}) {
  const isAr = locale === 'ar';
  const tabs = [
    { key: 'queue', href: `/${locale}/admin`, label: isAr ? 'قائمة المراجعة' : 'Review queue' },
    { key: 'top-ups', href: `/${locale}/admin/top-ups`, label: isAr ? 'طلبات الشحن' : 'Top-ups' },
    { key: 'reels', href: `/${locale}/admin/reels`, label: isAr ? 'طلبات الريلز' : 'Reels orders' },
    { key: 'dashboard', href: `/${locale}/admin/dashboard`, label: isAr ? 'لوحة التحكم' : 'Dashboard' },
    { key: 'refunds', href: `/${locale}/admin/refunds`, label: isAr ? 'الاسترداد' : 'Refunds' },
  ];

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6">
      <nav
        aria-label={isAr ? 'أقسام الإدارة' : 'Admin sections'}
        className="flex flex-wrap gap-2"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={tab.key === active ? 'page' : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition-colors ${
              tab.key === active
                ? 'border-brand-indigo bg-brand-indigo text-text-inverse'
                : 'border-border-default bg-bg-elevated text-text-primary hover:border-accent-violet hover:text-accent-purple'
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <PageHeading title={title} />

      {children}
    </main>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border-default bg-bg-elevated/60 px-6 py-14 text-center">
      <p className="font-semibold text-text-primary">{title}</p>
      {hint && <p className="mt-1 text-sm text-text-muted">{hint}</p>}
    </div>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-xl border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
      {message}
    </p>
  );
}

/** One booking in a list. The whole row opens the review page. */
export function BookingRow({
  locale,
  href,
  status,
  customerName,
  sessions,
  depositAmountEgp,
  paidFromBalanceEgp = null,
  note,
}: {
  locale: Locale;
  href: string;
  status: string;
  customerName: string | null;
  sessions: TimeRange[];
  depositAmountEgp: number;
  /** Set for a booking paid from the balance. The review queue holds receipts only. */
  paidFromBalanceEgp?: number | null;
  note?: React.ReactNode;
}) {
  const isAr = locale === 'ar';
  // A booking always has a session; if its sessions were lost, the row still shows the booking.
  const first = sessions[0]
    ? describeSession(sessions[0], locale)
    : { day: isAr ? 'لا يوجد موعد محفوظ' : 'No saved time', time: '' };
  const more = sessions.length - 1;
  return (
    <li>
      <Link
        href={href}
        className="grid gap-3 px-4 py-4 transition-colors hover:bg-accent-violet/5 focus-visible:bg-accent-violet/10 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_auto] sm:items-center sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate font-semibold text-text-primary">
            {customerName ?? (isAr ? 'بدون اسم' : 'No name')}
          </p>
        </div>
        <div>
          <p className="text-sm font-medium text-text-primary">{first.day}</p>
          <p className="text-xs text-text-secondary">{first.time}</p>
          <p className="text-xs text-text-secondary">
            {more > 0 && (
              <span className="font-semibold text-accent-violet">
                {isAr ? `مواعيد أخرى: ${formatCount(more, locale)} · ` : `+${more} more · `}
              </span>
            )}
            {formatHours(totalHours(sessions), locale)} ·{' '}
            {paidFromBalanceEgp !== null
              ? `${isAr ? 'من الرصيد' : 'Paid from balance'} ${formatMoney(paidFromBalanceEgp, locale)}`
              : `${isAr ? 'العربون' : 'Deposit'} ${formatMoney(depositAmountEgp, locale)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <BookingStatusBadge
            status={status}
            locale={locale}
            paidFromBalance={paidFromBalanceEgp !== null}
          />
          {note}
        </div>
      </Link>
    </li>
  );
}

export const bookingListClass =
  'divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-default bg-bg-elevated shadow-card';
