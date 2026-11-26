# Research: Resend Email Notification System

**Branch**: `006-email-notifications-resend` | **Phase**: 0 | **Date**: 2026-11-25

This feature formalizes the email sending infrastructure referenced in `002`–`005`. It introduces
no new booking status transitions. The only new code is in `src/lib/notifications/`.

**Context from earlier features**:
- `notification_logs` table skeleton defined in `002`; this feature completes it
- Fire-and-forget pattern established in `002` Decision 8
- 5 notification types already referenced: `admin_proof_uploaded` (003), `booking_confirmed` (004), `booking_rejected` (004), `booking_cancelled_refundable` (005), `booking_cancelled_forfeited` (005)
- All sending is server-side only; `RESEND_API_KEY` never reaches browser (Constitution Principle VI)

---

## Decision 1 — Notification Log Table Structure (FR-011, FR-013)

**Problem**: FR-013 requires retries to have their own records; FR-011 requires a pending record
before sending. This implies multi-row-per-event.

**Decision**: A flat `notification_logs` table with a `parent_id` self-FK for retries. Each row
is one attempt. The original attempt has `parent_id = null`; retries point to the original row.

| Field | Purpose |
|---|---|
| `parent_id` | null for original; FK to original row for retries |
| `attempt_number` | 1 for original; 2–4 for retries |
| `is_retry_eligible` | true only for HTTP 429 rate-limit failures |
| `retry_count` | how many retries remain (starts at 3; decremented per retry) |
| `next_retry_at` | UTC; derived from Retry-After header or +exponential backoff |
| `customer_locale` | `'ar'` or `'en'`; saved with the original attempt for retries |

**Why not a two-table design (Notification + Attempt)?**: The flat table with `parent_id` is
simpler to query. The spec's "one notification may have more than one attempt" is a soft concept,
not a hard entity. The `parent_id` link is enough to group them.

---

## Decision 2 — Pending Record Before Sending (FR-011, Edge Cases: "Interrupted sending")

**Decision**: The notification infrastructure creates the `notification_logs` row with
`status = 'pending'` before calling `resend.emails.send()`. After the call returns:
- Success: UPDATE to `status = 'sent'`, record `resend_email_id`.
- Failure: UPDATE to `status = 'failed'`, record `error_message`.

If the process is killed between the INSERT and the UPDATE, the row stays `'pending'` — it is
not silently lost (Edge Case: "Interrupted sending").

**Atomic fire-and-forget**: The INSERT happens inside a Postgres transaction together with the
booking action (the INSERT is part of the same `BEGIN/COMMIT` as the status update and audit
log). After the transaction commits, the Resend call happens in a detached `Promise` (no `await`
in the calling Server Action). The `UPDATE notification_logs` happens inside this detached
Promise regardless of outcome.

This means: if the process dies after the booking transaction but before the Resend call, the
`pending` row is permanent until a future retry mechanism picks it up (or is manually inspected).

---

## Decision 3 — Rate-Limit Retry (FR-013, US5)

**Decision**: Retry mechanism is a separate Vercel Cron job: `/api/cron/retry-notifications`,
protected by `x-cron-secret`. It runs every 5 minutes (same interval as expiry cron).

**Retry eligibility**: Only HTTP 429 responses set `is_retry_eligible = true`. HTTP 422, 500,
network timeouts, and other errors are recorded as failed but NOT retried (FR-013: "Other
failures are not automatically retried").

**Retry window**: Up to 3 retries, all within 1 hour of the original attempt. If `created_at +
1 hour < now()`, no more retries for that notification.

**Retry staleness check** (FR-013, Edge Cases: "Delayed retry after a later change"):
Before sending a retry for a rejection email:
- Fetch current booking status.
- If status is NOT `awaiting_payment` (new proof uploaded → `proof_uploaded`, deadline passed
  → `expired`, booking confirmed) → skip retry, set `status = 'failed'`,
  `error_message = 'retry_stopped_stale'`.
- Other notification types do not need a staleness check.

**Idempotency** (FR-014): Before retrying, check if any row for the same `parent_id` already
has `status = 'sent'`. If yes, skip. This prevents duplicate sends if the cron fires twice.

---

## Decision 4 — Locale Stored on Bookings (FR-007)

**Decision**: Add a `customer_locale text NOT NULL DEFAULT 'ar'` column to `bookings`. The
locale is set at booking creation time from the user's current next-intl locale. It is used for
all customer-facing emails triggered by this booking, including retries (Edge Case: "Language
changes").

**Fallback**: If `customer_locale` is missing or unknown, `'ar'` is used (spec assumption:
"Arabic is used if no preference is available").

**Migration**: `ALTER TABLE bookings ADD COLUMN customer_locale text NOT NULL DEFAULT 'ar';`

---

## Decision 5 — Sender Domain Placeholder (FR-007, FR-016, FR-018)

**Decision**:
- Development: `RESEND_SENDER_EMAIL` defaults to `onboarding@resend.dev`; test recipients are
  Resend's approved sandbox addresses.
- Production: `RESEND_SENDER_EMAIL` is set to the studio's verified domain address (e.g.
  `bookings@laktamedia.com`) once DNS records (SPF, DKIM, DMARC) are configured.
- The env var name is `RESEND_SENDER_EMAIL`; never `NEXT_PUBLIC_*`.
- Other configurable env vars: `RESEND_API_KEY`, `RESEND_ADMIN_EMAIL`, `NEXT_PUBLIC_SITE_URL`
  (for booking links in emails — NEXT_PUBLIC_ is acceptable here because it is the site URL,
  not a secret; but it is used server-side only, never embedded in client calls to Resend).

---

## Decision 6 — Template Rendering (FR-006–FR-007, FR-009)

**Decision**: Email bodies are rendered server-side using React Email (the standard companion
library for Resend). React Email components live in `src/lib/notifications/templates/`. They
receive only serializable props (no Supabase client, no fetch calls).

**next-intl server-side**: Localization strings for email content use next-intl's server API
(`getTranslations`). The email components receive translated strings as props.

**RTL direction**: HTML emails in Arabic use `dir="rtl"` on the root `<html>` element. Email
clients have patchy CSS support; `dir="rtl"` is the most broadly supported approach for RTL
in email (unlike CSS logical properties which require newer clients). This is an email-specific
exception to the RTL policy in Constitution Principle VII, which applies to web UI.

**Plain text safety** (FR-009): Customer-entered text (booking reason, rejection reason) is
rendered as a React string child (auto-escaped by React), never as `dangerouslySetInnerHTML`.
Links use hardcoded `href` patterns, not values from DB.

---

## Decision 7 — Resend Error Classification (FR-010, FR-013, US3)

| HTTP status | Resend meaning | Action |
|---|---|---|
| 2xx | Accepted | `status = 'sent'`; store `resend_email_id` |
| 400 | Bad request | `status = 'failed'`; no retry |
| 422 | Invalid email address | `status = 'failed'`; no retry (FR-003 US3 edge case) |
| 429 | Rate limited | `status = 'failed'`; `is_retry_eligible = true`; set `next_retry_at` from `Retry-After` header or +1min |
| 500/503 | Server error | `status = 'failed'`; no retry |
| Network error/timeout | Unreachable | `status = 'failed'`; no retry (Edge Case: "Uncertain outcome") |

Network timeouts after the request was possibly accepted are NOT retried to avoid duplicates
(Edge Case: "Uncertain outcome").

---

## Decision 8 — Admin Review Link in Emails (FR-003, US1 scenarios 3–4)

**Decision**: The link in the new-proof admin email points to
`${NEXT_PUBLIC_SITE_URL}/admin/bookings/${bookingId}`. This URL requires the viewer to be
signed in with an admin role (enforced by the page, as defined in `004`). A signed-out visitor
is redirected to sign-in and then to this URL; a non-admin is refused after sign-in.

The booking link in customer emails points to `${NEXT_PUBLIC_SITE_URL}/bookings/${bookingId}`.
This requires the viewer to be signed in as the booking's owner.

Links in emails MUST NOT contain sign-in tokens or magic links (FR-009).
