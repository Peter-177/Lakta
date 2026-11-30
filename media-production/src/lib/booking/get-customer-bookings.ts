import { listBookings } from '@/lib/db/queries';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import type { TimeRange } from '@/lib/booking/sessions';
import { cancellationAmountsOf, paidFromBalanceOf, type CancellationAmounts } from '@/lib/db/types';

export interface CustomerBooking {
  id: string;
  referenceCode: string | null;
  status: string;
  slotStartUtc: string;
  sessions: TimeRange[];
  depositAmountEgp: number;
  /** Null for a booking paid by receipt. */
  paidFromBalanceEgp: number | null;
  /** Set once a balance booking is cancelled. */
  balanceCancellation: CancellationAmounts | null;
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
    paidFromBalanceEgp: paidFromBalanceOf(b),
    balanceCancellation: cancellationAmountsOf(b),
    expiresAtUtc: b.expires_at,
    lastRejectionReason: b.last_rejection_reason,
    createdAt: b.created_at,
  }));
}
