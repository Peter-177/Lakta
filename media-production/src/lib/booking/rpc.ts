import { randomUUID } from 'crypto';
import { DateTime } from 'luxon';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';
import { operatingDayOf } from '@/lib/admin/operating-calendar';
import {
  MAX_ORDER_HOURS,
  MIN_SESSION_HOURS,
  bookingSessions,
  depositForHours,
  mergeHours,
  rangeHours,
  rangesOverlap,
  totalHours,
} from './sessions';
import { computeFreeCancellationDeadline } from './cancellation-window';
import { getProofId } from './proof-id';
import { expireOverdueHolds } from './hold-expiry';
import { readDb, writeDb, type BookingStatus } from '@/lib/db/json-store';

export interface BookingCreateArgs {
  p_studio_id: string;
  p_customer_id: string;
  /** UTC start of every selected hour. */
  p_hour_starts: string[];
  p_customer_name: string;
  p_customer_email: string;
  p_customer_phone: string;
  p_locale: string;
}

export interface BookingSubmitProofArgs {
  p_booking_id: string;
  p_customer_id: string;
  p_payment_proof_url: string;
}

export interface BookingConfirmArgs {
  p_booking_id: string;
  p_admin_id: string;
  /** The receipt the admin reviewed. */
  p_proof_id: string;
}

export interface BookingRejectArgs {
  p_booking_id: string;
  p_admin_id: string;
  p_proof_id: string;
  p_reason: string;
}

export interface BookingCancelArgs {
  p_booking_id: string;
  p_customer_id: string;
}

export interface RefundCompleteArgs {
  p_booking_id: string;
  p_admin_id: string;
  p_notes?: string;
}

export type RpcOutcome<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string; actual_outcome?: string; existing_booking_id?: string };

const ACTIVE_STATUSES: BookingStatus[] = ['awaiting_payment', 'proof_uploaded', 'confirmed'];

/**
 * Executes booking operations directly on local JSON database, mimicking the PostgreSQL RPCs.
 */
export async function callBookingFunction<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown>,
): Promise<RpcOutcome<T>> {
  const db = readDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const expiredCount = expireOverdueHolds(db, now);
  if (expiredCount > 0) writeDb(db);

  // 1. booking_create
  if (name === 'booking_create') {
    const input = args as unknown as BookingCreateArgs;

    if (!db.studios.some((s) => s.id === input.p_studio_id)) {
      return { ok: false, error: 'STUDIO_NOT_FOUND' };
    }

    const hourStarts = [...new Set(input.p_hour_starts)].sort();
    if (hourStarts.length === 0) return { ok: false, error: 'INVALID_SLOT_TIME' };
    if (hourStarts.length > MAX_ORDER_HOURS) return { ok: false, error: 'TOO_MANY_HOURS' };

    const lastBookableDay = DateTime.now().setZone('Africa/Cairo').plus({ days: 30 }).toISODate()!;
    for (const start of hourStarts) {
      if (Number.isNaN(Date.parse(start))) return { ok: false, error: 'INVALID_SLOT_TIME' };
      // After-midnight hours belong to the operating day before.
      const day = operatingDayOf(start);
      const weekday = DateTime.fromISO(day, { zone: 'Africa/Cairo' }).weekday;
      if (weekday === 5) return { ok: false, error: 'FRIDAY_CLOSED' };
      const dayClosed = db.studio_schedules.some(
        (s) => s.studio_id === input.p_studio_id && s.day_of_week === weekday % 7 && !s.is_active,
      );
      const onGrid = generateHourSlots({
        operatingDayDate: day,
        studioTimezone: 'Africa/Cairo',
      }).some((slot) => slot.startUtc === start);
      if (dayClosed || !onGrid || day > lastBookableDay) {
        return { ok: false, error: 'INVALID_SLOT_TIME' };
      }
      if (new Date(start).getTime() <= now.getTime()) return { ok: false, error: 'SLOT_IN_PAST' };
    }

    const sessions = mergeHours(hourStarts);
    if (sessions.some((session) => rangeHours(session) < MIN_SESSION_HOURS)) {
      return { ok: false, error: 'SESSION_TOO_SHORT' };
    }
    const firstStart = sessions[0]!.startUtc;

    // One unpaid booking per customer.
    const pending = db.bookings.find(
      (b) => b.customer_id === input.p_customer_id && b.status === 'awaiting_payment',
    );
    if (pending) {
      return { ok: false, error: 'EXISTING_PENDING_BOOKING', existing_booking_id: pending.id };
    }

    const taken = db.bookings.some(
      (b) =>
        b.studio_id === input.p_studio_id &&
        ACTIVE_STATUSES.includes(b.status) &&
        bookingSessions(b).some((held) => sessions.some((wanted) => rangesOverlap(held, wanted))),
    );
    if (taken) return { ok: false, error: 'SLOT_CONFLICT' };

    // 12-hour hold window
    const expiresAt = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
    const bookingId = randomUUID();
    const referenceCode = `LK-${bookingId.slice(0, 6).toUpperCase()}`;

    db.bookings.push({
      id: bookingId,
      studio_id: input.p_studio_id,
      customer_id: input.p_customer_id,
      customer_name: input.p_customer_name,
      customer_email: input.p_customer_email,
      customer_phone: input.p_customer_phone,
      customer_locale: input.p_locale === 'en' ? 'en' : 'ar',
      slot_start_utc: firstStart,
      slot_end_utc: sessions[sessions.length - 1]!.endUtc,
      sessions: sessions.map((s) => ({ start_utc: s.startUtc, end_utc: s.endUtc })),
      status: 'awaiting_payment',
      deposit_amount_egp: depositForHours(totalHours(sessions)),
      reference_code: referenceCode,
      payment_proof_url: null,
      payment_proof_uploaded_at: null,
      rejection_count: 0,
      last_rejection_reason: null,
      expires_at: expiresAt,
      // Unchanged from the current code: the local booking_confirm does not set it.
      free_cancellation_deadline_utc: new Date(
        new Date(firstStart).getTime() - 24 * 60 * 60 * 1000,
      ).toISOString(),
      confirmed_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    // No await between readDb() and writeDb(), so one Node process cannot double-book.
    writeDb(db);

    return {
      ok: true,
      booking_id: bookingId,
      reference_code: referenceCode,
      expires_at: expiresAt,
    } as unknown as RpcOutcome<T>;
  }

  // 2. booking_submit_proof
  if (name === 'booking_submit_proof') {
    const input = args as unknown as BookingSubmitProofArgs;
    const booking = db.bookings.find((b) => b.id === input.p_booking_id);
    if (!booking) return { ok: false, error: 'BOOKING_NOT_FOUND' };
    if (booking.customer_id !== input.p_customer_id) return { ok: false, error: 'NOT_AUTHORIZED' };
    if (booking.status === 'expired') return { ok: false, error: 'HOLD_EXPIRED' };
    if (booking.status !== 'awaiting_payment') return { ok: false, error: 'INVALID_STATUS' };

    booking.status = 'proof_uploaded';
    booking.payment_proof_url = input.p_payment_proof_url;
    booking.payment_proof_uploaded_at = nowIso;
    booking.expires_at = null; // Freeze expiry
    booking.updated_at = nowIso;
    writeDb(db);

    return { ok: true } as unknown as RpcOutcome<T>;
  }

  // 3. booking_confirm
  if (name === 'booking_confirm') {
    const input = args as unknown as BookingConfirmArgs;
    const booking = db.bookings.find((b) => b.id === input.p_booking_id);
    if (!booking) return { ok: false, error: 'BOOKING_NOT_FOUND' };
    if (booking.status === 'confirmed') return { ok: false, error: 'ALREADY_DECIDED' };
    if (
      booking.status !== 'proof_uploaded' ||
      getProofId(booking.payment_proof_url) !== input.p_proof_id
    ) {
      return { ok: false, error: 'STALE_STATE' };
    }

    booking.status = 'confirmed';
    booking.confirmed_at = nowIso;
    booking.confirmed_by = input.p_admin_id;
    booking.expires_at = null;
    booking.free_cancellation_deadline_utc = computeFreeCancellationDeadline(
      nowIso,
      booking.slot_start_utc,
    );
    booking.updated_at = nowIso;
    (booking.audit_log ??= []).push({
      id: randomUUID(),
      actor_type: 'admin',
      actor_id: input.p_admin_id,
      action: 'confirmed',
      previous_status: 'proof_uploaded',
      new_status: 'confirmed',
      reason: null,
      created_at: nowIso,
    });
    writeDb(db);

    return { ok: true } as unknown as RpcOutcome<T>;
  }

  // 4. booking_reject: the customer gets a fresh 12-hour hold. Rejections are unlimited.
  if (name === 'booking_reject') {
    const input = args as unknown as BookingRejectArgs;
    const reason = (input.p_reason ?? '').trim();
    if (!reason) return { ok: false, error: 'REASON_REQUIRED' };

    const booking = db.bookings.find((b) => b.id === input.p_booking_id);
    if (!booking) return { ok: false, error: 'BOOKING_NOT_FOUND' };
    if (booking.status === 'confirmed') return { ok: false, error: 'ALREADY_DECIDED' };
    const proofUrl = booking.payment_proof_url;
    if (booking.status !== 'proof_uploaded' || !proofUrl || getProofId(proofUrl) !== input.p_proof_id) {
      return { ok: false, error: 'STALE_STATE' };
    }
    if (new Date(booking.slot_start_utc).getTime() <= now.getTime()) {
      return { ok: false, error: 'SESSION_ALREADY_STARTED' };
    }

    (booking.proof_history ??= []).push({
      url: proofUrl,
      uploaded_at: booking.payment_proof_uploaded_at,
      rejected_at: nowIso,
      rejection_reason: reason,
    });
    booking.payment_proof_url = null;
    booking.payment_proof_uploaded_at = null;
    booking.status = 'awaiting_payment';
    booking.rejection_count = (booking.rejection_count || 0) + 1;
    booking.last_rejection_reason = reason;
    booking.expires_at = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
    booking.updated_at = nowIso;
    (booking.audit_log ??= []).push({
      id: randomUUID(),
      actor_type: 'admin',
      actor_id: input.p_admin_id,
      action: 'rejected',
      previous_status: 'proof_uploaded',
      new_status: 'awaiting_payment',
      reason,
      created_at: nowIso,
    });
    writeDb(db);

    return { ok: true } as unknown as RpcOutcome<T>;
  }

  // 5. booking_cancel
  if (name === 'booking_cancel') {
    const input = args as unknown as BookingCancelArgs;
    const booking = db.bookings.find((b) => b.id === input.p_booking_id);
    if (!booking) return { ok: false, error: 'BOOKING_NOT_FOUND' };
    if (booking.customer_id !== input.p_customer_id) return { ok: false, error: 'NOT_AUTHORIZED' };
    if (!['awaiting_payment', 'proof_uploaded', 'confirmed'].includes(booking.status)) {
      return { ok: false, error: 'CANNOT_CANCEL' };
    }

    const isRefundable =
      booking.free_cancellation_deadline_utc &&
      now.getTime() <= new Date(booking.free_cancellation_deadline_utc).getTime();

    booking.status = isRefundable ? 'cancelled_refundable' : 'cancelled_forfeited';
    booking.refund_status = isRefundable ? 'pending' : null;
    booking.updated_at = nowIso;
    writeDb(db);

    return {
      ok: true,
      cancellation_outcome: isRefundable ? 'cancelled_refundable' : 'cancelled_forfeited',
    } as unknown as RpcOutcome<T>;
  }

  // 6. refund_complete
  if (name === 'refund_complete') {
    const input = args as unknown as RefundCompleteArgs;
    const booking = db.bookings.find((b) => b.id === input.p_booking_id);
    if (!booking) return { ok: false, error: 'BOOKING_NOT_FOUND' };
    if (booking.status !== 'cancelled_refundable') return { ok: false, error: 'INVALID_STATUS' };

    booking.refund_status = 'completed';
    booking.refund_completed_at = nowIso;
    booking.refund_notes = input.p_notes ?? null;
    booking.updated_at = nowIso;
    writeDb(db);

    return { ok: true } as unknown as RpcOutcome<T>;
  }

  // 7. booking_expire_overdue
  if (name === 'booking_expire_overdue') {
    // Already applied above; report how many holds this call released.
    return { ok: true, expired_count: expiredCount } as unknown as RpcOutcome<T>;
  }

  return { ok: false, error: 'UNKNOWN_FUNCTION' };
}
