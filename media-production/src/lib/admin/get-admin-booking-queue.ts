'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { readDb } from '@/lib/db/json-store';
import { bookingSessions, type TimeRange } from '@/lib/booking/sessions';
import { getProofId, proofFileName, proofMimeType } from '@/lib/booking/proof-id';

export interface AdminQueueBooking {
  id: string;
  referenceCode: string | null;
  customerName: string | null;
  customerEmail: string | null;
  slotStartUtc: string;
  sessions: TimeRange[];
  slotEndUtc: string;
  depositAmountEgp: number;
  rejectionCount: number;
  proofId: string;
  proofUploadedAt: string;
  proofFileName: string;
  proofMimeType: string;
}

export type GetAdminBookingQueueResult =
  | { ok: true; bookings: AdminQueueBooking[] }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

export async function getAdminBookingQueue(): Promise<GetAdminBookingQueueResult> {
  if (!(await requireAdmin()).ok) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  const db = readDb();
  const queue = db.bookings
    .filter((b) => b.status === 'proof_uploaded')
    .sort((a, b) => (a.payment_proof_uploaded_at || a.created_at).localeCompare(b.payment_proof_uploaded_at || b.created_at));

  const bookings: AdminQueueBooking[] = queue.map((b) => ({
    id: b.id,
    referenceCode: b.reference_code,
    customerName: b.customer_name,
    customerEmail: b.customer_email ?? null,
    slotStartUtc: b.slot_start_utc,
    sessions: bookingSessions(b),
    slotEndUtc: b.slot_end_utc,
    depositAmountEgp: b.deposit_amount_egp,
    rejectionCount: b.rejection_count,
    proofId: getProofId(b.payment_proof_url) ?? '',
    proofUploadedAt: b.payment_proof_uploaded_at || b.updated_at,
    proofFileName: proofFileName(b.payment_proof_url ?? ''),
    proofMimeType: proofMimeType(b.payment_proof_url ?? ''),
  }));

  return { ok: true, bookings };
}
