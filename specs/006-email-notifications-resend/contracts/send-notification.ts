/**
 * Internal notification utility contracts for 006-email-notifications-resend
 *
 * These are internal library types — NOT exposed as Server Actions or Route Handlers.
 * All code that calls sendNotification is a Server Action or API route (Constitution Principle VI).
 * sendNotification is fire-and-forget: callers do NOT await it.
 */

// ---------------------------------------------------------------------------
// NotificationPayload — one variant per notification_type
// ---------------------------------------------------------------------------

export type NotificationPayload =
  | AdminProofUploadedPayload
  | CustomerConfirmedPayload
  | CustomerRejectedPayload
  | CustomerCancelledRefundablePayload
  | CustomerCancelledForfeitedPayload;

export interface AdminProofUploadedPayload {
  type: 'admin_proof_uploaded';
  bookingId: string;
  referenceCode: string;
  customerName: string;
  customerPhone: string | null;
  /** ISO 8601 UTC — convert to Cairo in template */
  slotStartUtc: string;
  depositEgp: 200;
}

export interface CustomerConfirmedPayload {
  type: 'customer_confirmed';
  bookingId: string;
  referenceCode: string;
  customerEmail: string;
  customerLocale: 'ar' | 'en';
  /** ISO 8601 UTC */
  slotStartUtc: string;
  /**
   * ISO 8601 UTC — the free-cancellation deadline, or null if no free window.
   * From 005: MIN(confirmed_at+24h, slot_start-24h), null when no free window.
   */
  freeCancellationDeadlineUtc: string | null;
}

export interface CustomerRejectedPayload {
  type: 'customer_rejected';
  bookingId: string;
  referenceCode: string;
  customerEmail: string;
  customerLocale: 'ar' | 'en';
  /** ISO 8601 UTC */
  slotStartUtc: string;
  rejectionReason: string; // verbatim; rendered as plain text
  /** ISO 8601 UTC — new re-upload deadline (expires_at after rejection) */
  reuploadDeadlineUtc: string;
}

export interface CustomerCancelledRefundablePayload {
  type: 'customer_cancelled_refundable';
  bookingId: string;
  referenceCode: string;
  customerEmail: string;
  customerLocale: 'ar' | 'en';
  /** ISO 8601 UTC */
  slotStartUtc: string;
}

export interface CustomerCancelledForfeitedPayload {
  type: 'customer_cancelled_forfeited';
  bookingId: string;
  referenceCode: string;
  customerEmail: string;
  customerLocale: 'ar' | 'en';
  /** ISO 8601 UTC */
  slotStartUtc: string;
}

// ---------------------------------------------------------------------------
// sendNotification
// The single entry point for all email dispatch.
// NEVER awaited by the calling Server Action (FR-010).
//
// Caller pattern:
//   // After booking transaction commits:
//   void sendNotification(payload);
//   // Caller returns immediately.
//
// Internally:
//   1. INSERT notification_logs row with status='pending'.
//   2. Build React Email template from payload.
//   3. Call resend.emails.send(...).
//   4. UPDATE notification_logs: status='sent'|'failed', record result.
// ---------------------------------------------------------------------------

export declare function sendNotification(payload: NotificationPayload): Promise<void>;

// ---------------------------------------------------------------------------
// NotificationResult — internal; returned by the Resend call wrapper
// Not exposed to callers of sendNotification.
// ---------------------------------------------------------------------------

export type NotificationResult =
  | { outcome: 'sent'; resendEmailId: string }
  | { outcome: 'failed_rate_limited'; retryAfterMs: number; errorMessage: string }
  | { outcome: 'failed'; errorMessage: string };

// ---------------------------------------------------------------------------
// Retry cron contract
// Route: /api/cron/retry-notifications (GET, protected by x-cron-secret)
// Finds eligible rows, checks staleness, fires retries.
// ---------------------------------------------------------------------------

export interface RetryNotificationsCronResult {
  attempted: number;
  sent: number;
  failed: number;
  skipped: number; // stale or already sent
}
