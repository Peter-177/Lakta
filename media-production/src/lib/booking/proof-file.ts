import { fileTypeFromBuffer } from 'file-type';

export const MAX_PROOF_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type InspectProofResult =
  | { ok: true; mimeType: string; extension: string }
  | { ok: false; error: 'FILE_EMPTY' | 'FILE_TOO_LARGE' | 'INVALID_FILE_TYPE' };

/**
 * Decides a file's type from its content. The file name and the browser's declared
 * type are never consulted (003 FR-004, FR-005).
 */
export async function inspectProofFile(bytes: Uint8Array): Promise<InspectProofResult> {
  if (bytes.byteLength === 0) return { ok: false, error: 'FILE_EMPTY' };
  if (bytes.byteLength > MAX_PROOF_BYTES) return { ok: false, error: 'FILE_TOO_LARGE' };

  let detected: string | undefined;
  try {
    detected = (await fileTypeFromBuffer(bytes))?.mime;
  } catch {
    detected = undefined;
  }

  const extension = detected ? ALLOWED[detected] : undefined;
  if (!detected || !extension) return { ok: false, error: 'INVALID_FILE_TYPE' };

  return { ok: true, mimeType: detected, extension };
}
