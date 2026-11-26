import fs from 'fs';
import path from 'path';

export interface Studio {
  id: string;
  name: string;
  timezone: string;
  instapay_destination: string;
  instapay_account_holder: string;
  instapay_mobile: string;
}

export interface StudioSchedule {
  id: string;
  studio_id: string;
  day_of_week: number;
  is_active: boolean;
}

export type BookingStatus =
  | 'awaiting_payment'
  | 'proof_uploaded'
  | 'confirmed'
  | 'expired'
  | 'cancelled_refundable'
  | 'cancelled_forfeited';

export interface ProofHistoryEntry {
  url: string;
  uploaded_at: string | null;
  rejected_at: string;
  rejection_reason: string;
}

export interface BookingAuditEntry {
  id: string;
  actor_type: 'admin' | 'system';
  actor_id: string | null;
  action: 'confirmed' | 'rejected' | 'expired';
  previous_status: BookingStatus;
  new_status: BookingStatus;
  reason: string | null;
  created_at: string;
}

export interface Booking {
  id: string;
  studio_id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  /** Language of the booking page, set once at creation; absent on older bookings (006 FR-007). */
  customer_locale?: 'ar' | 'en';
  /** Start of the first session and end of the last one. */
  slot_start_utc: string;
  slot_end_utc: string;
  /** The continuous sessions in this order; absent on older single-session bookings. */
  sessions?: { start_utc: string; end_utc: string }[];
  status: BookingStatus;
  deposit_amount_egp: number;
  reference_code: string | null;
  payment_proof_url: string | null;
  payment_proof_uploaded_at: string | null;
  rejection_count: number;
  last_rejection_reason: string | null;
  expires_at: string | null;
  free_cancellation_deadline_utc: string | null;
  confirmed_at: string | null;
  confirmed_by?: string | null;
  /** Rejected receipts, kept as private history. */
  proof_history?: ProofHistoryEntry[];
  audit_log?: BookingAuditEntry[];
  refund_status?: 'pending' | 'completed' | null;
  refund_completed_at?: string | null;
  refund_notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationLog {
  id: string;
  booking_id: string;
  event: string;
  recipient_email: string;
  status: 'pending' | 'sent' | 'failed';
  /** 1 for the original email, 2 to 4 for retries. */
  attempts: number;
  created_at: string;
  /** The fields below are absent on rows saved before retries existed (006). */
  updated_at?: string;
  subject?: string;
  customer_locale?: 'ar' | 'en';
  /** The first row of the chain; null on the original. */
  parent_id?: string | null;
  first_attempt_at?: string;
  /** True only while a rate-limited row is waiting for its retry. */
  is_retry_eligible?: boolean;
  next_retry_at?: string | null;
  resend_email_id?: string | null;
  error_message?: string | null;
}

export interface JsonDatabase {
  studios: Studio[];
  studio_schedules: StudioSchedule[];
  bookings: Booking[];
  notification_logs: NotificationLog[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

const DEFAULT_STUDIO_ID = '00000000-0000-0000-0000-000000000001';

const INITIAL_DB: JsonDatabase = {
  studios: [
    {
      id: DEFAULT_STUDIO_ID,
      name: 'Lakta Media Production',
      timezone: 'Africa/Cairo',
      instapay_destination: 'lakta@instapay',
      instapay_account_holder: 'Lakta Media Production Ltd.',
      instapay_mobile: '+201000000000',
    },
  ],
  studio_schedules: [
    { id: '1', studio_id: DEFAULT_STUDIO_ID, day_of_week: 0, is_active: true }, // Sun
    { id: '2', studio_id: DEFAULT_STUDIO_ID, day_of_week: 1, is_active: true }, // Mon
    { id: '3', studio_id: DEFAULT_STUDIO_ID, day_of_week: 2, is_active: true }, // Tue
    { id: '4', studio_id: DEFAULT_STUDIO_ID, day_of_week: 3, is_active: true }, // Wed
    { id: '5', studio_id: DEFAULT_STUDIO_ID, day_of_week: 4, is_active: true }, // Thu
    { id: '6', studio_id: DEFAULT_STUDIO_ID, day_of_week: 5, is_active: false }, // Fri (closed)
    { id: '7', studio_id: DEFAULT_STUDIO_ID, day_of_week: 6, is_active: true }, // Sat
  ],
  bookings: [],
  notification_logs: [],
};

function ensureInitialized() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    try {
      // 'wx' only creates: it can never replace a database that is already there.
      fs.writeFileSync(DB_FILE, JSON.stringify(INITIAL_DB, null, 2), { encoding: 'utf-8', flag: 'wx' });
    } catch (err) {
      if (!hasErrorCode(err, 'EEXIST')) throw err;
    }
  }
}

function hasErrorCode(err: unknown, ...codes: string[]): boolean {
  return codes.includes((err as NodeJS.ErrnoException | null)?.code ?? '');
}

const TABLES = ['studios', 'studio_schedules', 'bookings', 'notification_logs'] as const;

function isDatabase(value: unknown): value is JsonDatabase {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return TABLES.every((table) => Array.isArray(record[table]));
}

/**
 * Throws when the stored database cannot be read. Never fall back to empty data
 * here: the next write would replace every real booking with it.
 */
export function readDb(): JsonDatabase {
  ensureInitialized();
  let parsed: unknown;
  try {
    // Some Windows editors add a byte order mark, which JSON.parse rejects.
    parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8').replace(/^﻿/, ''));
  } catch (err) {
    // The cause is not logged here: parse errors quote the file, which holds customer data.
    throw new Error(`[json-db] Cannot read ${DB_FILE}. Repair or restore the file.`, { cause: err });
  }
  if (!isDatabase(parsed)) {
    throw new Error(`[json-db] ${DB_FILE} is missing a table. Repair or restore the file.`);
  }
  return parsed;
}

const RENAME_ATTEMPTS = 5;
const RENAME_RETRY_MS = 20;

/** Windows can refuse a rename for a moment while another program has the file open. */
function replaceFile(from: string, to: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (attempt >= RENAME_ATTEMPTS || !hasErrorCode(err, 'EPERM', 'EACCES', 'EBUSY')) throw err;
      // A synchronous pause: callers rely on there being no await between read and write.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_RETRY_MS);
    }
  }
}

/** Writes a complete temporary file first, so a failed write leaves the old database intact. */
export function writeDb(db: JsonDatabase): void {
  ensureInitialized();
  const temporary = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(db, null, 2), { encoding: 'utf-8', flush: true });
    replaceFile(temporary, DB_FILE);
  } finally {
    // Already gone after a successful rename.
    fs.rmSync(temporary, { force: true });
  }
}
