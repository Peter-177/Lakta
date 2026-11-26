/**
 * Server Action contracts for 005-cancellation-refund-policy
 *
 * Customer actions (getCancellationPreview, cancelBooking) require the caller to
 * be the booking's owner. Admin actions (getPendingRefunds, markRefundComplete)
 * require a Clerk admin role, verified server-side on every call.
 */

// ---------------------------------------------------------------------------
// getCancellationPreview
// FR-005–FR-006, FR-008 — preview shown BEFORE the customer confirms cancellation
//
// Flow:
//   1. Verify auth + booking ownership.
//   2. Verify booking is 'confirmed' and session has not started.
//   3. Compute free-cancellation deadline server-side.
//   4. Return outcome, deadline, and policy text keys.
// ---------------------------------------------------------------------------

export interface GetCancellationPreviewInput {
  bookingId: string;
}

export type GetCancellationPreviewResult =
  | {
      ok: true;
      /** Whether cancelling at this moment would be refundable */
      currentOutcome: 'refundable' | 'forfeited';
      /** Whether a free window exists at all for this booking */
      hasFreeWindow: boolean;
      /**
       * ISO 8601 UTC — the computed MIN(confirmed_at+24h, slot_start-24h).
       * Present even when hasFreeWindow is false (records the policy applied).
       */
      freeDeadlineUtc: string;
      bookingReferenceCode: string;
      /** ISO 8601 UTC — for display in Cairo time */
      slotStartUtc: string;
    }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'
        | 'BOOKING_NOT_FOUND'
        | 'BOOKING_NOT_CONFIRMED'
        | 'SESSION_ALREADY_STARTED'
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// cancelBooking
// FR-003–FR-005, FR-007–FR-008, FR-011–FR-015
//
// Flow:
//   1. Verify auth + booking ownership.
//   2. Verify booking is 'confirmed' and session has not started.
//   3. Recompute outcome at this exact moment.
//   4. If outcome !== acceptedOutcome: return OUTCOME_CHANGED (no booking change).
//   5. If outcome = 'refundable': validate instapayDestination.
//   6. Transaction: UPDATE booking, INSERT audit_log, INSERT refund_records (if refundable).
//   7. Fire-and-forget cancellation email.
// ---------------------------------------------------------------------------

export interface CancelBookingInput {
  bookingId: string;
  /**
   * The outcome the customer accepted when they last saw the cancellation screen.
   * The server recomputes the outcome; if it differs, OUTCOME_CHANGED is returned
   * and nothing is cancelled (FR-007).
   */
  acceptedOutcome: 'refundable' | 'forfeited';
  /**
   * Required when acceptedOutcome is 'refundable'.
   * Must match EG mobile (010/011/012/015 + 8 digits) or InstaPay handle (3–20 alnum/underscore).
   * Ignored and not stored when acceptedOutcome is 'forfeited'.
   */
  instapayDestination?: string;
  /** Optional; stored in booking.cancellation_reason. Max 500 chars. */
  reason?: string;
}

export type CancelBookingResult =
  | { ok: true; finalOutcome: 'refundable' | 'forfeited' }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'
        | 'BOOKING_NOT_FOUND'
        | 'BOOKING_NOT_CONFIRMED'       // Status has changed (not 'confirmed')
        | 'SESSION_ALREADY_STARTED'
        | 'OUTCOME_CHANGED'             // Recomputed outcome differs from acceptedOutcome
        | 'INSTAPAY_DESTINATION_REQUIRED'  // refundable but no destination provided
        | 'INVALID_INSTAPAY_DESTINATION'   // provided but fails format check
        | 'CONFLICT'                    // Concurrent cancellation already succeeded
        | 'INTERNAL';
      /** Present only when error = 'OUTCOME_CHANGED' */
      actualOutcome?: 'refundable' | 'forfeited';
    };

// ---------------------------------------------------------------------------
// getPendingRefunds
// FR-017, FR-019 — admin: list all pending refunds, oldest first
// ---------------------------------------------------------------------------

export type GetPendingRefundsResult =
  | {
      ok: true;
      refunds: PendingRefundItem[];
    }
  | {
      ok: false;
      error: 'NOT_AUTHENTICATED' | 'NOT_AUTHORIZED' | 'INTERNAL';
    };

export interface PendingRefundItem {
  refundRecordId: string;
  bookingId: string;
  bookingReferenceCode: string;
  customerName: string;
  customerPhone: string;
  instapayDestination: string;
  amountEgp: number;
  /** ISO 8601 UTC — when the cancellation happened */
  createdAt: string;
}

// ---------------------------------------------------------------------------
// markRefundComplete
// FR-018, FR-019 — admin: mark a pending refund as completed
//
// Flow:
//   1. Verify auth + admin role.
//   2. Validate instapayReference.trim().length > 0.
//   3. Conditional UPDATE: status='pending' → 'completed'.
//   4. If 0 rows: return ALREADY_COMPLETED.
// ---------------------------------------------------------------------------

export interface MarkRefundCompleteInput {
  refundRecordId: string;
  /** The InstaPay transfer reference entered by the admin. Must be non-blank. */
  instapayReference: string;
}

export type MarkRefundCompleteResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'
        | 'REFUND_NOT_FOUND'
        | 'REFERENCE_REQUIRED'   // instapayReference is blank after trim
        | 'ALREADY_COMPLETED'    // conditional UPDATE returned 0 rows
        | 'INTERNAL';
    };
