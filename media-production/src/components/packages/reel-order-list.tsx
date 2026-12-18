// AI-authored (Claude Code), reels orders (2026-12-18).
import Link from 'next/link';
import { DateTime } from 'luxon';
import { formatEgp } from '@/components/booking/session-list';
import { StatusBadge } from '@/components/ui/status-badge/StatusBadge';
import { findPackage, packageLabel } from '@/lib/packages';
import type { ReelOrder, ReelOrderStatus } from '@/lib/reels/read';

type Locale = 'ar' | 'en';

// The booking badge colours: waiting, done, refused.
const BADGE = { pending: 'proof_uploaded', confirmed: 'confirmed', rejected: 'cancelled_forfeited' } as const;

export const reelStatusLabel = (status: ReelOrderStatus, locale: Locale) =>
  ({
    pending: { ar: 'بانتظار المراجعة', en: 'Under review' },
    confirmed: { ar: 'اتأكد', en: 'Confirmed' },
    rejected: { ar: 'اترفض', en: 'Rejected' },
  })[status][locale];

export const orderedOn = (utc: string, locale: Locale) =>
  DateTime.fromISO(utc, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(locale === 'ar' ? 'ar-EG' : 'en-US')
    .toFormat('d LLLL yyyy');

/** The customer's reels orders, on "My Bookings". */
export function ReelOrderList({ orders, locale }: { orders: ReelOrder[]; locale: Locale }) {
  const isAr = locale === 'ar';
  return (
    <ul className="flex flex-col gap-4">
      {orders.map((order) => {
        const pkg = findPackage(order.packageCode);
        return (
          <li key={order.id} className="flex flex-col gap-3 rounded-3xl border border-border-default bg-bg-elevated p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-heading font-bold text-text-primary">
                {pkg ? packageLabel(pkg, locale) : order.packageCode}
              </p>
              <StatusBadge status={BADGE[order.status]} label={reelStatusLabel(order.status, locale)} size="sm" />
            </div>
            <p className="text-sm text-text-secondary">
              {formatEgp(order.priceEgp, locale)} · {orderedOn(order.createdAt, locale)}
            </p>
            {order.status === 'rejected' && (
              <div className="flex flex-col gap-3">
                <p dir="auto" className="whitespace-pre-line rounded-2xl border border-error/40 bg-error/10 p-3 text-sm text-text-primary">
                  {order.rejectionReason}
                </p>
                {pkg && (
                  <Link href={`/${locale}/reels/order?package=${pkg.code}`} className="btn btn-secondary self-start">
                    {isAr ? 'اطلب تاني' : 'Order again'}
                  </Link>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
