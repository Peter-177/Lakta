
import { redirect } from 'next/navigation';
import { sendAdminToAdminPages } from '@/lib/auth/admin-redirect';
import { currentUser } from '@/lib/auth/session';
import { getTranslations } from 'next-intl/server';
import { DateTime } from 'luxon';
import Link from 'next/link';
import { getCustomerBookings, type CustomerBooking } from '@/lib/booking/get-customer-bookings';
import { canCancel, groupBookings } from '@/lib/booking/group-bookings';
import { totalHours } from '@/lib/booking/sessions';
import { PageHeading } from '@/components/ui/page-heading';
import { StatusBadge } from '@/components/ui/status-badge/StatusBadge';
import { SessionList, formatEgp, formatHours } from '@/components/booking/session-list';
import { describeReturn } from '@/components/booking/cancellation-amounts';
import type { BookingStatus } from '@/lib/db/types';
import type { Locale } from '@/types/i18n';
import { ReelOrderList } from '@/components/packages/reel-order-list';
import { listMyReelOrders } from '@/lib/reels/read';

const primaryButton =
  'btn btn-primary';
const secondaryButton =
  'btn btn-secondary';

export default async function CustomerBookingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as Locale;
  const isAr = safeLocale === 'ar';

  await sendAdminToAdminPages(locale);
  const user = await currentUser();
  if (!user) {
    redirect(`/${locale}/sign-in?redirect_url=/${locale}/bookings`);
  }

  const t = await getTranslations({ locale: safeLocale, namespace: 'booking' });
  const [bookings, reelOrders] = await Promise.all([getCustomerBookings(user.id), listMyReelOrders(user.id)]);
  const { action, upcoming, history } = groupBookings(bookings);

  const statusLabels: Record<BookingStatus, string> = {
    awaiting_payment: t('status.awaiting-payment'),
    proof_uploaded: t('status.proof-uploaded'),
    confirmed: t('status.confirmed'),
    expired: t('status.expired'),
    cancelled_refundable: t('status.cancelled-refundable'),
    cancelled_forfeited: t('status.cancelled-forfeited'),
  };

  // A balance booking is only "cancelled": its money went back to the balance, so the
  // receipt wording about refunds would be false.
  const cancelledBalance = (booking: CustomerBooking) =>
    booking.paidFromBalanceEgp !== null && booking.status.startsWith('cancelled');

  const cards = (list: CustomerBooking[]) => (
    <ul className="flex flex-col gap-4">
      {list.map((booking) => (
        <BookingCard
          key={booking.id}
          booking={booking}
          locale={safeLocale}
          statusLabel={
            cancelledBalance(booking)
              ? t('status.cancelled-balance')
              : (statusLabels[booking.status as BookingStatus] ?? booking.status)
          }
        />
      ))}
    </ul>
  );
  const count = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : 'en-US');
  const heading = (title: string, n: number) => (
    <>
      {title}
      <span className="ms-2 rounded-full bg-neutral-800 px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
        {count(n)}
      </span>
    </>
  );

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <PageHeading title={t('list.title')}>
        {bookings.length > 0 && (
          <Link href={`/${locale}/book`} className={secondaryButton}>
            {isAr ? '+ احجز ميعاد جديد' : '+ New booking'}
          </Link>
        )}
      </PageHeading>

      {bookings.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed border-border-default bg-bg-elevated/60 px-6 py-14 text-center">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-12 w-12 text-accent-violet">
            <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
            <path d="M8 3v4M16 3v4M3.5 10h17" strokeLinecap="round" />
          </svg>
          <p className="font-semibold text-text-primary">{t('list.empty')}</p>
          <Link href={`/${locale}/book`} className={primaryButton}>
            {isAr ? 'احجز أول ميعاد' : 'Book your first session'}
          </Link>
        </div>
      )}

      {action.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold text-text-primary">
            {heading(isAr ? 'مطلوب منك' : 'Needs your action', action.length)}
          </h2>
          {cards(action)}
        </section>
      )}

      {bookings.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold text-text-primary">
            {heading(isAr ? 'حجوزاتك الجاية' : 'Upcoming', upcoming.length)}
          </h2>
          {upcoming.length > 0 ? (
            cards(upcoming)
          ) : (
            <p className="rounded-2xl border border-dashed border-border-default px-4 py-6 text-center text-sm text-text-muted">
              {isAr ? 'مفيش حجوزات جاية.' : 'No upcoming bookings.'}
            </p>
          )}
        </section>
      )}

      {history.length > 0 && (
        <details
          // Open when there is nothing else to show.
          open={action.length + upcoming.length === 0}
          className="flex flex-col"
        >
          <summary className="cursor-pointer select-none text-lg font-bold text-text-primary">
            {heading(isAr ? 'الحجوزات السابقة' : 'Past and cancelled', history.length)}
          </summary>
          <div className="mt-3">{cards(history)}</div>
        </details>
      )}

      {reelOrders.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold text-text-primary">
            {heading(isAr ? 'طلبات الريلز' : 'Reels orders', reelOrders.length)}
          </h2>
          <ReelOrderList orders={reelOrders} locale={safeLocale} />
        </section>
      )}
    </main>
  );
}

function deadlineText(utc: string, locale: Locale): string {
  const deadline = DateTime.fromISO(utc, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(locale === 'ar' ? 'ar-EG' : 'en-US');
  const day = deadline.toFormat('cccc d LLLL');
  const time = deadline.toLocaleString(DateTime.TIME_SIMPLE);
  return locale === 'ar'
    ? `ارفع الإيصال قبل ${day} الساعة ${time}`
    : `Upload your receipt before ${day} at ${time}`;
}

function BookingCard({
  booking,
  locale,
  statusLabel,
}: {
  booking: CustomerBooking;
  locale: Locale;
  statusLabel: string;
}) {
  const isAr = locale === 'ar';
  const status = booking.status as BookingStatus;
  const base = `/${locale}/booking/${booking.id}`;
  const unpaid = status === 'awaiting_payment';
  const rejected = unpaid && Boolean(booking.lastRejectionReason);

  const link = unpaid
    ? { href: `${base}/checkout`, label: isAr ? 'كمّل الدفع' : 'Complete payment', style: primaryButton }
    : status === 'proof_uploaded'
      ? { href: `${base}/submitted`, label: isAr ? 'متابعة المراجعة' : 'Track review', style: secondaryButton }
      : status === 'confirmed'
        ? { href: `${base}/checkout`, label: isAr ? 'تفاصيل الحجز' : 'Booking details', style: secondaryButton }
        : null;

  return (
    <li
      className={`flex flex-col gap-4 rounded-3xl border bg-bg-elevated p-5 ${
        unpaid ? 'border-accent-violet/60' : 'border-border-default'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusBadge status={status} label={statusLabel} size="sm" />
      </div>

      {rejected && (
        <div className="rounded-2xl border border-error/40 bg-error/10 p-3 text-sm">
          <p className="font-bold text-error">{isAr ? 'الإيصال اترفض' : 'Your receipt was rejected'}</p>
          <p dir="auto" className="mt-1 whitespace-pre-line text-text-primary">{booking.lastRejectionReason}</p>
        </div>
      )}

      <SessionList sessions={booking.sessions} locale={locale} />

      <div className="flex flex-col gap-3 border-t border-border-subtle pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-text-secondary">
            {formatHours(totalHours(booking.sessions), locale)} ·{' '}
            {booking.paidFromBalanceEgp !== null
              ? isAr ? 'اتدفع من رصيدك' : 'Paid from your balance'
              : isAr ? 'العربون' : 'Deposit'}{' '}
            <span className="font-bold text-text-primary">
              {formatEgp(booking.paidFromBalanceEgp ?? booking.depositAmountEgp, locale)}
            </span>
          </p>
          {booking.balanceCancellation && (
            <p className="mt-1 text-sm font-medium text-text-primary">
              {describeReturn(booking.balanceCancellation, locale)}
            </p>
          )}
          {unpaid && booking.expiresAtUtc && (
            <p className="mt-1 text-xs font-medium text-warning">{deadlineText(booking.expiresAtUtc, locale)}</p>
          )}
        </div>
        {link && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            {canCancel(booking) && (
              <Link
                href={`${base}/cancel`}
                className="order-last flex min-h-11 items-center justify-center px-3 text-center text-sm font-semibold text-text-muted transition-colors hover:text-error sm:order-first"
              >
                {isAr ? 'إلغاء الحجز' : 'Cancel booking'}
              </Link>
            )}
            <Link href={link.href} className={link.style}>
              {link.label}
            </Link>
          </div>
        )}
      </div>
    </li>
  );
}
