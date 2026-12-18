// AI-authored (Claude Code), reels orders (2026-12-18). Same as the top-up receipt route.
import { requireAdmin } from '@/lib/auth/require-admin';
import { isValidReelReceiptLink } from '@/lib/admin/proof-link';
import { PROOF_BUCKET } from '@/lib/booking/proof-id';
import { isUuid } from '@/lib/booking/validation';
import { findReelOrder } from '@/lib/reels/read';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Serves the receipt of one reels order to a signed-in admin holding an unexpired
 * signed link. It takes an order id, never a file path: the path comes from the
 * database. The file passes through the server, so no storage address leaves it.
 */
export async function GET(request: Request, context: { params: Promise<{ orderId: string }> }) {
  const admin = await requireAdmin();
  if (!admin.ok) {
    return new Response(null, { status: admin.error === 'NOT_AUTHENTICATED' ? 401 : 403 });
  }

  const { orderId } = await context.params;
  if (!isUuid(orderId)) return new Response(null, { status: 404 });

  const query = new URL(request.url).searchParams;
  if (!isValidReelReceiptLink(orderId, query.get('expires') ?? '', query.get('signature') ?? '')) {
    return new Response(null, { status: 403 });
  }

  let bytes: ArrayBuffer;
  let mimeType: string;
  try {
    const order = await findReelOrder(orderId);
    if (!order) return new Response(null, { status: 404 });

    const file = await createSupabaseServerClient().storage.from(PROOF_BUCKET).download(order.storagePath);
    if (!file.data) {
      console.error('[reel receipt] could not read the file:', file.error?.message);
      return new Response(null, { status: 404 });
    }
    bytes = await file.data.arrayBuffer();
    // The database allows image types only.
    mimeType = order.mimeType;
  } catch (err) {
    console.error('[reel receipt] failed:', err);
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
