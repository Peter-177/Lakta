# Implementation Plan: Payment Proof Upload & Secure Storage

**Branch**: `003-payment-proof-storage` | **Date**: 2026-11-25 | **Spec**: `specs/003-payment-proof-storage/spec.md`

**Input**: Feature specification from `specs/003-payment-proof-storage/spec.md`

**Builds on**: `001-slot-scheduling-availability` and `002-booking-payment-lifecycle`.
This feature implements the upload and storage pipeline detailed in `002`'s data-model and
contracts. It adds no new DB tables; it uses `payment_proofs`, `booking_audit_logs`, and
`notification_logs` from `002`.

---

## Summary

Implement the payment proof upload Server Action and admin signed-URL Server Action: validate
uploaded files by magic bytes, write to a private Supabase Storage bucket under a non-guessable
path, atomically transition the booking from `awaiting_payment` to `proof_uploaded` with a
conditional UPDATE (double-submit safe), preserve earlier proofs as history on re-upload, fire
the admin notification email without blocking the upload response, and issue 15-minute signed
URLs for admin receipt review only.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 15 App Router

**Primary Dependencies**:
- Next.js 15 Server Actions
- Supabase JS v2 — Storage private bucket `payment-proofs`, service-role key server-side only
- Clerk — session auth + admin role check
- `file-type` — magic-byte MIME validation
- Resend — fire-and-forget admin email

**Storage**: Supabase Storage private bucket `payment-proofs`
- Path format: `payment-proofs/{booking_id}/{random_uuid}.{ext}`
- No public access policy; anon key has no read/write access
- DB tables used: `payment_proofs`, `bookings`, `booking_audit_logs`, `notification_logs` (all from `002`)

**Testing**: Jest + real Supabase Postgres local (`supabase start`). File type tests use real
binary fixtures (magic-byte test files for each allowed and disallowed type).

**Target Platform**: Next.js Server Action (Vercel serverless). Max function execution time
must comfortably handle a 10 MB file upload (~2–5s on a fast connection).

**Performance Goals**: Upload + validation + storage write + DB update + email dispatch < 3s
for a ≤ 2 MB file on 4G (SC-003).

**Constraints**:
- No write credential ever reaches the browser (Constitution Principles IV, VI)
- Signed URL TTL exactly 900 seconds (15 minutes) — not configurable per request
- Booking status checked atomically via conditional UPDATE (no SELECT-then-UPDATE)
- Email failure must never surface to the customer or affect the upload result

---

## Constitution Check

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Yes | ⚠️ REQUIRED | `uploadPaymentProof` Server Action changes booking status — MUST be human-authored. |
| II. Database-Level Data Integrity | Yes | ✅ PASS | Conditional UPDATE prevents double-status-change. `002` constraints still enforce slot uniqueness. |
| III. UTC Timestamps | Yes | ✅ PASS | `proof_uploaded_at` stored as `timestamptz` UTC. Display only at presentation layer. |
| IV. Server-Side Authorization | Yes | ⚠️ REQUIRED | Upload: verified customer. Signed URL: verified admin. No credential reaches browser. |
| V. Test Coverage for Time and State Logic | Yes | ⚠️ REQUIRED | Grace-period time logic and status transition MUST have unit/integration tests in same PR. |
| VI. Secret Exclusion | Yes | ✅ REQUIRED | Service-role key and Resend key server-side only; no `NEXT_PUBLIC_` prefix. |
| VII. Internationalization | Partial | ✅ PASS | Error messages (file type rejected, file too large, hold expired) MUST have Arabic and English translations via next-intl. |

**Gate result**: PASS with requirements on Principles I, IV, and V.

---

## Project Structure

### Documentation (this feature)

```text
specs/003-payment-proof-storage/
├── plan.md              # This file
├── research.md          # Phase 0 output (6 decisions)
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output (10 scenarios)
├── contracts/
│   └── server-actions.ts  # TypeScript interfaces for uploadPaymentProof and getProofSignedUrl
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code (additive to 002 structure)

```text
src/
└── lib/
    ├── booking/
    │   └── upload-proof.ts           # uploadPaymentProof Server Action (human-authored)
    ├── admin/
    │   └── get-proof-signed-url.ts   # getProofSignedUrl Server Action
    └── storage/
        └── proof-storage.ts          # Storage path generator, write helper (server-side only)

tests/
├── unit/
│   └── storage/
│       ├── proof-validation.test.ts  # FR-004, FR-005 — file-type magic byte tests
│       └── grace-period.test.ts      # FR-003 — time math unit tests (Principle V REQUIRED)
└── integration/
    └── bookings/
        ├── upload-proof.test.ts      # Full flow + double-submit + re-upload history
        └── signed-url.test.ts        # 15-min TTL, admin-only, non-admin denied
```

No new migrations — all DB entities are created by `002` migration.

---

## Complexity Tracking

No constitution violations requiring justification.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 6 decisions; no NEEDS CLARIFICATION remaining.

**Key resolved decisions**:
1. Storage path: `{booking_id}/{random_uuid}.{ext}` — unguessable, booking-scoped
2. Double-submit: conditional UPDATE + orphan files left for periodic cleanup
3. Partial failure: Postgres transaction wraps DB steps; orphan in storage is harmless
4. Re-upload: set previous `is_current=false`, insert new row in same transaction
5. Upload access control: Clerk session + booking ownership check before any storage write
6. Admin email content: reference code, customer name/phone, session time (Cairo), deposit, admin link — NO receipt image or storage URL

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — PaymentProof constraints; storage bucket policy; state transition diagram; validation rules
- [contracts/server-actions.ts](./contracts/server-actions.ts) — `UploadPaymentProofInput/Result`, `GetProofSignedUrlInput/Result`
- [quickstart.md](./quickstart.md) — 10 validation scenarios covering SC-001–SC-008

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
