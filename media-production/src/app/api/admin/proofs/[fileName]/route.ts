import { requireAdmin } from '@/lib/auth/require-admin';
import { isValidProofLink } from '@/lib/admin/proof-link';
import { PROOF_BUCKET, PROOF_FILE_PATTERN, proofMimeType, proofStoragePath } from '@/lib/booking/proof-id';
import { findProofByStoragePath } from '@/lib/db/queries';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Serves one receipt to a signed-in admin holding an unexpired signed link. The file
 * is passed through the server, so no storage address ever reaches the browser and
 * every request is checked.
 */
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

  const storagePath = proofStoragePath(fileName);
  let bytes: ArrayBuffer;
  try {
    if (!(await findProofByStoragePath(storagePath))) return new Response(null, { status: 404 });

    const file = await createSupabaseServerClient().storage.from(PROOF_BUCKET).download(storagePath);
    if (!file.data) {
      console.error('[receipt] could not read the file:', file.error?.message);
      return new Response(null, { status: 404 });
    }
    bytes = await file.data.arrayBuffer();
  } catch (err) {
    console.error('[receipt] failed:', err);
    return new Response(null, { status: 500 });
  }

  return new Response(bytes, {
    headers: {
      'Content-Type': proofMimeType(fileName),
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
