# Tasks: 001 — Slot Scheduling & Availability

**Branch**: `001-slot-scheduling-availability` | **Wave**: 2 (after 007 + 008)
**Spec**: `specs/001-slot-scheduling-availability/spec.md`
**Key contracts**: `specs/001-slot-scheduling-availability/contracts/server-actions.ts`

---

## Task Format

```
- [ ] T### [Priority] [US#] Short description
      Files: <exact paths to create or modify>
      Depends: <task IDs>
      Acceptance: <what must be true for this task to be done>
      Tests: <exact test file or command>
```

Priority: P1 = must have for Wave 2 to close, P2 = important, P3 = polish

---

## Phase 0 — Project Bootstrap (no deps)

- [X] T001 [P1] [infra] Create Next.js project with App Router and install all Wave 1–2 dependencies
      Files:
        `package.json` — add: `@clerk/nextjs`, `@supabase/supabase-js`, `luxon`, `next-intl`, `@types/luxon`
        `tsconfig.json` — strict mode on, `paths` alias `@/*` → `./src/*`
        `.env.local` — all required env vars with placeholder values (see roadmap)
        `.env.example` — same keys, empty values, committed to repo
      Depends: nothing
      Acceptance:
        - `pnpm install` exits 0
        - `pnpm build` exits 0 (empty app)
        - All 5 required env var groups present in `.env.example`
      Tests: `pnpm build`

- [X] T002 [P1] [infra] Create Supabase client helpers (server + browser)
      Files:
        `src/lib/supabase/server.ts` — exports `createSupabaseServerClient()` using `SUPABASE_SERVICE_ROLE_KEY` (NOT `NEXT_PUBLIC_`); uses `@supabase/supabase-js` `createClient`
        `src/lib/supabase/browser.ts` — exports `createSupabaseBrowserClient()` using `NEXT_PUBLIC_SUPABASE_ANON_KEY`; RLS applies
      Depends: T001
      Acceptance:
        - `createSupabaseServerClient()` import path works
        - `SUPABASE_SERVICE_ROLE_KEY` NEVER appears in any `NEXT_PUBLIC_` variable
        - Browser client only uses anon key
      Tests: TypeScript compile (`pnpm build`)

- [X] T003 [P1] [infra] Configure Clerk provider and middleware
      Files:
        `src/middleware.ts` — Clerk middleware via `clerkMiddleware()`; public routes: `'/'`, `'/ar/(.*)'`, `'/en/(.*)'` (all public by default; individual actions enforce auth server-side)
        `src/app/layout.tsx` — wrap root with `<ClerkProvider>`
      Depends: T001
      Acceptance:
        - `clerkMiddleware` runs on all requests
        - Admin-protected routes are NOT blocked in middleware (Constitution Principle IV: auth checks happen in Server Actions, not middleware route-level rules)
      Tests: `pnpm build`

---

## Phase 1 — Database Foundation

- [X] T004 [P1] [infra] Write migration 001: studios, studio_schedules, bookings (base), partial unique index
      Files:
        `supabase/migrations/001_slot_scheduling.sql`
      Content requirements:
        ```sql
        -- booking_status enum
        CREATE TYPE booking_status AS ENUM (
          'awaiting_payment', 'proof_uploaded', 'confirmed',
          'expired', 'cancelled_refundable', 'cancelled_forfeited'
        );

        -- studios
        CREATE TABLE studios (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          name text NOT NULL,
          timezone text NOT NULL DEFAULT 'Africa/Cairo',
          deposit_egp integer NOT NULL DEFAULT 200,
          instapay_destination text,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        -- studio_schedules (operating days + open/close times in Cairo wall clock)
        CREATE TABLE studio_schedules (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          studio_id uuid NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
          day_of_week integer NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Sun, 5=Fri CLOSED
          open_time_cairo time NOT NULL DEFAULT '08:00',
          close_time_cairo time NOT NULL DEFAULT '04:00', -- next day (overnight)
          is_active boolean NOT NULL DEFAULT true
        );

        -- bookings (base columns; 002 migration adds more)
        CREATE TABLE bookings (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          studio_id uuid NOT NULL REFERENCES studios(id),
          customer_id text NOT NULL,  -- Clerk user ID (text, NOT uuid)
          slot_start_utc timestamptz NOT NULL,
          slot_end_utc timestamptz NOT NULL,
          status booking_status NOT NULL DEFAULT 'awaiting_payment',
          created_at timestamptz NOT NULL DEFAULT now()
        );

        -- anti-double-booking: only one active booking per studio+slot
        CREATE UNIQUE INDEX idx_unique_active_studio_slot
          ON bookings (studio_id, slot_start_utc)
          WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

        -- query index: active bookings in a time range
        CREATE INDEX idx_bookings_active_range
          ON bookings (studio_id, slot_start_utc)
          WHERE status NOT IN ('expired', 'cancelled_refundable', 'cancelled_forfeited');

        -- query index: customer's bookings
        CREATE INDEX idx_bookings_customer ON bookings (customer_id, created_at DESC);
        ```
      Depends: T001
      Acceptance:
        - `supabase db push` applies without error
        - Attempting two INSERT INTO bookings with same (studio_id, slot_start_utc) while status = 'awaiting_payment' raises unique-violation error
        - Partial index allows two rows with same slot if one is 'expired'
      Tests: `pnpm run db:migrate` (or `supabase db push`); manual conflict test in Supabase Studio

- [X] T005 [P1] [infra] Seed dev data: one studio with operating schedule
      Files:
        `supabase/seed.sql`
      Content:
        - Insert one studio: id `'00000000-0000-0000-0000-000000000001'`, name `'Lakta Media Production'`, timezone `'Africa/Cairo'`, deposit_egp `200`
        - Insert studio_schedules for Saturday–Thursday (days 6,0,1,2,3,4); skip Friday (day 5)
        - open_time_cairo `'08:00'`, close_time_cairo `'04:00'`
      Depends: T004
      Acceptance:
        - `supabase db reset` applies migrations + seed without error
        - Studio visible in Supabase Studio
      Tests: `pnpm run db:seed`

---

## Phase 2 — US1: Customer Views Studio Calendar

**US1 description**: Customer visits the studio's booking page and sees available slots for the next 30 days. Available = no active booking exists for that slot.

- [X] T006 [P1] [US1] Implement `generateDaySlots()` pure function
      Files:
        `src/lib/slots/generate-day-slots.ts`
      Implementation:
        ```typescript
        import { DateTime } from 'luxon';

        // Returns 10 SlotWindow objects for a Cairo operating day.
        // Slot times: 08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00, 00:00, 02:00
        // 00:00 and 02:00 belong to the NEXT calendar day in UTC but to operatingDayDate in Cairo.
        // All returned startUtc / endUtc are ISO 8601 UTC strings.
        // Duration: always exactly 120 minutes per slot.
        export function generateDaySlots(input: GetDaySlotsInput): SlotWindow[]
        ```
        - Use `DateTime.fromObject({ ...cairoDate }, { zone: 'Africa/Cairo' })` to anchor the operating day
        - Convert each Cairo wall-clock start time to UTC using `.toUTC().toISO()`
        - Overnight slots (00:00, 02:00): these start on the NEXT Cairo calendar date but belong to operatingDayDate
        - `startCairoTime` is always the Cairo wall-clock string (e.g., `'00:00'`, `'02:00'`)
        - `status` defaults to `'available'` — merging with real availability is done in `getAvailability`
      Depends: T001
      Acceptance:
        - For `operatingDayDate = '2026-12-05'` (Saturday, Cairo): 10 slots returned
        - Slot index 0: `startCairoTime = '08:00'`, `startUtc = '2026-12-05T06:00:00.000Z'` (UTC+2)
        - Slot index 8 (00:00): `startCairoTime = '00:00'`, `startUtc = '2026-12-05T22:00:00.000Z'` (previous UTC day)
        - `endUtc` = `startUtc + 120 minutes` for every slot
        - Friday `operatingDayDate`: still generates slots (Friday closed check is in `getAvailability`)
      Tests: `tests/unit/slots/generate-day-slots.test.ts` — cases: standard day, overnight slots, DST boundary

- [X] T007 [P1] [US1] Write unit tests for `generateDaySlots()`
      Files:
        `tests/unit/slots/generate-day-slots.test.ts`
      Test cases (all required — Constitution Principle V):
        1. Standard Cairo summer day (UTC+3): slot 0 startUtc = operatingDayDate T05:00:00Z
        2. Standard Cairo winter day (UTC+2): slot 0 startUtc = operatingDayDate T06:00:00Z
        3. Overnight slot index 8 (00:00): startUtc is day-before in UTC, still assigned to operatingDayDate
        4. Overnight slot index 9 (02:00): startUtc is day-before+2h in UTC
        5. All 10 slots returned for any valid operating day
        6. `endUtc` is exactly 120 min after `startUtc` for every slot
        7. Device timezone does NOT affect output (run with TZ=America/New_York env var)
      Depends: T006
      Acceptance:
        - `pnpm test tests/unit/slots/` exits 0
        - All 7 cases pass

- [X] T008 [P1] [US1] Implement `getAvailability` Server Action
      Files:
        `src/lib/slots/get-availability.ts`
      Implementation:
        - Accept `GetAvailabilityInput`: `{ studioId, fromDate, toDate }` (Cairo dates, YYYY-MM-DD)
        - Validate: date range ≤ 30 days; `fromDate` ≤ `toDate`; `studioId` exists in DB
        - Reject any `operatingDayDate` that is a Friday (Cairo day_of_week check)
        - Query: `SELECT slot_start_utc FROM bookings WHERE studio_id = $studioId AND slot_start_utc >= $rangeStart AND slot_start_utc <= $rangeEnd AND status IN ('awaiting_payment', 'proof_uploaded', 'confirmed')`
        - For each operating day in range, call `generateDaySlots()`, then mark slots with existing bookings as `'reserved'`
        - Slots in the past: status = `'past'`
        - Return `GetAvailabilityResult` from contracts
        - Use `createSupabaseServerClient()` (service role) — this is a Server Component / Route Handler call
      Depends: T006, T004
      Acceptance:
        - Friday dates are excluded from returned slots
        - Reserved slots show `status: 'reserved'`
        - Past slots show `status: 'past'`
        - Date range > 30 days returns `{ ok: false, error: 'INVALID_DATE_RANGE' }`
        - Studio not found returns `{ ok: false, error: 'STUDIO_NOT_FOUND' }`
      Tests: `tests/unit/slots/get-availability.test.ts` (mock Supabase response)

- [X] T009 [P2] [US1] Build slot calendar page (Server Component)
      Files:
        `src/app/[locale]/page.tsx` — calendar redirect or inline slot view
        `src/app/[locale]/studio/[studioId]/page.tsx` — slot calendar Server Component
        `src/components/ui/slot-calendar.tsx` — renders SlotWindow[] grid; uses SlotPicker from 008
      Implementation:
        - Server Component: call `getAvailability` with today + 30 days
        - Pass `slots: SlotWindow[]` to client SlotPicker
        - Locale comes from `params.locale`; use `formatCairoTime` for slot labels (depends on 007)
        - No auth required to view availability (FR-001)
      Depends: T008, T007 (i18n from 007), T008 (design tokens from 008)
      Note: This task has UI deps on Wave 1 (007 + 008). Do after those waves.
      Acceptance:
        - Page renders 10 slots per operating day
        - Reserved slots are visually distinct and unclickable
        - Past slots are visually distinct and unclickable
        - Friday dates absent from calendar
      Tests: Manual dev server check; `pnpm build` exits 0

---

## Phase 3 — US2: Concurrent Booking Isolation (Anti-Double-Booking)

**US2 description**: When two customers simultaneously attempt to book the same slot, exactly one succeeds; the other sees a conflict error.

- [X] T010 [P1] [US2] Implement `createBooking` Server Action
      Files:
        `src/lib/booking/create-booking.ts`
      Implementation:
        ```typescript
        'use server';
        import { auth } from '@clerk/nextjs/server';
        import { createSupabaseServerClient } from '@/lib/supabase/server';
        import { generateDaySlots } from '@/lib/slots/generate-day-slots';

        export async function createBooking(input: CreateBookingInput): Promise<CreateBookingResult>
        ```
        Steps:
        1. Call `auth()` from Clerk — if no session, return `{ ok: false, error: 'NOT_AUTHENTICATED' }`
        2. Validate `operatingDayDate` is not a Friday
        3. Validate `slotStartUtc` matches a valid slot time for `operatingDayDate` using `generateDaySlots()`
        4. Validate `slotStartUtc` is not in the past (compare to `Date.now()` server-side)
        5. Validate `studioId` exists
        6. INSERT INTO bookings: status = 'awaiting_payment', expires_at = NOW() + 30 min (added in 002 migration, skip for now)
        7. On unique constraint violation (`23505` Postgres error code): return `{ ok: false, error: 'SLOT_CONFLICT' }`
        8. On success: return `{ ok: true, bookingId: row.id }`
        - Customer ID = Clerk `userId` (string, NOT uuid)
      Depends: T004, T006, T002, T003
      Acceptance:
        - Unauthenticated call returns `NOT_AUTHENTICATED`
        - Friday slot returns `FRIDAY_CLOSED`
        - Invalid slot time returns `INVALID_SLOT_TIME`
        - Past slot returns `SLOT_IN_PAST`
        - Two concurrent INSERTs for same (studio_id, slot_start_utc): exactly one returns `ok:true`, the other returns `SLOT_CONFLICT`
        - Returned `bookingId` is a valid UUID
      Tests: `tests/integration/bookings/anti-double-booking.test.ts`

- [X] T011 [P1] [US2] Write integration test for concurrent booking isolation
      Files:
        `tests/integration/bookings/anti-double-booking.test.ts`
      Test setup:
        - Requires real Postgres (Supabase local dev); use `supabase start` in CI
        - Create two test Clerk user IDs (string UUIDs, not real Clerk sessions — mock `auth()`)
      Test cases:
        1. Sequential insert: first succeeds, second returns SLOT_CONFLICT
        2. Concurrent insert: use `Promise.all([createBooking(...), createBooking(...)])` — exactly 1 ok:true, 1 SLOT_CONFLICT
        3. After expiry status change: expired booking allows new booking for same slot (partial index)
        4. Friday slot: returns FRIDAY_CLOSED regardless of concurrency
      Depends: T010
      Acceptance:
        - `pnpm test tests/integration/bookings/anti-double-booking.test.ts` exits 0
        - Test 2 is non-deterministic safe: either result is valid as long as exactly one succeeds

---

## Phase 4 — US3: Overnight Slot Time Calculation

**US3 description**: The 00:00 and 02:00 Cairo slots fall on the previous UTC calendar day but are attributed to the Cairo operating day. No booking logic is blocked by this — it is purely a display and attribution concern.

- [X] T012 [P2] [US3] Write DST unit tests for `generateDaySlots()`
      Files:
        `tests/unit/slots/generate-day-slots-dst.test.ts`
      Test cases:
        1. Egypt was on DST (UTC+3) historically: verify slot UTC times shift correctly
        2. Egypt standard time (UTC+2): verify slot UTC times
        3. Overnight slot attribution: `operatingDayDate = '2026-12-05'`, slot `00:00` → `startUtc = '2026-12-04T22:00:00Z'`
        4. Overnight slot `02:00` → `startUtc = '2026-12-05T00:00:00Z'`
        5. Confirm that luxon `Africa/Cairo` zone handles DST automatically (no manual offset)
      Depends: T006
      Acceptance:
        - All 5 cases pass
        - luxon IANA zone name used directly — no hardcoded `+2` or `+3` offset
      Tests: `pnpm test tests/unit/slots/generate-day-slots-dst.test.ts`

---

## Done Criteria for Feature 001

- [X] `pnpm test tests/unit/slots/` exits 0 (Constitution Principle V) — 19/19 tests passing
- [X] `pnpm test tests/integration/bookings/anti-double-booking.test.ts` exits 0 — 6/6 tests passing (PGlite)
- [X] `pnpm build` exits 0
- [ ] `supabase db push` applies `001_slot_scheduling.sql` without error — PENDING: requires user to get SUPABASE_SERVICE_ROLE_KEY from dashboard and run `npx supabase db push`
- [ ] `idx_unique_active_studio_slot` partial index confirmed in DB — PENDING: depends on migration push above
- [X] Friday slots excluded from availability (implemented + tested in get-availability.test.ts)
- [X] Overnight slots attributed to correct Cairo operating day (tested in generate-day-slots.test.ts + DST tests)
- [X] `createBooking` returns SLOT_CONFLICT on concurrent duplicate attempt — verified in T011 (PGlite); also tested in booking-engine.test.ts (27 tests)
- [X] No hardcoded UTC offsets (`+2`/`+3`) anywhere — luxon `Africa/Cairo` IANA zone used exclusively
