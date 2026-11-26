// @vitest-environment node
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { uploadPaymentProof } from '@/lib/booking/upload-proof';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import type { Booking, JsonDatabase } from '@/lib/db/json-store';

const BOOKING_ID = '00000000-0000-0000-0000-00000000000a';
const CUSTOMER = 'user_clerk_customer';

const store = vi.hoisted(() => {
  const os = process.getBuiltinModule('os');
  const fsModule = process.getBuiltinModule('fs');
  return {
    db: null as unknown as JsonDatabase,
    userId: null as string | null,
    dir: fsModule.mkdtempSync(`${os.tmpdir()}/proof-test-`),
  };
});

vi.mock('@/lib/db/json-store', () => ({
  readDb: () => structuredClone(store.db),
  writeDb: (db: JsonDatabase) => {
    store.db = db;
  },
  UPLOADS_DIR: store.dir,
}));
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: store.userId }) }));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// A real 1x1 PNG, so the content check runs for real.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function form(file: File | null = new File([PNG], 'receipt.png', { type: 'image/png' }), id = BOOKING_ID) {
  const data = new FormData();
  data.append('bookingId', id);
  if (file) data.append('file', file);
  return data;
}

const booking = () => store.db.bookings[0]!;
const storedFiles = () => fs.readdirSync(store.dir);
const expiredBy = (ms: number) => new Date(Date.now() - ms).toISOString();

describe('uploadPaymentProof Server Action', () => {
  beforeAll(() => fs.mkdirSync(store.dir, { recursive: true }));
  afterAll(() => fs.rmSync(store.dir, { recursive: true, force: true }));

  beforeEach(() => {
    vi.clearAllMocks();
    store.userId = CUSTOMER;
    store.db = {
      studios: [],
      studio_schedules: [],
      notification_logs: [],
      bookings: [
        {
          id: BOOKING_ID,
          customer_id: CUSTOMER,
          status: 'awaiting_payment',
          expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          payment_proof_url: null,
        } as Booking,
      ],
    };
  });
  afterEach(() => {
    for (const file of storedFiles()) fs.rmSync(path.join(store.dir, file));
  });

  it('stores a valid receipt, moves the booking to proof_uploaded and notifies the admin', async () => {
    expect(await uploadPaymentProof(form())).toEqual({ ok: true });
    expect(storedFiles()).toHaveLength(1);
    expect(fs.readFileSync(path.join(store.dir, storedFiles()[0]!))).toEqual(PNG);
    expect(booking()).toMatchObject({
      status: 'proof_uploaded',
      expires_at: null,
      payment_proof_url: `/uploads/${storedFiles()[0]}`,
    });
    expect(queueBookingNotification).toHaveBeenCalledWith(BOOKING_ID, 'admin_proof_uploaded');
  });

  it('takes the file type from the content, not the name', async () => {
    await uploadPaymentProof(form(new File([PNG], 'receipt.jpg', { type: 'image/jpeg' })));
    expect(storedFiles()[0]).toMatch(/\.png$/);
  });

  it.each([
    ['a PDF', '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'],
    ['text renamed to .png', 'not an image at all'],
  ])('rejects %s and leaves the booking unchanged', async (_label, content) => {
    const result = await uploadPaymentProof(form(new File([content], 'receipt.png', { type: 'image/png' })));
    expect(result).toEqual({ ok: false, error: 'INVALID_FILE_TYPE' });
    expect(booking().status).toBe('awaiting_payment');
    expect(storedFiles()).toHaveLength(0);
  });

  it('rejects a signed-out caller and a malformed booking id', async () => {
    expect(await uploadPaymentProof(form(undefined, 'bad-id'))).toEqual({ ok: false, error: 'BOOKING_NOT_FOUND' });
    store.userId = null;
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'NOT_AUTHENTICATED' });
  });

  it('rejects a missing, empty or oversized file', async () => {
    expect(await uploadPaymentProof(form(null))).toEqual({ ok: false, error: 'FILE_EMPTY' });
    expect(await uploadPaymentProof(form(new File([], 'e.png')))).toEqual({ ok: false, error: 'FILE_EMPTY' });
    const huge = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.png');
    expect(await uploadPaymentProof(form(huge))).toEqual({ ok: false, error: 'FILE_TOO_LARGE' });
    expect(storedFiles()).toHaveLength(0);
  });

  it("rejects another customer's booking", async () => {
    store.userId = 'someone_else';
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect(storedFiles()).toHaveLength(0);
  });

  it.each([
    ['confirmed', 'BOOKING_NOT_AWAITING_PAYMENT'],
    ['proof_uploaded', 'BOOKING_NOT_AWAITING_PAYMENT'],
    ['expired', 'HOLD_EXPIRED'],
  ] as const)('rejects a %s booking', async (status, error) => {
    booking().status = status;
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error });
    expect(storedFiles()).toHaveLength(0);
  });

  it('rejects an upload after the 60-second grace period', async () => {
    booking().expires_at = expiredBy(70_000);
    expect(await uploadPaymentProof(form())).toEqual({ ok: false, error: 'HOLD_EXPIRED' });
  });

  it('accepts an upload within the 60-second grace period', async () => {
    booking().expires_at = expiredBy(20_000);
    expect(await uploadPaymentProof(form())).toEqual({ ok: true });
  });

  it('keeps one receipt when two uploads race', async () => {
    const results = await Promise.all([uploadPaymentProof(form()), uploadPaymentProof(form())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: 'BOOKING_NOT_AWAITING_PAYMENT' });
    expect(storedFiles()).toHaveLength(1);
  });
});
