'use client';

// AI-authored (Claude Code), feature 009.
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { approveTopUp, rejectTopUp, type TopUpDecisionError } from '@/lib/admin/top-ups';
import { wholePounds } from '@/lib/wallet/amount';
import { formatEgp } from '@/components/booking/session-list';

type Key =
  | 'approve' | 'reject' | 'received-label' | 'received-hint' | 'reference-label' | 'continue' | 'back'
  | 'confirm-title' | 'confirm-amount' | 'confirm-customer' | 'confirm-reference' | 'differs'
  | 'irreversible' | 'confirm' | 'reason-label' | 'reject-confirm' | 'working' | 'refresh' | 'declared'
  | 'error-amount' | 'error-reference-required' | 'error-reference-used' | 'error-decided'
  | 'error-not-found' | 'error-reason' | 'error-not-authorized' | 'error-unknown';

export type TopUpActionLabels = Record<Key, string>;

const ERRORS: Record<TopUpDecisionError, Key> = {
  NOT_AUTHENTICATED: 'error-not-authorized',
  NOT_AUTHORIZED: 'error-not-authorized',
  NOT_FOUND: 'error-not-found',
  ALREADY_DECIDED: 'error-decided',
  INVALID_AMOUNT: 'error-amount',
  REFERENCE_REQUIRED: 'error-reference-required',
  REFERENCE_USED: 'error-reference-used',
  REASON_REQUIRED: 'error-reason',
  INTERNAL: 'error-unknown',
};

/** Errors the admin fixes in the form. For every other one the list must be reloaded. */
const FIXABLE: Key[] = ['error-amount', 'error-reference-required', 'error-reference-used', 'error-reason'];

const primary =
  'rounded-full bg-accent-magenta px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-cta-hover disabled:opacity-50';
const secondary =
  'rounded-full border border-border-default px-5 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:border-accent-violet hover:bg-accent-violet/15 disabled:opacity-50';
const field =
  'w-full rounded-lg border border-border-default bg-bg-surface px-4 py-2.5 text-text-primary focus:border-accent-violet focus:outline-none';

/** The decision on one request. Money is added only from the confirmation step. */
export function TopUpActions({
  topUpId,
  customerName,
  declaredAmountEgp,
  locale,
  labels,
}: {
  topUpId: string;
  customerName: string;
  declaredAmountEgp: number;
  locale: 'ar' | 'en';
  labels: TopUpActionLabels;
}) {
  const router = useRouter();
  const id = useId();
  const [step, setStep] = useState<'choose' | 'approve' | 'confirm' | 'reject'>('choose');
  // Starts empty: the admin types what arrived, not what the customer wrote.
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<Key | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = wholePounds(received);
  const declared = formatEgp(declaredAmountEgp, locale);

  const go = (next: typeof step) => {
    setError(null);
    setStep(next);
  };

  async function decide(action: () => Promise<{ ok: true } | { ok: false; error: TopUpDecisionError }>) {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        // Stays disabled until the reloaded queue no longer holds this request.
        router.refresh();
        return;
      }
      if (result.error === 'REFERENCE_USED' || result.error === 'REFERENCE_REQUIRED' || result.error === 'INVALID_AMOUNT') {
        setStep('approve');
      }
      setError(ERRORS[result.error] ?? 'error-unknown');
    } catch {
      setError('error-unknown');
    }
    setBusy(false);
  }

  const toConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount === null) setError('error-amount');
    else if (!reference.trim()) setError('error-reference-required');
    else go('confirm');
  };

  const sendRejection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) setError('error-reason');
    else void decide(() => rejectTopUp({ topUpId, reason: reason.trim() }));
  };

  const alert = error && (
    <div role="alert" className="flex items-center justify-between gap-3 text-sm text-error">
      <span>{labels[error]}</span>
      {!FIXABLE.includes(error) && (
        <button type="button" className="shrink-0 font-semibold underline" onClick={() => router.refresh()}>
          {labels.refresh}
        </button>
      )}
    </div>
  );

  const backButton = (
    <button type="button" className={secondary} disabled={busy} onClick={() => go(step === 'confirm' ? 'approve' : 'choose')}>
      {labels.back}
    </button>
  );

  if (step === 'choose') {
    return (
      <div className="flex flex-wrap gap-3">
        <button type="button" className={primary} onClick={() => go('approve')}>
          {labels.approve}
        </button>
        <button type="button" className={secondary} onClick={() => go('reject')}>
          {labels.reject}
        </button>
      </div>
    );
  }

  if (step === 'approve') {
    return (
      <form onSubmit={toConfirmation} noValidate className="flex flex-col gap-3">
        <p className="text-sm text-text-secondary">
          {labels.declared}: <strong className="text-text-primary">{declared}</strong>
        </p>
        <div>
          <label htmlFor={`${id}-received`} className="mb-1 block text-sm font-semibold text-text-primary">
            {labels['received-label']}
          </label>
          <input
            id={`${id}-received`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            dir="ltr"
            maxLength={7}
            aria-describedby={`${id}-hint`}
            value={received}
            onChange={(e) => {
              setReceived(e.target.value);
              setError(null);
            }}
            className={`${field} font-mono text-lg font-bold`}
          />
          <p id={`${id}-hint`} className="mt-1 text-xs text-text-muted">
            {labels['received-hint']}
          </p>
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
            onChange={(e) => {
              setReference(e.target.value);
              setError(null);
            }}
            className={`${field} font-mono`}
          />
        </div>
        {alert}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={primary}>
            {labels.continue}
          </button>
          {backButton}
        </div>
      </form>
    );
  }

  if (step === 'confirm' && amount !== null) {
    return (
      <div role="group" aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
        <h3 id={`${id}-title`} className="text-sm font-bold text-text-primary">
          {labels['confirm-title']}
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-text-secondary">{labels['confirm-amount']}</dt>
          <dd className="text-lg font-extrabold text-text-primary">{formatEgp(amount, locale)}</dd>
          <dt className="text-text-secondary">{labels['confirm-customer']}</dt>
          <dd className="text-text-primary">
            <bdi>{customerName}</bdi>
          </dd>
          <dt className="text-text-secondary">{labels['confirm-reference']}</dt>
          <dd className="break-all font-mono text-text-primary">
            <bdi dir="ltr">{reference.trim()}</bdi>
          </dd>
        </dl>
        {amount !== declaredAmountEgp && (
          <p className="text-sm font-bold text-error">
            {labels.differs} {declared}
          </p>
        )}
        <p className="text-sm text-text-primary">{labels.irreversible}</p>
        {alert}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={primary}
            disabled={busy}
            onClick={() =>
              void decide(() => approveTopUp({ topUpId, receivedAmount: String(amount), reference: reference.trim() }))
            }
          >
            {busy ? labels.working : labels.confirm}
          </button>
          {backButton}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={sendRejection} noValidate className="flex flex-col gap-3">
      <div>
        <label htmlFor={`${id}-reason`} className="mb-1 block text-sm font-semibold text-text-primary">
          {labels['reason-label']}
        </label>
        <textarea
          id={`${id}-reason`}
          dir="auto"
          rows={2}
          maxLength={500}
          autoFocus
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setError(null);
          }}
          className={field}
        />
      </div>
      {alert}
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-error px-5 py-2.5 text-sm font-bold text-white hover:bg-error/90 disabled:opacity-50"
        >
          {busy ? labels.working : labels['reject-confirm']}
        </button>
        {backButton}
      </div>
    </form>
  );
}
