export const instant = false;

import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getPendingRefunds } from '@/lib/admin/get-pending-refunds';
import {
  AdminShell,
  EmptyState,
  ErrorNotice,
  bookingListClass,
  formatMoney,
  formatStamp,
} from '@/components/admin/admin-ui';
import { RecordRefundForm } from '@/components/admin/record-refund-form';
import Link from 'next/link';

export default async function AdminRefundsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const user = await currentUser();
  const isAdmin =
    (user?.publicMetadata as { role?: string } | null)?.role === 'admin';

  if (!user || !isAdmin) {
    redirect(`/${locale}`);
  }

  const result = await getPendingRefunds();

  return (
    <AdminShell
      locale={safeLocale}
      active="refunds"
      title={isAr ? 'الاسترداد' : 'Refunds'}
      description={
        isAr
          ? 'حجوزات ملغاة يستحق أصحابها استرداد العربون. التحويل يتم يدوياً عبر إنستاباي.'
          : 'Cancelled bookings whose deposit is due back. Transfers are sent manually through InstaPay.'
      }
    >
      {!result.ok ? (
        <ErrorNotice message={isAr ? 'تعذّر تحميل البيانات.' : 'Could not load refunds.'} />
      ) : result.refunds.length === 0 ? (
        <EmptyState title={isAr ? 'لا توجد استردادات معلقة' : 'No pending refunds'} />
      ) : (
        <section className="flex flex-col gap-3">
          <ul className={bookingListClass}>
            {result.refunds.map((refund) => (
              <li key={refund.id} className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:px-5">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-text-primary">
                    {refund.customerName ?? (isAr ? 'بدون اسم' : 'No name')}
                  </p>
                  <Link
                    href={`/${locale}/admin/booking/${refund.bookingId}`}
                    className="inline-flex min-h-11 items-center font-mono text-xs text-accent-violet hover:underline"
                  >
                    <span dir="ltr">{refund.referenceCode ?? refund.bookingId.slice(0, 8)}</span>
                  </Link>
                </div>
                <dl className="text-sm">
                  <div className="flex gap-2">
                    <dt className="text-text-muted">{isAr ? 'حساب إنستاباي:' : 'InstaPay account:'}</dt>
                    <dd className="text-text-primary">
                      {refund.instapayDestination ? (
                        <span dir="ltr" className="font-mono">{refund.instapayDestination}</span>
                      ) : (
                        isAr ? 'غير مسجل' : 'Not recorded'
                      )}
                    </dd>
                  </div>
                  {refund.customerPhone && (
                    <div className="flex gap-2">
                      <dt className="text-text-muted">{isAr ? 'موبايل العميل:' : 'Customer phone:'}</dt>
                      <dd>
                        <a href={`tel:${refund.customerPhone}`} dir="ltr" className="inline-flex min-h-11 items-center text-accent-violet hover:underline">
                          {refund.customerPhone}
                        </a>
                      </dd>
                    </div>
                  )}
                </dl>
                <div className="sm:text-end">
                  <p className="text-lg font-bold text-text-primary">{formatMoney(refund.amountEgp, safeLocale)}</p>
                  <p className="text-xs text-text-muted">
                    {isAr ? 'آخر تحديث' : 'Last updated'} {formatStamp(refund.createdAt, safeLocale)}
                  </p>
                </div>
                <div className="sm:col-span-3 sm:flex sm:justify-end">
                  <RecordRefundForm
                    refundId={refund.id}
                    bookingRef={refund.referenceCode ?? refund.bookingId.slice(0, 8)}
                    amountLabel={formatMoney(refund.amountEgp, safeLocale)}
                    locale={safeLocale}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminShell>
  );
}
