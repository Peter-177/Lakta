'use server';

import { currentUser } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import { callBookingFunction } from './rpc';
import { isUuid, normalizePhone } from './validation';
import { MAX_ORDER_HOURS } from './sessions';

export interface CreateBookingInput {
  studioId: string;
  /** ISO 8601 UTC start of every selected hour; they may form several sessions. */
  hourStartsUtc: string[];
  phoneNumber?: string;
  locale?: 'ar' | 'en';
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
  | 'INTERNAL';

export type CreateBookingResult =
  | { ok: true; bookingId: string; referenceCode: string; expiresAtUtc: string }
  | { ok: false; error: CreateBookingError; existingBookingId?: string };

/**
 * Reserves a slot for the signed-in customer. Price, status and deadline are set by
 * the database; nothing about them is accepted from the browser (spec FR-003).
 */
export async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult> {
  const user = await currentUser();
  if (!user) return { ok: false, error: 'NOT_AUTHENTICATED' };

  if (!isUuid(input.studioId)) return { ok: false, error: 'STUDIO_NOT_FOUND' };

  const hours: unknown = input.hourStartsUtc;
  if (!Array.isArray(hours) || hours.length === 0) return { ok: false, error: 'INVALID_SLOT_TIME' };
  if (hours.length > MAX_ORDER_HOURS) return { ok: false, error: 'TOO_MANY_HOURS' };
  if (!hours.every((h) => typeof h === 'string' && !Number.isNaN(Date.parse(h)))) {
    return { ok: false, error: 'INVALID_SLOT_TIME' };
  }

  const phone = normalizePhone(input.phoneNumber || user.primaryPhoneNumber?.phoneNumber || '');
  if (!phone) return { ok: false, error: 'MISSING_PHONE' };

  const email =
    user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? '';
  // Use first name as requested by the user, fallback to full name or email prefix
  const name = user.firstName?.trim() || [user.firstName, user.lastName].filter(Boolean).join(' ') || email.split('@')[0] || 'Customer';

  const result = await callBookingFunction<{
    booking_id: string;
    reference_code: string;
    expires_at: string;
  }>('booking_create', {
    p_studio_id: input.studioId,
    p_customer_id: user.id,
    p_hour_starts: (hours as string[]).map((h) => new Date(h).toISOString()),
    p_customer_name: name,
    p_customer_email: email,
    p_customer_phone: phone,
    p_locale: input.locale === 'en' ? 'en' : 'ar',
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
    referenceCode: result.reference_code,
    expiresAtUtc: new Date(result.expires_at).toISOString(),
  };
}
