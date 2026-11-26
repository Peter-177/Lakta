'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { readDb } from '@/lib/db/json-store';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { bookingSessions } from '@/lib/booking/sessions';
import { currentOperatingDay, currentOperatingWeek, operatingDayOf } from '@/lib/admin/operating-calendar';

const STATUSES = [
  'awaiting_payment',
  'proof_uploaded',
  'confirmed',
  'expired',
  'cancelled_refundable',
  'cancelled_forfeited',
] as const;

type Status = (typeof STATUSES)[number];

export type DashboardStats = Record<Status, number> & {
  total: number;
  confirmedThisWeek: number;
  todaysSessions: number;
};

export type GetDashboardStatsResult =
  | { ok: true; stats: DashboardStats }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

export async function getDashboardStats(): Promise<GetDashboardStatsResult> {
  if (!(await requireAdmin()).ok) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  releaseExpiredHolds();
  const db = readDb();
  const week = currentOperatingWeek();
  const today = currentOperatingDay();

  const counts: Record<Status, number> = {
    awaiting_payment: 0,
    proof_uploaded: 0,
    confirmed: 0,
    expired: 0,
    cancelled_refundable: 0,
    cancelled_forfeited: 0,
  };

  let confirmedThisWeek = 0;
  let todaysSessions = 0;

  for (const b of db.bookings) {
    if (b.status in counts) {
      counts[b.status as Status]++;
    }
    if (b.status === 'confirmed') {
      const days = bookingSessions(b).map((s) => operatingDayOf(s.startUtc));
      if (days.some((day) => day >= week.from && day <= week.to)) confirmedThisWeek++;
      todaysSessions += days.filter((day) => day === today).length;
    }
  }

  return {
    ok: true,
    stats: {
      ...counts,
      total: db.bookings.length,
      confirmedThisWeek,
      todaysSessions,
    },
  };
}
