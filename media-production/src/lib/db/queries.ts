// AI-authored (Claude Code), feature 009.
/**
 * Every server-side read. SERVER ONLY: it uses the service role key.
 *
 * A read that fails throws. It never returns empty data instead, so a page cannot
 * show taken hours as free or hide a booking. Callers check who may see the result.
 */
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { TimeRange } from '@/lib/booking/sessions';
import { isUuid } from '@/lib/booking/validation';
import type {
  AuditEntry,
  Booking,
  BookingStatus,
  NotificationLog,
  PaymentProof,
  PendingRefundRecord,
  Studio,
} from './types';

/** Supabase returns at most this many rows for one request. */
const PAGE_SIZE = 1000;

interface Response<T> {
  data: T | null;
  error: { code?: string; message: string } | null;
  count?: number | null;
}

function checked<T>(what: string, response: Response<T>): Response<T> {
  if (response.error) {
    throw new Error(`[db] ${what} failed: ${response.error.code ?? ''} ${response.error.message}`);
  }
  return response;
}

/** Reads every page. `page` must apply a stable order and ask for an exact count. */
async function readAll<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<unknown>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const response = checked(
      what,
      (await page(rows.length, rows.length + PAGE_SIZE - 1)) as Response<T[]>,
    );
    const batch = response.data ?? [];
    rows.push(...batch);
    if (batch.length === 0 || rows.length >= (response.count ?? 0)) return rows;
  }
}

const iso = (value: string) => new Date(value).toISOString();
const isoOrNull = (value: string | null) => (value === null ? null : iso(value));

const BOOKING_COLUMNS = '*, booking_sessions(start_utc, end_utc)';

type BookingRow = Omit<Booking, 'sessions'> & {
  booking_sessions: { start_utc: string; end_utc: string }[];
};

function toBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    studio_id: row.studio_id,
    customer_id: row.customer_id,
    customer_name: row.customer_name,
    customer_email: row.customer_email,
    customer_phone: row.customer_phone,
    customer_locale: row.customer_locale === 'en' ? 'en' : 'ar',
    slot_start_utc: iso(row.slot_start_utc),
    slot_end_utc: iso(row.slot_end_utc),
    sessions: row.booking_sessions
      .map((s) => ({ startUtc: iso(s.start_utc), endUtc: iso(s.end_utc) }))
      .sort((a, b) => a.startUtc.localeCompare(b.startUtc)),
    status: row.status,
    deposit_amount_egp: Number(row.deposit_amount_egp),
    reference_code: row.reference_code,
    rejection_count: row.rejection_count,
    last_rejection_reason: row.last_rejection_reason,
    last_rejection_at: isoOrNull(row.last_rejection_at),
    expires_at: isoOrNull(row.expires_at),
    free_cancellation_deadline_utc: isoOrNull(row.free_cancellation_deadline_utc),
    confirmed_at: isoOrNull(row.confirmed_at),
    confirmed_by: row.confirmed_by,
    current_proof_id: row.current_proof_id,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

const toProof = (row: PaymentProof): PaymentProof => ({
  id: row.id,
  booking_id: row.booking_id,
  storage_path: row.storage_path,
  file_name: row.file_name,
  mime_type: row.mime_type,
  file_size_bytes: row.file_size_bytes,
  uploaded_at: iso(row.uploaded_at),
});

export async function findStudio(studioId: string): Promise<Studio | null> {
  if (!isUuid(studioId)) return null;
  const response = await createSupabaseServerClient()
    .from('studios')
    .select('id, name, instapay_destination, instapay_account_holder, instapay_mobile')
    .eq('id', studioId)
    .maybeSingle();
  return checked('reading the studio', response as Response<Studio>).data;
}

/** Days of the week, 0 = Sunday, on which the studio is closed. */
export async function listClosedWeekdays(studioId: string): Promise<number[]> {
  const response = await createSupabaseServerClient()
    .from('studio_schedules')
    .select('day_of_week')
    .eq('studio_id', studioId)
    .eq('is_active', false);
  const rows = checked('reading the schedule', response as Response<{ day_of_week: number }[]>).data;
  return (rows ?? []).map((row) => row.day_of_week);
}

export async function findBooking(bookingId: string): Promise<Booking | null> {
  if (!isUuid(bookingId)) return null;
  const response = await createSupabaseServerClient()
    .from('bookings')
    .select(BOOKING_COLUMNS)
    .eq('id', bookingId)
    .maybeSingle();
  const row = checked('reading a booking', response as unknown as Response<BookingRow>).data;
  return row ? toBooking(row) : null;
}

export interface BookingFilter {
  customerId?: string;
  statuses?: readonly BookingStatus[];
  /** Only orders whose last session ends after this time. */
  endsAfterUtc?: string;
  /** Only orders whose first session starts before this time. */
  startsBeforeUtc?: string;
}

/** A booking query with the filter applied and the exact number of matches. */
function bookingQuery(filter: BookingFilter, columns: string, head = false) {
  let query = createSupabaseServerClient()
    .from('bookings')
    .select(columns, { count: 'exact', head });
  if (filter.customerId !== undefined) query = query.eq('customer_id', filter.customerId);
  if (filter.statuses) query = query.in('status', [...filter.statuses]);
  if (filter.endsAfterUtc) query = query.gt('slot_end_utc', filter.endsAfterUtc);
  if (filter.startsBeforeUtc) query = query.lt('slot_start_utc', filter.startsBeforeUtc);
  return query;
}

const newestFirst = (filter: BookingFilter) =>
  bookingQuery(filter, BOOKING_COLUMNS)
    .order('created_at', { ascending: false })
    .order('id');

/** Every matching booking, newest first. */
export async function listBookings(filter: BookingFilter): Promise<Booking[]> {
  const rows = await readAll<BookingRow>('listing bookings', (from, to) =>
    newestFirst(filter).range(from, to),
  );
  return rows.map(toBooking);
}

/** The newest `limit` matches and how many there are in all. */
export async function listBookingsPage(
  filter: BookingFilter,
  limit: number,
): Promise<{ bookings: Booking[]; total: number }> {
  const response = checked(
    'listing bookings',
    (await newestFirst(filter).limit(limit)) as unknown as Response<BookingRow[]>,
  );
  const bookings = (response.data ?? []).map(toBooking);
  return { bookings, total: response.count ?? bookings.length };
}

export async function countBookings(filter: BookingFilter): Promise<number> {
  const response = checked(
    'counting bookings',
    (await bookingQuery(filter, 'id', true)) as unknown as Response<null>,
  );
  if (typeof response.count !== 'number') throw new Error('[db] counting bookings returned no count');
  return response.count;
}

/** The studio's held time that overlaps [fromUtc, toUtc). */
export async function listReservedSessions(
  studioId: string,
  fromUtc: string,
  toUtc: string,
): Promise<TimeRange[]> {
  const rows = await readAll<{ start_utc: string; end_utc: string }>(
    'reading reserved sessions',
    (from, to) =>
      createSupabaseServerClient()
        .from('booking_sessions')
        .select('start_utc, end_utc', { count: 'exact' })
        .eq('studio_id', studioId)
        .eq('is_active', true)
        .gt('end_utc', fromUtc)
        .lt('start_utc', toUtc)
        .order('start_utc')
        .range(from, to),
  );
  return rows.map((row) => ({ startUtc: iso(row.start_utc), endUtc: iso(row.end_utc) }));
}

export type QueuedBooking = Booking & { proof: PaymentProof };

/** Bookings waiting for the admin's decision, each with the receipt to review. */
export async function listReviewQueue(): Promise<QueuedBooking[]> {
  const rows = await readAll<BookingRow & { current_proof: PaymentProof | null }>(
    'reading the review queue',
    (from, to) =>
      bookingQuery(
        { statuses: ['proof_uploaded'] },
        `${BOOKING_COLUMNS}, current_proof:payment_proofs!bookings_current_proof_id_fkey(*)`,
      )
        .order('created_at')
        .order('id')
        .range(from, to),
  );
  return rows.map((row) => {
    if (!row.current_proof) throw new Error(`[db] booking ${row.id} waits for review without a receipt`);
    return { ...toBooking(row), proof: toProof(row.current_proof) };
  });
}

/** Every receipt of a booking, newest first. */
export async function listProofs(bookingId: string): Promise<PaymentProof[]> {
  const rows = await readAll<PaymentProof>('listing receipts', (from, to) =>
    createSupabaseServerClient()
      .from('payment_proofs')
      .select('*', { count: 'exact' })
      .eq('booking_id', bookingId)
      .order('uploaded_at', { ascending: false })
      .order('id')
      .range(from, to),
  );
  return rows.map(toProof);
}

async function findProofBy(column: 'id' | 'storage_path', value: string): Promise<PaymentProof | null> {
  const response = await createSupabaseServerClient()
    .from('payment_proofs')
    .select('*')
    .eq(column, value)
    .limit(1)
    .maybeSingle();
  const row = checked('reading a receipt', response as Response<PaymentProof>).data;
  return row ? toProof(row) : null;
}

export async function findProofById(proofId: string): Promise<PaymentProof | null> {
  return isUuid(proofId) ? findProofBy('id', proofId) : null;
}

export const findProofByStoragePath = (storagePath: string) => findProofBy('storage_path', storagePath);

/** The booking's decision history, oldest first. */
export async function listAuditLog(bookingId: string): Promise<AuditEntry[]> {
  const rows = await readAll<AuditEntry>('reading the audit log', (from, to) =>
    createSupabaseServerClient()
      .from('booking_audit_logs')
      .select('id, actor_type, actor_id, action, metadata, created_at', { count: 'exact' })
      .eq('booking_id', bookingId)
      .order('created_at')
      .order('id')
      .range(from, to),
  );
  return rows.map((row) => ({ ...row, created_at: iso(row.created_at) }));
}

type RefundRow = Pick<
  PendingRefundRecord,
  'id' | 'booking_id' | 'amount_egp' | 'instapay_destination' | 'created_at'
> & {
  bookings: Pick<PendingRefundRecord, 'reference_code' | 'customer_name' | 'customer_phone'> | null;
};

/** Refunds the admin still has to send, oldest first. */
export async function listPendingRefunds(): Promise<PendingRefundRecord[]> {
  const rows = await readAll<RefundRow>('listing refunds', (from, to) =>
    createSupabaseServerClient()
      .from('refund_records')
      .select(
        'id, booking_id, amount_egp, instapay_destination, created_at, bookings(reference_code, customer_name, customer_phone)',
        { count: 'exact' },
      )
      .eq('status', 'pending')
      .order('created_at')
      .order('id')
      .range(from, to),
  );
  return rows.map(({ bookings, ...refund }) => ({
    ...refund,
    created_at: iso(refund.created_at),
    reference_code: bookings?.reference_code ?? null,
    customer_name: bookings?.customer_name ?? null,
    customer_phone: bookings?.customer_phone ?? null,
  }));
}

/** Emails that Resend rate-limited and whose retry time has come. */
export async function listDueNotifications(nowUtc: string): Promise<NotificationLog[]> {
  const rows = await readAll<NotificationLog>('listing due emails', (from, to) =>
    createSupabaseServerClient()
      .from('notification_logs')
      .select('*', { count: 'exact' })
      .eq('status', 'failed')
      .eq('is_retry_eligible', true)
      .lte('next_retry_at', nowUtc)
      .order('next_retry_at')
      .order('id')
      .range(from, to),
  );
  return rows.map((row) => ({
    ...row,
    first_attempt_at: iso(row.first_attempt_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    next_retry_at: isoOrNull(row.next_retry_at),
    sent_at: isoOrNull(row.sent_at),
  }));
}
