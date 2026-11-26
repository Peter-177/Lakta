/**
 * Server Action contracts for 004-admin-dashboard-review
 *
 * All actions require a Clerk session with admin role, verified server-side
 * on every call (Constitution Principle IV). No admin credential or action
 * is callable from the browser without a valid admin session.
 */

// ---------------------------------------------------------------------------
// confirmBooking
// FR-005, FR-008–FR-009, FR-011–FR-012, FR-017–FR-018
//
// Flow:
//   1. Verify auth + admin role.
//   2. Conditional UPDATE: status='proof_uploaded' AND current_proof_id=$currentProofId.
//   3. If 0 rows: return CONFLICT.
//   4. Insert audit log in same transaction.
//   5. Fire-and-forget confirmation email to customer.
// ---------------------------------------------------------------------------

export interface ConfirmBookingInput {
  bookingId: string;
  /**
   * The ID of the payment_proofs row the admin reviewed.
   * Must match bookings.current_proof_id; if not, returns CONFLICT.
   * Prevents confirming a booking based on a receipt the admin never saw.
   */
  currentProofId: string;
}

export type ConfirmBookingResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'       // Not an admin
        | 'BOOKING_NOT_FOUND'
        | 'CONFLICT'             // Status changed or proof changed since page load
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// rejectBooking
// FR-006–FR-009, FR-011–FR-012, FR-017–FR-018
//
// Flow:
//   1. Verify auth + admin role.
//   2. Check session has not started (luxon: slot_start_utc > now()).
//   3. Validate reason.trim().length > 0.
//   4. Conditional UPDATE: status='proof_uploaded' AND current_proof_id=$currentProofId.
//      Sets status='awaiting_payment', expires_at=now()+12h, clears current_proof_id.
//   5. If 0 rows: return CONFLICT.
//   6. Insert audit log in same transaction.
//   7. Fire-and-forget rejection email to customer.
// ---------------------------------------------------------------------------

export interface RejectBookingInput {
  bookingId: string;
  /**
   * Must match bookings.current_proof_id — same stale-screen guard as confirmBooking.
   */
  currentProofId: string;
  /**
   * The rejection reason. Must be non-blank after trimming.
   * Stored verbatim in bookings.last_rejection_reason and shown to the customer.
   */
  reason: string;
}

export type RejectBookingResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'
        | 'BOOKING_NOT_FOUND'
        | 'REASON_REQUIRED'          // reason is blank after trim
        | 'SESSION_ALREADY_STARTED'  // slot_start_utc <= now(); reject not permitted
        | 'CONFLICT'                 // Status or proof changed since page load
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// getAdminBookingQueue
// FR-003–FR-004
// Returns all 'proof_uploaded' bookings for the review queue, oldest first.
// ---------------------------------------------------------------------------

export interface GetAdminBookingQueueResult {
  ok: true;
  bookings: AdminQueueItem[];
}

export interface AdminQueueItem {
  id: string;
  referenceCode: string;
  customerName: string;
  phoneNumber: string;
  /** ISO 8601 UTC — convert to Cairo at display layer */
  slotStartUtc: string;
  rejectionCount: number;
  lastRejectionReason: string | null;
  currentProofId: string;
  /** ISO 8601 UTC */
  proofUploadedAt: string;
}

// ---------------------------------------------------------------------------
// getAdminBookingDetail
// FR-004 — full booking detail including proof history
// ---------------------------------------------------------------------------

export interface GetAdminBookingDetailInput {
  bookingId: string;
}

export type GetAdminBookingDetailResult =
  | {
      ok: true;
      booking: AdminBookingDetail;
    }
  | {
      ok: false;
      error: 'NOT_AUTHENTICATED' | 'NOT_AUTHORIZED' | 'BOOKING_NOT_FOUND' | 'INTERNAL';
    };

export interface AdminBookingDetail {
  id: string;
  referenceCode: string;
  status: string;
  customerName: string;
  phoneNumber: string;
  /** ISO 8601 UTC */
  slotStartUtc: string;
  operatingDayDate: string; // 'YYYY-MM-DD' Cairo date
  rejectionCount: number;
  lastRejectionReason: string | null;
  currentProofId: string | null;
  /** ISO 8601 UTC */
  confirmedAt: string | null;
  /** Admin's Clerk user ID */
  confirmedBy: string | null;
}

// ---------------------------------------------------------------------------
// getDashboardStats
// FR-022 — three metric cards
// ---------------------------------------------------------------------------

export interface GetDashboardStatsResult {
  ok: true;
  confirmedThisWeek: number;
  pendingProofs: number;
  todaysSessions: number;
  /** ISO 8601 UTC — when these stats were computed (for stale-data display) */
  computedAtUtc: string;
}

// ---------------------------------------------------------------------------
// getAdminBookings
// FR-020–FR-021 — filterable booking list (max 100 rows)
// ---------------------------------------------------------------------------

export interface GetAdminBookingsInput {
  /**
   * null = "All" (includes awaiting_payment)
   * 'pending_review' maps to status='proof_uploaded'
   * 'cancelled' includes both cancelled_refundable and cancelled_forfeited
   */
  statusFilter: 'pending_review' | 'confirmed' | 'cancelled' | 'expired' | null;
  /** 'YYYY-MM-DD' Cairo date, inclusive */
  dateFrom?: string;
  /** 'YYYY-MM-DD' Cairo date, inclusive */
  dateTo?: string;
}

export type GetAdminBookingsResult =
  | {
      ok: true;
      bookings: AdminBookingListItem[];
      total: number; // actual count matching filters (may exceed 100)
    }
  | {
      ok: false;
      error: 'NOT_AUTHENTICATED' | 'NOT_AUTHORIZED' | 'INTERNAL';
    };

export interface AdminBookingListItem {
  id: string;
  referenceCode: string;
  status: string;
  customerName: string;
  /** ISO 8601 UTC */
  slotStartUtc: string;
  operatingDayDate: string;
  rejectionCount: number;
  currentProofId: string | null;
}
