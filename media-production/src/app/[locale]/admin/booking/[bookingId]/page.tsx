
import { findPackage, packageLabel } from '@/lib/packages';
import { currentUser } from '@/lib/auth/session';
import { redirect } from 'next/navigation';
import { getAdminBookingDetail } from '@/lib/admin/get-admin-booking-detail';
import { AdminBookingActions } from '@/components/admin/admin-booking-actions';
import { SessionList, describeSession, formatHours } from '@/components/booking/session-list';
import { totalHours } from '@/lib/booking/sessions';
import {
  AdminShell,
  BookingStatusBadge,
  ErrorNotice,
  formatCount,
  formatMoney,
  formatStamp,
} from '@/components/admin/admin-ui';
import Link from 'next/link';

export default async function AdminBookingDetailPage({
  params,
}: {
  params: Promise<{ locale: string; bookingId: string }>;
}) {
  const { locale, bookingId } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';

  const user = await currentUser();
  const isAdmin =
    (user?.publicMetadata as { role?: string } | null)?.role === 'admin';

  if (!user || !isAdmin) {
    redirect(`/${locale}`);
  }

  const result = await getAdminBookingDetail({ bookingId });

  if (!result.ok) {
    return (
      <AdminShell locale={safeLocale} active="queue" title={isAr ? 'تفاصيل الحجز' : 'Booking details'}>
        <ErrorNotice
          message={
            result.error === 'NOT_FOUND'
              ? isAr ? 'الحجز غير موجود.' : 'Booking not found.'
              : isAr ? 'تعذّر تحميل الحجز.' : 'Could not load the booking.'
          }
        />
      </AdminShell>
    );
  }

  const { booking } = result;
  const sessionSummary = booking.sessions
    .map((session) => {
      const text = describeSession(session, safeLocale);
      return `${text.day} · ${text.time}`;
    })
    .join(isAr ? '، ' : ', ');
  const duration = formatHours(totalHours(booking.sessions), safeLocale);
  const deposit = formatMoney(booking.depositAmountEgp, safeLocale);
  const pkg = findPackage(booking.packageCode);
  const fromBalance =
    booking.paidFromBalanceEgp === null ? null : formatMoney(booking.paidFromBalanceEgp, safeLocale);
  const currentProof = booking.proofHistory.find((p) => p.isCurrent);
  const earlierProofs = booking.proofHistory.filter((p) => !p.isCurrent);

  const actionLabels: Record<string, string> = {
    confirmed: isAr ? 'تأكيد الحجز' : 'Booking confirmed',
    rejected: isAr ? 'رفض الإيصال' : 'Receipt rejected',
    expired: isAr ? 'انتهت مهلة الدفع' : 'Payment hold expired',
    created: isAr ? 'إنشاء الحجز' : 'Booking created',
    proof_uploaded: isAr ? 'رفع إيصال' : 'Receipt uploaded',
    cancelled: isAr ? 'إلغاء العميل للحجز' : 'Cancelled by the customer',
    refund_completed: isAr ? 'تسجيل الاسترداد' : 'Refund recorded',
    paid_from_balance: isAr ? 'دفع من الرصيد وتأكيد الحجز' : 'Paid from balance, booking confirmed',
  };
  const emptyProofMessage =
    booking.status === 'awaiting_payment'
      ? isAr ? 'في انتظار أن يرفع العميل الإيصال.' : 'Waiting for the customer to upload a receipt.'
      : isAr ? 'لا يوجد إيصال حالي لهذا الحجز.' : 'This booking has no current receipt.';

  const cardClass = 'rounded-2xl border border-border-default bg-bg-elevated shadow-card p-5';

  return (
    <AdminShell locale={safeLocale} active="queue" title={booking.customerName ?? (isAr ? 'بدون اسم' : 'No name')}>
      <div className="-mt-3 flex flex-wrap items-center gap-3">
        <BookingStatusBadge
          status={booking.status}
          locale={safeLocale}
          size="md"
          paidFromBalance={fromBalance !== null}
        />
        <Link href={`/${locale}/admin`} className="ms-auto inline-flex min-h-11 items-center text-sm text-accent-violet hover:underline">
          {isAr ? 'العودة إلى القائمة' : 'Back to queue'}
        </Link>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Details and decision come first on phones, and sit beside the receipt on desktop. */}
        <aside className="flex flex-col gap-4 lg:order-2 lg:sticky lg:top-20">
          <div className={cardClass}>
            <p className="mb-3 text-xs font-medium text-text-muted">
              {isAr ? 'المواعيد بتوقيت القاهرة' : 'Sessions, Cairo time'} · {duration}
            </p>
            <SessionList sessions={booking.sessions} locale={safeLocale} />

            <dl className="mt-4 divide-y divide-border-subtle border-t border-border-subtle text-sm">
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-text-muted">
                  {fromBalance !== null
                    ? isAr ? 'مدفوع من الرصيد' : 'Paid from balance'
                    : pkg
                      ? isAr ? 'سعر الباكدج المطلوب' : 'Package price due'
                      : isAr ? 'العربون المطلوب' : 'Deposit due'}
                </dt>
                <dd className="font-bold text-success">{fromBalance ?? deposit}</dd>
              </div>
              {pkg && (
                <div className="flex justify-between gap-3 py-2.5">
                  <dt className="text-text-muted">{isAr ? 'الباكدج' : 'Package'}</dt>
                  <dd className="font-semibold text-text-primary">{packageLabel(pkg, safeLocale)}</dd>
                </div>
              )}
              {booking.customerPhone && (
                <div className="flex justify-between gap-3 py-2.5">
                  <dt className="text-text-muted">{isAr ? 'الموبايل' : 'Phone'}</dt>
                  <dd>
                    <a href={`tel:${booking.customerPhone}`} dir="ltr" className="inline-flex min-h-11 items-center font-medium text-accent-violet hover:underline">
                      {booking.customerPhone}
                    </a>
                  </dd>
                </div>
              )}
              {booking.customerEmail && (
                <div className="flex justify-between gap-3 py-2.5">
                  <dt className="text-text-muted">{isAr ? 'البريد' : 'Email'}</dt>
                  <dd className="min-w-0 break-all text-text-primary" dir="ltr">{booking.customerEmail}</dd>
                </div>
              )}
              {booking.confirmedAt && (
                <div className="flex justify-between gap-3 py-2.5">
                  <dt className="text-text-muted">{isAr ? 'وقت التأكيد' : 'Confirmed at'}</dt>
                  <dd className="text-text-primary">{formatStamp(booking.confirmedAt, safeLocale)}</dd>
                </div>
              )}
              {booking.rejectionCount > 0 && (
                <div className="flex justify-between gap-3 py-2.5">
                  <dt className="text-text-muted">{isAr ? 'مرات الرفض' : 'Rejections'}</dt>
                  <dd className="font-bold text-error">{formatCount(booking.rejectionCount, safeLocale)}</dd>
                </div>
              )}
            </dl>

            <Link
              href={`/${safeLocale}/admin/wallets/${encodeURIComponent(booking.customerId)}`}
              className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-accent-violet hover:underline"
            >
              {isAr ? 'رصيد العميل' : 'Customer’s balance'}
            </Link>

            {booking.balanceCancellation && (
              <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
                <p className="text-text-primary">
                  {isAr ? 'رجع لرصيد العميل' : 'Returned to the customer’s balance'}:{' '}
                  <strong>{formatMoney(booking.balanceCancellation.returnedEgp, safeLocale)}</strong>
                </p>
                <p className="text-text-primary">
                  {isAr ? 'اتخصم للاستوديو' : 'Kept by the studio'}:{' '}
                  <strong>{formatMoney(booking.balanceCancellation.keptEgp, safeLocale)}</strong>
                </p>
                <p className="mt-1 font-semibold text-warning">
                  {isAr
                    ? 'متحولش حاجة بإنستاباي للإلغاء ده.'
                    : 'Do not send anything by InstaPay for this cancellation.'}
                </p>
              </div>
            )}

            {booking.lastRejectionReason && (
              <div className="mt-3 rounded-xl border border-error/30 bg-error/10 p-3">
                <p className="text-xs font-semibold text-error">{isAr ? 'آخر سبب رفض' : 'Last rejection reason'}</p>
                <p dir="auto" className="mt-1 whitespace-pre-line text-sm text-text-primary">{booking.lastRejectionReason}</p>
              </div>
            )}
          </div>

          {booking.status === 'proof_uploaded' && booking.currentProofId && (
            <AdminBookingActions
              bookingId={booking.id}
              currentProofId={booking.currentProofId}
              signedProofUrl={booking.currentProofSignedUrl}
              customerName={booking.customerName ?? '—'}
              sessionLabel={sessionSummary}
              depositLabel={deposit}
              locale={safeLocale}
              labels={{
                confirmTitle: isAr ? 'تأكيد الحجز' : 'Confirm Booking',
                rejectTitle: isAr ? 'رفض الإيصال' : 'Reject Proof',
                confirmButton: isAr ? 'تأكيد الحجز' : 'Confirm booking',
                rejectButton: isAr ? 'رفض الإيصال' : 'Reject proof',
                cancelButton: isAr ? 'إغلاق' : 'Close',
                rejectReasonLabel: isAr
                  ? 'سبب الرفض (يظهر للعميل، ومطلوب للرفض فقط)'
                  : 'Rejection reason (shown to the customer, needed only to reject)',
                rejectReasonPlaceholder: isAr ? 'مثال: المبلغ المحوّل غير مطابق' : 'Example: the amount does not match',
                reasonRequired: isAr ? 'سبب الرفض مطلوب' : 'Rejection reason is required',
                proofViewerLabel: isAr ? 'إيصال الدفع' : 'Payment receipt',
              }}
            />
          )}
        </aside>

        <div className="flex min-w-0 flex-col gap-5 lg:order-1">
          {fromBalance !== null ? (
            <section className={cardClass}>
              <p className="text-sm text-text-secondary">
                {isAr
                  ? 'اتدفع كامل من رصيد العميل واتأكد على طول. مفيش إيصال للحجز ده.'
                  : 'Paid in full from the customer’s balance and confirmed at once. No receipt for this booking.'}
              </p>
            </section>
          ) : (
            <section className={cardClass}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-text-primary">{isAr ? 'إيصال الدفع' : 'Payment receipt'}</h2>
                {currentProof && (
                  <a href={currentProof.viewUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-accent-violet hover:underline">
                    {isAr ? 'فتح بالحجم الكامل' : 'Open full size'}
                  </a>
                )}
              </div>
              {currentProof ? (
                <>
                  {/* A private, short-lived link: next/image must not fetch or cache it. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={currentProof.viewUrl}
                    alt={isAr ? 'صورة إيصال الدفع' : 'Payment receipt image'}
                    className="max-h-[36rem] w-full rounded-xl border border-border-subtle bg-bg-base object-contain"
                  />
                  <p className="mt-2 text-xs text-text-muted">
                    {isAr ? 'رُفع' : 'Uploaded'} {formatStamp(currentProof.uploadedAt, safeLocale)}
                  </p>
                </>
              ) : (
                <p className="rounded-xl border border-dashed border-border-default px-4 py-12 text-center text-sm text-text-muted">
                  {emptyProofMessage}
                </p>
              )}
            </section>
          )}

          {earlierProofs.length > 0 && (
            <section className={cardClass}>
              <h2 className="mb-2 text-base font-bold text-text-primary">{isAr ? 'إيصالات مرفوضة سابقاً' : 'Earlier rejected receipts'}</h2>
              <ul className="divide-y divide-border-subtle">
                {earlierProofs.map((proof) => (
                  <li key={proof.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="text-text-secondary">{formatStamp(proof.uploadedAt, safeLocale)}</span>
                    <a href={proof.viewUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-accent-violet hover:underline">
                      {isAr ? 'عرض الإيصال' : 'View receipt'}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {booking.auditLog.length > 0 && (
            <section className={cardClass}>
              <h2 className="mb-3 text-base font-bold text-text-primary">{isAr ? 'سجل القرارات' : 'Decision history'}</h2>
              <ol className="flex flex-col gap-4 border-s border-border-default ps-4">
                {booking.auditLog.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span
                      aria-hidden="true"
                      className={`absolute -start-[1.3rem] top-1.5 h-2 w-2 rounded-full ${entry.action === 'confirmed' || entry.action === 'paid_from_balance' ? 'bg-success' : entry.action === 'rejected' || entry.action === 'cancelled' ? 'bg-error' : 'bg-neutral-500'}`}
                    />
                    <p className="text-sm font-semibold text-text-primary">{actionLabels[entry.action] ?? entry.action}</p>
                    <p className="text-xs text-text-muted">{formatStamp(entry.createdAt, safeLocale)}</p>
                    {typeof entry.metadata?.reason === 'string' && (
                      <p dir="auto" className="mt-1 text-sm text-text-secondary">{entry.metadata.reason}</p>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
