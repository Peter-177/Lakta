'use client';

import { useState } from 'react';

export function CopyButton({
  value,
  label,
  locale,
}: {
  value: string;
  /** What is being copied, for screen readers. */
  label: string;
  locale: 'ar' | 'en';
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const isAr = locale === 'ar';
  const text = {
    idle: isAr ? 'نسخ' : 'Copy',
    copied: isAr ? '✓ تم النسخ' : '✓ Copied',
    failed: isAr ? 'انسخه يدوياً' : 'Copy it manually',
  }[state];

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2500);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`${isAr ? 'نسخ' : 'Copy'} ${label}`}
      className="btn btn-secondary shrink-0 text-xs"
    >
      <span aria-live="polite">{text}</span>
    </button>
  );
}
