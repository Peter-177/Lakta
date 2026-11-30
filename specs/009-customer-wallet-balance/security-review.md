# Security review (T077)

**Date**: 2026-11-30. **State: not closed.** One High finding is open and blocks release.

**Who did it**: AI only. The code of feature 009 is AI-authored (Claude Code), and it was reviewed by a separate read-only AI agent and checked by Claude. The constitution asks for a security-focused review before merge and does not say a person must do it. No person has reviewed this code.

**Scope**: the changes on branch `009-customer-wallet-balance` since `main`.

## Findings

| # | Level | Finding | State |
|---|---|---|---|
| H1 | **High** | One signed-in customer can hold any number of studio hours at no cost | **Open: needs the owner's decision** |
| L1 | Low | An admin can approve their own top-up, and record a payment back to themselves | Open: needs the owner's decision |
| L2 | Low | The site sent no security header, so another site could show a page, such as an admin's approve button, inside its own | Fixed (`dde1c78`) |

### H1: studio hours held without paying

- `booking_create` refuses a new order only while the customer has one in `awaiting_payment` (migration 009).
- Uploading a receipt moves the order to `proof_uploaded`. The file check accepts any real JPEG, PNG or WebP, so a photo of anything passes. Expiry looks at `awaiting_payment` only, so such an order never ends by itself, and its hours stay taken.
- The customer can then make the next order at once. A rejection sends an order back to payment with a new hold, and the customer can upload again. Each upload also emails the studio and stores up to 10 MB. Free accounts multiply it.
- **Proven** on the test database: one customer held 6 orders and 60 hours at the same time. With every payment deadline moved into the past, the expiry function ended a comparison order that had no receipt and left all 6 `proof_uploaded`, still holding their 60 hours.
- Without any receipt, a customer can still hold up to 20 hours for 12 hours and book again when the hold ends.
- This is older than the wallet (features 002 and 009 Stage 1). Paying from the balance is not affected: it costs the full price.
- **Smallest fix**: in `booking_create`, count `proof_uploaded` with `awaiting_payment`, giving one unpaid or under-review order per customer. It changes a booking rule (today the rule is "one unpaid order"), needs a new migration that the owner runs, and the message and link shown for a refused order need wording for "under review". Limiting repeated rejections, and bot protection at sign-up, would narrow the rest.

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
| `npm audit --omit=dev` | No known vulnerability. Development packages were not checked |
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

## Small points, left as they are

| Point | Why left |
|---|---|
| `set_updated_at` has a changeable search path | A trigger helper that cannot be called through the API; changing it needs a migration. The Supabase advisors will probably mention it |
| The scheduled-job secret is compared with `===` | Timing it over a network is not practical; the jobs only expire holds and resend due emails |
| Older admin pages read the role themselves instead of calling `requireAdmin` | Same result, and every admin action checks again |
| No limit on how often receipts are uploaded (10 MB each) | One waiting top-up at a time limits that path; the booking path is H1 |
| `src/lib/supabase/browser.ts` is imported by nothing | Unused; it holds only the public key |
| The `X-Powered-By` header names the framework; no HSTS header from the app | HSTS belongs to the host, chosen at release |

## Before release (owner)

- Decide H1 and L1.
- Run the Supabase security advisors (T044).
- In Clerk, sign-up is open to anyone and **bot protection is off** on the development instance. Turn it on for production: free accounts multiply H1.
- If a session claim called `metadata` is ever added in Clerk, take it from `public_metadata` only. `requireAdmin` trusts it.
- Replace the Supabase secret key and the Resend key, which were sent in a chat (T079).

## Not covered

The production Clerk instance, the host and its settings (neither exists yet), rate limits at the network edge, development-only packages, and the legal question about holding customer money (T078).
