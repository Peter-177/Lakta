// AI-authored (Claude Code), feature 009.
import { normalizeDigits } from '@/lib/i18n/normalize-digits';

/**
 * Whole pounds, 1 to 9,999,999, typed with Western or Arabic digits, or null. One
 * rule for the customer and the admin, in the browser and on the server.
 * Pure: safe to import anywhere.
 */
export function wholePounds(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const digits = normalizeDigits(value).trim();
  if (!/^\d{1,7}$/.test(digits)) return null;
  const amount = Number(digits);
  return amount >= 1 ? amount : null;
}
