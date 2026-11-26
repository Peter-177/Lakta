# Tasks: 003 — Payment Proof Storage

**Branch**: `003-payment-proof-storage` | **Wave**: 4 (after 002, alongside 006)
**Spec**: `specs/003-payment-proof-storage/spec.md`
**Key contracts**: `specs/003-payment-proof-storage/contracts/server-actions.ts`

---

## Prerequisites (must be done before this feature)

- Feature 001 migration applied (bookings table exists)
- Feature 002 migration applied (payment_proofs table, `expires_at`, `rejection_count` columns on bookings)
- `SUPABASE_SERVICE_ROLE_KEY` env var set (server-side only, NO `NEXT_PUBLIC_` prefix)
- `file-type` npm package installed

---

## Phase 1 — Infrastructure

- [X] T301 [P1] [infra] Install `file-type` package and write migration 003
      Files:
        `package.json` — add: `file-type` (magic-byte MIME validation)
        `supabase/migrations/003_payment_proof_storage.sql`
      SQL content:
        ```sql
        -- Add current_proof_id FK to bookings (points to the most recent proof)
        ALTER TABLE bookings
          ADD COLUMN current_proof_id uuid REFERENCES payment_proofs(id) ON DELETE SET NULL;

        -- Index for admin queue: bookings with status proof_uploaded, sorted by slot time
        CREATE INDEX idx_bookings_status_slot_start
          ON bookings (status, slot_start_utc)
          WHERE status = 'proof_uploaded';
        ```
      Depends: T101 (002 migration)
      Acceptance:
        - `supabase db push` applies without error
        - `current_proof_id` column exists on bookings
      Tests: `pnpm run db:migrate`

- [X] T302 [P1] [infra] Create Supabase Storage private bucket for payment proofs
      Files:
        `supabase/migrations/003_payment_proof_storage.sql` — add storage bucket creation
        OR `scripts/setup-storage.ts` — idempotent bucket setup script
      Implementation:
        ```sql
        -- In migration or via Supabase dashboard:
        INSERT INTO storage.buckets (id, name, public)
        VALUES ('payment-proofs', 'payment-proofs', false)
        ON CONFLICT (id) DO NOTHING;
        ```
        - Bucket MUST be `public = false` (Constitution security rule: NO public URLs ever)
        - RLS policy: allow authenticated users to upload to their own path only
        - Admin RLS: service role key bypasses RLS (server-side only)
      Depends: T301
      Acceptance:
        - Bucket `payment-proofs` exists in Supabase Storage
        - `public = false` on the bucket
        - Direct public URL access returns 403
      Tests: Manual Supabase Studio check

---

## Phase 2 — US1: Customer Uploads Payment Proof

- [X] T303 [P1] [US1] Implement `uploadPaymentProof` Server Action (file validation)
      **BLOCKED — Constitution Principle I (booking status mutation + payment logic; must be human-authored)**
      Files:
        `src/lib/booking/upload-proof.ts`
      Implementation:
        ```typescript
        'use server';
        import { auth } from '@clerk/nextjs/server';
        import { fileTypeFromBuffer } from 'file-type'; // magic-byte MIME validation
        import { createSupabaseServerClient } from '@/lib/supabase/server';

        // Allowed MIME types
        const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
        const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

        export async function uploadPaymentProof(input: UploadPaymentProofInput): Promise<UploadPaymentProofResult>
        ```
        Input: `{ bookingId: string, file: ArrayBuffer, fileName: string }`
        Steps:
        1. `auth()` — if no session, return `{ ok: false, error: 'NOT_AUTHENTICATED' }`
        2. Load booking; verify `booking.customer_id === userId` (Constitution Principle IV)
        3. Verify `booking.status === 'awaiting_payment'` OR `booking.status === 'proof_uploaded'` (re-upload after rejection)
        4. Verify booking not expired: `booking.expires_at > NOW() + 60s` grace period (upload started before expires_at, may finish up to 60s after)
        5. Validate file size ≤ 10 MB
        6. Validate magic bytes via `fileTypeFromBuffer(file)` — NEVER trust client-supplied MIME type
        7. If MIME type not in ALLOWED_MIME_TYPES: return `{ ok: false, error: 'INVALID_FILE_TYPE' }`
        8. If file is empty (ArrayBuffer.byteLength === 0): return `{ ok: false, error: 'EMPTY_FILE' }`
        9. Upload to Supabase Storage: path = `{bookingId}/{Date.now()}-{sanitized_filename}`
           - Use `createSupabaseServerClient()` (service role) — NEVER browser client for storage upload
           - Signed URL generation is never needed here; file goes straight to storage server-side
        10. INSERT INTO payment_proofs: booking_id, storage_path, file_name, mime_type, file_size_bytes, is_current=true
        11. SET previous proof.is_current = false (UPDATE payment_proofs SET is_current=false WHERE booking_id=$id AND id != $newProofId)
        12. UPDATE bookings SET status='proof_uploaded', current_proof_id=$newProofId WHERE id=$bookingId AND status IN ('awaiting_payment','proof_uploaded')
        13. Insert audit log: action='proof_uploaded', actor_type='customer'
        14. `void sendNotification({ type: 'admin_proof_uploaded', ... })` — fire and forget, do NOT await (006 must be implemented first; use a stub until 006 lands)
        15. Return `{ ok: true, proofId: newProof.id }`
      Depends: T101, T301, T302
      Acceptance:
        - Only booking owner can upload
        - Invalid MIME type (detected via magic bytes) returns INVALID_FILE_TYPE
        - Empty file returns EMPTY_FILE
        - File > 10 MB returns FILE_TOO_LARGE
        - Successful upload: booking.status = 'proof_uploaded', current_proof_id set
        - 60-second grace period: upload accepted if booking.expires_at ≤ NOW() ≤ booking.expires_at + 60s
        - Previous proofs: is_current set to false
        - Storage path is NOT a public URL
      Tests: `tests/unit/booking/upload-proof.test.ts`

- [X] T304 [P1] [US1] Write unit tests for `uploadPaymentProof`
      Files:
        `tests/unit/booking/upload-proof.test.ts`
      Test cases:
        1. Valid JPEG upload: status changes to proof_uploaded, audit log inserted
        2. Valid PNG upload: succeeds
        3. PDF upload: succeeds
        4. WEBP upload: succeeds
        5. Text file disguised as JPEG (magic bytes mismatch): returns INVALID_FILE_TYPE
        6. Empty file (0 bytes): returns EMPTY_FILE
        7. File > 10 MB: returns FILE_TOO_LARGE
        8. Expired booking (expires_at < NOW() - 60s): returns BOOKING_EXPIRED
        9. Within 60s grace period: upload accepted
        10. Wrong owner (different userId): returns NOT_AUTHORIZED
        11. Re-upload after rejection (status='proof_uploaded'): succeeds; old proof.is_current=false
      Depends: T303
      Acceptance:
        - `pnpm test tests/unit/booking/upload-proof.test.ts` exits 0
        - All 11 cases pass

- [X] T305 [P1] [US1] Build proof upload page
      Files:
        `src/app/[locale]/booking/[bookingId]/upload/page.tsx` — replaces stub from T107
        `src/components/checkout/proof-upload-form.tsx` — Client Component using ProofUploader from 008
      Implementation:
        - Server Component: auth check; redirect if expired; pass booking.expires_at to client
        - Client: use `<ProofUploader>` from 008 for drag-and-drop; call `uploadPaymentProof` Server Action
        - After successful upload: redirect to `/[locale]/booking/[bookingId]/submitted`
        - Show validation errors inline (INVALID_FILE_TYPE, FILE_TOO_LARGE, EMPTY_FILE) using i18n keys from `checkout` namespace
      Depends: T303, (008 ProofUploader), (007 i18n)
      Acceptance:
        - Only booking owner can reach this page
        - Validation errors shown without page reload
        - Successful upload redirects to submitted confirmation page
        - File validation happens server-side (magic bytes), UI errors are from server response
      Tests: Manual dev server check

- [X] T306 [P2] [US1] Build "proof submitted" confirmation page
      Files:
        `src/app/[locale]/booking/[bookingId]/submitted/page.tsx`
      Content: "Your payment proof has been submitted. We'll notify you once it's reviewed." in both languages. Show booking reference code.
      Depends: T305
      Acceptance:
        - Page renders with booking reference code
        - Bilingual
      Tests: Manual check

---

## Phase 3 — US3: Admin Signed URL Access

- [X] T307 [P1] [US3] Implement `getProofSignedUrl` Server Action
      Files:
        `src/lib/admin/get-proof-signed-url.ts`
      Implementation:
        ```typescript
        'use server';
        import { auth } from '@clerk/nextjs/server';

        export async function getProofSignedUrl(input: GetProofSignedUrlInput): Promise<GetProofSignedUrlResult>
        ```
        Input: `{ proofId: string }`
        Steps:
        1. `auth()` — verify `sessionClaims?.metadata?.role === 'admin'` (Constitution Principle IV)
           - If not admin: return `{ ok: false, error: 'NOT_AUTHORIZED' }`
           - Admin role check is ALWAYS server-side; UI hiding is NOT enough
        2. Load payment_proof by proofId; get storage_path
        3. Generate signed URL via Supabase Storage:
           ```typescript
           const supabase = createSupabaseServerClient(); // service role
           const { data } = await supabase.storage
             .from('payment-proofs')
             .createSignedUrl(proof.storage_path, 15 * 60); // 15 minutes
           ```
        4. Return `{ ok: true, signedUrl: data.signedUrl, expiresInSeconds: 900 }`
        - Signed URL is a temporary token — NOT stored in audit logs (Constitution security rule)
        - URL generation is server-side only — NEVER expose service role key to browser
      Depends: T302, T303
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Admin receives a signed URL valid for 15 minutes
        - Service role key never sent to browser
        - Signed URL NOT stored in notification_logs, audit_logs, or any DB record
      Tests: `tests/unit/admin/get-proof-signed-url.test.ts`

---

## Phase 4 — US4/US5: File Validation and Re-upload

- [ ] T308 [P2] [US4] Write integration test for complete upload flow
      Files:
        `tests/integration/bookings/proof-upload.test.ts`
      Test cases:
        1. Valid upload → status = proof_uploaded → admin can get signed URL
        2. Expired booking (past grace) → cannot upload
        3. Wrong owner → cannot upload
        4. Re-upload after admin rejection → new proof becomes current; old is_current=false
      Depends: T303, T307
      Acceptance:
        - `pnpm test tests/integration/bookings/proof-upload.test.ts` exits 0

---

## Done Criteria for Feature 003

- [ ] `pnpm test tests/unit/booking/upload-proof.test.ts` exits 0 (all 11 cases)
- [ ] Magic-byte MIME validation in place (not trusting `Content-Type` header)
- [ ] `payment-proofs` Supabase Storage bucket is `public = false`
- [ ] Storage path never exposed as public URL
- [ ] Signed URL generation is server-side only (service role)
- [ ] Signed URLs NOT stored in DB logs
- [ ] 60-second grace period implemented and tested
- [ ] Admin role checked server-side before generating signed URL
- [ ] `pnpm build` exits 0
