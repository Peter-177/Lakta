'use server';

import { currentUser } from '@/lib/auth/session';
import { revalidatePath } from 'next/cache';
import { callBookingFunction } from './rpc';
import { isUuid } from './validation';
import { contactFor, readHours } from './order-input';
import { PACKAGE_MAX_HOURS, findHoursPackage } from '@/lib/packages';

export interface CreateBookingInput {
  studioId: string;
  /** ISO 8601 UTC start of every selected hour; they may form several sessions. */
  hourStartsUtc: string[];
  phoneNumber?: string;
  locale?: 'ar' | 'en';
  /** An hours package: its whole price is paid by InstaPay instead of a deposit. */
  packageCode?: string;
}

export type CreateBookingError =
  | 'NOT_AUTHENTICATED'
  | 'FRIDAY_CLOSED'
  | 'INVALID_SLOT_TIME'
  | 'SLOT_IN_PAST'
  | 'SESSION_TOO_SHORT'
  | 'TOO_MANY_HOURS'
  | 'SLOT_CONFLICT'
  | 'EXISTING_PENDING_BOOKING'
  | 'MISSING_PHONE'
  | 'STUDIO_NOT_FOUND'
  | 'PACKAGE_NOT_FOUND'
  | 'PACKAGE_HOURS_MISMATCH'
  | 'INTERNAL';

export type CreateBookingResult =
  | { ok: true; bookingId: string; expiresAtUtc: string }
  | { ok: false; error: CreateBookingError; existingBookingId?: string };

/**
 * Reserves a slot for the signed-in customer. Price, status and deadline are set by
 * the database; nothing about them is accepted from the browser (spec FR-003).
 */
export async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult> {
  const user = await currentUser();
  if (!user) return { ok: false, error: 'NOT_AUTHENTICATED' };

  if (!isUuid(input.studioId)) return { ok: false, error: 'STUDIO_NOT_FOUND' };

  const pkg = input.packageCode === undefined ? null : findHoursPackage(input.packageCode);
  if (input.packageCode !== undefined && !pkg) return { ok: false, error: 'PACKAGE_NOT_FOUND' };

  const chosen = readHours(input.hourStartsUtc, pkg ? PACKAGE_MAX_HOURS : undefined);
  if (!chosen.ok) return chosen;

  const { name, email, phone } = contactFor(user, input.phoneNumber);
  if (!phone) return { ok: false, error: 'MISSING_PHONE' };

  const result = await callBookingFunction<{
    booking_id: string;
    expires_at: string;
  }>(pkg ? 'booking_create_package' : 'booking_create', {
    p_studio_id: input.studioId,
    p_customer_id: user.id,
    p_hour_starts: chosen.hours,
    p_customer_name: name,
    p_customer_email: email,
    p_customer_phone: phone,
    p_locale: input.locale === 'en' ? 'en' : 'ar',
    // The database charges the package's own price; only its name is sent.
    ...(pkg ? { p_package_code: pkg.code } : {}),
  });

  if (!result.ok) {
    return {
      ok: false,
      error: result.error as CreateBookingError,
      existingBookingId: result.existing_booking_id,
    };
  }

  revalidatePath('/[locale]/studio/[studioId]', 'page');

  return {
    ok: true,
    bookingId: result.booking_id,
    expiresAtUtc: new Date(result.expires_at).toISOString(),
  };
}
