// AI-authored (Claude Code), reels orders (2026-12-18).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideReelOrder, submitReelOrder } from '@/lib/reels/actions';
import * as rpc from '@/lib/booking/rpc';
import * as read from '@/lib/reels/read';

const state = vi.hoisted(() => ({
  signedIn: true,
  admin: true,
  upload: vi.fn(async () => ({ error: null })),
  remove: vi.fn(async () => ({ error: null })),
}));

vi.mock('@/lib/auth/session', () => ({
  currentUser: async () =>
    state.signedIn
      ? { id: 'user_a', firstName: 'Mona', lastName: null, emailAddresses: [], primaryEmailAddress: { emailAddress: 'mona@example.com' }, primaryPhoneNumber: null, publicMetadata: {} }
      : null,
}));
vi.mock('@/lib/auth/require-admin', () => ({
  requireAdmin: async () => (state.admin ? { ok: true, userId: 'admin_1' } : { ok: false, error: 'NOT_AUTHORIZED' }),
}));
vi.mock('@/lib/booking/rpc', () => ({ callBookingFunction: vi.fn() }));
vi.mock('@/lib/reels/read', () => ({ findReelOrderByStoragePath: vi.fn() }));
vi.mock('@/lib/booking/proof-file', () => ({
  MAX_PROOF_BYTES: 10 * 1024 * 1024,
  inspectProofFile: async () => ({ ok: true, mimeType: 'image/png', extension: 'png' }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () => ({ storage: { from: () => ({ upload: state.upload, remove: state.remove }) } }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const form = (fields: Record<string, string> = {}) => {
  const data = new FormData();
  const all = { package: 'reels-viral-2', phone: '01012345678', notes: 'idea', locale: 'ar', ...fields };
  for (const [key, value] of Object.entries(all)) data.append(key, value);
  data.append('file', new File([new Uint8Array([1, 2, 3])], 'r.png', { type: 'image/png' }));
  return data;
};

beforeEach(() => {
  state.signedIn = true;
  state.admin = true;
  state.upload.mockClear();
  state.remove.mockClear();
  vi.mocked(rpc.callBookingFunction).mockReset();
  vi.mocked(read.findReelOrderByStoragePath).mockReset();
});

describe('submitReelOrder', () => {
  it('stores the receipt and orders the package by its name, never with a price', async () => {
    vi.mocked(rpc.callBookingFunction).mockResolvedValue({ ok: true, order_id: 'o1' } as never);
    expect(await submitReelOrder(form())).toEqual({ ok: true });

    const [name, args] = vi.mocked(rpc.callBookingFunction).mock.calls[0]!;
    expect(name).toBe('reel_order_create');
    expect(args).toMatchObject({ p_customer_id: 'user_a', p_package_code: 'reels-viral-2', p_customer_phone: '01012345678', p_notes: 'idea' });
    expect(JSON.stringify(args)).not.toMatch(/price|1300/);
    expect((args as { p_storage_path: string }).p_storage_path).toMatch(/^reels\/[0-9a-f-]+\.png$/);
  });

  it.each([
    ['a visitor', { signedIn: false }, {}, 'NOT_AUTHENTICATED'],
    ['an hours package', {}, { package: 'hours-vip-5' }, 'PACKAGE_NOT_FOUND'],
    ['no phone', {}, { phone: '' }, 'MISSING_PHONE'],
    ['a long note', {}, { notes: 'x'.repeat(1001) }, 'NOTES_TOO_LONG'],
  ])('refuses %s before storing anything', async (_case, who, fields, error) => {
    Object.assign(state, who);
    expect(await submitReelOrder(form(fields))).toEqual({ ok: false, error });
    expect(state.upload).not.toHaveBeenCalled();
  });

  it('removes the stored receipt when the database refuses the order', async () => {
    vi.mocked(rpc.callBookingFunction).mockResolvedValue({ ok: false, error: 'ORDER_PENDING' } as never);
    expect(await submitReelOrder(form())).toEqual({ ok: false, error: 'ORDER_PENDING' });
    expect(state.remove).toHaveBeenCalledTimes(1);
  });

  it('keeps the receipt when the answer was lost but the order was saved', async () => {
    vi.mocked(rpc.callBookingFunction).mockResolvedValue({ ok: false, error: 'INTERNAL' } as never);
    vi.mocked(read.findReelOrderByStoragePath).mockResolvedValue({ id: 'o1' } as never);
    expect(await submitReelOrder(form())).toEqual({ ok: true });
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('keeps the receipt when it cannot tell whether the order was saved', async () => {
    vi.mocked(rpc.callBookingFunction).mockResolvedValue({ ok: false, error: 'INTERNAL' } as never);
    vi.mocked(read.findReelOrderByStoragePath).mockRejectedValue(new Error('down'));
    expect(await submitReelOrder(form())).toEqual({ ok: false, error: 'INTERNAL' });
    expect(state.remove).not.toHaveBeenCalled();
  });
});

describe('decideReelOrder', () => {
  it('is for admins only', async () => {
    state.admin = false;
    expect(await decideReelOrder({ orderId: 'o1', decision: 'confirmed' })).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect(rpc.callBookingFunction).not.toHaveBeenCalled();
  });

  it('needs a reason to reject, and sends the admin as the one who decided', async () => {
    expect(await decideReelOrder({ orderId: 'o1', decision: 'rejected', reason: '  ' })).toEqual({ ok: false, error: 'REASON_REQUIRED' });
    vi.mocked(rpc.callBookingFunction).mockResolvedValue({ ok: true } as never);
    expect(await decideReelOrder({ orderId: 'o1', decision: 'rejected', reason: ' Wrong amount ' })).toEqual({ ok: true });
    expect(vi.mocked(rpc.callBookingFunction).mock.calls[0]).toEqual([
      'reel_order_decide', { p_order_id: 'o1', p_admin_id: 'admin_1', p_decision: 'rejected', p_reason: 'Wrong amount' },
    ]);
  });
});
