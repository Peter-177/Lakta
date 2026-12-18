'use client';

// AI-authored (Claude Code), reels orders (2026-12-18).
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { decideReelOrder, type DecideReelOrderError } from '@/lib/reels/actions';

const TEXT = {
  ar: {
    confirm: 'المبلغ وصل: أكّد الطلب',
    sure: 'متأكد إن المبلغ وصل حساب الاستوديو؟ القرار مش بيترجع فيه.',
    yes: 'أيوه، أكّد',
    reject: 'ارفض',
    reason: 'سبب الرفض (العميل هيشوفه)',
    rejectNow: 'ارفض الطلب',
    back: 'رجوع',
    errors: {
      NOT_AUTHORIZED: 'مش مسموح لك.',
      NOT_FOUND: 'الطلب مش موجود. حدّث الصفحة.',
      ALREADY_DECIDED: 'الطلب ده اتاخد فيه قرار. حدّث الصفحة.',
      REASON_REQUIRED: 'اكتب سبب الرفض.',
      INTERNAL: 'حصلت مشكلة. حدّث الصفحة وشوف القرار اتسجّل ولا لأ.',
    },
  },
  en: {
    confirm: 'Money arrived: confirm',
    sure: 'Are you sure the money reached the studio’s account? This cannot be undone.',
    yes: 'Yes, confirm',
    reject: 'Reject',
    reason: 'Reason (the customer sees it)',
    rejectNow: 'Reject the order',
    back: 'Back',
    errors: {
      NOT_AUTHORIZED: 'You are not allowed to do this.',
      NOT_FOUND: 'The order does not exist. Refresh the page.',
      ALREADY_DECIDED: 'This order was already decided. Refresh the page.',
      REASON_REQUIRED: 'Write the reason.',
      INTERNAL: 'Something went wrong. Refresh and check whether the decision was saved.',
    },
  },
} satisfies Record<'ar' | 'en', { errors: Record<DecideReelOrderError, string> } & Record<string, unknown>>;

/** Confirm (after a second click) or reject with a reason. */
export function ReelOrderActions({ orderId, locale }: { orderId: string; locale: 'ar' | 'en' }) {
  const t = TEXT[locale];
  const router = useRouter();
  const reasonId = useId();
  const [mode, setMode] = useState<'idle' | 'confirm' | 'reject'>('idle');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'confirmed' | 'rejected') {
    setBusy(true);
    setError(null);
    try {
      const result = await decideReelOrder({ orderId, decision, reason });
      if (result.ok) router.refresh();
      else setError(t.errors[result.error]);
    } catch {
      setError(t.errors.INTERNAL);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {mode === 'idle' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => setMode('confirm')}>
            {t.confirm}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setMode('reject')}>
            {t.reject}
          </button>
        </div>
      )}
      {mode === 'confirm' && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-text-primary">{t.sure}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => decide('confirmed')}>
              {t.yes}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setMode('idle')}>
              {t.back}
            </button>
          </div>
        </div>
      )}
      {mode === 'reject' && (
        <div className="flex flex-col gap-2">
          <label htmlFor={reasonId} className="text-sm font-semibold text-text-primary">
            {t.reason}
          </label>
          <textarea
            id={reasonId}
            rows={3}
            dir="auto"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-xl border border-border-default bg-bg-elevated px-4 py-3 text-text-primary focus:border-accent-violet focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => decide('rejected')}>
              {t.rejectNow}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setMode('idle')}>
              {t.back}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
