// AI-authored (Claude Code), feature 009.
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireAdmin } from '@/lib/auth/require-admin';
import { getCustomerWallet } from '@/lib/admin/customer-wallet';
import { PayBackForm, type PayBackLabels } from '@/components/admin/pay-back-form';
import { AdminWalletHistory } from '@/components/admin/admin-wallet-history';
import { AdminShell, EmptyState, ErrorNotice, formatMoney } from '@/components/admin/admin-ui';

export const instant = false;

export default async function AdminCustomerWalletPage({
  params,
}: {
  params: Promise<{ locale: string; customerId: string }>;
}) {
  const { locale, customerId } = await params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  if (!(await requireAdmin()).ok) redirect(`/${safeLocale}`);

  const [t, result] = await Promise.all([
    getTranslations({ locale: safeLocale, namespace: 'walletAdmin' }),
    getCustomerWallet(customerId),
  ]);
  const wallet = result.ok ? result.wallet : null;
  const name = wallet?.customerName ?? t('no-name');

  return (
    <AdminShell locale={safeLocale} active="top-ups" title={t('title')}>
      <Link href={`/${safeLocale}/admin/top-ups`} className="-mt-3 inline-flex min-h-11 items-center self-start text-sm text-accent-violet hover:underline">
        {t('back-to-top-ups')}
      </Link>

      {!result.ok ? (
        <ErrorNotice message={t('load-error')} />
      ) : !wallet ? (
        <EmptyState title={t('none')} />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-border-default bg-bg-elevated p-5">
            <div className="min-w-0">
              <p className="truncate font-bold text-text-primary">{name}</p>
              {wallet.customerEmail && (
                <p className="truncate text-sm text-text-secondary">
                  <bdi dir="ltr">{wallet.customerEmail}</bdi>
                </p>
              )}
            </div>
            <p className="text-sm text-text-secondary">
              {t('balance')}{' '}
              <strong className="text-2xl text-text-primary">{formatMoney(wallet.balanceEgp, safeLocale)}</strong>
            </p>
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
            {/* The form stays mounted at any balance, so its answer is never lost on reload. */}
            <PayBackForm
              key={wallet.customerId}
              customerId={wallet.customerId}
              customerName={name}
              customerEmail={wallet.customerEmail}
              balanceEgp={wallet.balanceEgp}
              locale={safeLocale}
              // As written: the form puts the amounts into these texts itself.
              labels={t.raw('pay-back') as PayBackLabels}
            />
            <AdminWalletHistory locale={safeLocale} history={wallet.history} t={t} />
          </div>
        </>
      )}
    </AdminShell>
  );
}
