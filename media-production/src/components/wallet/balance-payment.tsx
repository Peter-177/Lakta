'use client';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getBalanceQuote, type BalanceQuote } from '@/lib/wallet/get-balance-quote';
import { payWithBalance, type PayWithBalanceError } from '@/lib/wallet/pay-with-balance';
import { formatEgp, formatHours } from '@/components/booking/session-list';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';
import type en from '../../../messages/en.json';

/** The "wallet.pay" messages. Placeholders are filled here, in the browser. */
export type BalancePaymentLabels = (typeof en)['wallet']['pay'];

interface BalancePaymentProps {
  /** True while the summary is on screen: the balance is read only then. */
  active: boolean;
  studioId: string;
  hourStartsUtc: string[];
  locale: 'ar' | 'en';
  labels: BalancePaymentLabels;
  phone: string;
  /** True while the other way of booking is on its way. */
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  /** Called once the booking is paid and confirmed. */
  onPaid: () => void;
  onConflict: () => void;
  /** Called just before leaving to add money. */
  onTopUp: () => void;
}

type Notice = { text: string; checkBookings?: boolean };
type Read = { key: string; quote: BalanceQuote | 'failed' | 'closed' };

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');

/** `randomUUID` exists only on https and localhost. */
function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Pays the full price from the balance. The numbers shown are advice: the database
 * works out the price again and takes the money in one step.
 */
export function BalancePayment({
  active,
  studioId,
  hourStartsUtc,
  locale,
  labels,
  phone,
  disabled,
  onBusyChange,
  onPaid,
  onConflict,
  onTopUp,
}: BalancePaymentProps) {
  const router = useRouter();
  const hoursKey = hourStartsUtc.join();
  const [read, setRead] = useState<Read | null>(null);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState<(Notice & { key: string }) | null>(null);
  const [isPaying, startPaying] = useTransition();
  // One id per summary: sending the same one again can never take the money twice.
  const requestIds = useRef(new Map<string, string>());

  useEffect(() => {
    if (!active) return;
    // An answer for times that are no longer chosen is dropped.
    let current = true;
    const keep = (quote: Read['quote']) => {
      if (current) setRead({ key: hoursKey, quote });
    };
    getBalanceQuote({ studioId, hourStartsUtc: hoursKey.split(',') }).then(
      (result) => {
        if (result.ok) keep(result.quote);
        else keep(result.error === 'INTERNAL' ? 'failed' : 'closed');
      },
      () => keep('failed'),
    );
    return () => {
      current = false;
    };
  }, [active, studioId, hoursKey, reload]);

  const quote = read?.key === hoursKey ? read.quote : null;
  if (quote === 'closed') return null;

  const message = notice?.key === hoursKey ? notice : null;
  const money = (amount: number) => formatEgp(amount, locale);

  function refusal(error: PayWithBalanceError): Notice {
    const texts: Partial<Record<PayWithBalanceError, string>> = {
      PRICE_CHANGED: labels['price-changed'],
      INSUFFICIENT_BALANCE: labels['balance-changed'],
      MISSING_PHONE: labels['error-phone'],
      SLOT_IN_PAST: labels['error-past'],
      SESSION_TOO_SHORT: labels['error-short'],
      TOO_MANY_HOURS: labels['error-many'],
      FRIDAY_CLOSED: labels['error-friday'],
    };
    if (error === 'INTERNAL') return { text: labels.unknown, checkBookings: true };
    if (error === 'REQUEST_ALREADY_USED') return { text: labels['already-used'], checkBookings: true };
    return { text: texts[error] ?? labels['error-refused'] };
  }

  function pay(total: number) {
    const summary = `${hoursKey}|${total}`;
    const requestId = requestIds.current.get(summary) ?? newRequestId();
    requestIds.current.set(summary, requestId);
    setNotice(null);
    onBusyChange(true);
    startPaying(async () => {
      // No answer at all is the same as an unknown one.
      const result = await payWithBalance({
        studioId,
        hourStartsUtc,
        expectedTotalEgp: total,
        requestId,
        phoneNumber: phone.trim() || undefined,
        locale,
      }).catch(() => ({ ok: false as const, error: 'INTERNAL' as const }));

      if (result.ok) {
        router.push(`/${locale}/booking/${result.bookingId}/checkout`);
        onPaid();
        return;
      }
      onBusyChange(false);
      if (result.error === 'SLOT_CONFLICT') {
        onConflict();
        return;
      }
      setNotice({ ...refusal(result.error), key: hoursKey });
      if (result.error === 'PRICE_CHANGED' || result.error === 'INSUFFICIENT_BALANCE') {
        // The old numbers go at once, so the next tap is made on the new ones.
        setRead(null);
        setReload((n) => n + 1);
      }
    });
  }

  const row = (term: string, value: string, detail?: string) => (
    <div className="flex justify-between gap-3 py-2">
      <dt className="text-text-muted">{term}</dt>
      <dd className="text-end font-semibold text-text-primary">
        {value}
        {detail && <span className="block text-xs font-normal text-text-muted">{detail}</span>}
      </dd>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label={labels.heading}
        className="flex flex-col gap-3 rounded-2xl border border-accent-violet/50 bg-accent-violet/10 p-4"
      >
        <h4 className="text-sm font-bold text-text-primary">{labels.heading}</h4>

        {message && (
          <div role="alert" className="flex flex-col gap-2 rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm text-text-primary">
            <p>{message.text}</p>
            {message.checkBookings && (
              <Link href={`/${locale}/bookings`} className="font-semibold underline">
                {labels['my-bookings']}
              </Link>
            )}
          </div>
        )}

        {quote === null && (
          <p role="status" className="text-sm text-text-muted">{labels.loading}</p>
        )}
        {quote === 'failed' && (
          <p role="status" className="text-sm text-text-secondary">{labels['read-failed']}</p>
        )}

        {quote !== null && quote !== 'failed' && (
          <>
            <dl className="divide-y divide-border-subtle text-sm">
              {row(
                labels['full-price'],
                money(quote.totalEgp),
                fill(labels['price-line'], {
                  hours: formatHours(quote.hours, locale),
                  price: money(quote.hourPriceEgp),
                }),
              )}
              {row(labels.balance, money(quote.balanceEgp))}
              {quote.balanceAfterEgp !== null &&
                row(labels['balance-after'], money(quote.balanceAfterEgp))}
            </dl>

            {quote.balanceAfterEgp !== null ? (
              <>
                <p className="text-xs leading-relaxed text-text-secondary">
                  {fill(
                    quote.freeCancellationDeadlineUtc ? labels['cancel-terms'] : labels['no-free-window'],
                    {
                      deadline: quote.freeCancellationDeadlineUtc
                        ? formatCairoTime(quote.freeCancellationDeadlineUtc, { locale, format: 'date-time' })
                        : '',
                      total: money(quote.totalEgp),
                      kept: money(quote.keptIfLateEgp),
                      returned: money(quote.returnedIfLateEgp),
                    },
                  )}
                </p>
                {/* Remove with Phase 7, when the site can cancel it (T069). */}
                <p className="text-xs text-text-secondary">{labels['cancel-not-yet']}</p>
                <p className="text-xs text-text-secondary">{labels['confirmed-now']}</p>
                <button
                  type="button"
                  disabled={isPaying || disabled}
                  onClick={() => pay(quote.totalEgp)}
                  className="rounded-xl bg-accent-violet px-5 py-3 text-sm font-bold text-white hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  {isPaying ? labels.paying : fill(labels.pay, { total: money(quote.totalEgp) })}
                </button>
              </>
            ) : (
              <>
                <p className="text-sm text-warning">
                  {fill(labels.short, { missing: money(quote.missingEgp) })}
                </p>
                <p className="text-xs text-text-secondary">
                  {labels[quote.topUpPending ? 'top-up-pending' : 'waiting-holds-nothing']}
                </p>
                <Link
                  href={`/${locale}/wallet`}
                  onClick={onTopUp}
                  className="rounded-xl border border-accent-violet px-5 py-2.5 text-center text-sm font-bold text-text-primary hover:bg-accent-violet/20"
                >
                  {labels['top-up']}
                </Link>
              </>
            )}
          </>
        )}
      </section>

      <p className="flex items-center gap-3 text-xs text-text-muted">
        <span aria-hidden="true" className="h-px flex-1 bg-border-default" />
        {labels.or}
        <span aria-hidden="true" className="h-px flex-1 bg-border-default" />
      </p>
    </div>
  );
}
