'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { listPendingRefunds } from '@/lib/db/queries';

export interface PendingRefund {
  id: string;
  bookingId: string;
  referenceCode: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amountEgp: number;
  instapayDestination: string | null;
  createdAt: string;
}

export type GetPendingRefundsResult =
  | { ok: true; refunds: PendingRefund[] }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

export async function getPendingRefunds(): Promise<GetPendingRefundsResult> {
  if (!(await requireAdmin()).ok) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  try {
    const refunds: PendingRefund[] = (await listPendingRefunds()).map((r) => ({
      id: r.id,
      bookingId: r.booking_id,
      referenceCode: r.reference_code,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      amountEgp: r.amount_egp,
      instapayDestination: r.instapay_destination,
      createdAt: r.created_at,
    }));
    return { ok: true, refunds };
  } catch (err) {
    console.error('[getPendingRefunds] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
