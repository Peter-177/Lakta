import type { CustomerBooking } from './get-customer-bookings';

export interface GroupedBookings {
  /** Waiting for the customer to pay. */
  action: CustomerBooking[];
  /** Under review or confirmed, with time still ahead. Soonest first. */
  upcoming: CustomerBooking[];
  /** Finished, expired or cancelled. Newest first, as received. */
  history: CustomerBooking[];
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
