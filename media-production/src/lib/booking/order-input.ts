// AI-authored (Claude Code), feature 009.
/** What a booking takes from the browser and the account. Both ways of paying use it. */
import { MAX_ORDER_HOURS } from './sessions';
import { normalizePhone } from './validation';

export type ReadHours =
  | { ok: true; hours: string[] }
  | { ok: false; error: 'INVALID_SLOT_TIME' | 'TOO_MANY_HOURS' };

/** The chosen hour starts as UTC ISO strings. The database applies every booking rule. */
export function readHours(input: unknown, maxHours = MAX_ORDER_HOURS): ReadHours {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, error: 'INVALID_SLOT_TIME' };
  if (input.length > maxHours) return { ok: false, error: 'TOO_MANY_HOURS' };
  if (!input.every((h) => typeof h === 'string' && !Number.isNaN(Date.parse(h)))) {
    return { ok: false, error: 'INVALID_SLOT_TIME' };
  }
  return { ok: true, hours: (input as string[]).map((h) => new Date(h).toISOString()) };
}

interface Account {
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddress: { emailAddress: string } | null;
  emailAddresses: { emailAddress: string }[];
  primaryPhoneNumber: { phoneNumber: string } | null;
}

/** Name and email come from the signed-in account; the phone may be typed. */
export function contactFor(user: Account, typedPhone: string | undefined) {
  const email =
    user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? '';
  // Use first name as requested by the user, fallback to full name or email prefix
  const name =
    user.firstName?.trim() ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    email.split('@')[0] ||
    'Customer';
  const phone = normalizePhone(typedPhone || user.primaryPhoneNumber?.phoneNumber || '');
  return { name, email, phone };
}
