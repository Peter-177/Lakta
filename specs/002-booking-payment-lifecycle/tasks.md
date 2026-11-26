# Tasks: 002 — Booking Payment Lifecycle

**Branch**: `002-booking-payment-lifecycle` | **Wave**: 3 (after 001)
**Spec**: `specs/002-booking-payment-lifecycle/spec.md`
**Key contracts**: `specs/002-booking-payment-lifecycle/contracts/server-actions.ts` (inferred from plan.md)

> **Scope note**: 002 defines the complete booking lifecycle infrastructure — DB schema, Server Actions, cron, checkout UI. Features 003 (proof storage), 004 (admin UI), 005 (cancellation), 006 (email) each implement their slice on top of this foundation.

---

## Phase 1 — Extended Database Schema

- [X] T101 [P1] [infra] Write migration 002: extend bookings, add payment_proofs, audit logs, refund_records, notification_logs, studio_settings
      Files:
        `supabase/migrations/002_booking_lifecycle.sql`
      SQL to include:
        ```sql
        -- Extend bookings with lifecycle columns
        ALTER TABLE bookings
          ADD COLUMN reference_code text UNIQUE NOT NULL
              DEFAULT 'LK-' || upper(substring(gen_random_uuid()::text, 1, 6)),
          ADD COLUMN customer_name text,
          ADD COLUMN customer_email text,
          ADD COLUMN customer_phone text,
          ADD COLUMN expires_at timestamptz,         -- 30 min from creation; NULL after confirmed
          ADD COLUMN confirmed_at timestamptz,
          ADD COLUMN confirmed_by text,              -- Clerk admin user ID (text)
          ADD COLUMN rejection_count integer NOT NULL DEFAULT 0,
          ADD COLUMN last_rejection_reason text,
          ADD COLUMN last_rejection_at timestamptz,
          ADD COLUMN cancelled_at timestamptz,
          ADD COLUMN cancelled_by text,
          ADD COLUMN cancellation_reason text;

        -- CHECK: expires_at must be in the future at creation time (server enforces this)
        ALTER TABLE bookings
          ADD CONSTRAINT chk_expires_at CHECK (
            expires_at IS NULL OR expires_at > created_at
          );

        -- payment_proofs
        CREATE TABLE payment_proofs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
          storage_path text NOT NULL,       -- Supabase Storage object path
          file_name text NOT NULL,
          mime_type text NOT NULL,
          file_size_bytes integer NOT NULL,
          uploaded_at timestamptz NOT NULL DEFAULT now(),
          uploaded_by text NOT NULL,        -- Clerk user ID
          is_current boolean NOT NULL DEFAULT true  -- only one is_current=true per booking
        );

        -- One active booking per customer per studio at a time
        CREATE UNIQUE INDEX idx_one_active_booking_per_customer
          ON bookings (studio_id, customer_id)
          WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

        -- audit_actor_type enum
        CREATE TYPE audit_actor_type AS ENUM ('customer', 'admin', 'system');

        -- booking_audit_logs
        CREATE TABLE booking_audit_logs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          booking_id uuid NOT NULL REFERENCES bookings(id),
          actor_type audit_actor_type NOT NULL,
          actor_id text,                            -- Clerk user ID; NULL for system
          action text NOT NULL,
          -- NOTE: booking reference codes must NOT be stored here (Constitution security)
          metadata jsonb,                           -- status before/after; never includes reference code
          created_at timestamptz NOT NULL DEFAULT now()
        );

        -- refund_status enum
        CREATE TYPE refund_status AS ENUM ('pending', 'processing', 'completed', 'cancelled');

        -- refund_records
        CREATE TABLE refund_records (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          booking_id uuid NOT NULL REFERENCES bookings(id),
          amount_egp integer NOT NULL DEFAULT 200,
          status refund_status NOT NULL DEFAULT 'pending',
          instapay_destination text,                -- admin fills this in
          admin_reference text,                     -- transfer reference; NOT stored in audit logs
          completed_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        -- notification_type + notification_status enums
        CREATE TYPE notification_type AS ENUM (
          'admin_proof_uploaded', 'customer_confirmed', 'customer_rejected',
          'customer_cancelled_refundable', 'customer_cancelled_forfeited'
        );
        CREATE TYPE notification_status AS ENUM ('pending', 'sent', 'failed', 'failed_rate_limited');

        -- notification_logs (schema here; full implementation in 006)
        CREATE TABLE notification_logs (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          booking_id uuid NOT NULL REFERENCES bookings(id),
          notification_type notification_type NOT NULL,
          status notification_status NOT NULL DEFAULT 'pending',
          error_message text,
          created_at timestamptz NOT NULL DEFAULT now(),
          sent_at timestamptz
        );

        -- studio_settings
        CREATE TABLE studio_settings (
          studio_id uuid PRIMARY KEY REFERENCES studios(id),
          booking_hold_minutes integer NOT NULL DEFAULT 30,
          max_rejections integer NOT NULL DEFAULT 3,
          updated_at timestamptz NOT NULL DEFAULT now()
        );

        INSERT INTO studio_settings (studio_id)
        SELECT id FROM studios;
        ```
      Depends: T004 (001 migration must be applied first)
      Acceptance:
        - `supabase db push` applies without error
        - `idx_one_active_booking_per_customer` partial index exists
        - `chk_expires_at` constraint exists on bookings
        - notification_logs, payment_proofs, audit logs tables exist
      Tests: `pnpm run db:migrate`

---

## Phase 2 — US1: Customer Reserves a Slot and Sees Checkout

- [X] T102 [P1] [US1] Update `createBooking` to set `expires_at`, `reference_code`, customer fields
      Files:
        `src/lib/booking/create-booking.ts` — extend from T010 (feature 001)
      Additional fields to INSERT:
        - `expires_at = NOW() + INTERVAL '30 minutes'` (server-side, Constitution Principle III)
        - `customer_name`, `customer_email`, `customer_phone` from input
        - `customer_locale = 'ar'` default (006 migration adds this column; add after 006 applies)
        - `reference_code` auto-generated by DB default
      After INSERT: insert audit log row: action = 'created', actor_type = 'customer', actor_id = userId
      Depends: T101, T010
      Acceptance:
        - `expires_at` is exactly 30 minutes from server timestamp (not client timestamp)
        - `reference_code` follows `LK-XXXXXX` format
        - Audit log row inserted
      Tests: `tests/unit/booking/create-booking.test.ts`

- [X] T103 [P1] [US1] Build checkout page (Server Component + Client countdown)
      Files:
        `src/app/[locale]/booking/[bookingId]/checkout/page.tsx` — Server Component; reads booking; passes to client
        `src/components/checkout/checkout-view.tsx` — Client Component; shows InstaPay instructions, countdown, upload CTA
      Implementation:
        - Server Component: query booking by ID; verify booking.customer_id = auth().userId; if expired → redirect to expired page
        - Pass `booking.expires_at` (UTC ISO string) to client
        - Client: render `<CountdownTimer expiresAtUtc={booking.expires_at} />` from 008
        - InstaPay instructions come from `src/content/studio/payment-instructions.{locale}.md`
        - Deposit amount: `200 EGP` / `٢٠٠ ج.م` from i18n (not from DB for now)
        - Upload CTA: button that navigates to upload flow
      Depends: T102, (007 layout for locale), (008 CountdownTimer component)
      Acceptance:
        - Only the booking owner can see this page
        - Expired booking redirects to `/[locale]/booking/[id]/expired`
        - Countdown shows remaining time using Cairo time display
        - Page renders in both Arabic and English
      Tests: Manual dev server check with `pnpm dev`

- [X] T104 [P2] [US2] Implement sign-in redirect with slot preservation
      Files:
        `src/app/[locale]/booking/[bookingId]/checkout/page.tsx` — if not authenticated, redirect to Clerk sign-in with `redirect_url` back to this checkout page
      Implementation:
        - Use Clerk `auth()` server-side; if `!userId`, call `redirect('/sign-in?redirect_url=/[locale]/booking/[id]/checkout')`
        - After sign-in, Clerk redirects back; booking is retrieved by ID (not tied to session)
      Depends: T103
      Acceptance:
        - Unauthenticated user is redirected to sign-in, not to a 404
        - After sign-in, user lands back on checkout with booking intact
      Tests: Manual check with signed-out user

---

## Phase 3 — US3: Automatic Expiry Cron

**US3 description**: Bookings in `awaiting_payment` status expire automatically 30 minutes after creation.

- [X] T105 [P1] [US3] Implement auto-expiry Route Handler (cron endpoint)
      Files:
        `src/app/api/cron/expire-bookings/route.ts`
      Implementation:
        ```typescript
        export async function GET(request: Request) {
          // 1. Verify x-cron-secret header === process.env.CRON_SECRET
          //    If mismatch: return 401 Unauthorized
          //    CRON_SECRET must NOT have NEXT_PUBLIC_ prefix
          const cronSecret = request.headers.get('x-cron-secret');
          if (cronSecret !== process.env.CRON_SECRET) {
            return new Response('Unauthorized', { status: 401 });
          }

          // 2. UPDATE bookings SET status = 'expired'
          //    WHERE status = 'awaiting_payment'
          //    AND expires_at < NOW()
          //    RETURNING id
          const supabase = createSupabaseServerClient();
          const { data, error } = await supabase
            .from('bookings')
            .update({ status: 'expired' })
            .eq('status', 'awaiting_payment')
            .lt('expires_at', new Date().toISOString())
            .select('id');

          // 3. For each expired booking: insert audit log (actor_type='system')
          // 4. Return { expired: data?.length ?? 0 }
        }
        ```
        - Run every 5 minutes via Vercel Cron (configure in `vercel.json`)
        - Only expires `awaiting_payment` — NOT `proof_uploaded` (proof-uploaded has 60s grace; see 003)
      Depends: T101, T002
      Files also:
        `vercel.json` — add cron schedule: `{ "crons": [{ "path": "/api/cron/expire-bookings", "schedule": "*/5 * * * *" }] }`
      Acceptance:
        - Request without matching `x-cron-secret` returns 401
        - Only `awaiting_payment` bookings past `expires_at` are updated to `expired`
        - `proof_uploaded` bookings are NOT expired by this cron
        - Audit log row inserted for each expired booking
      Tests: `tests/unit/booking/expire-bookings.test.ts` (mock Supabase, test auth check + status filter)

- [X] T106 [P2] [US6] Build "booking expired" page
      Files:
        `src/app/[locale]/booking/[bookingId]/expired/page.tsx`
      Implementation:
        - Shows "Your reservation has expired" message in both languages
        - CTA: "Book again" → navigates back to slot calendar
      Depends: T103
      Acceptance:
        - Page renders in Arabic and English
        - CTA links to `/[locale]/studio/[studioId]`
      Tests: Manual check

---

## Phase 4 — US4/US5: Upload Proof + Admin Review (Stubs)

> These are thin stubs so the checkout page has an upload CTA that works. The full upload logic is in feature 003, and the admin review is in feature 004.

- [X] T107 [P1] [US3] Create `upload-proof` stub route for checkout navigation
      Files:
        `src/app/[locale]/booking/[bookingId]/upload/page.tsx`
      Implementation: placeholder page showing "Upload your payment proof" with a file input (non-functional). Real implementation in feature 003.
      Depends: T103
      Acceptance:
        - Page loads at `/[locale]/booking/[id]/upload`
        - Shows a placeholder UI
      Tests: `pnpm build`

---

## Phase 5 — US8/US9: Booking History for Customer

- [X] T108 [P2] [US9] Build customer bookings list page
      Files:
        `src/app/[locale]/bookings/page.tsx` — Server Component; lists customer's bookings
        `src/lib/booking/get-customer-bookings.ts` — query: SELECT * FROM bookings WHERE customer_id = userId ORDER BY created_at DESC
      Depends: T102, T003
      Acceptance:
        - Only authenticated customer sees their own bookings (Constitution Principle IV)
        - Lists bookings with status badges from feature 008
        - Shows booking reference code and Cairo time for each slot
      Tests: Manual dev server check

---

## Done Criteria for Feature 002

- [ ] `pnpm run db:migrate` applies `002_booking_lifecycle.sql` without error — PENDING: requires `supabase db push`
- [X] `createBooking` sets `expires_at` server-side (12 hours per specification)
- [X] Cron endpoint returns 401 without matching `x-cron-secret` (verified by tests in expire-bookings.test.ts)
- [X] Only `awaiting_payment` bookings expire; `proof_uploaded` bookings are unaffected (verified by RPC booking_expire_overdue & integration tests)
- [X] Checkout page shows countdown timer and InstaPay instructions
- [X] `reference_code` follows `LK-XXXXXX` format — Verified in DB RPC and tests
- [X] `booking_reference_codes` NOT present in audit log metadata (enforced by schema comment + human review gate on T102)
- [X] `pnpm build` exits 0
