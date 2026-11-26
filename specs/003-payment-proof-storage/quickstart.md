# Quickstart Validation Guide: Payment Proof Upload & Secure Storage

**Branch**: `003-payment-proof-storage` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001` and `002` migrations. Run those first.

---

## Prerequisites

```bash
pnpm install
# .env.local must include SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
# NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
# CLERK_SECRET_KEY, RESEND_API_KEY, RESEND_FROM_EMAIL, ADMIN_EMAIL
supabase start
pnpm run db:migrate    # 001 + 002 migrations (003 adds no new migrations)
pnpm run db:seed
pnpm run build         # must exit 0
```

---

## Scenario 1 — Successful Upload Changes Status (FR-011, SC-003, US1 scenario 1)

1. Create a booking in `awaiting_payment` with `expires_at` 2 hours from now.
2. Open `/booking/[id]/checkout` as the booking's customer.
3. Upload a valid JPEG under 10 MB.
4. Expected within 3 seconds (SC-003): page transitions to "Payment Proof Received — Awaiting Studio Confirmation"; countdown no longer shown.

**DB verification**:
```sql
SELECT status, proof_uploaded_at FROM bookings WHERE id = $booking_id;
-- Expected: status='proof_uploaded', proof_uploaded_at IS NOT NULL

SELECT storage_path, is_current, mime_type FROM payment_proofs
WHERE booking_id = $booking_id ORDER BY uploaded_at DESC;
-- Expected: 1 row, is_current=true, path matches payment-proofs/{booking_id}/{uuid}.jpeg
```

**Storage path is non-guessable** (FR-008): the file-segment UUID must differ from both the
booking ID and the original filename.

---

## Scenario 2 — Receipt Not Publicly Accessible (SC-001, FR-007)

After a successful upload, extract `storage_path` from the `payment_proofs` table.

```bash
curl "https://<project>.supabase.co/storage/v1/object/public/payment-proofs/<storage_path>"
# Expected: 400 or 403 — public access is disabled on this bucket
```

Also attempt access with the anon key:
```bash
curl -H "Authorization: Bearer $NEXT_PUBLIC_SUPABASE_ANON_KEY" \
  "https://<project>.supabase.co/storage/v1/object/payment-proofs/<storage_path>"
# Expected: 403 — anon key has no read policy on this bucket
```

---

## Scenario 3 — File Validation Rejects Disallowed Types (FR-004, FR-005, SC-004)

Each attempt must leave the booking in `awaiting_payment` and show a localized error.

| File | Expected error |
|---|---|
| `.exe` renamed as `receipt.jpg` | `INVALID_FILE_TYPE` |
| PDF renamed as `receipt.png` | `INVALID_FILE_TYPE` |
| SVG with script content | `INVALID_FILE_TYPE` |
| Valid JPEG > 10 MB | `FILE_TOO_LARGE` |
| Empty file (0 bytes) | `FILE_EMPTY` |
| Valid WEBP 500 KB | Accepted (ok: true) |

```bash
pnpm run test -- --testPathPattern=proof-validation
```

---

## Scenario 4 — 60-Second Grace Period (FR-003, SC-006, Edge Cases)

```bash
pnpm run test -- --testPathPattern=proof-grace-period
```

| Condition | Expected |
|---|---|
| `expires_at` = 30 seconds ago (within grace) | Accepted — if booking not yet expired |
| `expires_at` = 90 seconds ago (outside grace) | `HOLD_EXPIRED` |
| Booking already `expired` by cron (status changed) | `BOOKING_NOT_AWAITING_PAYMENT` |

---

## Scenario 5 — Proof-Uploaded Booking Immune to Auto-Expiry (FR-013, SC-005, US2)

```bash
pnpm run test -- --testPathPattern=expiry-excludes-proof-uploaded
```

1. Create a `proof_uploaded` booking with `expires_at` = 1 hour in the past.
2. Run the cron endpoint:
   ```bash
   curl -H "x-cron-secret: $CRON_SECRET" /api/cron/expire-bookings
   ```
3. Expected: booking status remains `proof_uploaded`; slot still shows `reserved` in availability.

---

## Scenario 6 — Admin Gets 15-Minute Signed URL (FR-010, SC-001–SC-002, US3)

1. As an admin, navigate to `/admin/bookings/[id]`.
2. Click "View Receipt".
3. Expected: image displays at full resolution.
4. Copy the URL from the network request.
5. Wait 15 minutes (or mock `createSignedUrl` with TTL=5s in test).
6. Reload the copied URL.
7. Expected: access denied (400/403).

**Non-admin denied** (FR-010, US3 scenario 3):
1. As the booking's customer (not admin), call `getProofSignedUrl({ bookingId })`.
2. Expected: `NOT_AUTHORIZED` — no URL issued.

```bash
pnpm run test -- --testPathPattern=signed-url
```

---

## Scenario 7 — Re-upload After Rejection Preserves History (FR-015, US1 scenario 4)

1. Upload a valid proof → booking `proof_uploaded`.
2. Admin rejects the booking (from spec 002) → booking returns to `awaiting_payment`.
3. Customer uploads a new proof.
4. Expected:
   - New `payment_proofs` row with `is_current = true`.
   - Previous `payment_proofs` row still exists with `is_current = false`.
   - Both files still present in private storage.
   - Admin receives a second notification email.

```sql
SELECT id, is_current, uploaded_at FROM payment_proofs
WHERE booking_id = $booking_id ORDER BY uploaded_at;
-- Expected: 2 rows; first has is_current=false, second has is_current=true
```

---

## Scenario 8 — Double-Submit Race Condition (Edge Cases, Decision 2)

```bash
pnpm run test -- --testPathPattern=proof-double-submit
```

Simultaneously send two upload requests for the same booking.
Expected:
- Exactly one returns `{ ok: true }`.
- The other returns `BOOKING_NOT_AWAITING_PAYMENT` (status already changed).
- Exactly one `payment_proofs` row has `is_current = true`.
- Booking status is `proof_uploaded` exactly once.

---

## Scenario 9 — Email Notification Fire-and-Forget (FR-018, SC-007, US5)

**Happy path** (Resend sandbox):
1. Upload valid proof.
2. Expected within 3 seconds: admin email received with subject
   `[Lakta Media] New Payment Proof — Booking #LK-XXXXXX`.
3. Email must NOT contain the receipt image or any storage URL (FR-017).
4. `notification_logs` row: `type='admin_proof_uploaded'`, `status='sent'`.

**Email failure does not block upload**:
1. Inject a Resend mock that always throws.
2. Upload valid proof.
3. Expected: `{ ok: true }`; booking `proof_uploaded`; `notification_logs` row `status='failed'`.

```bash
pnpm run test -- --testPathPattern=proof-email
```

---

## Scenario 10 — Another Customer Cannot Access This Booking (FR-001, Edge Cases)

1. Create two customers: A and B. Customer A has a booking.
2. As customer B, call `uploadPaymentProof({ bookingId: A's booking })`.
3. Expected: `NOT_AUTHORIZED` — no file saved, booking unchanged.

---

## Done When

- [ ] Scenarios 1–10 pass
- [ ] `pnpm run test` exits 0 for all 003-related test files
- [ ] `pnpm run build` exits 0
- [ ] 0 public read policies on `payment-proofs` bucket
- [ ] All uploads produce a `booking_audit_logs` row (FR-014)
