// AI-authored (Claude Code), feature 009.
import Link from 'next/link';
import type { HistoryEntry } from '@/lib/wallet/get-my-wallet';
import { formatEgp } from '@/components/booking/session-list';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';

type Translate = (key: string, values?: Record<string, string>) => string;

/** Every change of the balance, newest first (US5). `t` reads "wallet.history". */
export function HistoryList({
  locale,
  history,
  t,
}: {
  locale: 'ar' | 'en';
  history: HistoryEntry[];
  t: Translate;
}) {
  return (
    // scroll-mt keeps the heading below the sticky navigation bar.
    <section id="wallet-history" aria-labelledby="wallet-history-heading" className="flex scroll-mt-20 flex-col gap-3">
      <h2 id="wallet-history-heading" className="text-lg font-bold text-text-primary">
        {t('heading')}
      </h2>

      {history.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border-default px-4 py-6 text-center text-sm text-text-muted">
          {t('empty')}
        </p>
      ) : (
        <ol className="divide-y divide-border-subtle rounded-3xl border border-border-default bg-bg-elevated shadow-card">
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
                {entry.reason && (
                  <p className="text-sm text-text-secondary">
                    {t('reason')}: <span dir="auto" className="whitespace-pre-line">{entry.reason}</span>
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-text-secondary">
                    {t('balance-after', { amount: formatEgp(entry.balanceAfterEgp, locale) })}
                  </p>
                  {entry.booking && (
                    // The booking page checks the owner again.
                    <Link
                      href={`/${locale}/booking/${entry.booking.id}/checkout`}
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
