# Quickstart Validation Guide: Slot Scheduling & Anti-Double-Booking

**Branch**: `001-slot-scheduling-availability` | **Phase**: 1 | **Date**: 2026-11-25

This guide describes how to validate the slot scheduling and anti-double-booking system
end-to-end. Implementation details are in `tasks.md` (created by `/speckit-tasks`).

---

## Prerequisites

```bash
pnpm install
cp .env.example .env.local   # fill Supabase URL, service role key, Clerk keys
pnpm run db:migrate           # run migration from contracts/database.sql
pnpm run db:seed              # insert the single studio + studio_schedules seed rows
pnpm run build                # must exit 0
```

---

## Scenario 1 — Slot Grid Generation (FR-004, FR-014)

**Purpose**: Verify `generateDaySlots` returns all 10 slots with correct UTC values.

```bash
pnpm run test -- --testPathPattern=slot-generation
```

Expected test assertions:
- Saturday 2026-12-05 returns 10 slots starting at 08:00, 10:00, … 22:00, 00:00, 02:00 (Cairo)
- 00:00 slot: Cairo display = Sun 00:00; `operatingDayDate` = Sat 2026-12-05
- 02:00 slot: Cairo display = Sun 02:00; `operatingDayDate` = Sat 2026-12-05
- UTC values match Cairo time minus current Cairo offset (UTC+2 standard / UTC+3 DST)
- DST boundary test: slots on a DST transition date have correct UTC offsets

---

## Scenario 2 — Friday Operating Day Blocked (FR-002, FR-010, SC-004)

**Purpose**: Verify Friday slots are never generated and Friday booking attempts are rejected.

```bash
pnpm run test -- --testPathPattern=friday-blocking
```

**Manual check** (dev server running):
1. Open `/booking`.
2. Advance the calendar to any Friday.
3. Expected: Friday is visually disabled, labelled "Studio Closed", cannot be clicked.

**API-level test** (FR-010 — server-side validation):
```bash
curl -X POST /api/bookings \
  -H "Content-Type: application/json" \
  -d '{"operatingDayDate":"2026-11-27","slotStartUtc":"2026-11-27T06:00:00Z"}' \
  # 2026-11-27 is a Friday
# Expected: 400 response, error: "FRIDAY_CLOSED"
```

---

## Scenario 3 — Availability Endpoint Returns Correct Statuses (FR-015, SC-002, SC-006)

**Purpose**: Verify 30-day availability window is returned in under 1 second, and that
slot statuses reflect the latest booking states.

```bash
# Using the Next.js Route Handler (or Server Action called from a test client)
curl "/api/availability?studioId=<id>&from=2026-11-25&to=2026-12-25"
```

Expected:
- Response time < 1000ms (SC-002)
- 30 × 10 = 300 slots (minus Fridays = 300 − 5×10 = 250 non-Friday slots)
- Slots with active bookings show `status: "reserved"`
- Slots without active bookings show `status: "available"`
- Past slots show `status: "past"`
- Friday operating days return no slots (or all `status: "closed"`)

**Slot reappearance** (SC-006):
1. Create a booking for a slot → slot shows `reserved`.
2. Expire the booking (update status to `expired` in DB).
3. Re-query availability within 5 seconds → slot shows `available` again.

---

## Scenario 4 — Anti-Double-Booking: Simultaneous Requests (SC-001, FR-006)

**Purpose**: Verify exactly one booking is created when N concurrent requests target the same slot.

```bash
pnpm run test -- --testPathPattern=anti-double-booking
```

Test structure:
```typescript
const N = 20;
const results = await Promise.all(
  Array.from({ length: N }, () => createBookingAction({
    studioId,
    operatingDayDate: '2026-12-06', // Saturday
    slotStartUtc: '2026-12-06T08:00:00Z',
  }))
);
const successes = results.filter(r => r.ok === true);
const conflicts = results.filter(r => !r.ok && r.error === 'SLOT_CONFLICT');
expect(successes).toHaveLength(1);
expect(conflicts).toHaveLength(N - 1);
```

This test MUST run against a real Postgres instance (not mocked) per Constitution Principle II +
research.md Decision 9. Use the Supabase local dev stack (`supabase start`) or a test project.

---

## Scenario 5 — Conflict Error Message (FR-009, SC-005)

**Purpose**: Verify the rejected concurrent booking returns the correct error code.

From Scenario 4: each `conflict` result has `error: 'SLOT_CONFLICT'`.

**UI verification** (dev server):
1. Open `/booking` in two browser tabs.
2. Both tabs select the same slot on the same day.
3. Tab 1 completes the booking.
4. Tab 2 attempts to book immediately after.
5. Expected: Tab 2 sees localized message "This slot was just reserved by another customer.
   Please select another time." — NOT a generic error.

---

## Scenario 6 — Overnight Slot Display (FR-014, SC-003, US3)

**Purpose**: Verify 00:00 and 02:00 slots display correct Cairo dates and are attributed to the
correct operating day.

```bash
pnpm run test -- --testPathPattern=overnight-slots
```

Manual verification (dev server):
1. Book the 00:00 slot on Thursday 2026-12-03.
2. In the customer's booking detail view:
   - Displayed start: "Friday, 4 December 2026, 12:00 AM" (Cairo)
   - Displayed end: "Friday, 4 December 2026, 2:00 AM" (Cairo)
   - Operating day attribution: "Thursday, 3 December 2026 session"
3. This slot is bookable even though it displays on a Friday calendar date (spec Edge Cases:
   "Friday-dated overnight slots belong to Thursday's operating day").

---

## Scenario 7 — Server-Side Validation of Invalid Requests (FR-010)

**Purpose**: Verify the Server Action rejects invalid inputs independently of the UI.

| Test case | Input | Expected error |
|---|---|---|
| Non-grid start time | `slotStartUtc` = `2026-12-06T09:00:00Z` (09:00 not on grid) | `INVALID_SLOT_TIME` |
| Past slot | `slotStartUtc` = one hour ago | `SLOT_IN_PAST` |
| Friday operating day | `operatingDayDate` = `2026-11-27` | `FRIDAY_CLOSED` |
| Unauthenticated request | No Clerk session | `NOT_AUTHENTICATED` |

---

## Scenario 8 — DST Boundary Correctness (SC-003, FR-011, FR-012)

**Purpose**: Verify UTC conversion is correct on DST transition dates.

Egypt DST transitions (approximate): late April (UTC+2 → UTC+3) and late October (UTC+3 → UTC+2).

```bash
pnpm run test -- --testPathPattern=dst-boundary
```

Test assertions:
- 18:00 Cairo slot on a standard-time day (UTC+2) = `16:00:00Z`
- 18:00 Cairo slot on a DST day (UTC+3) = `15:00:00Z`
- No slot is duplicated or skipped on a transition date
- Customer-facing display shows correct Cairo wall-clock time before and after transition

---

## Done When

- [ ] All 8 scenarios pass
- [ ] `Promise.all` anti-double-booking test runs against real Postgres and passes (Scenario 4)
- [ ] TypeScript build exits 0 (no type errors in Server Action contracts)
- [ ] Zero Friday slots appear in any availability response or calendar view (SC-004)
