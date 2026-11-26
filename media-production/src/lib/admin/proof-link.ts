import { createHmac, timingSafeEqual } from 'crypto';
import { proofFileName } from '@/lib/booking/proof-id';

export const PROOF_LINK_TTL_SECONDS = 15 * 60;

function sign(fileName: string, expires: number): string {
  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) throw new Error('CLERK_SECRET_KEY is required to sign receipt links');
  // The label keeps these signatures separate from any other use of the key.
  return createHmac('sha256', secret).update(`payment-proof:${fileName}:${expires}`).digest('hex');
}

/** Server only. A private receipt link that stops working after 15 minutes. */
export function createProofLink(storedPath: string): string {
  const fileName = proofFileName(storedPath);
  const expires = Math.floor(Date.now() / 1000) + PROOF_LINK_TTL_SECONDS;
  // The path ends in the image extension and the query follows it.
  return `/api/admin/proofs/${fileName}?expires=${expires}&signature=${sign(fileName, expires)}`;
}

export function isValidProofLink(fileName: string, expires: string, signature: string): boolean {
  const expiresAt = Number(expires);
  if (!Number.isInteger(expiresAt) || expiresAt * 1000 <= Date.now()) return false;
  const expected = Buffer.from(sign(fileName, expiresAt));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
