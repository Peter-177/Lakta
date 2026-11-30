// AI-authored (Claude Code), feature 009.
import { requireAdmin } from '@/lib/auth/require-admin';
import { isValidTopUpReceiptLink } from '@/lib/admin/proof-link';
import { PROOF_BUCKET } from '@/lib/booking/proof-id';
import { isUuid } from '@/lib/booking/validation';
import { findTopupById } from '@/lib/db/queries';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Serves the receipt of one top-up request to a signed-in admin holding an unexpired
 * signed link. It takes a request id, never a file path: the path comes from the
 * database. The file passes through the server, so no storage address leaves it.
 */
export async function GET(request: Request, context: { params: Promise<{ topupId: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) {
    return new Response(null, { status: admin.error === 'NOT_AUTHENTICATED' ? 401 : 403 });
  }

  const { topupId } = await context.params;
  if (!isUuid(topupId)) return new Response(null, { status: 404 });

  const query = new URL(request.url).searchParams;
  if (!isValidTopUpReceiptLink(topupId, query.get('expires') ?? '', query.get('signature') ?? '')) {
    return new Response(null, { status: 403 });
  }

  let bytes: ArrayBuffer;
  let mimeType: string;
  try {
    const topup = await findTopupById(topupId);
    if (!topup) return new Response(null, { status: 404 });

    const file = await createSupabaseServerClient().storage.from(PROOF_BUCKET).download(topup.storage_path);
    if (!file.data) {
      console.error('[top-up receipt] could not read the file:', file.error?.message);
      return new Response(null, { status: 404 });
    }
    bytes = await file.data.arrayBuffer();
    // The database allows image types only.
    mimeType = topup.mime_type;
  } catch (err) {
    console.error('[top-up receipt] failed:', err);
    return new Response(null, { status: 500 });
  }

  return new Response(bytes, {
    headers: {
      'Content-Type': mimeType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
