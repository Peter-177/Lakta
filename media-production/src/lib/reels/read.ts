// AI-authored (Claude Code), reels orders (2026-12-18). Server only.
import { isUuid } from '@/lib/booking/validation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export type ReelOrderStatus = 'pending' | 'confirmed' | 'rejected';

export interface ReelOrder {
  id: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string;
  packageCode: string;
  priceEgp: number;
  notes: string | null;
  status: ReelOrderStatus;
  storagePath: string;
  mimeType: string;
  rejectionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface Row {
  id: string;
  customer_id: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string;
  package_code: string;
  price_egp: number;
  notes: string | null;
  status: ReelOrderStatus;
  storage_path: string;
  mime_type: string;
  rejection_reason: string | null;
  decided_at: string | null;
  created_at: string;
}

const iso = (value: string | null) => (value ? new Date(value).toISOString() : null);

const toOrder = (r: Row): ReelOrder => ({
  id: r.id,
  customerId: r.customer_id,
  customerName: r.customer_name,
  customerEmail: r.customer_email,
  customerPhone: r.customer_phone,
  packageCode: r.package_code,
  priceEgp: Number(r.price_egp),
  notes: r.notes,
  status: r.status,
  storagePath: r.storage_path,
  mimeType: r.mime_type,
  rejectionReason: r.rejection_reason,
  decidedAt: iso(r.decided_at),
  createdAt: iso(r.created_at)!,
});

/** A failed read throws: never shown as "no orders". */
function rows(what: string, response: { data: unknown; error: { message: string } | null }): Row[] {
  if (response.error) throw new Error(`[db] ${what} failed: ${response.error.message}`);
  return (response.data as Row[] | null) ?? [];
}

const table = () => createSupabaseServerClient().from('reel_orders');

/** The customer's own orders, newest first. */
export async function listMyReelOrders(customerId: string): Promise<ReelOrder[]> {
  const response = await table().select('*').eq('customer_id', customerId).order('created_at', { ascending: false }).limit(50);
  return rows('reading reels orders', response).map(toOrder);
}

/** For the admin: every waiting order (oldest first), then the latest decisions. */
export async function listReelOrdersForAdmin(): Promise<{ pending: ReelOrder[]; decided: ReelOrder[] }> {
  const [pending, decided] = await Promise.all([
    table().select('*').eq('status', 'pending').order('created_at', { ascending: true }),
    table().select('*').neq('status', 'pending').order('decided_at', { ascending: false }).limit(20),
  ]);
  return {
    pending: rows('reading waiting reels orders', pending).map(toOrder),
    decided: rows('reading decided reels orders', decided).map(toOrder),
  };
}

export async function findReelOrder(orderId: string): Promise<ReelOrder | null> {
  if (!isUuid(orderId)) return null;
  const response = await table().select('*').eq('id', orderId).limit(1);
  return rows('reading a reels order', response).map(toOrder)[0] ?? null;
}

export async function findReelOrderByStoragePath(storagePath: string): Promise<ReelOrder | null> {
  const response = await table().select('*').eq('storage_path', storagePath).limit(1);
  return rows('reading a reels order', response).map(toOrder)[0] ?? null;
}
