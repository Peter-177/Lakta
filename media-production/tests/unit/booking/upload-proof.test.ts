// @vitest-environment node
// AI-authored (Claude Code), feature 009.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadPaymentProof } from '@/lib/booking/upload-proof';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { PROOF_FILE_PATTERN } from '@/lib/booking/proof-id';
import { ageHold, createAppDb, reserve, type AppDb } from '../../helpers/app-db';

const CUSTOMER = 'user_clerk_customer';
const person = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({ auth: async () => ({ userId: person.userId }) }));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// A real 1x1 PNG, so the content check runs for real.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let app: AppDb;
let bookingId: string;

function form(file: File | null = new File([PNG], 'receipt.png', { type: 'image/png' }), id = bookingId) {
  const data = new FormData();
  data.append('bookingId', id);
  if (file) data.append('file', file);
  return data;
}

const booking = () =>
  app.row<{ status: string; expires_at: string | null; current_proof_id: string | null }>(
    'SELECT status, expires_at, current_proof_id FROM bookings WHERE id = $1',
    [bookingId],
  );
const storedPaths = () => [...app.fake.files.keys()];
const proofRows = async () =>
  (await app.db.query<Record<string, unknown>>('SELECT * FROM payment_proofs')).rows;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  person.userId = CUSTOMER;
  bookingId = (await reserve(app, CUSTOMER)).booking_id;
});

describe('uploadPaymentProof Server Action', () => {
  it('stores a valid receipt privately, moves the booking to proof_uploaded and notifies the admin', async () => {
    expect(await uploadPaymentProof(form())).toEqual({ ok: true });

    const [proof] = await proofRows();
    expect(storedPaths()).toEqual([`payment-proofs/${proof!.storage_path}`]);
    const [folder, fileName] = String(proof!.storage_path).split('/');
    expect(folder).toBe(bookingId);
    expect(fileName).toMatch(PROOF_FILE_PATTERN);
    expect(proof).toMatchObject({
      file_name: fileName,
      mime_type: 'image/png',
      file_size_bytes: PNG.byteLength,
      uploaded_by: CUSTOMER,
    });
    expect(app.fake.files.get(storedPaths()[0]!)).toEqual({ bytes: PNG, contentType: 'image/png' });
    expect(await booking()).toMatchObject({ status: 'proof_uploaded', current_proof_id: proof!.id });
    expect(queueBookingNotification).toHaveBeenCalledWith(bookingId, 'admin_proof_uploaded');
  });

  it('takes the file type from the content, not the name', async () => {
    await uploadPaymentProof(form(new File([PNG], 'receipt.jpg', { type: 'image/jpeg' })));
    expect(storedPaths()[0]).toMatch(/\.png$/);
  });

  it.each([
    ['a PDF', '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'],
    ['text renamed to .png', 'not an image at all'],
  ])('rejects %s and leaves the booking unchanged', async (_label, content) => {
    const result = await uploadPaymentProof(form(new File([content], 'receipt.png', { type: 'image/png' })));
    expect(result).toEqual({ ok: false, error: 'INVALID_FILE_TYPE' });
    expect((await booking()).status).toBe('awaiting_payment');
    expect(storedPaths()).toHaveLength(0);
  });

  it('rejects a signed-out caller and a malformed booking id', async () => {
    expect(await uploadPaymentProof(form(undefined, 'bad-id'))).toEqual({ ok: false, error: 'BOOKING_NOT_FOUND' });
    person.userId = null;
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'NOT_AUTHENTICATED' });
  });

  it('rejects a missing, empty or oversized file', async () => {
    expect(await uploadPaymentProof(form(null))).toEqual({ ok: false, error: 'FILE_EMPTY' });
    expect(await uploadPaymentProof(form(new File([], 'e.png')))).toEqual({ ok: false, error: 'FILE_EMPTY' });
    const huge = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.png');
    expect(await uploadPaymentProof(form(huge))).toEqual({ ok: false, error: 'FILE_TOO_LARGE' });
    expect(storedPaths()).toHaveLength(0);
  });

  it("rejects another customer's booking", async () => {
    person.userId = 'someone_else';
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect(storedPaths()).toHaveLength(0);
  });

  it.each([
    ['confirmed', 'BOOKING_NOT_AWAITING_PAYMENT'],
    ['proof_uploaded', 'BOOKING_NOT_AWAITING_PAYMENT'],
    ['expired', 'HOLD_EXPIRED'],
  ])('rejects a %s booking', async (status, error) => {
    await app.db.query('UPDATE bookings SET status = $2 WHERE id = $1', [bookingId, status]);
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error });
    expect(storedPaths()).toHaveLength(0);
  });

  it('rejects an upload after the 60-second grace period', async () => {
    await ageHold(app, bookingId, 70);
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'HOLD_EXPIRED' });
    expect(storedPaths()).toHaveLength(0);
  });

  it('accepts an upload within the 60-second grace period', async () => {
    await ageHold(app, bookingId, 20);
    expect(await uploadPaymentProof(form())).toEqual({ ok: true });
  });

  it('keeps one receipt when two uploads race', async () => {
    const results = await Promise.all([uploadPaymentProof(form()), uploadPaymentProof(form())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: 'BOOKING_NOT_AWAITING_PAYMENT' });
    expect(storedPaths()).toHaveLength(1);
    expect(await proofRows()).toHaveLength(1);
  });

  it('stays uploaded when the email fails', async () => {
    vi.mocked(queueBookingNotification).mockRejectedValueOnce(new Error('mail down'));
    expect(await uploadPaymentProof(form())).toEqual({ ok: true });
  });
});

describe('uploadPaymentProof when storage or the database fails', () => {
  it('reports a storage error and changes nothing', async () => {
    app.fake.failNext('storage:upload');
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'STORAGE_ERROR' });
    expect((await booking()).status).toBe('awaiting_payment');
    expect(await proofRows()).toHaveLength(0);
  });

  it('removes the file when the database never got the request', async () => {
    app.fake.failNext('rpc:booking_submit_proof');
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'INTERNAL' });
    expect(storedPaths()).toHaveLength(0);
    expect((await booking()).status).toBe('awaiting_payment');
  });

  it('keeps the file and succeeds when only the answer was lost', async () => {
    app.fake.failNext('rpc:booking_submit_proof', { after: true });
    expect(await uploadPaymentProof(form())).toEqual({ ok: true });
    expect(storedPaths()).toHaveLength(1);
    expect((await booking()).status).toBe('proof_uploaded');
  });

  it('keeps the file when it cannot check whether the receipt was saved', async () => {
    app.fake.failNext('rpc:booking_submit_proof', { after: true });
    app.fake.failNext('select:payment_proofs');
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'INTERNAL' });
    expect(storedPaths()).toHaveLength(1);
  });

  it('stores nothing when the booking cannot be read', async () => {
    app.fake.settings.down = true;
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'INTERNAL' });
    expect(storedPaths()).toHaveLength(0);
  });
});
