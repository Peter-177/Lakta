// AI-authored (Claude Code), feature 009.
/**
 * Shapes of the database rows the app reads. Times are UTC ISO strings in the format
 * of Date.toISOString(), so they compare equal to the strings of the slot grid.
 * Type-only: safe to import anywhere.
 */
import type { TimeRange } from '@/lib/booking/sessions';
import type { NotificationType } from '@/types/notifications';
import type { PaymentMethod } from '@/lib/wallet/types';

export type BookingStatus =
  | 'awaiting_payment'
  | 'proof_uploaded'
  | 'confirmed'
  | 'expired'
  | 'cancelled_refundable'
  | 'cancelled_forfeited';

export interface Studio {
  id: string;
  name: string;
  instapay_destination: string | null;
  instapay_account_holder: string | null;
  instapay_mobile: string | null;
}

export interface Booking {
  id: string;
  studio_id: string;
  customer_id: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  /** Language of the booking page, set once at creation (006 FR-007). */
  customer_locale: 'ar' | 'en';
  /** Start of the first session and end of the last one. */
  slot_start_utc: string;
  slot_end_utc: string;
  /** The continuous sessions in this order, in time order. */
  sessions: TimeRange[];
  status: BookingStatus;
  /** Receipt bookings: the amount sent by InstaPay (a deposit, or a package's whole price). */
  deposit_amount_egp: number;
  /** Migration 016: the hours package this booking was made with. */
  package_code?: string | null;
  rejection_count: number;
  last_rejection_reason: string | null;
  last_rejection_at: string | null;
  expires_at: string | null;
  free_cancellation_deadline_utc: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  /** The receipt waiting for a decision, or the one that was confirmed. */
  current_proof_id: string | null;
  payment_method: PaymentMethod;
  /** Set on a balance booking only: the price it was made with, and what was taken. */
  hour_price_egp: number | null;
  total_paid_egp: number | null;
  /** Set when a balance booking is cancelled. Together they equal the total. */
  returned_egp: number | null;
  kept_egp: number | null;
  created_at: string;
  updated_at: string;
}

/** What cancelling a balance booking returns to the balance, and what it keeps (009). */
export interface CancellationAmounts {
  returnedEgp: number;
  keptEgp: number;
}

/** What the cancellation of a balance booking returned and kept, or null. */
export const cancellationAmountsOf = (booking: Booking): CancellationAmounts | null =>
  booking.payment_method === 'balance' && booking.returned_egp !== null && booking.kept_egp !== null
    ? { returnedEgp: booking.returned_egp, keptEgp: booking.kept_egp }
    : null;

/** What was taken from the balance, or null for a booking paid by receipt (009). */
export const paidFromBalanceOf = (booking: Booking): number | null =>
  booking.payment_method === 'balance' ? booking.total_paid_egp : null;

export interface PaymentProof {
  id: string;
  booking_id: string;
  /** Path inside the private bucket. */
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  uploaded_at: string;
}

export interface AuditEntry {
  id: string;
  actor_type: 'customer' | 'admin' | 'system';
  actor_id: string | null;
  action: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface PendingRefundRecord {
  id: string;
  booking_id: string;
  amount_egp: number;
  instapay_destination: string | null;
  created_at: string;
  customer_name: string | null;
  customer_phone: string | null;
}

export interface NotificationLog {
  id: string;
  /** An email belongs to a booking or to a top-up request. */
  booking_id: string | null;
  /** Absent on a database without migration 012. */
  topup_id?: string | null;
  notification_type: NotificationType;
  recipient_email: string;
  subject: string;
  customer_locale: 'ar' | 'en';
  status: 'pending' | 'sent' | 'failed';
  /** 1 for the original email, 2 to 4 for retries. */
  attempt_number: number;
  /** The first row of the chain; null on the original. */
  parent_id: string | null;
  first_attempt_at: string;
  /** True only while a rate-limited row is waiting for its retry. */
  is_retry_eligible: boolean;
  next_retry_at: string | null;
  resend_email_id: string | null;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}
