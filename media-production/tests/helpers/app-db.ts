// AI-authored (Claude Code), feature 009.
/**
 * The database the app tests run against. A test file mocks the Supabase client with it:
 *
 *   vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
 */
import { createBookingDb, createArgs, futureHours, reserve, submitProof, type BookingDb } from './booking-db';
import { createFakeSupabase, type FakeSupabase } from './fake-supabase';

export interface AppDb extends BookingDb {
  fake: FakeSupabase;
}

let current: AppDb | undefined;

export const supabaseServerMock = {
  createSupabaseServerClient: () => {
    if (!current) throw new Error('Call createAppDb() before using the Supabase client');
    return current.fake.client;
  },
};

export async function createAppDb(): Promise<AppDb> {
  const bdb = await createBookingDb();
  current = { ...bdb, fake: createFakeSupabase(bdb) };
  return current;
}

/** Moves an unpaid hold's deadline into the past. `created_at` must stay before it. */
export async function ageHold(app: AppDb, bookingId: string, secondsAgo: number) {
  await app.db.query(
    `UPDATE bookings SET created_at = now() - make_interval(secs => $2) - interval '13 hours',
                         expires_at = now() - make_interval(secs => $2)
     WHERE id = $1`,
    [bookingId, secondsAgo],
  );
}

/** A confirmed booking whose receipt was uploaded and approved. */
export async function confirmedBooking(app: AppDb, customerId: string, hourStarts = futureHours()) {
  const created = await reserve(app, customerId, hourStarts);
  const proof = await submitProof(app, created.booking_id, customerId);
  await app.rpc('booking_confirm', {
    p_booking_id: created.booking_id,
    p_admin_id: 'admin_1',
    p_proof_id: proof.proof_id,
  });
  return { bookingId: created.booking_id, proofId: proof.proof_id };
}

export { createArgs, futureHours, reserve, submitProof };
