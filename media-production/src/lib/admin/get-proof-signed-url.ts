'use server';

import { requireAdmin } from '@/lib/auth/require-admin';
import { findProofById } from '@/lib/db/queries';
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

  try {
    const proof = await findProofById(input.proofId);
    if (!proof) return { ok: false, error: 'NOT_FOUND' };

    return {
      ok: true,
      signedUrl: createProofLink(proof.storage_path),
      expiresInSeconds: PROOF_LINK_TTL_SECONDS,
    };
  } catch (err) {
    console.error('[getProofSignedUrl] failed:', err);
    return { ok: false, error: 'STORAGE_ERROR' };
  }
}
