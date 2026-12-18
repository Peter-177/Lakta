'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { findBooking, listAuditLog, listProofs } from '@/lib/db/queries';
import type { TimeRange } from '@/lib/booking/sessions';
import { cancellationAmountsOf, paidFromBalanceOf, type CancellationAmounts } from '@/lib/db/types';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { createProofLink } from './proof-link';

export interface ProofRecord {
  id: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  isCurrent: boolean;
  viewUrl: string;
}

export interface AuditLogEntry {
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminBookingDetailData {
  id: string;
  status: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  slotStartUtc: string;
  sessions: TimeRange[];
  slotEndUtc: string;
  depositAmountEgp: number;
  /** Set when the booking is an hours package: then the amount is its whole price. */
  packageCode?: string | null;
  /** Null for a booking paid by receipt. */
  paidFromBalanceEgp: number | null;
  /** Set once a balance booking is cancelled. */
  balanceCancellation: CancellationAmounts | null;
  rejectionCount: number;
  lastRejectionReason: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  currentProofId: string | null;
  currentProofSignedUrl: string | null;
  proofHistory: ProofRecord[];
  auditLog: AuditLogEntry[];
}

export type GetAdminBookingDetailResult =
  | { ok: true; booking: AdminBookingDetailData }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'NOT_FOUND' | 'INTERNAL' };

export async function getAdminBookingDetail(input: {
  bookingId: string;
}): Promise<GetAdminBookingDetailResult> {
  if (!(await requireAdmin()).ok) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  try {
    await releaseExpiredHolds();
    const b = await findBooking(input.bookingId);
    if (!b) return { ok: false, error: 'NOT_FOUND' };

    const proofHistory: ProofRecord[] = (await listProofs(b.id)).map((proof) => ({
      id: proof.id,
      storagePath: proof.storage_path,
      fileName: proof.file_name,
      mimeType: proof.mime_type,
      fileSizeBytes: proof.file_size_bytes,
      uploadedAt: proof.uploaded_at,
      isCurrent: proof.id === b.current_proof_id,
      viewUrl: createProofLink(proof.storage_path),
    }));
    const current = proofHistory.find((p) => p.isCurrent);
    const auditLog = await listAuditLog(b.id);

    return {
      ok: true,
      booking: {
        id: b.id,
        status: b.status,
        customerId: b.customer_id,
        customerName: b.customer_name,
        customerEmail: b.customer_email,
        customerPhone: b.customer_phone,
        slotStartUtc: b.slot_start_utc,
        sessions: b.sessions,
        slotEndUtc: b.slot_end_utc,
        depositAmountEgp: b.deposit_amount_egp,
        packageCode: b.package_code ?? null,
        paidFromBalanceEgp: paidFromBalanceOf(b),
        balanceCancellation: cancellationAmountsOf(b),
        rejectionCount: b.rejection_count,
        lastRejectionReason: b.last_rejection_reason,
        confirmedAt: b.confirmed_at,
        confirmedBy: b.confirmed_by,
        currentProofId: b.current_proof_id,
        currentProofSignedUrl: current?.viewUrl ?? null,
        proofHistory,
        auditLog: auditLog.map((entry) => ({
          id: entry.id,
          actorType: entry.actor_type,
          actorId: entry.actor_id,
          action: entry.action,
          metadata: entry.metadata,
          createdAt: entry.created_at,
        })),
      },
    };
  } catch (err) {
    console.error('[getAdminBookingDetail] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
