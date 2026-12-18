// AI-authored (Claude Code), reels orders (2026-12-18).
import { redirect } from 'next/navigation';
import { AdminShell, EmptyState, ErrorNotice, formatMoney, formatStamp } from '@/components/admin/admin-ui';
import { ReelOrderActions } from '@/components/admin/reel-order-actions';
import { reelStatusLabel } from '@/components/packages/reel-order-list';
import { createReelReceiptLink } from '@/lib/admin/proof-link';
import { requireAdmin } from '@/lib/auth/require-admin';
import { findPackage, packageLabel } from '@/lib/packages';
import { listReelOrdersForAdmin, type ReelOrder } from '@/lib/reels/read';

export default async function AdminReelsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  const isAr = safeLocale === 'ar';
  if (!(await requireAdmin()).ok) redirect(`/${safeLocale}`);

  let orders: Awaited<ReturnType<typeof listReelOrdersForAdmin>> | null = null;
  try {
    orders = await listReelOrdersForAdmin();
  } catch (err) {
    console.error('[admin reels] could not read the orders:', err);
  }

  const name = (order: ReelOrder) => {
    const pkg = findPackage(order.packageCode);
    return pkg ? packageLabel(pkg, safeLocale) : order.packageCode;
  };

  return (
    <AdminShell locale={safeLocale} active="reels" title={isAr ? 'طلبات الريلز' : 'Reels orders'}>
      {!orders ? (
        <ErrorNotice message={isAr ? 'تعذّر تحميل الطلبات.' : 'Could not load the orders.'} />
      ) : orders.pending.length === 0 ? (
        <EmptyState title={isAr ? 'مفيش طلبات منتظرة قرارك' : 'No orders waiting for you'} />
      ) : (
        <ul className="flex flex-col gap-4">
          {orders.pending.map((order) => (
            <li key={order.id} className="flex flex-col gap-4 rounded-3xl border border-border-default bg-bg-elevated p-5 shadow-card">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-heading text-lg font-bold text-text-primary">{name(order)}</p>
                <p className="font-heading text-xl font-black text-success">{formatMoney(order.priceEgp, safeLocale)}</p>
              </div>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex gap-2">
                  <dt className="text-text-muted">{isAr ? 'العميل' : 'Customer'}:</dt>
                  <dd className="text-text-primary">{order.customerName ?? (isAr ? 'بدون اسم' : 'No name')}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-text-muted">{isAr ? 'الموبايل' : 'Phone'}:</dt>
                  <dd>
                    <a href={`tel:${order.customerPhone}`} dir="ltr" className="text-accent-violet hover:underline">
                      {order.customerPhone}
                    </a>
                  </dd>
                </div>
                {order.customerEmail && (
                  <div className="flex gap-2">
                    <dt className="text-text-muted">{isAr ? 'الإيميل' : 'Email'}:</dt>
                    <dd dir="ltr" className="text-text-primary">{order.customerEmail}</dd>
                  </div>
                )}
                <div className="flex gap-2">
                  <dt className="text-text-muted">{isAr ? 'اتطلب' : 'Ordered'}:</dt>
                  <dd className="text-text-primary">{formatStamp(order.createdAt, safeLocale)}</dd>
                </div>
              </dl>
              {order.notes && (
                <p dir="auto" className="whitespace-pre-line rounded-2xl bg-bg-surface/70 p-3 text-sm text-text-primary">
                  {order.notes}
                </p>
              )}
              <a
                href={createReelReceiptLink(order.id)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary self-start"
              >
                {isAr ? 'افتح الإيصال' : 'Open the receipt'}
              </a>
              <ReelOrderActions orderId={order.id} locale={safeLocale} />
            </li>
          ))}
        </ul>
      )}

      {orders && orders.decided.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold text-text-primary">{isAr ? 'آخر القرارات' : 'Latest decisions'}</h2>
          <ul className="divide-y divide-border-subtle rounded-2xl border border-border-default bg-bg-elevated text-sm shadow-card">
            {orders.decided.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="text-text-primary">
                  {order.customerName ?? (isAr ? 'بدون اسم' : 'No name')} · {name(order)}
                </span>
                <span className={order.status === 'confirmed' ? 'text-success' : 'text-error'}>
                  {reelStatusLabel(order.status, safeLocale)} · {formatMoney(order.priceEgp, safeLocale)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminShell>
  );
}
