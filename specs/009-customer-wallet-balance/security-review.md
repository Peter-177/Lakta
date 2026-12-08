# Security review (T077)

**Date**: 2026-11-30. **State: not closed.** The High finding is fixed in the code and stays open, blocking release, until the owner runs migration 013 on Supabase.

**Who did it**: AI only. The code of feature 009 is AI-authored (Claude Code), and it was reviewed by a separate read-only AI agent and checked by Claude. The constitution asks for a security-focused review before merge and does not say a person must do it. No person has reviewed this code.

**Scope**: the changes on branch `009-customer-wallet-balance` since `main`.

## Findings

| # | Level | Finding | State |
|---|---|---|---|
| H1 | **High** | One signed-in customer can hold any number of studio hours at no cost | **Fixed in code (`79eaecb`); migration 013 is on Supabase (read-only check 2026-12-05). Not tried from the site** |
| L1 | Low | An admin can approve their own top-up, and record a payment back to themselves | Open: needs the owner's decision |
| L2 | Low | The site sent no security header, so another site could show a page, such as an admin's approve button, inside its own | Fixed (`dde1c78`) |

### H1: studio hours held without paying

- `booking_create` refuses a new order only while the customer has one in `awaiting_payment` (migration 009).
- Uploading a receipt moves the order to `proof_uploaded`. The file check accepts any real JPEG, PNG or WebP, so a photo of anything passes. Expiry looks at `awaiting_payment` only, so such an order never ends by itself, and its hours stay taken.
- The customer can then make the next order at once. A rejection sends an order back to payment with a new hold, and the customer can upload again. Each upload also emails the studio and stores up to 10 MB. Free accounts multiply it.
- **Proven** on the test database: one customer held 6 orders and 60 hours at the same time. With every payment deadline moved into the past, the expiry function ended a comparison order that had no receipt and left all 6 `proof_uploaded`, still holding their 60 hours.
- Without any receipt, a customer can still hold up to 20 hours for 12 hours and book again when the hold ends.
- This is older than the wallet (features 002 and 009 Stage 1). Paying from the balance is not affected: it costs the full price.
- **Fix** (approved by the owner on 2026-11-30): migration `013_one_open_order.sql` changes one condition of `booking_create`, so a new order is refused while the customer has one waiting for payment, or one under review with a time still ahead. The refused customer is told why. A rollback and tests come with it, including a race between a new order and the upload of the first one.
- **Why "with a time still ahead"**: found while fixing. Once the first session starts an order cannot be rejected, and an order under review never expires. Counting it for ever would have locked a customer out for good unless the admin confirmed it, even with a wrong receipt. Once all its times are over it holds nothing, so it no longer counts.
- **Reviewed**: `booking_create` is the only thing that creates an open order (an upload and a rejection move the same order; paying from the balance creates a confirmed one). The migration differs from the function of 009 in that one condition, which a test checks.
- **What stays possible**: several free accounts; booking up to 20 hours without a receipt and booking again every 12 hours; and after each rejection, uploading again to keep that one order's hours. Bot protection at sign-up narrows the first.

### L1: self-approval

- `wallet_topup_approve` and `wallet_pay_back` do not compare the admin with the customer.
- **Proven** on the test database: an admin approved their own request for 5000 with no money received, then recorded a payment back to themselves.
- It matters when there is more than one admin, or an admin is not fully trusted. The records keep who approved. Refusing it would also stop an owner who is the only admin from testing with one account.
- **Smallest fix**: one refusal in each of the two functions (a migration the owner runs).

## Checks run by Claude

| Check | Result |
|---|---|
| Secrets in the whole git history (key patterns, and the local private values) | No private key. Two hits, both harmless: Resend's public test sender address, and made-up phone numbers in a 005 quickstart |
| The 42 built browser files | None of the private values or key patterns, and not the server key's name |
| `.env.local` | Ignored by git; only `.env.example` is tracked |
| `'use client'` files importing server-only modules | None found by import path |
| `npm audit --omit=dev` | No known vulnerability. Development packages were not checked on 2026-11-30. On 2026-12-01 a full `npm audit` reported one critical finding in a development package: `cross-spawn` 7.0.6, used by ESLint ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)). Not fixed yet |
| The public (browser) key against the development database, reads only | 9 tables answered with no rows although they hold rows; the 3 wallet tables refused; storage listing returned nothing; the bucket is private; a real receipt was refused at its public address and with the public key |
| Quickstart 12 in a browser, every POST blocked | See [release-validation.md](./release-validation.md): a customer and a visitor were refused everywhere, also with a correctly signed admin receipt link |
| Clerk development instance, session settings | No custom session claim, so the admin check reads `publicMetadata`, which a user cannot change |

No write and no database function was tried with the public key. That functions are closed to it rests on the schema test (`tests/integration/wallet/schema.test.ts`, `has_function_privilege` for `anon` and `authenticated`) and on the checks made when 011 was applied (`stage2-validation.md`).

## Found sound by the separate reviewer

- Wallet tables are read-only for the server role, closed to the public roles, and change only through one append-only history table whose triggers refuse edits and removal. A balance cannot go below zero.
- Every money function locks before it checks, takes prices and amounts from the database, and cannot pay, return or approve twice. Repeats with a request id answer with the first result.
- Every server action checks who is calling; customer actions take the identity from Clerk, never from an argument; admin actions check the admin role.
- Uploads are typed by their content and capped in size; storage names are made by the server. Receipt links need an admin, a signature for that one kind of link and an expiry of 15 minutes.
- Customers receive no transfer reference, admin id or storage path.
- Text from people is escaped in emails; no database filter is built from input.
- The rollbacks leave no function or table open.

The reviewer did not read the markup of the client components beyond their data, `get-admin-*.ts` beyond guards and queries, the message files or the tests.

## The later changes of 2026-11-30

Top-up approval without a typed amount, and migration 013, were checked by Claude with the `ponytail-review` method (its own review, **not independent**): the only caller of `wallet_topup_approve` takes the amount from the stored request, which cannot change; `booking_create` is the only thing that creates an open order; an order whose times are all over cannot be rejected back to payment; nothing changes an order's end time after it is made. No finding. On the development database that day (read only) no order was open, so 013 affects nobody there today. The release security review (T077) is still to cover both changes independently.

A third change came after that: the lost-answer fix (`af2d5e4`) in confirming, rejecting and cancelling a receipt booking (features 004 and 005). The independent review must cover it too. Claude checked it with tests, including removing each match condition one at a time to see a test fail; that is not a review (`concurrency-edge-cases.md`, Gap 3).

A fourth change: migration 014 (`0d4bdde`), which moves the expiry of overdue holds below the locks in `booking_create` and `booking_pay_with_balance`, and checks the start time again in `booking_create`. The independent review must cover it too. It is on Supabase (read-only check 2026-12-05; `concurrency-edge-cases.md`, Gaps 1 and 2).

A fifth change: migration 015 (2026-12-02), the owner's decision that the deposit is 50 EGP an hour instead of 100. It replaces `booking_create` and `booking_pay_with_balance` as 014 made them and changes the two `c_deposit_per_hour` lines, nothing else (a test compares them line by line). The independent review must cover it, and the two functions of 014 with it. The deposit it sets is also what a late cancellation of a balance booking keeps. It is on Supabase (read-only check 2026-12-05; `concurrency-edge-cases.md`, "Running 015").

A sixth change (2026-12-05): `src/lib/auth/first-visit.ts`, called by `proxy.ts`. A GET of a public page with no Clerk cookie, Clerk parameter or `authorization` header reaches Clerk as a plain request, so the development keys serve it signed out instead of redirecting. It changes what Clerk sees on every first visit, so the independent review must cover it. Signing in after it has not been tried end to end.

A seventh change (2026-12-08, feature 010): Clerk removed, Google sign-in through Supabase Auth; the sixth change above is removed with it. The independent review must cover `src/lib/auth/` (who is signed in, Google only, admin role from `app_metadata`, where sign-in returns to), `/api/auth/callback`, the session refresh in `proxy.ts`, the new signing secret of the admin receipt links, and `supabase/checks/public_access.sql` (the `authenticated` role is real now). Booking, cancellation and wallet files changed only their import. Not on the live site yet.

## Small points, left as they are

| Point | Why left |
|---|---|
| `set_updated_at` has a changeable search path | A trigger helper that cannot be called through the API; changing it needs a migration. The Supabase advisors will probably mention it |
| The scheduled-job secret is compared with `===` | Timing it over a network is not practical; the jobs only expire holds and resend due emails |
| Older admin pages read the role themselves instead of calling `requireAdmin` | Same result, and every admin action checks again |
| No limit on how often receipts are uploaded (10 MB each) | One waiting top-up at a time limits that path; the booking path is H1 |
| `src/lib/supabase/browser.ts` was imported by nothing | Removed on 2026-12-01 with other unused files |
| The `X-Powered-By` header names the framework; no HSTS header from the app | HSTS belongs to the host, chosen at release |

## Before release (owner)

- Run migration 013 (H1). First save the present function, which also shows that it matches 009:
  `SELECT pg_get_functiondef('booking_create(uuid,text,timestamptz[],text,text,text,text)'::regprocedure);`
  Compare the **body** with `booking_create` in `supabase/migrations/009_hourly_multi_session.sql`: in the saved text, what is between the two `$function$` marks; in 009, what is between the two `$$` marks of that function. The lines above the body are always printed in another form. **If the bodies differ in anything but spacing, stop: do not run 013, and keep the saved text to look at.** The remote history does not match the files (T014), and 013 would overwrite a change made only there.
  If it matches, run `supabase/migrations/013_one_open_order.sql` in the SQL Editor. `supabase/rollbacks/013_one_open_order_rollback.sql` undoes it. Do not run `supabase db push` (T014).
- Then run migration 014. `concurrency-edge-cases.md`, "Running 013 and 014", has the steps for both, with a fingerprint query that can replace the comparison by eye above. Once 014 is applied, run its rollback before the 013 rollback.
- Then run migration 015, the deposit of 50 an hour (`concurrency-edge-cases.md`, "Running 015"). Order of the rollbacks: 015, then 014, then 013.
- Decide L1.
- Run the Supabase security advisors (T044).
- In Clerk, sign-up is open to anyone and **bot protection is off** on the development instance. Turn it on for production: free accounts multiply H1.
- If a session claim called `metadata` is ever added in Clerk, take it from `public_metadata` only. `requireAdmin` trusts it.
- Replace the Supabase secret key and the Resend key, which were sent in a chat (T079).

## Not covered

The production Clerk instance, the host and its settings (neither exists yet), rate limits at the network edge, development-only packages, and the legal question about holding customer money (T078).
