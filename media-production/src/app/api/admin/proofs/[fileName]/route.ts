import { readFile } from 'fs/promises';
import path from 'path';
import { requireAdmin } from '@/lib/auth/require-admin';
import { isValidProofLink } from '@/lib/admin/proof-link';
import { PROOF_FILE_PATTERN, proofFileName, proofMimeType } from '@/lib/booking/proof-id';
import { readDb, UPLOADS_DIR } from '@/lib/db/json-store';

/** Serves one receipt to a signed-in admin holding an unexpired signed link. */
export async function GET(request: Request, context: { params: Promise<{ fileName: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) {
    return new Response(null, { status: admin.error === 'NOT_AUTHENTICATED' ? 401 : 403 });
  }

  const { fileName } = await context.params;
  // The strict name pattern also rules out path traversal.
  if (!PROOF_FILE_PATTERN.test(fileName)) return new Response(null, { status: 404 });

  const query = new URL(request.url).searchParams;
  if (!isValidProofLink(fileName, query.get('expires') ?? '', query.get('signature') ?? '')) {
    return new Response(null, { status: 403 });
  }

  const known = readDb().bookings.some((b) =>
    [b.payment_proof_url, ...(b.proof_history ?? []).map((p) => p.url)].some(
      (url) => url && proofFileName(url) === fileName,
    ),
  );
  if (!known) return new Response(null, { status: 404 });

  let bytes: Buffer;
  try {
    bytes = await readFile(path.join(UPLOADS_DIR, fileName));
  } catch {
    return new Response(null, { status: 404 });
  }

  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': proofMimeType(fileName),
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
