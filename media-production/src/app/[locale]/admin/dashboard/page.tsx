export const instant = false;

import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getDashboardStats } from '@/lib/admin/get-dashboard-stats';
import { getAdminBookings, type AdminStatusFilter } from '@/lib/admin/get-admin-bookings';
import {
  AdminShell,
  BookingRow,
  EmptyState,
  ErrorNotice,
  bookingListClass,
  formatCount,
} from '@/components/admin/admin-ui';
import Link from 'next/link';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export default async function AdminDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ status?: string; from?: string; to?: string }>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const user = await currentUser();
  const isAdmin =
    (user?.publicMetadata as { role?: string } | null)?.role === 'admin';

  if (!user || !isAdmin) {
    redirect(`/${locale}`);
  }

  const filters: { key: AdminStatusFilter | undefined; label: string }[] = [
    { key: undefined, label: isAr ? 'الكل' : 'All' },
    { key: 'pending_review', label: isAr ? 'بانتظار المراجعة' : 'Pending review' },
    { key: 'confirmed', label: isAr ? 'مؤكد' : 'Confirmed' },
    { key: 'cancelled', label: isAr ? 'ملغى' : 'Cancelled' },
    { key: 'expired', label: isAr ? 'منتهي' : 'Expired' },
  ];
  const status = filters.find((f) => f.key && f.key === query.status)?.key;
  const dateFrom = query.from && DATE_PATTERN.test(query.from) ? query.from : undefined;
  const dateTo = query.to && DATE_PATTERN.test(query.to) ? query.to : undefined;

  const [statsResult, bookingsResult] = await Promise.all([
    getDashboardStats(),
    getAdminBookings({ statusFilter: status, dateFrom, dateTo }),
  ]);

  const stats = statsResult.ok ? statsResult.stats : null;

  const dashboardHref = (next: { status?: string; from?: string; to?: string }) => {
    const search = new URLSearchParams(
      Object.entries(next).filter((entry): entry is [string, string] => Boolean(entry[1])),
    ).toString();
    return `/${locale}/admin/dashboard${search ? `?${search}` : ''}`;
  };

  // The cards keep their own periods; the list filters never change them (004 FR-022).
  const cards = [
    {
      label: isAr ? 'إيصالات تنتظر المراجعة' : 'Pending proofs',
      hint: isAr ? 'إيصالات إنستاباي محتاجة قرارك' : 'InstaPay receipts that need your decision',
      count: stats?.proof_uploaded,
      href: `/${locale}/admin`,
      accent: (stats?.proof_uploaded ?? 0) > 0 ? 'text-warning' : 'text-text-primary',
    },
    {
      label: isAr ? 'جلسات اليوم' : "Today's sessions",
      hint: isAr
        ? 'مؤكدة في يوم العمل الحالي، من حجوزات الإيصال والرصيد'
        : 'Confirmed for the current operating day, receipt and balance bookings',
      count: stats?.todaysSessions,
      accent: 'text-text-primary',
    },
    {
      label: isAr ? 'المؤكد هذا الأسبوع' : 'Confirmed this week',
      hint: isAr
        ? 'من السبت إلى الجمعة، من حجوزات الإيصال والرصيد'
        : 'Saturday to Friday, receipt and balance bookings',
      count: stats?.confirmedThisWeek,
      accent: 'text-success',
    },
  ];

  const inputClass =
    'rounded-lg border border-border-default bg-bg-base px-3 py-2 text-sm text-text-primary focus:border-accent-violet focus:outline-none';

  return (
    <AdminShell locale={safeLocale} active="dashboard" title={isAr ? 'لوحة التحكم' : 'Dashboard'}>
      {!statsResult.ok && (
        <ErrorNotice message={isAr ? 'تعذّر تحميل الأرقام.' : 'Could not load the summary.'} />
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((card) => {
          const body = (
            <>
              <span className="text-sm font-medium text-text-secondary">{card.label}</span>
              <span className={`text-4xl font-extrabold tabular-nums ${card.accent}`}>
                {card.count === undefined ? '—' : formatCount(card.count, safeLocale)}
              </span>
              <span className="text-xs text-text-muted">{card.hint}</span>
            </>
          );
          const cardClass = 'flex flex-col gap-1 rounded-2xl border border-border-default bg-bg-elevated p-5';
          return card.href ? (
            <Link key={card.label} href={card.href} className={`${cardClass} transition-colors hover:border-accent-violet/60`}>
              {body}
            </Link>
          ) : (
            <div key={card.label} className={cardClass}>
              {body}
            </div>
          );
        })}
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={isAr ? 'حالة الحجز' : 'Booking status'}>
          {filters.map((filter) => (
            <Link
              key={filter.label}
              href={dashboardHref({ status: filter.key, from: dateFrom, to: dateTo })}
              aria-current={filter.key === status ? 'true' : undefined}
              className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${
                filter.key === status
                  ? 'border-accent-violet bg-accent-violet/20 text-text-primary'
                  : 'border-border-default text-text-secondary hover:border-accent-violet/60 hover:text-text-primary'
              }`}
            >
              {filter.label}
            </Link>
          ))}
        </div>

        <form
          method="get"
          action={`/${locale}/admin/dashboard`}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-border-default bg-bg-elevated/60 p-4"
        >
          {status && <input type="hidden" name="status" value={status} />}
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            {isAr ? 'من يوم' : 'From day'}
            <input type="date" name="from" defaultValue={dateFrom} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            {isAr ? 'إلى يوم' : 'To day'}
            <input type="date" name="to" defaultValue={dateTo} className={inputClass} />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-accent-violet px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-purple"
          >
            {isAr ? 'تطبيق' : 'Apply'}
          </button>
          {(dateFrom || dateTo) && (
            <Link href={dashboardHref({ status })} className="px-2 py-2 text-sm text-text-secondary hover:text-text-primary">
              {isAr ? 'مسح التاريخ' : 'Clear dates'}
            </Link>
          )}
        </form>

        {!bookingsResult.ok ? (
          <ErrorNotice message={isAr ? 'تعذّر تحميل الحجوزات.' : 'Could not load bookings.'} />
        ) : bookingsResult.bookings.length === 0 ? (
          <EmptyState
            title={isAr ? 'لا توجد حجوزات مطابقة' : 'No matching bookings'}
            hint={isAr ? 'غيّر الفلتر أو التاريخ.' : 'Try another filter or date range.'}
          />
        ) : (
          <>
            <p className="text-xs text-text-muted">
              {isAr
                ? `المعروض ${formatCount(bookingsResult.bookings.length, safeLocale)} من ${formatCount(bookingsResult.total, safeLocale)}`
                : `Showing ${bookingsResult.bookings.length} of ${bookingsResult.total}`}
            </p>
            <ul className={bookingListClass}>
              {bookingsResult.bookings.map((booking) => (
                <BookingRow
                  key={booking.id}
                  locale={safeLocale}
                  href={`/${locale}/admin/booking/${booking.id}`}
                  status={booking.status}
                  reference={booking.referenceCode ?? booking.id.slice(0, 8)}
                  customerName={booking.customerName}
                  sessions={booking.sessions}
                  depositAmountEgp={booking.depositAmountEgp}
                  paidFromBalanceEgp={booking.paidFromBalanceEgp}
                />
              ))}
            </ul>
          </>
        )}
      </section>
    </AdminShell>
  );
}
