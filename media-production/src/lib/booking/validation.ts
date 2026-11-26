import { normalizeDigits } from '@/lib/i18n/normalize-digits';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** Western digits only, with separators removed. Returns null when implausible. */
export function normalizePhone(input: string): string | null {
  const cleaned = normalizeDigits(input).replace(/[\s\-()]/g, '');
  return /^\+?[0-9]{8,15}$/.test(cleaned) ? cleaned : null;
}

/**
 * An Egyptian mobile number or an InstaPay handle (005 FR-008).
 * A leading "@" is accepted and removed. The database applies the same rule.
 */
export function normalizeInstapayDestination(input: string): string {
  return normalizeDigits(input).trim().replace(/^@/, '');
}

export function isValidInstapayDestination(normalized: string): boolean {
  return /^(01[0125][0-9]{8}|[A-Za-z0-9_]{3,20})$/.test(normalized);
}
