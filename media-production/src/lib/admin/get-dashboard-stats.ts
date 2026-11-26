'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { countBookings, listBookings } from '@/lib/db/queries';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import {
  currentOperatingDay,
  currentOperatingWeek,
  operatingDayBoundsUtc,
  operatingDayOf,
} from '@/lib/admin/operating-calendar';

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

  try {
    await releaseExpiredHolds();
    const week = currentOperatingWeek();
    const today = currentOperatingDay();

    const totals = await Promise.all(
      STATUSES.map((status) => countBookings({ statuses: [status] })),
    );
    const counts = Object.fromEntries(
      STATUSES.map((status, i) => [status, totals[i]!]),
    ) as Record<Status, number>;

    // Only confirmed orders that can have a session this week; today is part of it.
    const thisWeek = await listBookings({
      statuses: ['confirmed'],
      endsAfterUtc: operatingDayBoundsUtc(week.from).from,
      startsBeforeUtc: operatingDayBoundsUtc(week.to).to,
    });

    let confirmedThisWeek = 0;
    let todaysSessions = 0;
    for (const b of thisWeek) {
      const days = b.sessions.map((s) => operatingDayOf(s.startUtc));
      if (days.some((day) => day >= week.from && day <= week.to)) confirmedThisWeek++;
      todaysSessions += days.filter((day) => day === today).length;
    }

    return {
      ok: true,
      stats: {
        ...counts,
        total: totals.reduce((sum, n) => sum + n, 0),
        confirmedThisWeek,
        todaysSessions,
      },
    };
  } catch (err) {
    console.error('[getDashboardStats] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
