// AI-authored (Claude Code), feature 009.
import Link from 'next/link';
import type { AdminHistoryEntry } from '@/lib/admin/customer-wallet';
import { formatEgp } from '@/components/booking/session-list';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';

type Translate = (key: string, values?: Record<string, string>) => string;

/**
 * A customer's changes as the admin reads them, newest first: with the admin booking
 * pages, the reference of each payment back and who recorded it. The customer has their
 * own list, which shows none of those. `t` reads "walletAdmin".
 */
export function AdminWalletHistory({
  locale,
  history,
  t,
}: {
  locale: 'ar' | 'en';
  history: AdminHistoryEntry[];
  t: Translate;
}) {
  return (
    <section aria-labelledby="admin-wallet-history" className="flex flex-col gap-3">
      <h2 id="admin-wallet-history" className="text-lg font-bold text-text-primary">
        {t('history-heading')}
      </h2>

      {history.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border-default px-4 py-6 text-center text-sm text-text-muted">
          {t('history-empty')}
        </p>
      ) : (
        <ol className="divide-y divide-border-subtle rounded-2xl border border-border-default bg-bg-elevated shadow-card">
          {history.map((entry) => {
            const added = entry.amountEgp > 0;
            return (
              <li key={entry.id} className="flex flex-col gap-1.5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-text-primary">{t(`type-${entry.type}`)}</p>
                  {/* A word gives the direction: a minus sign can move in right-to-left text. */}
                  <p className={`shrink-0 text-sm font-bold ${added ? 'text-success' : 'text-text-primary'}`}>
                    {t(added ? 'added' : 'taken', { amount: formatEgp(Math.abs(entry.amountEgp), locale) })}
                  </p>
                </div>
                <p className="text-xs text-text-muted">
                  {formatCairoTime(entry.createdAtUtc, { locale, format: 'date-time' })}
                </p>
                {entry.transferReference && (
                  <p className="text-sm text-text-primary">
                    {t('reference')}:{' '}
                    <bdi dir="ltr" className="break-all font-mono">{entry.transferReference}</bdi>
                  </p>
                )}
                {entry.reason && (
                  <p className="text-sm text-text-secondary">
                    {t('reason')}: <span dir="auto" className="whitespace-pre-line">{entry.reason}</span>
                  </p>
                )}
                {entry.recordedBy && (
                  <p className="text-xs text-text-muted">
                    {entry.recordedBy.isMe ? (
                      t('by-you')
                    ) : (
                      <>
                        {t('by-other')} <bdi dir="ltr" className="break-all">{entry.recordedBy.adminId}</bdi>
                      </>
                    )}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-text-secondary">
                    {t('balance-after', { amount: formatEgp(entry.balanceAfterEgp, locale) })}
                  </p>
                  {entry.booking && (
                    <Link
                      href={`/${locale}/admin/booking/${entry.booking.id}`}
                      className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-violet hover:underline"
                    >
                      {entry.booking.referenceCode ? (
                        <>
                          {t('booking')} <bdi dir="ltr">{entry.booking.referenceCode}</bdi>
                        </>
                      ) : (
                        t('view-booking')
                      )}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
