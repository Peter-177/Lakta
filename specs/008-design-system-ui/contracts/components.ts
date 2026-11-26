/**
 * Component interface contracts for 008-design-system-ui
 *
 * These are authoritative TypeScript interfaces for the six core components.
 * Implementation files must satisfy these contracts exactly.
 * See data-model.md for state definitions and color role mapping.
 */

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export type Locale = 'ar' | 'en';

export type BookingStatus =
  | 'awaiting_payment'
  | 'proof_uploaded'
  | 'confirmed'
  | 'expired'
  | 'cancelled_refundable'
  | 'cancelled_forfeited';

// ---------------------------------------------------------------------------
// SlotPicker
// FR-014
// ---------------------------------------------------------------------------

export type SlotStatus =
  | 'available'
  | 'selected'
  | 'pending'
  | 'reserved'
  | 'closed'
  | 'past'
  | 'loading';

export interface Slot {
  /** Stable unique identifier from the database */
  id: string;
  /** ISO 8601 UTC string, e.g. "2026-11-26T10:00:00Z" */
  startUtc: string;
  /** Duration in minutes, always 120 for 2-hour slots */
  durationMinutes: number;
  status: SlotStatus;
}

export interface SlotPickerProps {
  slots: Slot[];
  /** null when no slot is selected */
  selectedSlotId: string | null;
  /** Called only for available/selected slots; pending and reserved do not fire */
  onSelect: (slotId: string) => void;
  locale: Locale;
  /** Disables all interaction without hiding the picker */
  disabled?: boolean;
  className?: string;
}

// ---------------------------------------------------------------------------
// CountdownTimer
// FR-015
// ---------------------------------------------------------------------------

export interface CountdownTimerProps {
  /** ISO 8601 UTC string of when the hold expires */
  expiresAtUtc: string;
  variant: 'circular' | 'badge';
  /** Called once when the countdown reaches zero */
  onExpired?: () => void;
  className?: string;
}

// ---------------------------------------------------------------------------
// ProofUploader
// FR-016
// ---------------------------------------------------------------------------

export interface ProofUploaderProps {
  bookingId: string;
  /**
   * Called with the signed URL of the uploaded file on success.
   * The signed URL is generated server-side; this component never exposes
   * raw bucket paths to the client.
   */
  onUploadSuccess: (signedUrl: string) => void;
  onUploadError?: (error: string) => void;
  locale: Locale;
  className?: string;
}

// ---------------------------------------------------------------------------
// StatusBadge
// FR-017
// ---------------------------------------------------------------------------

export interface StatusBadgeProps {
  status: BookingStatus;
  size?: 'sm' | 'md' | 'lg';
  /** Override the localized label for edge cases; locale-aware default applied otherwise */
  labelOverride?: string;
  className?: string;
}

// ---------------------------------------------------------------------------
// InstaPayCard
// FR-018
// ---------------------------------------------------------------------------

export interface InstaPayCardProps {
  /** Studio InstaPay handle, e.g. "@lakta.studio" */
  handle: string;
  phoneNumber: string;
  /**
   * Pre-fetched signed URL from Supabase Storage for the QR code image.
   * The parent (server component or Server Action) is responsible for generating
   * the signed URL; this component never calls Supabase directly.
   */
  qrCodeSignedUrl: string;
  amount: number;
  currency: string;
  bookingReference: string;
  locale: Locale;
  className?: string;
}

// ---------------------------------------------------------------------------
// AdminActionModal
// FR-019
// ---------------------------------------------------------------------------

export interface BookingDetails {
  id: string;
  customerName: string;
  slotStartUtc: string;
  slotDurationMinutes: number;
  amountPaid: number;
  currency: string;
  status: BookingStatus;
}

export interface AdminActionModalProps {
  booking: BookingDetails;
  /**
   * Pre-fetched signed URL from Supabase Storage for the proof image.
   * Must be generated server-side before opening the modal.
   */
  proofImageSignedUrl: string;
  isOpen: boolean;
  onClose: () => void;
  /**
   * Server Action or async handler — the modal disables both buttons
   * while this promise is pending, preventing repeated submissions.
   */
  onConfirm: (bookingId: string) => Promise<void>;
  /**
   * Server Action or async handler.
   * @param reason Localized rejection reason provided by the admin.
   */
  onReject: (bookingId: string, reason: string) => Promise<void>;
  className?: string;
}
