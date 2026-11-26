export const instant = false;

import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getAdminBookingQueue } from '@/lib/admin/get-admin-booking-queue';
import {
  AdminShell,
  BookingRow,
  EmptyState,
  ErrorNotice,
  bookingListClass,
  formatCount,
  formatStamp,
} from '@/components/admin/admin-ui';

export default async function AdminQueuePage({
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

  const result = await getAdminBookingQueue();
  const bookings = result.ok ? result.bookings : [];

  return (
    <AdminShell
      locale={safeLocale}
      active="queue"
      title={isAr ? 'قائمة المراجعة' : 'Review queue'}
      description={
        isAr
          ? 'إيصالات تنتظر قرارك، الأقدم أولاً. راجع تحويل إنستاباي قبل التأكيد.'
          : 'Receipts waiting for your decision, oldest first. Check the InstaPay transfer before confirming.'
      }
    >
      {!result.ok ? (
        <ErrorNotice message={isAr ? 'تعذّر تحميل البيانات.' : 'Could not load the queue.'} />
      ) : bookings.length === 0 ? (
        <EmptyState
          title={isAr ? 'لا توجد حجوزات تنتظر المراجعة' : 'No bookings awaiting review'}
          hint={isAr ? 'أي إيصال جديد سيظهر هنا.' : 'New receipts will appear here.'}
        />
      ) : (
        <section className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-warning">
            {isAr
              ? `في الانتظار: ${formatCount(bookings.length, safeLocale)}`
              : `Waiting: ${bookings.length}`}
          </p>
          <ul className={bookingListClass}>
            {bookings.map((booking) => (
              <BookingRow
                key={booking.id}
                locale={safeLocale}
                href={`/${locale}/admin/booking/${booking.id}`}
                status="proof_uploaded"
                reference={booking.referenceCode ?? booking.id.slice(0, 8)}
                customerName={booking.customerName}
                sessions={booking.sessions}
                depositAmountEgp={booking.depositAmountEgp}
                note={
                  <>
                    <span className="text-xs text-text-muted">
                      {isAr ? 'رُفع' : 'Uploaded'} {formatStamp(booking.proofUploadedAt, safeLocale)}
                    </span>
                    {booking.rejectionCount > 0 && (
                      <span className="text-xs font-medium text-error">
                        {isAr
                          ? `رفض سابق: ${formatCount(booking.rejectionCount, safeLocale)}`
                          : `Previously rejected: ${booking.rejectionCount}`}
                      </span>
                    )}
                  </>
                }
              />
            ))}
          </ul>
        </section>
      )}
    </AdminShell>
  );
}
