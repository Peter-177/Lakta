# Global Implementation Roadmap: Lakta Media Production

**Date**: 2026-11-25 | **Features**: 001–008 | **Stack**: Next.js 15 App Router, TypeScript, Tailwind CSS v4, Clerk, Supabase, Resend, next-intl, luxon

---

## Execution Order (Waves)

Each Wave can begin only when all previous Waves are ✅ complete.

| Wave | Features | Why this order |
|---|---|---|
| Wave 1 | 008 (design system) + 007 (i18n) | CSS tokens and next-intl routing must exist before any page is built. Can run in parallel. |
| Wave 2 | 001 (slots) | Foundation DB tables. All booking logic depends on `studios`, `studio_schedules`, `bookings` tables and the `booking_status` enum. |
| Wave 3 | 002 (booking lifecycle) | Full booking flow: `createBooking`, `uploadPaymentProof`, admin actions, cron, cancellation. Extends the 001 schema. |
| Wave 4 | 003 (proof upload) + 006 (email) | 003 builds on 002 bookings table + payment_proofs. 006 implements `sendNotification` and adds `customer_locale` + `notification_logs` to 002's schema. Run in parallel. |
| Wave 5 | 004 (admin dashboard) + 005 (cancellation) | Both require 002 bookings + 003 proof + 006 email sending. Run in parallel. |

---

## Cross-Feature Dependency Map

```
007 (i18n routing)
 └── required by all pages in 001–006 ([locale] route segment)

008 (design tokens)
 └── required by all UI components in 001–006

001 (slot scheduling)
 └── provides: studios table, studio_schedules, booking_status enum,
               idx_unique_active_studio_slot, generateDaySlots(), getAvailability()
 └── required by: 002, 003, 004, 005

002 (booking lifecycle)
 └── provides: bookings (extended), payment_proofs, booking_audit_logs,
               refund_records, notification_logs, studio_settings tables
               createBooking, uploadPaymentProof, confirmBooking, rejectBooking,
               cancelBooking, markRefundComplete Server Actions
               /api/cron/expire-bookings route handler
 └── required by: 003, 004, 005, 006

003 (proof storage)
 └── provides: uploadPaymentProof implementation, getProofSignedUrl,
               payment-proofs private Supabase Storage bucket
               current_proof_id FK on bookings (migration)
 └── required by: 004 (admin reads signed URL), 005 (refund admin reads proof)

006 (email)
 └── provides: sendNotification() utility, React Email templates (5 types),
               customer_locale column on bookings,
               notification_logs complete implementation,
               /api/cron/retry-notifications route handler
 └── required by: 003, 004, 005 (all call void sendNotification())
 └── NOTE: 006 must land before 003/004/005 finalize email calls

004 (admin dashboard)
 └── provides: confirmBooking Server Action, rejectBooking Server Action,
               /api/cron/expire-bookings (implemented here),
               admin dashboard page, booking filters, metric cards
               current_proof_id column on bookings
 └── required by: 005 (confirmed_at comes from 004's confirmation)

005 (cancellation)
 └── provides: getCancellationPreview, cancelBooking, getPendingRefunds,
               markRefundComplete Server Actions
               cancelled_at/by/reason columns + refund_records table migration
 └── required by: nothing downstream
```

---

## Shared Infrastructure Tasks

The following are created once in a specific feature but used by all:

| Infrastructure item | Defined in | Used by |
|---|---|---|
| Supabase client setup (`src/lib/supabase/client.ts`) | 001 | all |
| Clerk middleware + auth helpers | 001 | 002, 003, 004, 005, 006, 007 |
| `booking_status` enum | 001 | 002, 003, 004, 005, 006 |
| `generateDaySlots()` pure function | 001 | 002 (slot validation) |
| next-intl `[locale]` routing | 007 | 001–006 pages |
| `formatCairoTime()` utility | 007 | 001–006 UI components |
| Tailwind v4 `@theme` color tokens | 008 | all UI components |
| `notification_logs` table | 002 (schema), 006 (implementation) | 003, 004, 005 |
| `sendNotification()` utility | 006 | 003, 004, 005 |
| `customer_locale` column on bookings | 006 | 004, 005, 007 |
| `payment-proofs` private Supabase Storage bucket | 002 (schema), 003 (upload logic) | 004 |

---

## DB Migration Order

Apply these migrations in **this exact order**. Each depends on the previous.

| Order | Migration file | Schema changes |
|---|---|---|
| 1 | `supabase/migrations/001_slot_scheduling.sql` | CREATE TYPE booking_status; CREATE studios; CREATE studio_schedules; CREATE bookings (base); CREATE idx_unique_active_studio_slot; CREATE idx_bookings_active_range |
| 2 | `supabase/migrations/002_booking_lifecycle.sql` | ALTER TABLE bookings ADD (reference_code, customer_name, customer_email, customer_phone, expires_at, confirmed_at, confirmed_by, rejection_count, last_rejection_reason, last_rejection_at, cancelled_at, cancelled_by, cancellation_reason, free_cancellation_deadline); CREATE payment_proofs; CREATE booking_audit_logs; CREATE refund_records; CREATE notification_logs (schema); CREATE studio_settings; CREATE idx_one_active_booking_per_customer |
| 3 | `supabase/migrations/003_payment_proof_storage.sql` | ALTER TABLE bookings ADD current_proof_id uuid FK → payment_proofs(id); CREATE INDEX idx_bookings_status_slot_start |
| 4 | `supabase/migrations/005_cancellation.sql` | ALTER TABLE bookings ADD (free_cancellation_deadline_utc, cancellation_reason updated); CREATE refund_records (final); partial unique index on refund_records(booking_id) |
| 5 | `supabase/migrations/006_email_notifications.sql` | ALTER TABLE bookings ADD customer_locale text DEFAULT 'ar'; CREATE notification_logs (complete with parent_id, is_retry_eligible, attempt_number, next_retry_at) |

> **NOTE**: Feature 004 adds `current_proof_id` to bookings (same as 003's migration). Feature 004's migration merges into the 003 migration file or is listed as an additive ALTER in its own file. Do NOT apply the same column twice.

---

## Environment Variables Checklist

Before starting any Wave 2+ implementation, all env vars must be in `.env.local`:

```bash
# Supabase (001+)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=        # NO NEXT_PUBLIC_ prefix (Constitution Principle VI)

# Clerk (001+)
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=                 # NO NEXT_PUBLIC_ prefix

# Cron security (002+)
CRON_SECRET=                      # NO NEXT_PUBLIC_ prefix

# Resend (006+)
RESEND_API_KEY=                   # NO NEXT_PUBLIC_ prefix
RESEND_FROM_ADDRESS=
STUDIO_ADMIN_EMAIL=

# App URL (006+)
NEXT_PUBLIC_APP_URL=
```

---

## Testing Checklist

| Test | Command | What it verifies |
|---|---|---|
| Slot unit tests | `pnpm test tests/unit/slots/` | generateDaySlots(), Friday blocking, overnight attribution, DST |
| Anti-double-booking integration | `pnpm test tests/integration/bookings/anti-double-booking.test.ts` | Exactly one of N concurrent inserts succeeds (real Postgres) |
| Booking lifecycle unit tests | `pnpm test tests/unit/booking/` | expires_at calc, free-cancellation window, grace period |
| Booking lifecycle integration | `pnpm test tests/integration/bookings/` | createBooking, uploadProof, adminConfirm/reject, autoExpiry |
| Cancellation unit tests | `pnpm test tests/unit/cancellation/` | deadline formula, all 4 cases, daylight saving |
| Cancellation integration | `pnpm test tests/integration/cancellation/` | boundary second, session-started guard, concurrent cancel |
| CountdownTimer component | `pnpm test tests/unit/components/countdown-timer.test.tsx` | Time remaining, expired state, never device-clock-dependent |
| ProofUploader component | `pnpm test tests/unit/components/proof-uploader.test.tsx` | State machine: idle→selected→uploading→success/error |
| i18n key parity | `pnpm run i18n:check` | Every key in ar.json exists in en.json and vice versa |
| Build | `pnpm build` | No TypeScript errors, no missing translations |
| RTL layout | `pnpm test tests/e2e/rtl-layout.test.ts` | html[dir], chevron rotation, glow position fixed |
| Language switch state | `pnpm test tests/e2e/language-switch.test.ts` | Form values preserved across locale nav |
| Cairo time display | `pnpm test tests/unit/i18n/format-cairo-time.test.ts` | UTC→Cairo for standard, overnight, DST cases |

---

## MVP Scope

Minimum viable product = **Wave 1 + Wave 2 + Wave 3 (US1 + US3 + US5)**.

A customer can:
1. See the slot calendar in Arabic with correct availability.
2. Reserve a slot and see checkout with InstaPay instructions and countdown.
3. Upload payment proof.
4. Have their unpaid booking auto-expire if they don't pay.

An admin can:
5. See bookings with proof uploaded.
6. Confirm or reject with server-side auth.

Everything else (cancellation, refunds, email, design polish, language switch) can follow.

---

## Task File Index

| Feature | Tasks file |
|---|---|
| 001 Slot Scheduling | `specs/001-slot-scheduling-availability/tasks.md` |
| 002 Booking Lifecycle | `specs/002-booking-payment-lifecycle/tasks.md` |
| 003 Payment Proof Storage | `specs/003-payment-proof-storage/tasks.md` |
| 004 Admin Dashboard Review | `specs/004-admin-dashboard-review/tasks.md` |
| 005 Cancellation Refund Policy | `specs/005-cancellation-refund-policy/tasks.md` |
| 006 Email Notifications | `specs/006-email-notifications-resend/tasks.md` |
| 007 Bilingual i18n RTL | `specs/007-bilingual-i18n-rtl/tasks.md` |
| 008 Design System UI | `specs/008-design-system-ui/tasks.md` |
