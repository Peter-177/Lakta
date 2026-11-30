import type { CustomerBooking } from './get-customer-bookings';

export interface GroupedBookings {
  /** Waiting for the customer to pay. */
  action: CustomerBooking[];
  /** Under review or confirmed, with time still ahead. Soonest first. */
  upcoming: CustomerBooking[];
  /** Finished, expired or cancelled. Newest first, as received. */
  history: CustomerBooking[];
}

/** Whether to offer cancellation. The database decides again when the customer confirms. */
export function canCancel(booking: CustomerBooking, now: number = Date.now()): boolean {
  return (
    booking.status === 'confirmed' &&
    // The site cannot cancel a balance booking until Phase 7 of feature 009.
    booking.paidFromBalanceEgp === null &&
    Date.parse(booking.slotStartUtc) > now
  );
}

export function groupBookings(bookings: CustomerBooking[], now: number = Date.now()): GroupedBookings {
  const groups: GroupedBookings = { action: [], upcoming: [], history: [] };
  for (const booking of bookings) {
    const ahead = booking.sessions.some((s) => Date.parse(s.endUtc) > now);
    if (booking.status === 'awaiting_payment') groups.action.push(booking);
    else if ((booking.status === 'proof_uploaded' || booking.status === 'confirmed') && ahead) {
      groups.upcoming.push(booking);
    } else groups.history.push(booking);
  }
  const start = (b: CustomerBooking) => Date.parse(b.sessions[0]!.startUtc);
  groups.upcoming.sort((a, b) => start(a) - start(b));
  return groups;
}
