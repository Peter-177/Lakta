'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { DateTime } from 'luxon';
import { listBookings, listBookingsPage, type BookingFilter } from '@/lib/db/queries';
import {
  cancellationAmountsOf,
  paidFromBalanceOf,
  type Booking,
  type BookingStatus,
  type CancellationAmounts,
} from '@/lib/db/types';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import type { TimeRange } from '@/lib/booking/sessions';
import { operatingDayBoundsUtc, operatingDayOf } from './operating-calendar';

export type AdminStatusFilter = 'pending_review' | 'confirmed' | 'cancelled' | 'expired';

const MAX_ROWS = 100;

/** A date from the query string, or undefined when it is not a real date. */
const asDay = (value: string | undefined) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid ? value : undefined;

const FILTER_STATUSES: Record<AdminStatusFilter, BookingStatus[]> = {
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
  /** Null for a booking paid by receipt. */
  paidFromBalanceEgp: number | null;
  /** Set once a balance booking is cancelled. */
  balanceCancellation: CancellationAmounts | null;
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

  const filter: BookingFilter = {};
  if (input.statusFilter && input.statusFilter in FILTER_STATUSES) {
    filter.statuses = FILTER_STATUSES[input.statusFilter as AdminStatusFilter];
  }
  const dateFrom = asDay(input.dateFrom);
  const dateTo = asDay(input.dateTo);

  const toRow = (b: Booking): AdminBookingRow => ({
    id: b.id,
    referenceCode: b.reference_code,
    status: b.status,
    customerName: b.customer_name,
    slotStartUtc: b.slot_start_utc,
    sessions: b.sessions,
    operatingDayDate: operatingDayOf(b.slot_start_utc),
    depositAmountEgp: b.deposit_amount_egp,
    paidFromBalanceEgp: paidFromBalanceOf(b),
    balanceCancellation: cancellationAmountsOf(b),
    createdAt: b.created_at,
  });

  try {
    await releaseExpiredHolds();

    if (!dateFrom && !dateTo) {
      const page = await listBookingsPage(filter, MAX_ROWS);
      return { ok: true, bookings: page.bookings.map(toRow), total: page.total };
    }

    // The database narrows to orders spanning the dates; an order matches only when
    // one of its sessions is on them.
    if (dateFrom) filter.endsAfterUtc = operatingDayBoundsUtc(dateFrom).from;
    if (dateTo) filter.startsBeforeUtc = operatingDayBoundsUtc(dateTo).to;
    const matches = (await listBookings(filter)).filter((b) =>
      b.sessions.some((session) => {
        const day = operatingDayOf(session.startUtc);
        return (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
      }),
    );
    return { ok: true, bookings: matches.slice(0, MAX_ROWS).map(toRow), total: matches.length };
  } catch (err) {
    console.error('[getAdminBookings] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
