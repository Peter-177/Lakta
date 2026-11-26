# Research: Customer Wallet Balance

**Date**: 2026-11-26 | **Spec**: [spec.md](./spec.md)

This is a design proposal. It contains no implementation code (Constitution Principle I).

## Findings in the current code

| Finding | Evidence | Effect on this plan |
|---|---|---|
| The app does not use the database. All booking data is in `data/db.json`. | `createSupabaseServerClient` is defined in `src/lib/supabase/server.ts` and has no caller. | A data foundation stage comes before any wallet work. |
| The remote database is partly migrated. | Applied: 001, 002, 003, 005, 006 and `007a_booking_engine_schema` (four added columns only). The rest of 007, and 008, are not applied. Row level security is not enabled on those tables. | Finish 007 and 008, then repair the migration history. |
| The SQL does not implement hourly, multi-session orders. | `007_booking_engine.sql` books one fixed 2-hour slot, and `idx_unique_active_studio_slot` compares start times only. | A new migration is needed, with an overlap constraint. |
| The local cancellation does not match its caller. | `rpc.ts` `booking_cancel` returns `cancellation_outcome`; `cancel-booking.ts` reads `result.outcome`. So the caller gets no outcome and always queues the "forfeited" email. The local function also accepts unpaid bookings, does not refuse a started session or a changed outcome, and does not save the refund destination. | User Story 4 cannot build on it. The SQL `booking_cancel` in 007 has these checks. The cancel page is reachable by its address even though no button links to it. |
| Email logging now uses fields the database does not have. | The code stores recipient, subject, language and `failed` with a retry flag. The 002/006 schema has no recipient or subject column, and its retry index looks for `failed_rate_limited`. | The notification table needs a migration. |

## Decisions

### R1. Move to the database first; do not build the wallet on the JSON store

- **Decision**: Stage 1 moves the existing booking features to Supabase. The wallet is built only on the database.
- **Rationale**: FR-029 and Principle II require money and overlap rules to hold where data is stored. The JSON store is safe only inside one process.
- **Alternatives**: Build on the JSON store and move later (writes the money logic twice and breaks Principle II); keep bookings in JSON and the wallet in the database (a payment and its booking could not succeed or fail together, which breaks FR-015).

### R2. One switch, no double writing

- **Decision**: Move all reads and writes together. The database starts empty. Keep the JSON file as a backup.
- **Rationale**: Two stores written at once can disagree about which hours are free.
- **Alternatives**: Gradual move page by page (two sources of truth).

### R3. Overlap is prevented by an exclusion constraint on sessions

- **Decision**: A `booking_sessions` table, one row per continuous session, with a constraint that refuses two active sessions of one studio whose time ranges overlap.
- **Rationale**: It covers any length and start hour. A local probe with the project's test database (PGlite with `btree_gist`) on 2026-11-26 refused an overlap and accepted back-to-back and inactive rows.
- **Alternatives**: One row per booked hour with a unique index (works, but multiplies rows and spreads the 2-hour rule); a check inside the function only (not a database guarantee).

### R4. The balance is a history that the database totals itself

- **Decision**: `wallet_entries` is append-only. Inserting an entry makes the database update the wallet total and stamp the resulting balance. The total has a "not below zero" check. The application role cannot write the total, or edit or delete entries.
- **Rationale**: FR-001 to FR-003 hold even if a function has a mistake. Updating the wallet row also makes two spends wait for each other.
- **Alternatives**: Sum the history on every read (no simple "not below zero" guarantee under concurrency); a balance column updated by application code (can drift from the history).

### R5. Every money action is one database function

- **Decision**: As in 007: lock, check the expected state, change, and record, in one transaction. Only the server may call the functions. The server checks the Clerk identity and admin role first.
- **Rationale**: FR-015, FR-022, Principle IV.
- **Alternatives**: Several calls from the server (a crash between them leaves money without a booking).

### R6. Protection against repeats

| Action | Guard |
|---|---|
| Submit a top-up | At most one waiting request per customer (unique rule). |
| Approve a top-up | The request is locked and must be waiting; one top-up entry per request; the transfer reference is unique among approvals. |
| Pay from the balance | A request ID created when the summary opens; the same ID returns the first result. |
| Cancel | The booking is locked and must be confirmed; one return entry per booking. |
| Pay money back | A request ID; the transfer reference is unique among paybacks. |

References are compared after trimming spaces and ignoring letter case.

### R7. Price

- **Decision**: An hourly price on the studio record, starting at 200 EGP, never below 100. The booking copies it. The customer's confirmation sends the total they saw; the database refuses if it differs.
- **Rationale**: FR-012, FR-013, User Story 3 scenario 6. The price changes without a program change.
- **Alternatives**: An environment variable (the database could not check the total); a price screen for admins (not asked for).

### R8. Receipts

- **Decision**: Top-up receipts use the private bucket `payment-proofs` under a `topups/` prefix, with the same type and size rules as booking receipts. Only admins and the owner get short-lived signed links.
- **Rationale**: `003`, constitution "Private storage access".
- **Alternatives**: A second bucket (same rules, more setup).

### R9. Testing needs two kinds of database

- **Decision**: Rules and state changes are tested on PGlite, which the project already uses. Concurrency tests need a real PostgreSQL with several connections.
- **Rationale**: PGlite runs one connection, so it cannot show two payments racing (SC-003).
- **Chosen by the owner on 2026-11-26**: the local PostgreSQL. PostgreSQL 19.0 is installed at `E:\Programs` and runs as the service `postgresql-x64-19`. An earlier note that none was installed was wrong: the search only looked for `psql` on the PATH.
- **How tests use it**: with the same program files, start a separate temporary server: its own data folder, `127.0.0.1` only, another port, a random password, no administrator rights. Delete it afterwards. The owner's service and its data are not touched. The program folder is a setting (`PG_BIN`).
- **Checked on 2026-11-26**: migrations 001 to 007 applied cleanly on such a server (008 skipped: it needs `pg_cron`; Supabase parts replaced by the stand-ins in `tests/helpers/booking-db.ts`). With two connections, the second of two overlapping sessions was refused, the second of two spends that exceeded a balance was refused with the balance still equal to the history, and two `booking_create` calls for one slot gave one booking. The overlap and balance races used trial tables shaped like R3 and R4, not the future migrations.
- **Alternatives**: A local Supabase stack (needs Docker, not installed); a separate Supabase test project or branch (may cost money). Concurrency tests never run against a project with customer data.
- **Limit**: Plain PostgreSQL tests the database only. The app talks to Supabase (its API and file storage), so trying the screens end to end needs a Supabase project.

## Decided on 2026-11-26

- **Existing local records**: not imported. The database starts empty. This replaces the import step in R2; the JSON file is still kept as a backup.

## Remote database check (T007), 2026-11-26

Read-only counts on the project the app is configured for (`wpxijnhxfcbhndmyxsaa`): 0 rows in every `public` table, 0 users in `auth.users`, 0 stored files. One bucket, `payment-proofs`, private.

- Row level security was **off** on `bookings`, `booking_audit_logs`, `notification_logs`, `payment_proofs`, `refund_records` and `studio_schedules`, and on for `studios` and `studio_settings`. Until 007 is finished, anyone holding the public key can write to the open tables. They are empty.
- `studios` and `studio_schedules` are empty: the rows that 007 inserts are not there yet.
- Later the same day the owner asked Claude to run the remaining steps on this project over the Supabase MCP tool. Claude took this as confirming it is the development project. Backup: a snapshot of columns, indexes, constraints, functions, row level security, policies, buckets and extensions in `media-production/data/supabase-schema-before-007.json` (local, ignored by git). There were no data rows to back up.
- 007 was then sent whole with `apply_migration`. The tool answered "Migration was declined." Claude did not retry by splitting it or by another route. A read-only check showed nothing changed: no 007 functions, no studio rows, 6 tables still without row level security, last migration still `007a_booking_engine_schema`. 008 was not sent, because its job calls a function that 007 creates.
- Security advisors before 007: 6 errors (`rls_disabled_in_public`), 1 warning (`set_updated_at` has no fixed `search_path`), 2 notes (row level security on with no policy, which is intended here).

## 007 and 008 applied and verified (T008 to T010), 2026-11-26

The owner ran 007 and then 008 in the SQL Editor. Claude then checked over the Supabase MCP tool.

- Row level security is on for all 8 `public` tables. There are no storage policies. `payment-proofs` is private, limited to 10 MB and to JPEG, PNG and WebP.
- The bodies of the 7 functions from 007 match the file (same hash). Each has `search_path=public`. `anon` and `authenticated` cannot execute them; `service_role` can. None of the three can update, delete or truncate `booking_audit_logs`.
- Seed data: one studio, 7 schedule rows with Friday inactive, hold 720 minutes. The InstaPay destination is still the placeholder `@lakta.studio` (T029 sets the real one).
- Job `expire-overdue-bookings` is active, every minute. 3 runs had succeeded and none had failed when checked.
- Security advisors after: 0 errors. 8 notes `rls_enabled_no_policy` (intended: only the server reads and writes). 1 warning: `set_updated_at` has no fixed `search_path`. 007 does not change that function; it is left as is.
- Behaviour test: one `DO` block that ends with a deliberate error, so every change was rolled back. 31 of 31 checks passed: reserve, slot conflict, one unpaid order, Friday, upload and its ownership check, reject, upload again, stale and repeated decisions, cancel with refund, record refund, slot released, expiry, audit trail, and refusal of reading, writing and function calls for `anon` and `authenticated`. Afterwards all booking tables still had 0 rows.
- Not tested: the REST API with the real public key, file upload to storage, and the app itself (it still uses the JSON store). The 31 checks ran in one connection, so they say nothing about concurrency.
- The migration history does not record 007 or 008, because they ran in the SQL Editor. T014 repairs it.

## The app now reads and writes the database (T018 to T028), 2026-11-26

- All reads go through `src/lib/db/queries.ts`; booking changes call the database functions; booking receipts go to the private bucket and are served through the app after the admin check; email records are in `notification_logs`. `json-store.ts` and its tests are removed. `data/` is untouched and unused.
- The app tests run the real migrations on PGlite behind `tests/helpers/fake-supabase.ts`, a stand-in for the parts of supabase-js the app uses. Results: 332 of 332 in the default run, 14 of 14 in `npm run test:db`, type check clean, build passed, `data/db.json` unchanged. ESLint reports nothing in the changed files; the 12 errors left in the project are in files this work did not change.
- Checked on Supabase with the public key, read only, with the tables of 007: the select syntax of the studio, schedule, review queue, receipt, audit, refund and count reads is accepted. The embed of `booking_sessions` is refused, as expected before 009. The studio table holds one row and the public key got none, so row level security also holds through the REST API. The other reads (sessions, notification logs) are not checked there.
- **Blocker for running the app:** `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` is placeholder text, not a key. Supabase answers "Invalid API key". The owner must put the project's secret key there.
- No server secret that has a real value (Clerk, Resend) is in the browser files of the build. The same check for the Supabase secret key has to be repeated once it is set.
- Not tested: anything with the Supabase secret key, file upload and download on Supabase storage, and the screens in a signed-in browser. T030 covers them.
- Behaviour that changed with the move: the refunds page now shows the InstaPay account the customer entered; the admin decision history also lists creation, upload, cancellation and refund events; cancelling is refused for unpaid orders and started sessions, and sends the email that matches the outcome.

## 009 and 010 applied and InstaPay details set (T029), 2026-11-26

The owner ran 009 and then 010. Claude checked over the Supabase MCP tool.

- The bodies of the 11 booking functions match the files of 007 and 009. `anon` and `authenticated` cannot execute them. Row level security is on for all 9 `public` tables.
- `booking_sessions` has the overlap exclusion constraint and its checks; both triggers exist; `btree_gist` is in `extensions`; `idx_unique_active_studio_slot` is gone. `notification_logs` has the 4 new columns and the rebuilt retry index.
- Behaviour test, rolled back by a deliberate error: 20 of 20 checks passed (two sessions in one order, deposit per hour, overlap refused by the function and by the constraint, back-to-back accepted, expiry and cancellation free the sessions, an email retry can be claimed once, `anon` and `authenticated` cannot read sessions or call `booking_create`). It ran in one connection, so it says nothing about concurrency. All booking tables had 0 rows afterwards.
- With the public key, read only, Supabase now also accepts the embed of `booking_sessions`.
- Security advisors: 0 errors, 9 intended `rls_enabled_no_policy` notes, and the same 1 warning for `set_updated_at`.
- Claude set the studio's InstaPay details from the owner's message, replacing the placeholders. The owner asked to leave the InstaPay address (`name@instapay`) empty. The payment page shows only `instapay_destination` and refuses to show payment details when it is empty, so the owner's mobile number is in both `instapay_destination` and `instapay_mobile`. The owner should confirm that the number receives InstaPay transfers.
- Still blocked at that point: `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` was still the placeholder text; the file had not been saved since before the request.

## Secret key set and checked, 2026-11-26

The owner sent the secret key in the chat and Claude put it in `.env.local` (ignored by git). **Because it was sent in a chat, it should be replaced with a new key before real customer data or release.**

- 24 of 24 checks passed through the real API: the secret key reads the studio, reserved sessions, bookings with sessions and due emails; the 7 booking functions accept the app's argument names (ids that do not exist, so no booking data was written), and the public key is refused on the 6 that take arguments; in `payment-proofs` a test PNG was uploaded, downloaded with the same bytes and removed, the public key could not download it, it had no public address, and a text file was refused. Nothing was left in storage.
- `/en/book` and `/ar/book` answered 200 on the local server with no errors in its log.
- The build passed again; no server secret was found in the 38 browser files.
- Still not tested: the signed-in flows in a browser, in both languages (T030).

## Wallet core written (T031 to T046), 2026-11-26

Migrations 011 and 012 and their rollbacks were written and tested locally. They are **not** on Supabase yet (T044). Results are in [stage2-validation.md](./stage2-validation.md).

Decisions made while writing, beyond the design:

| Decision | Reason |
|---|---|
| The 6 money functions run with their owner's rights (`SECURITY DEFINER`, fixed search path). Only `service_role` may run them. | The application role may not write the wallet tables, so a function with the caller's rights could not either. |
| Two new refusals: `INVALID_REQUEST` (no request id) and `REQUEST_ALREADY_USED`. | The same request id with other hours, total, amount, reference, customer or admin must not be answered as already recorded. |
| Cancelling a balance booking locks the wallet before it changes the status. | In the other order, a payment for the hours being freed can wait for the cancellation while the cancellation waits for the payment. A trial with the order reversed (and a 50 ms pause) gave `deadlock detected`. |
| A transfer reference is cleaned before it is stored: Arabic and Persian digits become 0 to 9, hidden direction marks and outer spaces go, 100 characters at most. | Otherwise one transfer pasted twice could be credited twice. |
| `booking_pay_with_balance` repeats the booking rules of 009 instead of changing `booking_create`. A test sends the same bad inputs to both. | The live receipt flow stays untouched. A later rule change must edit both. |
| The free-cancellation deadline and the returned and kept amounts are small SQL functions. | The exact deadline moment can be tested, and the cancel screen can show the amounts the database will use (T068). |
| The database also ties each kind of entry to its actor, and an entry to the same customer as its booking or top-up. | Cheap rules that stop a wrong record whatever writes it. |

**Remote check before T044** (read only): PostgreSQL 17.12; every `public` table and booking function is owned by `postgres`, which bypasses row level security, so the new functions can write; no name in 011 or 012 exists yet; the remote `booking_cancel` body matches 007. The rows of the 9 tables were saved to `media-production/data/supabase-data-before-011.json` (ignored by git): 4 test bookings.

## Open question that does not block the design

1. Is holding customer money in advance acceptable for the business and legally? Not checked. It must be answered before release.
