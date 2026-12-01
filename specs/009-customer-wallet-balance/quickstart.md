# Quickstart: Validating the Wallet

How to prove the feature works. Rules are in [data-model.md](./data-model.md) and [contracts/](./contracts/). Nothing here exists yet.

## Prerequisites

- Stage 1 of [plan.md](./plan.md) is complete: the existing features run on the database.
- A test database that is not the customer database, with all migrations applied.
- Two test accounts (customer, admin) and a second customer.
- `EMAIL_OVERRIDE_RECIPIENT` set, so no real customer gets email.

## Automated checks

From `media-production/`:

```bash
npx vitest run     # rules and state changes on PGlite
npx tsc --noEmit
npm run lint
```

The old Playwright test and its configuration were removed on 2026-12-01: it expected a page that no longer exists. The concurrency tests start a temporary server from the local PostgreSQL (research R9; `PG_BIN`, from the shell or `.env.local`, points to its `bin` folder): `npm run test:db`.

## Scenarios

| # | Do | Expect |
|---|---|---|
| 1 | Submit a top-up of 900 with a receipt | One waiting request; balance 0; admin email |
| 2 | Try a second top-up | The waiting one is shown |
| 3 | Admin approves with a reference; no amount is asked | Balance 900; one history entry; customer email |
| 4 | Approve another request with the same reference in different letter case | `REFERENCE_USED`; nothing changes |
| 5 | Book 2 hours and pay from the balance | Confirmed at once; balance 500; hours unavailable |
| 6 | Book 3 hours (600) with balance 500 | No pay button; missing 100; receipt flow still works and the balance stays 500 |
| 7 | Cancel the booking from 5 inside its free window | Balance 900; no pending refund |
| 8 | Pay for 2 hours, then cancel with no free window | Returned 200, kept 200; balance 700 |
| 9 | Change the hourly price while the summary is open, then confirm | Nothing deducted; new total shown |
| 10 | Admin pays back 800 with balance 700 | Refused |
| 11 | Admin pays back 700 with reference and reason | Balance 0; history entry |
| 12 | Open another customer's wallet, receipt or top-up as a customer | Refused |
| 13 | Repeat 1 to 8 in Arabic | Right-to-left layout, Cairo times, readable amounts and references |

## Concurrency (real PostgreSQL)

Run each many times; in every run exactly one side succeeds.

| Race | Expect |
|---|---|
| Two payments that together exceed the balance | One succeeds; balance never below 0 |
| Two customers paying for overlapping hours | One booking; the other keeps their money |
| A balance payment against a receipt reservation of the same hour | One succeeds |
| Same request id sent twice at once | One booking, one deduction |
| Two approvals of one request | Money added once |
| Two approvals of different requests with one reference | One succeeds |
| Two cancellations of one booking | One return |
| A pay-back against a payment | Balance never below 0 |

## Final check after every run

For every customer, the balance equals the sum of the history entries. The difference must be 0 rows.
