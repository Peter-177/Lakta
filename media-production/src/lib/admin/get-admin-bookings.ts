'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { readDb } from '@/lib/db/json-store';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { bookingSessions, type TimeRange } from '@/lib/booking/sessions';
import { operatingDayOf } from './operating-calendar';

export type AdminStatusFilter = 'pending_review' | 'confirmed' | 'cancelled' | 'expired';

const FILTER_STATUSES: Record<AdminStatusFilter, string[]> = {
  pending_review: ['proof_uploaded'],
  confirmed: ['confirmed'],
  cancelled: ['cancelled_refundable', 'cancelled_forfeited'],
  expired: ['expired'],
};

export interface AdminBookingRow {
  id: string;
  referenceCode: string | null;
  status: string;
  customerName: string | null;
  slotStartUtc: string;
  sessions: TimeRange[];
  operatingDayDate: string;
  depositAmountEgp: number;
  createdAt: string;
}

export type GetAdminBookingsResult =
  | { ok: true; bookings: AdminBookingRow[]; total: number }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

export async function getAdminBookings(input: {
  statusFilter?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<GetAdminBookingsResult> {
  if (!(await requireAdmin()).ok) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  releaseExpiredHolds();
  const db = readDb();
  let list = [...db.bookings];

  if (input.statusFilter && input.statusFilter in FILTER_STATUSES) {
    const allowed = FILTER_STATUSES[input.statusFilter as AdminStatusFilter];
    list = list.filter((b) => allowed.includes(b.status));
  }

  const { dateFrom, dateTo } = input;
  if (dateFrom || dateTo) {
    list = list.filter((b) =>
      bookingSessions(b).some((session) => {
        const day = operatingDayOf(session.startUtc);
        return (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
      }),
    );
  }

  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const rows: AdminBookingRow[] = list.map((b) => ({
    id: b.id,
    referenceCode: b.reference_code,
    status: b.status,
    customerName: b.customer_name,
    slotStartUtc: b.slot_start_utc,
    sessions: bookingSessions(b),
    operatingDayDate: operatingDayOf(b.slot_start_utc),
    depositAmountEgp: b.deposit_amount_egp,
    createdAt: b.created_at,
  }));

  return { ok: true, bookings: rows.slice(0, 100), total: rows.length };
}
