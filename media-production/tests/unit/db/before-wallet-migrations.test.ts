// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/**
 * The owner applies 011 and 012 to the shared database by hand, after the program
 * changes. Until then the site's existing features must keep working on 001 to 010.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findBooking, findStudio, listDueNotifications } from '@/lib/db/queries';
import { sendNotification } from '@/lib/email/send-notification';
import { STUDIO_ID } from '../../helpers/booking-db';
import { createAppDb, futureHours, reserve, type AppDb } from '../../helpers/app-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
  for (const file of ['012_wallet_notifications_rollback.sql', '011_wallet_rollback.sql']) {
    await app.db.exec(readFileSync(join(process.cwd(), 'supabase', 'rollbacks', file), 'utf-8'));
  }
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('on a database without the wallet migrations', () => {
  it('still reads the studio and bookings', async () => {
    const created = await reserve(app, 'user_a');

    expect(await findStudio(STUDIO_ID)).toMatchObject({ name: 'Lakta Media Production' });
    expect(await findBooking(created.booking_id)).toMatchObject({
      status: 'awaiting_payment', payment_method: 'receipt', total_paid_egp: null,
    });
  });

  it('still records booking emails and their retries', async () => {
    const created = await reserve(app, 'user_b', futureHours(6));
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('EMAIL_OVERRIDE_RECIPIENT', '');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await sendNotification({
      type: 'customer_confirmed', bookingId: created.booking_id, customerEmail: 'a@test.com',
      customerName: 'A', customerLocale: 'en', slotStartUtc: new Date().toISOString(),
    });

    const due = await listDueNotifications(new Date(Date.now() + 3_600_000).toISOString());
    expect(due).toMatchObject([{ booking_id: created.booking_id, status: 'failed', is_retry_eligible: true }]);
  });
});
