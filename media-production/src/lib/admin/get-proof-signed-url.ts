'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { readDb } from '@/lib/db/json-store';
import { getProofId } from '@/lib/booking/proof-id';
import { createProofLink, PROOF_LINK_TTL_SECONDS } from './proof-link';

export type GetProofSignedUrlResult =
  | { ok: true; signedUrl: string; expiresInSeconds: number }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'NOT_FOUND' | 'STORAGE_ERROR' };

export async function getProofSignedUrl(input: {
  proofId: string;
}): Promise<GetProofSignedUrlResult> {
  if (!(await requireAdmin()).ok) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  const storedPath = readDb()
    .bookings.flatMap((b) => [b.payment_proof_url, ...(b.proof_history ?? []).map((p) => p.url)])
    .find((url) => url && getProofId(url) === input.proofId);

  if (!storedPath) return { ok: false, error: 'NOT_FOUND' };

  return { ok: true, signedUrl: createProofLink(storedPath), expiresInSeconds: PROOF_LINK_TTL_SECONDS };
}
