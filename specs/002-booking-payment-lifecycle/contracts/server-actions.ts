/**
 * Server Action contracts for 002-booking-payment-lifecycle
 *
 * All actions run server-side only and verify Clerk auth where required.
 * No action trusts client-supplied status, price, deposit, or deadline.
 * See data-model.md for entity definitions and state transition rules.
 */

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export type BookingStatus =
  | 'awaiting_payment'
  | 'proof_uploaded'
  | 'confirmed'
  | 'expired'
  | 'cancelled_refundable'
  | 'cancelled_forfeited';

export type Locale = 'ar' | 'en';

// ---------------------------------------------------------------------------
// createBooking
// FR-001–FR-010, SC-001–SC-004
// Requires authenticated Clerk session.
// Sets status = 'awaiting_payment', expires_at = created_at + 12h, deposit = 200 EGP.
// Server-side: validates slot, checks for existing pending booking, generates reference_code.
// ---------------------------------------------------------------------------

export interface CreateBookingInput {
  /** UUID from 001 feature */
  studioId: string;
  /** Cairo calendar date YYYY-MM-DD */
  operatingDayDate: string;
  /** ISO 8601 UTC */
  slotStartUtc: string;
  /** Customer's phone number if not in Clerk profile */
  phoneNumber?: string;
}

export type CreateBookingResult =
  | {
      ok: true;
      bookingId: string;
      referenceCode: string;
      /** ISO 8601 UTC — for countdown component */
      expiresAtUtc: string;
      /** ISO 8601 UTC — for client/server time delta calculation */
      serverNowUtc: string;
    }
  | {
      ok: false;
      error:
        | 'SLOT_CONFLICT'              // from spec 001 unique index
        | 'EXISTING_PENDING_BOOKING'   // customer already holds an awaiting_payment booking
        | 'FRIDAY_CLOSED'
        | 'INVALID_SLOT_TIME'
        | 'SLOT_IN_PAST'
        | 'NOT_AUTHENTICATED'
        | 'MISSING_PHONE'
        | 'STUDIO_NOT_FOUND'
        | 'INTERNAL';
      /** For EXISTING_PENDING_BOOKING: redirect customer to this booking */
      existingBookingId?: string;
    };

// ---------------------------------------------------------------------------
// getBooking
// Returns booking details for the customer's checkout / status page.
// Server Component data fetch — not a mutation.
// ---------------------------------------------------------------------------

export interface BookingDetails {
  id: string;
  referenceCode: string;
  status: BookingStatus;
  slotStartUtc: string;
  slotEndUtc: string;
  depositAmountEgp: number;
  expiresAtUtc: string;
  confirmedAt: string | null;
  rejectionCount: number;
  lastRejectionReason: string | null;
  cancelledAt: string | null;
  freeCancellationDeadlineUtc: string | null;
  currentProofUploadedAt: string | null;
  /** ISO 8601 UTC — for client timer accuracy (server-client time delta) */
  serverNowUtc: string;
}

export type GetBookingResult =
  | { ok: true; booking: BookingDetails }
  | { ok: false; error: 'NOT_FOUND' | 'NOT_AUTHORIZED' | 'NOT_AUTHENTICATED' };

// ---------------------------------------------------------------------------
// uploadPaymentProof
// FR-011–FR-018, SC-005–SC-007
// Requires authenticated Clerk session (customer owns this booking).
// Validates file magic bytes server-side (file-type package).
// ---------------------------------------------------------------------------

export interface UploadPaymentProofInput {
  bookingId: string;
  file: File; // FormData file; validation happens server-side
}

export type UploadPaymentProofResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'INVALID_FILE_TYPE'          // Not JPEG/PNG/WEBP by magic bytes
        | 'FILE_TOO_LARGE'             // > 10 MB
        | 'BOOKING_NOT_FOUND'
        | 'NOT_AUTHORIZED'             // Not the booking's customer
        | 'BOOKING_NOT_AWAITING_PAYMENT'
        | 'HOLD_EXPIRED'               // expires_at + 60s grace has passed
        | 'NOT_AUTHENTICATED'
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// Admin: confirmBooking
// FR-019, FR-021, FR-023, SC-009–SC-010
// Requires Clerk admin role (server-side check).
// ---------------------------------------------------------------------------

export interface ConfirmBookingInput {
  bookingId: string;
}

export type ConfirmBookingResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'ALREADY_PROCESSED'          // booking no longer in proof_uploaded
        | 'NOT_AUTHORIZED'             // not an admin
        | 'NOT_AUTHENTICATED'
        | 'BOOKING_NOT_FOUND'
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// Admin: rejectBooking
// FR-019, FR-022, FR-023, SC-009–SC-010
// Requires Clerk admin role.
// Returns booking to awaiting_payment with new expires_at = now + 12h.
// ---------------------------------------------------------------------------

export interface RejectBookingInput {
  bookingId: string;
  reason: string; // Required; localized by admin; stored as-is
}

export type RejectBookingResult =
  | { ok: true; newExpiresAtUtc: string }
  | {
      ok: false;
      error:
        | 'ALREADY_PROCESSED'
        | 'NOT_AUTHORIZED'
        | 'NOT_AUTHENTICATED'
        | 'BOOKING_NOT_FOUND'
        | 'MISSING_REASON'
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// Admin: getProofSignedUrl
// FR-017, SC-006
// Issues a 15-minute signed URL for the booking's current proof image.
// Requires Clerk admin role.
// ---------------------------------------------------------------------------

export interface GetProofSignedUrlInput {
  bookingId: string;
}

export type GetProofSignedUrlResult =
  | { ok: true; signedUrl: string; expiresAtUtc: string }
  | {
      ok: false;
      error:
        | 'BOOKING_NOT_FOUND'
        | 'NO_PROOF_ON_FILE'
        | 'NOT_AUTHORIZED'
        | 'NOT_AUTHENTICATED'
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// cancelBooking
// FR-028–FR-035, SC-011–SC-012
// Requires authenticated Clerk session (customer owns this booking).
// Server calculates whether cancellation is refundable.
// ---------------------------------------------------------------------------

export interface CancelBookingInput {
  bookingId: string;
  reason?: string;
  /** Required when outcome is refundable — customer's InstaPay phone or handle */
  instapayPhone?: string;
}

export type CancelBookingResult =
  | { ok: true; outcome: 'refundable' | 'forfeited'; refundRecordId?: string }
  | {
      ok: false;
      error:
        | 'BOOKING_NOT_FOUND'
        | 'NOT_AUTHORIZED'
        | 'NOT_AUTHENTICATED'
        | 'NOT_CONFIRMED'              // Can only cancel confirmed bookings
        | 'SESSION_STARTED'            // Session start time has passed
        | 'MISSING_INSTAPAY_PHONE'     // Required for refundable path
        | 'ALREADY_PROCESSED'          // Concurrent cancellation or admin action
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// getCancellationPreview
// FR-029, FR-032
// Returns whether the cancellation would be refundable, and the deadline.
// Read-only; no mutation.
// ---------------------------------------------------------------------------

export interface GetCancellationPreviewResult {
  isRefundable: boolean;
  /** null when there is no free window */
  freeDeadlineUtc: string | null;
  sessionStartUtc: string;
  serverNowUtc: string;
}

// ---------------------------------------------------------------------------
// Admin: markRefundComplete
// FR-034, SC-012
// Requires Clerk admin role.
// ---------------------------------------------------------------------------

export interface MarkRefundCompleteInput {
  refundRecordId: string;
  instapayTransferReference: string;
}

export type MarkRefundCompleteResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'REFUND_NOT_FOUND'
        | 'ALREADY_COMPLETED'
        | 'NOT_AUTHORIZED'
        | 'NOT_AUTHENTICATED'
        | 'INTERNAL';
    };
