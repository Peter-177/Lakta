// AI-authored (Claude Code), feature 009.
import type { CancellationAmounts } from '@/lib/db/types';
import { formatEgp } from './session-list';

/** One line for the customer about a cancelled balance booking. */
export function describeReturn(amounts: CancellationAmounts, locale: 'ar' | 'en'): string {
  const returned = formatEgp(amounts.returnedEgp, locale);
  const kept = formatEgp(amounts.keptEgp, locale);
  return locale === 'ar'
    ? `رجع لرصيدك ${returned} · اتخصم ${kept}`
    : `Returned to your balance ${returned} · Kept ${kept}`;
}
