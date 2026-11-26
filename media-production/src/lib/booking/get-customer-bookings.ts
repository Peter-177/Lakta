import { readDb } from '@/lib/db/json-store';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { bookingSessions, type TimeRange } from '@/lib/booking/sessions';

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

export async function getCustomerBookings(customerId: string): Promise<CustomerBooking[]> {
  releaseExpiredHolds();
  const db = readDb();
  const userBookings = db.bookings
    .filter((b) => b.customer_id === customerId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return userBookings.map((b) => ({
    id: b.id,
    referenceCode: b.reference_code,
    status: b.status,
    slotStartUtc: b.slot_start_utc,
    sessions: bookingSessions(b),
    depositAmountEgp: b.deposit_amount_egp,
    expiresAtUtc: b.expires_at ?? null,
    lastRejectionReason: b.last_rejection_reason ?? null,
    createdAt: b.created_at,
  }));
}
