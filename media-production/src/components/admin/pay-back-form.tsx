'use client';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { payBackBalance, type PayBackError } from '@/lib/admin/customer-wallet';
import { wholePounds } from '@/lib/wallet/amount';
import { newRequestId } from '@/lib/wallet/new-request-id';
import { formatEgp } from '@/components/booking/session-list';

type Key =
  | 'heading' | 'send-first' | 'nothing-to-pay' | 'amount-label' | 'reference-label' | 'reason-label'
  | 'reason-hint' | 'continue' | 'confirm-title' | 'confirm-customer' | 'confirm-amount'
  | 'confirm-balance' | 'confirm-after' | 'confirm-reference' | 'confirm-reason' | 'irreversible'
  | 'confirm' | 'back' | 'working' | 'done' | 'again' | 'retry' | 'reload' | 'error-amount'
  | 'error-over' | 'error-reference' | 'error-reference-used' | 'error-reason' | 'error-used'
  | 'error-not-authorized' | 'error-refused' | 'error-unknown' | 'balance-changed';

export type PayBackLabels = Record<Key, string>;

const ERRORS: Record<PayBackError, Key> = {
  NOT_AUTHENTICATED: 'error-not-authorized',
  NOT_AUTHORIZED: 'error-not-authorized',
  INVALID_REQUEST: 'error-refused',
  INVALID_AMOUNT: 'error-amount',
  REFERENCE_REQUIRED: 'error-reference',
  REFERENCE_USED: 'error-reference-used',
  REASON_REQUIRED: 'error-reason',
  INSUFFICIENT_BALANCE: 'error-over',
  REQUEST_ALREADY_USED: 'error-used',
  INTERNAL: 'error-unknown',
};

/**
 * Refusals that come from the records. The database looks for the request id before it
 * checks anything else, so one of these means this request saved nothing. Any other
 * refusal of a retry says nothing about the first try.
 */
const NOTHING_SAVED: readonly PayBackError[] = [
  'INVALID_AMOUNT', 'REFERENCE_REQUIRED', 'REFERENCE_USED', 'REASON_REQUIRED',
  'INSUFFICIENT_BALANCE', 'REQUEST_ALREADY_USED',
];

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');

/** What the admin confirmed. It is sent exactly as shown. */
interface Confirmed {
  amount: number;
  reference: string;
  reason: string;
  balanceBefore: number;
  requestId: string;
}

type Step =
  | { name: 'form' }
  | { name: 'confirm'; confirmed: Confirmed }
  /** No answer was read. Nothing can be edited until it is known. */
  | { name: 'unknown'; confirmed: Confirmed }
  | { name: 'done'; amount: number; balance: number };

const primary =
  'rounded-full bg-accent-magenta px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-cta-hover disabled:opacity-50';
const secondary =
  'rounded-full border border-border-default px-5 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:border-accent-violet hover:bg-accent-violet/15 disabled:opacity-50';
const field =
  'w-full rounded-lg border border-border-default bg-bg-surface px-4 py-2.5 text-text-primary focus:border-accent-violet focus:outline-none';
const card = 'flex flex-col gap-4 rounded-2xl border border-border-default bg-bg-elevated p-5';

/** Records money already sent back by hand. It is recorded only from the confirmation step. */
export function PayBackForm({
  customerId,
  customerName,
  customerEmail,
  balanceEgp,
  locale,
  labels,
}: {
  customerId: string;
  customerName: string;
  customerEmail: string | null;
  balanceEgp: number;
  locale: 'ar' | 'en';
  labels: PayBackLabels;
}) {
  const router = useRouter();
  const id = useId();
  const [step, setStep] = useState<Step>({ name: 'form' });
  // Starts empty: the admin types what was actually sent.
  const [amountText, setAmountText] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One id for each amount and reference, which is what the database compares.
  const requestIds = useRef(new Map<string, string>());
  const money = (amount: number) => formatEgp(amount, locale);

  const heading = <h2 className="text-lg font-bold text-text-primary">{labels.heading}</h2>;
  const alert = error && (
    <p role="alert" className="text-sm text-error">
      {error}
    </p>
  );

  const toConfirmation = (event: React.FormEvent) => {
    event.preventDefault();
    const amount = wholePounds(amountText);
    const sent = reference.trim();
    const why = reason.trim();
    if (amount === null) return setError(labels['error-amount']);
    if (amount > balanceEgp) return setError(fill(labels['error-over'], { balance: money(balanceEgp) }));
    if (!sent) return setError(labels['error-reference']);
    if (!why) return setError(labels['error-reason']);

    const key = `${amount}\n${sent}`;
    const requestId = requestIds.current.get(key) ?? newRequestId();
    requestIds.current.set(key, requestId);
    setError(null);
    setStep({
      name: 'confirm',
      confirmed: { amount, reference: sent, reason: why, balanceBefore: balanceEgp, requestId },
    });
  };

  async function send(confirmed: Confirmed, retrying: boolean) {
    setBusy(true);
    setError(null);
    const unknown = () => setStep({ name: 'unknown', confirmed });
    try {
      const result = await payBackBalance({
        customerId,
        amount: String(confirmed.amount),
        reference: confirmed.reference,
        reason: confirmed.reason,
        requestId: confirmed.requestId,
      });
      if (result.ok) {
        requestIds.current.clear();
        setAmountText('');
        setReference('');
        setReason('');
        setStep({ name: 'done', amount: confirmed.amount, balance: result.balanceEgp });
        router.refresh();
      } else if (result.error === 'INTERNAL') {
        unknown();
      } else {
        const message = fill(labels[ERRORS[result.error] ?? 'error-refused'], {
          balance: money(result.balanceEgp ?? confirmed.balanceBefore),
        });
        setError(message);
        if (retrying && !NOTHING_SAVED.includes(result.error)) unknown();
        else setStep({ name: 'form' });
        if (result.error === 'REQUEST_ALREADY_USED') requestIds.current.clear();
        // The balance shown is out of date.
        if (result.error === 'INSUFFICIENT_BALANCE' || result.error === 'REQUEST_ALREADY_USED') {
          router.refresh();
        }
      }
    } catch {
      unknown();
    }
    setBusy(false);
  }

  if (step.name === 'done') {
    return (
      <section className={card}>
        {heading}
        <p role="status" className="rounded-xl border border-success/40 bg-success/10 p-4 text-sm font-semibold text-text-primary">
          {fill(labels.done, { amount: money(step.amount), balance: money(step.balance) })}
        </p>
        <button type="button" className={`${secondary} self-start`} onClick={() => setStep({ name: 'form' })}>
          {labels.again}
        </button>
      </section>
    );
  }

  if (step.name === 'confirm' || step.name === 'unknown') {
    const { confirmed } = step;
    const locked = step.name === 'unknown';
    // The page was read again while this was open. A locked summary keeps its first figures.
    const outdated = !locked && !busy && balanceEgp !== confirmed.balanceBefore;
    const rows: [string, React.ReactNode][] = [
      [
        labels['confirm-customer'],
        <span key="c" className="block">
          <bdi>{customerName}</bdi>
          {/* A request keeps the first name only: the email tells two customers apart. */}
          {customerEmail && (
            // The outer span takes the line, so the address stays beside the name in Arabic too.
            <span className="block break-all text-xs text-text-secondary">
              <bdi dir="ltr">{customerEmail}</bdi>
            </span>
          )}
        </span>,
      ],
      [labels['confirm-amount'], <strong key="a" className="text-lg">{money(confirmed.amount)}</strong>],
      [labels['confirm-balance'], money(confirmed.balanceBefore)],
      [labels['confirm-after'], money(confirmed.balanceBefore - confirmed.amount)],
      [labels['confirm-reference'], <bdi key="r" dir="ltr" className="break-all font-mono">{confirmed.reference}</bdi>],
      [labels['confirm-reason'], <span key="w" dir="auto" className="whitespace-pre-line">{confirmed.reason}</span>],
    ];
    return (
      <section className={card}>
        {heading}
        <div role="group" aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
          <h3 id={`${id}-title`} className="text-sm font-bold text-text-primary">
            {labels['confirm-title']}
          </h3>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-text-secondary">{label}</dt>
                <dd className="text-text-primary">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-text-primary">{labels['send-first']}</p>
          <p className="text-sm font-bold text-error">{labels.irreversible}</p>
        </div>

        {locked ? (
          <>
            <div role="alert" className="flex flex-col gap-1 text-sm text-error">
              <p className="font-semibold">{labels['error-unknown']}</p>
              {error && <p>{error}</p>}
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" className={primary} disabled={busy} onClick={() => void send(confirmed, true)}>
                {busy ? labels.working : labels.retry}
              </button>
              <button type="button" className={secondary} disabled={busy} onClick={() => router.refresh()}>
                {labels.reload}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-3">
            {outdated ? (
              <p role="alert" className="w-full text-sm font-semibold text-error">
                {fill(labels['balance-changed'], { balance: money(balanceEgp) })}
              </p>
            ) : (
              <button type="button" className={primary} disabled={busy} onClick={() => void send(confirmed, false)}>
                {busy ? labels.working : fill(labels.confirm, { amount: money(confirmed.amount) })}
              </button>
            )}
            <button type="button" className={secondary} disabled={busy} onClick={() => setStep({ name: 'form' })}>
              {labels.back}
            </button>
          </div>
        )}
      </section>
    );
  }

  if (balanceEgp <= 0) {
    return (
      <section className={card}>
        {heading}
        {alert}
        <p className="text-sm text-text-secondary">{labels['nothing-to-pay']}</p>
      </section>
    );
  }

  const change = (set: (value: string) => void) => (event: { target: { value: string } }) => {
    set(event.target.value);
    setError(null);
  };

  return (
    <section className={card}>
      {heading}
      <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm font-semibold text-text-primary">
        {labels['send-first']}
      </p>
      <form onSubmit={toConfirmation} noValidate className="flex flex-col gap-3">
        <div>
          <label htmlFor={`${id}-amount`} className="mb-1 block text-sm font-semibold text-text-primary">
            {labels['amount-label']}
          </label>
          <input
            id={`${id}-amount`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            maxLength={7}
            value={amountText}
            onChange={change(setAmountText)}
            className={`${field} font-mono text-lg font-bold`}
          />
        </div>
        <div>
          <label htmlFor={`${id}-reference`} className="mb-1 block text-sm font-semibold text-text-primary">
            {labels['reference-label']}
          </label>
          <input
            id={`${id}-reference`}
            type="text"
            autoComplete="off"
            dir="ltr"
            maxLength={100}
            value={reference}
            onChange={change(setReference)}
            className={`${field} font-mono`}
          />
        </div>
        <div>
          <label htmlFor={`${id}-reason`} className="mb-1 block text-sm font-semibold text-text-primary">
            {labels['reason-label']}
          </label>
          <textarea
            id={`${id}-reason`}
            dir="auto"
            rows={2}
            maxLength={500}
            aria-describedby={`${id}-reason-hint`}
            value={reason}
            onChange={change(setReason)}
            className={field}
          />
          {/* The customer's history shows it: nothing internal belongs here. */}
          <p id={`${id}-reason-hint`} className="mt-1 text-xs font-semibold text-warning">
            {labels['reason-hint']}
          </p>
        </div>
        {alert}
        <button type="submit" className={`${primary} self-start`}>
          {labels.continue}
        </button>
      </form>
    </section>
  );
}
