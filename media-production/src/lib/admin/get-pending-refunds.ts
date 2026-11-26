'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { readDb } from '@/lib/db/json-store';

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

  const db = readDb();
  const refundable = db.bookings
    .filter((b) => b.status === 'cancelled_refundable' && b.refund_status !== 'completed')
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at));

  const refunds: PendingRefund[] = refundable.map((b) => ({
    id: b.id,
    bookingId: b.id,
    referenceCode: b.reference_code,
    customerName: b.customer_name,
    customerPhone: b.customer_phone,
    amountEgp: b.deposit_amount_egp,
    instapayDestination: null,
    createdAt: b.updated_at,
  }));

  return { ok: true, refunds };
}
