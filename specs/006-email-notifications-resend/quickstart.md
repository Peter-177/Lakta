# Quickstart Validation Guide: Resend Email Notification System

**Branch**: `006-email-notifications-resend` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001`–`005` migrations. Run those first, then the `006` migration.

---

## Prerequisites

```bash
pnpm install
# .env.local:
#   RESEND_API_KEY=re_test_...          (Resend test key)
#   RESEND_SENDER_EMAIL=onboarding@resend.dev   (dev placeholder)
#   RESEND_ADMIN_EMAIL=test@resend.dev          (approved test recipient)
#   NEXT_PUBLIC_SITE_URL=http://localhost:3000
#   CRON_SECRET=...                             (for retry cron)
supabase start
pnpm run db:migrate    # 001 through 006 migrations
pnpm run db:seed
pnpm run build         # must exit 0
pnpm run dev
```

---

## Scenario 1 — Admin Email on Proof Upload (US1 scenarios 1–2, FR-002–FR-003)

1. Upload a valid payment proof for a booking.
2. Expected: within 3 seconds (SC-002), `notification_logs` row with:
   - `notification_type = 'admin_proof_uploaded'`
   - `status = 'sent'`
   - `recipient_email = RESEND_ADMIN_EMAIL`
   - `subject` contains the booking's reference code
   - `resend_email_id` is non-null

**Content check** (FR-003):
```bash
pnpm run test -- --testPathPattern=admin-proof-email-content
```
Verify the template renders with: customer name, phone, session date/time (Cairo), 200 EGP,
admin review link pointing to `/admin/bookings/{id}`.

**Review link requires sign-in** (US1 scenario 4):
Navigate to the link while signed out → redirected to sign-in. After sign-in as non-admin →
access refused.

---

## Scenario 2 — Re-upload Creates a New Admin Email (US1 scenario 5)

1. Upload a proof → `proof_uploaded`.
2. Admin rejects → `awaiting_payment`.
3. Customer uploads new proof.
4. Expected: a second `notification_logs` row with `notification_type='admin_proof_uploaded'`.
   First row is unchanged.

**Failed upload creates no email** (US1 scenario 6):
Submit an invalid file. Expected: no new `notification_logs` row.

---

## Scenario 3 — Confirmation Email in Arabic and English (US2, FR-006–FR-007, SC-006)

**English customer**:
1. Create booking with `customer_locale = 'en'`.
2. Admin confirms.
3. Expected: `notification_logs` row with `customer_locale='en'`, `status='sent'`.
4. Email subject is in English. Session time labelled as "Cairo time".

**Arabic customer** (US2 scenario 2):
1. Create booking with `customer_locale = 'ar'`.
2. Admin confirms.
3. Expected: `customer_locale='ar'`. Email renders RTL with Arabic subject and body.

```bash
pnpm run test -- --testPathPattern=confirmation-email-bilingual
```

**Free-cancellation summary** (US2 scenarios 4–5, FR-004):
```bash
pnpm run test -- --testPathPattern=confirmation-email-cancellation-policy
```
- Booking with free window: email shows the deadline in Cairo time.
- Booking with no free window: email clearly states deposit is non-refundable.

---

## Scenario 4 — Failure Never Blocks Booking Actions (US3, FR-010, SC-001)

```bash
pnpm run test -- --testPathPattern=email-failure-non-blocking
```

Inject mock that throws for each failure type:

| Failure | Triggering action | Expected |
|---|---|---|
| Resend unreachable | Proof upload | Booking becomes `proof_uploaded`; `notification_logs` status=`'failed'` |
| HTTP 500 | Confirm booking | Booking becomes `confirmed`; status=`'failed'` |
| HTTP 422 (invalid email) | Confirm booking | Booking confirmed; status=`'failed'` |
| Missing `RESEND_API_KEY` | Cancel booking | Booking cancelled; status=`'failed'` |

Verify 0 booking transaction rollbacks for all cases (SC-001).

---

## Scenario 5 — Rejection Email (US4 scenario 1, FR-005)

1. Admin rejects a booking with reason "Amount does not match 200 EGP".
2. Expected: `notification_logs` row with `notification_type='customer_rejected'`, `status='sent'`.
3. Email content (verify via test):
   - Booking reference
   - Session date/time (Cairo)
   - Reason "Amount does not match 200 EGP" verbatim
   - Re-upload deadline (Cairo)
   - Link to customer's booking

```bash
pnpm run test -- --testPathPattern=rejection-email-content
```

---

## Scenario 6 — Cancellation Emails (US4 scenarios 2–3, FR-006)

**Refundable**:
1. Cancel a booking within the free window.
2. Expected: `notification_type='customer_cancelled_refundable'`, `status='sent'`.
3. Email states: "200 EGP will be refunded to your InstaPay account within 24–48 hours".

**Forfeited**:
1. Cancel outside the free window.
2. Expected: `notification_type='customer_cancelled_forfeited'`, `status='sent'`.
3. Email states: deposit will not be returned.

```bash
pnpm run test -- --testPathPattern=cancellation-email-outcomes
```

---

## Scenario 7 — Rate-Limit Retry (US5, FR-013, SC-007)

```bash
pnpm run test -- --testPathPattern=email-rate-limit-retry
```

1. Inject mock that returns HTTP 429 with `Retry-After: 30` for the first attempt.
2. Upload proof → `notification_logs` row: `status='failed'`, `is_retry_eligible=true`,
   `retry_count=3`, `next_retry_at ≈ now()+30s`.
3. Advance mock clock past `next_retry_at`. Run cron:
   ```bash
   curl -H "x-cron-secret: $CRON_SECRET" http://localhost:3000/api/cron/retry-notifications
   ```
4. Expected: new row with `parent_id = original.id`, `attempt_number=2`, `status='sent'`.
5. Run cron again. Expected: `skipped=1` (already sent; no duplicate).

**Max retries** (US5 scenario 4):
1. Inject mock that always returns HTTP 429.
2. After 4 total attempts (original + 3 retries): final row `status='failed'`,
   `is_retry_eligible=false` (no more retries).
3. Run cron again. Expected: `skipped=1`.

---

## Scenario 8 — Stale Rejection Retry Stopped (FR-013, Edge Cases)

```bash
pnpm run test -- --testPathPattern=rejection-retry-stale
```

1. Reject booking → `notification_logs` row with `is_retry_eligible=true`.
2. Customer re-uploads proof → booking back to `proof_uploaded`.
3. Run retry cron.
4. Expected: retry is skipped (`skipped=1`); no new email sent; original row kept as-is.

Also test: rejection retry stops when booking has since been confirmed.

---

## Scenario 9 — Traceability (US5 scenario 1, FR-011, SC-003)

Every `notification_logs` row must have:
- `booking_id`, `recipient_email`, `notification_type`, `subject` (non-null)
- `status` = `'pending'`, `'sent'`, or `'failed'`
- `created_at` and `updated_at` (UTC)
- Either `resend_email_id` (on sent) or `error_message` (on failed)
- No `RESEND_API_KEY` or other secret in `error_message` (SC-004)

```bash
pnpm run test -- --testPathPattern=notification-log-completeness
```

---

## Scenario 10 — Credentials Not Leaked (FR-015, SC-004)

```bash
pnpm run test -- --testPathPattern=notification-no-secrets
```

1. Trigger a Resend failure that includes the API key in the error message.
2. Expected: `error_message` stored in `notification_logs` does NOT contain the API key.
3. Verify `RESEND_API_KEY` is absent from all network responses in the test run.

---

## Done When

- [ ] Scenarios 1–10 pass
- [ ] `pnpm run test` exits 0 for all 006-related test files
- [ ] `pnpm run build` exits 0
- [ ] 0 booking actions fail because of email failures (SC-001)
- [ ] 100% of email attempts have a `notification_logs` row (SC-003)
- [ ] 0 credentials in `notification_logs.error_message` (SC-004)
- [ ] Arabic and English confirmation emails render correctly in agreed email clients (SC-006)
- [ ] Rate-limit retries follow the 3-retry / 1-hour window rule (SC-007)
