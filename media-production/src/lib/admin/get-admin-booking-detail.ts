'use server';

import { statSync } from 'fs';
import path from 'path';
import { requireAdmin } from '@/lib/auth/require-admin';
import { readDb, UPLOADS_DIR } from '@/lib/db/json-store';
import { bookingSessions, type TimeRange } from '@/lib/booking/sessions';
import { getProofId, proofFileName, proofMimeType } from '@/lib/booking/proof-id';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { createProofLink } from './proof-link';

function fileSize(storedPath: string): number {
  try {
    return statSync(path.join(UPLOADS_DIR, proofFileName(storedPath))).size;
  } catch {
    return 0;
  }
}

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
  referenceCode: string | null;
  status: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  slotStartUtc: string;
  sessions: TimeRange[];
  slotEndUtc: string;
  depositAmountEgp: number;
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

  releaseExpiredHolds();
  const db = readDb();
  const b = db.bookings.find((item) => item.id === input.bookingId);
  if (!b) return { ok: false, error: 'NOT_FOUND' };

  const toRecord = (url: string, uploadedAt: string, isCurrent: boolean): ProofRecord => ({
    id: getProofId(url) ?? url,
    storagePath: url,
    fileName: proofFileName(url),
    mimeType: proofMimeType(url),
    fileSizeBytes: fileSize(url),
    uploadedAt,
    isCurrent,
    viewUrl: createProofLink(url),
  });

  const proofHistory: ProofRecord[] = [
    ...(b.payment_proof_url
      ? [toRecord(b.payment_proof_url, b.payment_proof_uploaded_at || b.updated_at, true)]
      : []),
    ...[...(b.proof_history ?? [])]
      .reverse()
      .map((p) => toRecord(p.url, p.uploaded_at || p.rejected_at, false)),
  ];
  const current = proofHistory.find((p) => p.isCurrent);

  return {
    ok: true,
    booking: {
      id: b.id,
      referenceCode: b.reference_code,
      status: b.status,
      customerName: b.customer_name,
      customerEmail: b.customer_email ?? null,
      customerPhone: b.customer_phone,
      slotStartUtc: b.slot_start_utc,
      sessions: bookingSessions(b),
      slotEndUtc: b.slot_end_utc,
      depositAmountEgp: b.deposit_amount_egp,
      rejectionCount: b.rejection_count,
      lastRejectionReason: b.last_rejection_reason,
      confirmedAt: b.confirmed_at,
      confirmedBy: b.confirmed_by ?? null,
      currentProofId: getProofId(b.payment_proof_url),
      currentProofSignedUrl: current?.viewUrl ?? null,
      proofHistory,
      auditLog: (b.audit_log ?? []).map((entry) => ({
        id: entry.id,
        actorType: entry.actor_type,
        actorId: entry.actor_id,
        action: entry.action,
        metadata: entry.reason ? { reason: entry.reason } : null,
        createdAt: entry.created_at,
      })),
    },
  };
}
