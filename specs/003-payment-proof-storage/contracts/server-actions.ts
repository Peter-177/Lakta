/**
 * Server Action contracts for 003-payment-proof-storage
 *
 * These two actions are the complete external interface for this feature.
 * Full type definitions shared with 002 are re-exported from 002's contracts.
 *
 * Both actions run server-side only. No storage credential or signed URL
 * generation logic ever reaches the browser (Constitution Principles IV, VI).
 */

// ---------------------------------------------------------------------------
// uploadPaymentProof
// FR-001–FR-006, FR-009, FR-011–FR-014, FR-017–FR-018
// Requires: authenticated Clerk session; caller is the booking's customer.
//
// Flow:
//   1. Verify auth + booking ownership.
//   2. Check booking.status = 'awaiting_payment'.
//   3. Check expires_at + 60s > now() (60-second grace, FR-003).
//   4. Validate file: magic bytes JPEG/PNG/WEBP, 1 byte – 10 MB (FR-004–FR-005).
//   5. Write file to private bucket at non-guessable path.
//   6. Transaction: set previous proofs is_current=false, insert new proof row,
//      conditionally UPDATE booking status (FR-011–FR-012), insert audit log.
//   7. Fire-and-forget admin email (FR-017–FR-018).
// ---------------------------------------------------------------------------

export interface UploadPaymentProofInput {
  bookingId: string;
  /**
   * Sent as FormData. Magic-byte validation is performed server-side.
   * File name and declared MIME type are logged but never trusted.
   */
  file: File;
}

export type UploadPaymentProofResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'            // Caller is not the booking's customer
        | 'BOOKING_NOT_FOUND'
        | 'BOOKING_NOT_AWAITING_PAYMENT'  // Status has already changed
        | 'HOLD_EXPIRED'              // expires_at + 60s grace window has passed
        | 'INVALID_FILE_TYPE'         // Not JPEG/PNG/WEBP by magic bytes
        | 'FILE_TOO_LARGE'            // > 10 MB
        | 'FILE_EMPTY'                // 0 bytes
        | 'STORAGE_ERROR'             // Supabase Storage write failed
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// getProofSignedUrl
// FR-010, SC-001–SC-002
// Requires: authenticated Clerk session with admin role.
//
// Flow:
//   1. Verify auth + admin role (server-side Clerk metadata check).
//   2. Fetch the current payment_proofs row for the booking.
//   3. Call supabase.storage.createSignedUrl(storagePath, 900).
//   4. Return the signed URL and its expiry timestamp.
// ---------------------------------------------------------------------------

export interface GetProofSignedUrlInput {
  bookingId: string;
}

export type GetProofSignedUrlResult =
  | {
      ok: true;
      signedUrl: string;
      /** ISO 8601 UTC — 15 minutes from issuance */
      expiresAtUtc: string;
      mimeType: string;
    }
  | {
      ok: false;
      error:
        | 'NOT_AUTHENTICATED'
        | 'NOT_AUTHORIZED'       // Not an admin
        | 'BOOKING_NOT_FOUND'
        | 'NO_PROOF_ON_FILE'     // Booking has no current payment_proofs row
        | 'INTERNAL';
    };
