import { listBookings } from '@/lib/db/queries';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import type { TimeRange } from '@/lib/booking/sessions';

export interface CustomerBooking {
  id: string;
  referenceCode: string | null;
  status: string;
  slotStartUtc: string;
  sessions: TimeRange[];
  depositAmountEgp: number;
  expiresAtUtc: string | null;
  lastRejectionReason: string | null;
  createdAt: string;
}

/** Server only. Pass the signed-in user's own id. Throws when the data cannot be read. */
export async function getCustomerBookings(customerId: string): Promise<CustomerBooking[]> {
  await releaseExpiredHolds();
  const bookings = await listBookings({ customerId });

  return bookings.map((b) => ({
    id: b.id,
    referenceCode: b.reference_code,
    status: b.status,
    slotStartUtc: b.slot_start_utc,
    sessions: b.sessions,
    depositAmountEgp: b.deposit_amount_egp,
    expiresAtUtc: b.expires_at,
    lastRejectionReason: b.last_rejection_reason,
    createdAt: b.created_at,
  }));
}
