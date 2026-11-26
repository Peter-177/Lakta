import type { NotificationPayload, NotificationType } from '@/types/notifications';
import { renderEmail, type RenderedEmail } from './templates';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { NotificationLog } from '@/lib/db/types';
import { randomUUID } from 'crypto';

export const MAX_ATTEMPTS = 4;
export const RETRY_WINDOW_MS = 60 * 60 * 1000;
/** A request with no answer by then is recorded as uncertain and is not resent. */
const SEND_TIMEOUT_MS = 10_000;
const MAX_ERROR_LENGTH = 300;

export interface SendAttempt {
  attemptNumber?: number;
  parentId?: string;
  firstAttemptAt?: string;
}

type Delivery =
  | { outcome: 'sent'; emailId: string | null }
  | { outcome: 'rate_limited'; retryAfterSeconds: number; error: string }
  | { outcome: 'failed'; error: string };

/** A written email, and the booking or top-up its record belongs to. */
export interface OutgoingEmail {
  type: NotificationType;
  about: { bookingId: string } | { topupId: string };
  customerEmail: string;
  customerLocale: 'ar' | 'en';
  email: RenderedEmail;
}

const TO_THE_STUDIO: readonly NotificationType[] = ['admin_proof_uploaded', 'admin_topup_requested'];

function getRecipientEmail(message: OutgoingEmail): string | undefined {
  const override = process.env.EMAIL_OVERRIDE_RECIPIENT;
  if (override) return override;
  if (TO_THE_STUDIO.includes(message.type)) return process.env.STUDIO_ADMIN_EMAIL;
  return message.customerEmail;
}

export function nextRetryAt(
  attemptNumber: number,
  firstAttemptAtMs: number,
  retryAfterSeconds: number,
  nowMs: number,
): string | null {
  if (attemptNumber >= MAX_ATTEMPTS) return null;
  const backoffMs = 5 * 60 * 1000 * 2 ** (attemptNumber - 1);
  const at = nowMs + Math.max(backoffMs, retryAfterSeconds * 1000);
  return at <= firstAttemptAtMs + RETRY_WINDOW_MS ? new Date(at).toISOString() : null;
}

/** Retry-After is either a number of seconds or an HTTP date. */
function retryAfterSeconds(header: string | null): number {
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(header);
  return Number.isNaN(date) ? 0 : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

/** Errors are stored, so they must never carry the API key (006 FR-015). */
function safeError(text: string): string {
  const apiKey = process.env.RESEND_API_KEY;
  return (apiKey ? text.replaceAll(apiKey, '[hidden]') : text).slice(0, MAX_ERROR_LENGTH);
}

async function deliver(recipient: string, email: RenderedEmail): Promise<Delivery> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!recipient) return { outcome: 'failed', error: 'No recipient address' };
  if (!apiKey) return { outcome: 'failed', error: 'RESEND_API_KEY is not set' };

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || process.env.EMAIL_FROM || 'onboarding@resend.dev',
        to: recipient,
        subject: email.subject,
        html: email.html,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as {
      id?: unknown;
      message?: unknown;
    } | null;

    if (response.ok) {
      return { outcome: 'sent', emailId: typeof body?.id === 'string' ? body.id : null };
    }
    const detail = typeof body?.message === 'string' ? `: ${body.message}` : '';
    const error = safeError(`Resend replied ${response.status}${detail}`);
    if (response.status === 429) {
      const wait = retryAfterSeconds(response.headers.get('retry-after'));
      return { outcome: 'rate_limited', retryAfterSeconds: wait, error };
    }
    return { outcome: 'failed', error };
  } catch (err) {
    const name = (err as Error | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { outcome: 'failed', error: 'No answer in time. Resend may have accepted the message.' };
    }
    return { outcome: 'failed', error: safeError(`Network error: ${(err as Error).message}`) };
  }
}

const LOG_TABLE = 'notification_logs';

/** A record problem must never reach the booking action (006 FR-010). */
async function record(
  write: () => PromiseLike<{ error: { message: string } | null }>,
): Promise<void> {
  try {
    const { error } = await write();
    if (error) console.error('[sendNotification] could not save the log:', error.message);
  } catch (err) {
    console.error('[sendNotification] could not save the log:', err);
  }
}

export async function sendNotification(
  payload: NotificationPayload,
  attempt: SendAttempt = {},
): Promise<void> {
  try {
    await sendRecordedEmail(
      {
        type: payload.type,
        about: { bookingId: payload.bookingId },
        customerEmail: payload.customerEmail,
        customerLocale: payload.customerLocale,
        email: renderEmail(payload),
      },
      attempt,
    );
  } catch (err) {
    console.error('[sendNotification] failed:', err);
  }
}

/** Saves a record, sends the email and saves the outcome. It never throws (006 FR-010). */
export async function sendRecordedEmail(
  message: OutgoingEmail,
  attempt: SendAttempt = {},
): Promise<void> {
  try {
    const { email, about } = message;
    const recipient = getRecipientEmail(message) ?? '';
    const subjectOfRecord =
      'bookingId' in about ? `booking ${about.bookingId}` : `top-up ${about.topupId}`;
    const attemptNumber = attempt.attemptNumber ?? 1;
    const createdAt = new Date().toISOString();
    const firstAttemptAt = attempt.firstAttemptAt ?? createdAt;

    // Saved before sending: an interrupted send stays visibly pending (006 FR-011).
    const id = randomUUID();
    const row: NotificationLog = {
      id,
      // Only a top-up record names topup_id: booking records must still be saved on a
      // database without migration 012, which has no such column.
      ...('bookingId' in about
        ? { booking_id: about.bookingId }
        : { booking_id: null, topup_id: about.topupId }),
      notification_type: message.type,
      recipient_email: recipient,
      status: 'pending',
      attempt_number: attemptNumber,
      created_at: createdAt,
      updated_at: createdAt,
      subject: email.subject,
      customer_locale: message.customerLocale,
      parent_id: attempt.parentId ?? null,
      first_attempt_at: firstAttemptAt,
      is_retry_eligible: false,
      next_retry_at: null,
      resend_email_id: null,
      error_message: null,
      sent_at: null,
    };
    await record(() => createSupabaseServerClient().from(LOG_TABLE).insert({ ...row }));

    const delivery = await deliver(recipient, email);
    if (delivery.outcome !== 'sent') {
      // The reason stays in the log row: Resend errors can quote an email address.
      console.error(`[sendNotification] ${message.type} for ${subjectOfRecord} was not sent.`);
    }

    // Only a rate limit is retried; anything else could send a duplicate (006 FR-013).
    const retryAt =
      delivery.outcome === 'rate_limited'
        ? nextRetryAt(
            attemptNumber,
            Date.parse(firstAttemptAt),
            delivery.retryAfterSeconds,
            Date.now(),
          )
        : null;

    const finishedAt = new Date().toISOString();
    await record(() =>
      createSupabaseServerClient()
        .from(LOG_TABLE)
        .update({
          status: delivery.outcome === 'sent' ? 'sent' : 'failed',
          updated_at: finishedAt,
          sent_at: delivery.outcome === 'sent' ? finishedAt : null,
          is_retry_eligible: retryAt !== null,
          next_retry_at: retryAt,
          resend_email_id: delivery.outcome === 'sent' ? delivery.emailId : null,
          error_message: delivery.outcome === 'sent' ? null : delivery.error,
        })
        .eq('id', id),
    );
  } catch (err) {
    console.error('[sendNotification] failed:', err);
  }
}
