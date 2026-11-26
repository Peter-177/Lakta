const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** The private bucket that holds receipts (migrations 003 and 007). */
export const PROOF_BUCKET = 'payment-proofs';

/** Receipts are named `<bookingId>-<random uuid>.<ext>`. */
export const PROOF_FILE_PATTERN = new RegExp(`^${UUID}-${UUID}\\.(jpg|png|webp)$`, 'i');

/** Where a receipt with this file name is kept: in a folder named after its booking. */
export const proofStoragePath = (fileName: string) => `${fileName.slice(0, 36)}/${fileName}`;

export function proofFileName(storedPath: string): string {
  return storedPath.split('/').pop() ?? '';
}

export function proofMimeType(storedPath: string): string {
  if (storedPath.endsWith('.png')) return 'image/png';
  if (storedPath.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}
