// AI-authored (Claude Code), feature 009.
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireAdmin } from '@/lib/auth/require-admin';
import { getTopUpQueue } from '@/lib/admin/top-ups';
import { getCustomerBalances } from '@/lib/admin/customer-wallet';
import { TopUpActions, type TopUpActionLabels } from '@/components/admin/top-up-actions';
import { AdminShell, EmptyState, ErrorNotice, formatMoney, formatStamp } from '@/components/admin/admin-ui';

export const instant = false;

const ACTION_KEYS = [
  'approve', 'reject', 'reference-label', 'continue', 'back',
  'confirm-title', 'confirm-amount', 'confirm-customer', 'confirm-reference', 'check-arrived', 'irreversible',
  'confirm', 'reason-label', 'reject-confirm', 'working', 'refresh', 'declared',
  'error-reference-required', 'error-reference-used', 'error-decided', 'error-not-found',
  'error-reason', 'error-not-authorized', 'error-unknown',
] as const satisfies readonly (keyof TopUpActionLabels)[];

export default async function AdminTopUpsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  if (!(await requireAdmin()).ok) redirect(`/${safeLocale}`);

  const [t, result, balances] = await Promise.all([
    getTranslations({ locale: safeLocale, namespace: 'topUpAdmin' }),
    getTopUpQueue(),
    getCustomerBalances(),
  ]);
  const walletHref = (customerId: string) =>
    `/${safeLocale}/admin/wallets/${encodeURIComponent(customerId)}`;
  const labels = Object.fromEntries(ACTION_KEYS.map((key) => [key, t(key)])) as TopUpActionLabels;

  return (
    <AdminShell locale={safeLocale} active="top-ups" title={t('title')} description={t('description')}>
      {!result.ok ? (
        <ErrorNotice message={t('load-error')} />
      ) : result.requests.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <ul className="flex flex-col gap-4">
          {result.requests.map((request) => (
            <li
              key={request.id}
              className="grid gap-4 rounded-2xl border border-border-default bg-bg-elevated p-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:p-5"
            >
              <div className="flex flex-col gap-2">
                {/* A private, signed, same-origin link: the image optimiser must not fetch or cache it. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={request.receiptUrl}
                  alt={t('receipt-alt')}
                  className="max-h-72 w-full rounded-xl border border-border-subtle bg-bg-base object-contain"
                />
                <a
                  href={request.receiptUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center justify-center text-center text-sm font-semibold text-accent-violet hover:underline"
                >
                  {t('open-receipt')}
                </a>
              </div>

              <div className="flex min-w-0 flex-col gap-4">
                <div>
                  <p className="truncate font-bold text-text-primary">{request.customerName ?? t('no-name')}</p>
                  {request.customerEmail && (
                    <p className="truncate text-sm text-text-secondary">
                      <bdi dir="ltr">{request.customerEmail}</bdi>
                    </p>
                  )}
                  <p className="mt-2 text-sm text-text-secondary">
                    {t('declared')}:{' '}
                    <strong className="text-lg text-text-primary">
                      {formatMoney(request.declaredAmountEgp, safeLocale)}
                    </strong>
                  </p>
                  <p className="text-xs text-text-muted">
                    {t('sent-at')} {formatStamp(request.createdAtUtc, safeLocale)}
                  </p>
                  <Link
                    href={walletHref(request.customerId)}
                    className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-accent-violet hover:underline"
                  >
                    {t('wallet-link')}
                  </Link>
                </div>
                <TopUpActions
                  topUpId={request.id}
                  customerName={request.customerName ?? t('no-name')}
                  declaredAmountEgp={request.declaredAmountEgp}
                  locale={safeLocale}
                  labels={labels}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Every customer with money can be reached, with or without a waiting request. */}
      <section aria-labelledby="customer-balances" className="flex flex-col gap-3">
        <h2 id="customer-balances" className="text-lg font-bold text-text-primary">
          {t('balances-heading')}
        </h2>
        {!balances.ok ? (
          <ErrorNotice message={t('balances-error')} />
        ) : balances.customers.length === 0 ? (
          <p className="text-sm text-text-muted">{t('balances-empty')}</p>
        ) : (
          <ul className="divide-y divide-border-subtle rounded-2xl border border-border-default bg-bg-elevated">
            {balances.customers.map((customer) => (
              <li key={customer.customerId}>
                <Link
                  href={walletHref(customer.customerId)}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-accent-violet/5"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-text-primary">
                      {customer.name ?? t('no-name')}
                    </span>
                    {customer.email && (
                      <span className="block truncate text-xs text-text-muted">
                        <bdi dir="ltr">{customer.email}</bdi>
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-bold text-text-primary">
                    {formatMoney(customer.balanceEgp, safeLocale)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </AdminShell>
  );
}
