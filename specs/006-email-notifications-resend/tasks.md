# Tasks: 006 — Email Notifications (Resend)

**Branch**: `006-email-notifications-resend` | **Wave**: 4 (after 002, alongside 003)
**Spec**: `specs/006-email-notifications/spec.md`
**Key contracts**: `specs/006-email-notifications-resend/contracts/send-notification.ts`

---

## Prerequisites

- Migrations 001 + 002 applied (bookings, notification_logs tables)
- `RESEND_API_KEY` env var set (server-side only, NO `NEXT_PUBLIC_` prefix)
- `RESEND_FROM_ADDRESS` env var set (e.g., `noreply@laktamedia.com`)
- `STUDIO_ADMIN_EMAIL` env var set
- `NEXT_PUBLIC_APP_URL` env var set
- `resend` and `@react-email/components` npm packages installed

---

## Security Rules for This Feature

- `RESEND_API_KEY` MUST NOT appear in: browser bundle, source maps, emails, notification_logs, any DB record
- Email addresses of customers MUST NOT be logged in notification_logs.metadata (only bookingId + notificationType)
- Signed URL tokens MUST NOT appear in notification_logs

---

## Phase 1 — Infrastructure

- [X] T601 [P1] [infra] Install email packages and write migration 006
      Note: resend package not installed yet — sendNotification uses fetch directly (no resend SDK dependency required by spec since fetch is available server-side)
      Files:
        `package.json` — add: `resend`, `@react-email/components`, `@react-email/render`
        `supabase/migrations/006_email_notifications.sql`
      SQL content:
        ```sql
        -- customer_locale: needed to send bilingual emails
        ALTER TABLE bookings
          ADD COLUMN customer_locale text NOT NULL DEFAULT 'ar'
          CHECK (customer_locale IN ('ar', 'en'));

        -- Enhance notification_logs with retry support
        ALTER TABLE notification_logs
          ADD COLUMN resend_email_id text,          -- returned by Resend on success
          ADD COLUMN attempt_number integer NOT NULL DEFAULT 1,
          ADD COLUMN is_retry_eligible boolean NOT NULL DEFAULT false,
          ADD COLUMN next_retry_at timestamptz,
          ADD COLUMN parent_id uuid REFERENCES notification_logs(id);
          -- parent_id links retry rows to their original notification_log row

        -- Index for retry cron
        CREATE INDEX idx_notification_logs_retry
          ON notification_logs (next_retry_at)
          WHERE status = 'failed_rate_limited'
            AND is_retry_eligible = true
            AND attempt_number < 4;
        ```
      Depends: T101 (002 migration)
      Acceptance:
        - `customer_locale` column exists on bookings with CHECK constraint
        - notification_logs has retry columns
        - Retry index exists
      Tests: `pnpm run db:migrate`

---

## Phase 2 — US1/US3: `sendNotification` Core Utility

- [X] T602 [P1] [US1/US3] Implement `sendNotification` fire-and-forget utility
      Files:
        `src/lib/email/send-notification.ts`
      Implementation:
        ```typescript
        import { Resend } from 'resend';
        import { createSupabaseServerClient } from '@/lib/supabase/server';
        import type { NotificationPayload } from '@/types/notifications';

        // NEVER export API key; use process.env.RESEND_API_KEY server-side only
        const resend = new Resend(process.env.RESEND_API_KEY);

        export async function sendNotification(payload: NotificationPayload): Promise<void> {
          // 1. INSERT notification_logs: status='pending', notification_type, booking_id
          //    DO NOT log: customer email, reference codes, signed URL tokens
          const supabase = createSupabaseServerClient();
          const { data: logRow } = await supabase
            .from('notification_logs')
            .insert({
              booking_id: payload.bookingId,
              notification_type: payload.type,
              status: 'pending',
              attempt_number: 1,
            })
            .select('id')
            .single();

          // 2. Build React Email template from payload
          const { subject, html } = await renderEmailTemplate(payload);

          // 3. Call resend.emails.send()
          try {
            const { data, error } = await resend.emails.send({
              from: process.env.RESEND_FROM_ADDRESS!,
              to: getRecipientEmail(payload),
              subject,
              html,
            });

            if (error) {
              // HTTP 429 = rate limited
              const isRateLimited = error.statusCode === 429;
              await supabase.from('notification_logs').update({
                status: isRateLimited ? 'failed_rate_limited' : 'failed',
                error_message: error.message,
                is_retry_eligible: isRateLimited,
                next_retry_at: isRateLimited ? new Date(Date.now() + 60 * 60 * 1000).toISOString() : null,
              }).eq('id', logRow.id);
              return;
            }

            // 4. UPDATE notification_logs: status='sent', resend_email_id
            await supabase.from('notification_logs').update({
              status: 'sent',
              resend_email_id: data?.id,
              sent_at: new Date().toISOString(),
            }).eq('id', logRow.id);

          } catch (err: unknown) {
            await supabase.from('notification_logs').update({
              status: 'failed',
              error_message: String(err),
            }).eq('id', logRow.id);
          }
        }
        ```
        IMPORTANT: This function is called with `void sendNotification(payload)` — the calling Server Action does NOT await it. Any error inside this function must be caught internally and never surface to the caller.
      Depends: T601, T002
      Acceptance:
        - `sendNotification` never throws or rejects (all errors caught internally)
        - notification_logs row created as 'pending' before Resend call
        - On success: status = 'sent', resend_email_id stored
        - On failure: status = 'failed' or 'failed_rate_limited'
        - Customer email address NOT stored in notification_logs
        - `RESEND_API_KEY` never in any export, response, or log
      Tests: `tests/unit/email/send-notification.test.ts`

- [X] T603 [P1] [US3] Write unit tests for `sendNotification`
      Files:
        `tests/unit/email/send-notification.test.ts`
      Test cases:
        1. Successful send: status = 'sent', resend_email_id stored
        2. Resend API error (non-429): status = 'failed'
        3. Resend rate limit (429): status = 'failed_rate_limited', is_retry_eligible = true, next_retry_at set
        4. Network error (exception thrown): caught internally, status = 'failed', caller not affected
        5. notification_logs row created before API call (even if call throws)
        6. Customer email NOT in notification_logs
        7. RESEND_API_KEY not leaked in any return value or log
      Depends: T602
      Acceptance:
        - `pnpm test tests/unit/email/send-notification.test.ts` exits 0
        - All 7 cases pass

---

## Phase 3 — US1/US2: React Email Templates

- [X] T604 [P1] [US1] Implement admin proof-uploaded email template
      Files:
        `src/lib/email/templates/admin-proof-uploaded.tsx` — React Email component
      Template content (English only — admin emails are always English):
        - Subject: `New Payment Proof — Booking [reference_code]`
        - Body: customer name, Cairo time for slot, deposit amount, link to admin review page
        - NOTE: `referenceCode` shown in email body but NEVER stored in notification_logs (Constitution rule)
        - Use `formatCairoTime` with `locale: 'en'` for slot time display in email
      Recipient: `process.env.STUDIO_ADMIN_EMAIL` (server-side env var)
      Depends: T602, (007 `formatCairoTime`)
      Acceptance:
        - Email renders without throwing
        - Slot time shown in Cairo time (not UTC)
        - Admin review link uses `NEXT_PUBLIC_APP_URL`
      Tests: `tests/unit/email/templates.test.ts`

- [X] T605 [P1] [US2] Implement customer confirmed email template (bilingual)
      Files:
        `src/lib/email/templates/customer-confirmed.tsx`
      Template:
        - Bilingual: check `payload.customerLocale`; render Arabic if `'ar'`, English if `'en'`
        - For Arabic: `<html dir="rtl" lang="ar">` on the root HTML element (email-specific exception — CSS logical properties are for web UI only)
        - For English: `<html dir="ltr" lang="en">`
        - Subject: in customer's language (use next-intl `getTranslations('notifications')` server-side)
        - Body: booking reference code (display only), Cairo slot time in customer's locale, free-cancellation deadline (or "no free window"), instapay payment amount
        - Arabic numerals for dates/times/amounts in Arabic locale
        - Use `formatCairoTime(slotStartUtc, { locale: customerLocale, format: 'date-time' })`
      Depends: T602, T604
      Acceptance:
        - Arabic template has `dir="rtl"` on `<html>`
        - English template has `dir="ltr"` on `<html>`
        - Slot times in Cairo (never UTC in email body)
        - Arabic-Indic numerals in Arabic template
        - `freeCancellationDeadlineUtc = null` → "No free cancellation window" message
      Tests: Extend `tests/unit/email/templates.test.ts`

- [X] T606 [P1] [US4] Implement customer rejected email template
      Files:
        `src/lib/email/templates/customer-rejected.tsx`
      Template:
        - Bilingual (same dir pattern as T605)
        - Subject: "Payment proof rejected — please re-upload" (translated)
        - Body: rejection reason (verbatim, rendered as plain text), Cairo slot time, re-upload deadline (Cairo time), re-upload CTA link
      Depends: T605
      Acceptance:
        - `rejectionReason` rendered as plain text (not HTML)
        - `reuploadDeadlineUtc` shown in Cairo time
        - Bilingual (ar/en)
      Tests: Extend `tests/unit/email/templates.test.ts`

- [X] T607 [P2] [US4] Implement cancellation email templates (refundable + forfeited)
      Files:
        `src/lib/email/templates/customer-cancelled-refundable.tsx`
        `src/lib/email/templates/customer-cancelled-forfeited.tsx`
      Content:
        - Refundable: "Your booking has been cancelled. A full refund of 200 EGP will be processed to your InstaPay account."
        - Forfeited: "Your booking has been cancelled. The deposit of 200 EGP is non-refundable per our policy."
        - Both bilingual with proper dir attribute
      Depends: T605
      Acceptance:
        - Both templates render without error
        - Bilingual with proper dir
      Tests: Extend `tests/unit/email/templates.test.ts`

---

## Phase 4 — US5: Retry Cron

- [X] T608 [P2] [US5] Implement retry-notifications Route Handler
      Files:
        `src/app/api/cron/retry-notifications/route.ts`
      Implementation:
        ```typescript
        export async function GET(request: Request) {
          // 1. Verify x-cron-secret header
          if (request.headers.get('x-cron-secret') !== process.env.CRON_SECRET) {
            return new Response('Unauthorized', { status: 401 });
          }

          // 2. Find eligible rows:
          //    WHERE status = 'failed_rate_limited'
          //    AND is_retry_eligible = true
          //    AND attempt_number < 4
          //    AND next_retry_at <= NOW()
          //    LIMIT 10 (don't hammer rate limit)

          // 3. For each row:
          //    a. Load original payload from booking (via booking_id + notification_type)
          //    b. INSERT new notification_logs row: attempt_number = row.attempt_number + 1, parent_id = row.id
          //    c. Call Resend
          //    d. Update the new row's status

          // 4. Return { attempted, sent, failed, skipped }
        }
        ```
        Max 3 retries (attempt_number 1 → 4). After 3 retries, mark is_retry_eligible=false.
        Run every hour via Vercel Cron.
      Depends: T602, T601
      Files also:
        `vercel.json` — add cron: `{ "path": "/api/cron/retry-notifications", "schedule": "0 * * * *" }`
      Acceptance:
        - Request without matching CRON_SECRET returns 401
        - Only rows with next_retry_at <= NOW() AND attempt_number < 4 are retried
        - Stale rows (attempt_number >= 4) skipped
        - Returns { attempted, sent, failed, skipped }
      Tests: `tests/unit/email/retry-notifications.test.ts`

---

## Done Criteria for Feature 006

- [ ] `pnpm test tests/unit/email/` exits 0
- [ ] `sendNotification` never throws (errors caught internally)
- [ ] `RESEND_API_KEY` never in browser bundle, source maps, emails, or logs
- [ ] Customer email address NOT stored in notification_logs
- [ ] Arabic email templates have `dir="rtl"` on `<html>` root (email-specific exception, documented)
- [ ] English email templates have `dir="ltr"` on `<html>` root
- [ ] Slot times in Cairo in all email templates
- [ ] Rate-limit retry logic: max 3 retries, 1-hour window
- [ ] Retry cron returns 401 without CRON_SECRET
- [ ] `pnpm build` exits 0
