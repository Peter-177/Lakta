/**
 * Server Action contracts for 001-slot-scheduling-availability
 *
 * These interfaces define what each Server Action accepts and returns.
 * All actions run server-side only. Clerk auth is verified in every action
 * that creates or modifies a booking (Constitution Principle IV).
 *
 * See data-model.md for entity definitions and validation rules.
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

export type SlotStatus = 'available' | 'reserved' | 'past' | 'closed';

export interface SlotWindow {
  /** Cairo calendar date of the operating day, YYYY-MM-DD */
  operatingDayDate: string;
  slotIndex: number;
  /** HH:MM Cairo wall-clock start time, e.g. "00:00", "02:00" */
  startCairoTime: string;
  /** ISO 8601 UTC */
  startUtc: string;
  /** ISO 8601 UTC, always startUtc + 120 min */
  endUtc: string;
  status: SlotStatus;
}

// ---------------------------------------------------------------------------
// getAvailability
// Returns the slot grid for a range of operating days (FR-015, SC-002).
// Called from a Server Component or Route Handler; never called client-side
// with API keys.
// ---------------------------------------------------------------------------

export interface GetAvailabilityInput {
  /** UUID of the studio */
  studioId: string;
  /**
   * First operating day to include, Cairo date YYYY-MM-DD.
   * Must not be a Friday operating day.
   */
  fromDate: string;
  /**
   * Last operating day to include, Cairo date YYYY-MM-DD.
   * Maximum range: 30 days (FR-015).
   */
  toDate: string;
}

export type GetAvailabilityResult =
  | { ok: true; slots: SlotWindow[] }
  | { ok: false; error: 'INVALID_DATE_RANGE' | 'STUDIO_NOT_FOUND' | 'INTERNAL' };

// ---------------------------------------------------------------------------
// createBooking
// Creates a booking in 'awaiting_payment' status (FR-007).
// Requires authenticated Clerk session (Constitution Principle IV).
// Throws SLOT_CONFLICT on unique constraint violation (FR-009, SC-001).
// ---------------------------------------------------------------------------

export interface CreateBookingInput {
  studioId: string;
  /**
   * Cairo calendar date of the operating day being booked, YYYY-MM-DD.
   * Server Action validates this is not a Friday operating day (FR-010).
   */
  operatingDayDate: string;
  /**
   * UTC start of the requested slot, ISO 8601.
   * Server Action validates this matches a valid grid time for operatingDayDate
   * and is not in the past (FR-010).
   */
  slotStartUtc: string;
}

export type CreateBookingResult =
  | { ok: true; bookingId: string }
  | {
      ok: false;
      error:
        | 'SLOT_CONFLICT'       // Another booking claimed this slot (unique constraint violation)
        | 'FRIDAY_CLOSED'       // operatingDayDate is a Friday
        | 'INVALID_SLOT_TIME'   // slotStartUtc does not match the grid for operatingDayDate
        | 'SLOT_IN_PAST'        // slotStartUtc has already passed
        | 'NOT_AUTHENTICATED'   // No valid Clerk session
        | 'STUDIO_NOT_FOUND'
        | 'INTERNAL';
    };

// ---------------------------------------------------------------------------
// getDaySlots (pure utility — not a Server Action, exported for tests)
// Generates the 10 SlotWindow objects for an operating day without hitting
// the database. Used by getAvailability and in unit tests (FR-016, Principle V).
// ---------------------------------------------------------------------------

export interface GetDaySlotsInput {
  /** Cairo calendar date of the operating day, YYYY-MM-DD */
  operatingDayDate: string;
  /** IANA timezone name, e.g. "Africa/Cairo" */
  studioTimezone: string;
}

export type GetDaySlotsResult = SlotWindow[];
// All 10 slots; status is set to 'available' by default (availability is merged in getAvailability).
