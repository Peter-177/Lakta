const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Stored receipts are named `<bookingId>-<proofId>.<ext>`. */
export const PROOF_FILE_PATTERN = new RegExp(`^${UUID}-(${UUID})\\.(jpg|png|webp)$`, 'i');

export function proofFileName(storedPath: string): string {
  return storedPath.split('/').pop() ?? '';
}

/** Identifies one upload, so a decision can be tied to the receipt the admin reviewed. */
export function getProofId(storedPath: string | null | undefined): string | null {
  if (!storedPath) return null;
  return PROOF_FILE_PATTERN.exec(proofFileName(storedPath))?.[1] ?? null;
}

export function proofMimeType(storedPath: string): string {
  if (storedPath.endsWith('.png')) return 'image/png';
  if (storedPath.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}
