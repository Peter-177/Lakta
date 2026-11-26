# Implementation Plan: Resend Email Notification System

**Branch**: `006-email-notifications-resend` | **Date**: 2026-11-25 | **Spec**: `specs/006-email-notifications/spec.md`

**Builds on**: `002-booking-payment-lifecycle`, `003-payment-proof-storage`, `004-admin-dashboard-review`, `005-cancellation-refund-policy`. Those features fire the events; this feature defines the email templates, the `sendNotification` utility, the complete `notification_logs` schema, and the rate-limit retry cron.

---

## Summary

Implement a `sendNotification(payload)` utility that creates a `pending` log row, renders a
React Email template, calls Resend server-side, and updates the row to `sent` or `failed` —
all in a detached Promise that never blocks the calling Server Action. Add a retry cron for
HTTP 429 rate-limit failures (max 3 retries, 1-hour window). Two schema changes:
`customer_locale` on `bookings`; complete `notification_logs` table.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 15 App Router

**Primary Dependencies**:
- Resend Node SDK — `resend.emails.send()`
- React Email — server-rendered HTML email templates
- next-intl server API — `getTranslations('emails')` for bilingual templates
- luxon — UTC→Cairo conversion for all times in email bodies

**New DB migration**: `customer_locale` on `bookings` + `notification_logs` table. See `contracts/database.sql`.

**Email templates**: 5 React Email components in `src/lib/notifications/templates/`. Each component
receives only serializable props; no async calls inside templates.

**Retry cron**: `/api/cron/retry-notifications` — Vercel Cron, every 5 minutes, same `x-cron-secret` protection as expiry cron. Processes at most 50 rows per run.

**Testing**: Jest. `sendNotification` tests use a Resend mock (`jest.mock('@/lib/resend')`).
Integration tests verify the `notification_logs` rows in a real Supabase local DB.

**Key constraint**: `sendNotification` is never awaited by its caller. The caller calls
`void sendNotification(payload)` and returns immediately (FR-010).

---

## Constitution Check

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Partial | ✅ PASS | Email templates and `sendNotification` utility are not booking logic. The booking actions that call `sendNotification` are already human-authored per their own features (002–005). |
| II. Database-Level Data Integrity | Yes | ✅ PASS | `notification_type` CHECK constraint; `attempt_number` CHECK (1–4); `status` CHECK. |
| III. UTC Timestamps | Yes | ✅ PASS | All times stored UTC. Cairo conversion in React Email templates via luxon at render time. |
| IV. Server-Side Authorization | Yes | ✅ PASS | `sendNotification` is server-side only; never callable from browser. Retry cron protected by `x-cron-secret`. |
| V. Test Coverage for Time and State Logic | Partial | ⚠️ REQUIRED | Retry timing (1-hour window, `next_retry_at` computation) and staleness check logic MUST have unit tests before merge. |
| VI. Secret Exclusion | Yes | ⚠️ REQUIRED | `RESEND_API_KEY` MUST NOT appear in browser bundles, source maps, `notification_logs.error_message`, or emails. Scrubbing logic MUST be tested. |
| VII. Internationalization | Yes | ✅ PASS | Customer emails bilingual (AR/EN) via next-intl. Arabic emails use `dir="rtl"` on HTML root (email-specific approach; CSS logical properties are for web UI only). |

**Gate result**: PASS with requirements on Principles V and VI.

---

## Project Structure

### Documentation (this feature)

```text
specs/006-email-notifications-resend/
├── plan.md              # This file
├── research.md          # Phase 0 output (8 decisions)
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output (10 scenarios)
├── contracts/
│   ├── send-notification.ts  # TypeScript interfaces for payload types and utility
│   └── database.sql          # Migration DDL + notification log lifecycle SQL
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code

```text
src/
└── lib/
    └── notifications/
        ├── send-notification.ts        # Core utility (server-side only)
        ├── resend-client.ts            # Resend SDK singleton (service-role only)
        ├── error-classifier.ts         # Classifies Resend errors (429 vs other)
        ├── secret-scrubber.ts          # Removes credentials from error messages
        └── templates/
            ├── admin-proof-uploaded.tsx
            ├── customer-confirmed.tsx
            ├── customer-rejected.tsx
            ├── customer-cancelled-refundable.tsx
            └── customer-cancelled-forfeited.tsx

src/app/api/cron/
└── retry-notifications/
    └── route.ts                        # GET — retry cron endpoint

tests/
├── unit/
│   └── notifications/
│       ├── error-classifier.test.ts    # HTTP status → retry/no-retry classification
│       ├── retry-timing.test.ts        # 1-hour window, next_retry_at computation (Principle V)
│       ├── staleness-check.test.ts     # Rejection retry stopped on booking status change
│       └── secret-scrubber.test.ts     # API key not present in scrubbed error (Principle VI)
└── integration/
    └── notifications/
        ├── send-notification.test.ts   # Pending→sent/failed lifecycle; fire-and-forget
        ├── retry-cron.test.ts          # Retry eligibility, max retries, idempotency
        └── email-content.test.ts       # Template rendering for all 5 types (AR + EN)
```

---

## Complexity Tracking

**Decision 6 (RTL via `dir="rtl"` not logical CSS)**: Email clients have patchy support for
CSS logical properties. Using `dir="rtl"` on the HTML root is the email standard (supported by
Gmail, Outlook, Apple Mail). This is an intentional exception to Constitution Principle VII,
which governs web UI CSS. Justified because email rendering is not controlled by the app's CSS.

No other constitution deviations.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 8 decisions; NEEDS CLARIFICATION on sender domain resolved.

**Key resolved decisions**:
1. Flat `notification_logs` with `parent_id` for retries (over two-table design)
2. INSERT `pending` before Resend call; UPDATE after in detached Promise
3. Rate-limit retry: Vercel Cron every 5 min; max 4 attempts, 1-hour window
4. `customer_locale` on `bookings`; fallback `'ar'`
5. Dev: `onboarding@resend.dev` sender placeholder; prod: `RESEND_SENDER_EMAIL`
6. React Email for templates; `dir="rtl"` for Arabic (email-specific exception to Principle VII)
7. HTTP 429 → retry-eligible; all others → not retried
8. Admin review link: `{SITE_URL}/admin/bookings/{id}`; customer link: `{SITE_URL}/bookings/{id}`

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — `customer_locale` column; complete `notification_logs` DDL; notification types table; retry guard conditions; env vars
- [contracts/send-notification.ts](./contracts/send-notification.ts) — `NotificationPayload` union type (5 variants), `sendNotification` signature, `RetryNotificationsCronResult`
- [contracts/database.sql](./contracts/database.sql) — Migration DDL + lifecycle SQL + retry cron query + rollback
- [quickstart.md](./quickstart.md) — 10 validation scenarios covering SC-001–SC-008

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
