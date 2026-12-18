import { createHmac, timingSafeEqual } from 'crypto';
import { proofFileName } from '@/lib/booking/proof-id';

export const PROOF_LINK_TTL_SECONDS = 15 * 60;

/** The label keeps each kind of signature separate from any other use of the key. */
type LinkKind = 'payment-proof' | 'topup-receipt' | 'reel-receipt';

function sign(kind: LinkKind, subject: string, expires: number): string {
  // A secret the server already holds. Only a signature made with it leaves the server.
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required to sign receipt links');
  return createHmac('sha256', secret).update(`${kind}:${subject}:${expires}`).digest('hex');
}

const query = (kind: LinkKind, subject: string) => {
  const expires = Math.floor(Date.now() / 1000) + PROOF_LINK_TTL_SECONDS;
  return `expires=${expires}&signature=${sign(kind, subject, expires)}`;
};

function isValid(kind: LinkKind, subject: string, expires: string, signature: string): boolean {
  const expiresAt = Number(expires);
  if (!Number.isInteger(expiresAt) || expiresAt * 1000 <= Date.now()) return false;
  const expected = Buffer.from(sign(kind, subject, expiresAt));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** Server only. A private receipt link that stops working after 15 minutes. */
export function createProofLink(storedPath: string): string {
  const fileName = proofFileName(storedPath);
  // The path ends in the image extension and the query follows it.
  return `/api/admin/proofs/${fileName}?${query('payment-proof', fileName)}`;
}

export function isValidProofLink(fileName: string, expires: string, signature: string): boolean {
  return isValid('payment-proof', fileName, expires, signature);
}

/** Server only. Names the request, never the stored file (009). */
export function createTopUpReceiptLink(topupId: string): string {
  return `/api/admin/top-ups/${topupId}/receipt?${query('topup-receipt', topupId)}`;
}

export function isValidTopUpReceiptLink(topupId: string, expires: string, signature: string): boolean {
  return isValid('topup-receipt', topupId, expires, signature);
}

/** Server only. Names the reels order, never the stored file. */
export function createReelReceiptLink(orderId: string): string {
  return `/api/admin/reels/${orderId}/receipt?${query('reel-receipt', orderId)}`;
}

export function isValidReelReceiptLink(orderId: string, expires: string, signature: string): boolean {
  return isValid('reel-receipt', orderId, expires, signature);
}
