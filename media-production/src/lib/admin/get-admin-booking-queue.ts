'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { listReviewQueue, type QueuedBooking } from '@/lib/db/queries';
import type { TimeRange } from '@/lib/booking/sessions';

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

  let queue: QueuedBooking[];
  try {
    queue = await listReviewQueue();
  } catch (err) {
    console.error('[getAdminBookingQueue] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }

  // The receipt that has waited longest comes first.
  queue.sort((a, b) => a.proof.uploaded_at.localeCompare(b.proof.uploaded_at));

  const bookings: AdminQueueBooking[] = queue.map((b) => ({
    id: b.id,
    referenceCode: b.reference_code,
    customerName: b.customer_name,
    customerEmail: b.customer_email,
    slotStartUtc: b.slot_start_utc,
    sessions: b.sessions,
    slotEndUtc: b.slot_end_utc,
    depositAmountEgp: b.deposit_amount_egp,
    rejectionCount: b.rejection_count,
    proofId: b.proof.id,
    proofUploadedAt: b.proof.uploaded_at,
    proofFileName: b.proof.file_name,
    proofMimeType: b.proof.mime_type,
  }));

  return { ok: true, bookings };
}
