# Implementation Plan: Customer Wallet Balance

**Branch**: `009-customer-wallet-balance` (the project is not a git repository yet) | **Date**: 2026-11-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/009-customer-wallet-balance/spec.md`

## Summary

Customers add money by InstaPay, an admin records what arrived, and bookings are then paid from the balance at 200 EGP per hour and confirmed at once.

The app keeps its data in a local JSON file today, which cannot protect money. So the plan first moves the existing booking features to the database, then adds the wallet as an append-only history that the database totals itself, with one database function for each money action. See [research.md](./research.md).

This is a design proposal. It contains no implementation code.

## Technical Context

**Language/Version**: TypeScript 5 (strict), React 19.3

**Primary Dependencies**: Next.js 16.4.6 (App Router, `src/proxy.ts`), Clerk 7, next-intl 4, Tailwind CSS 4, Supabase JS 2, Luxon 3, Resend over HTTP

**Storage**: Supabase Postgres and a private Storage bucket. Today: `data/db.json` and `data/uploads`

**Testing**: Vitest 5; PGlite for database rules; a temporary server from the local PostgreSQL 19 for concurrency (research R9)

**Target Platform**: Web, phone and desktop; server rendering with Server Actions

**Project Type**: Web application, one Next.js project

**Performance Goals**: A booking paid from the balance takes under 1 minute after choosing hours (SC-001)

**Constraints**: No payment gateway; whole pounds; UTC storage with Cairo display; Arabic and English; money actions are all-or-nothing

**Scale/Scope**: One studio, a small number of customers; 6 user stories, about 6 new or changed screens, 3 new email types

## Constitution Check

*Checked before research and again after design.*

| Principle | Result | Notes |
|---|---|---|
| I. Human-authored sensitive logic | **Exception recorded 2026-11-26** | The project lead chose AI authorship for feature 009, all stages, including the booking and cancellation changes the stages need. It covers nothing outside this plan. Conditions: security review before release; pull requests say the code is AI-authored. The constitution text is unchanged. |
| II. Database-level integrity | Pass by design | Overlap rule on sessions; balance totalled by the database and never below 0; unique rules against repeats. Broken today by the JSON store; Stage 1 fixes it. |
| III. UTC with Cairo display | Pass | All times `timestamptz`. |
| IV. Server-side authorization | Pass by design | Server Actions check identity and role; only the server calls the functions. |
| V. Time and state tests | Pass by design | Deadline, amounts and every state change tested before merge; concurrency on real PostgreSQL. |
| VI. No secrets in the client | Pass | Service key and email key stay server-side. |
| VII. next-intl and logical CSS | Pass | One code path for both directions. |
| Stack, storage and security rules | Pass by design | Returns to the mandated database and private storage. Needs a security review before release. Each migration has a rollback. |

**After design**: no violation needs a justification. Principle I proceeds under the recorded exception.

## Stages

Each stage ends with something that can be checked. A stage does not start before the one it depends on has passed.

| Stage | Work | Done when | Depends on |
|---|---|---|---|
| 0. Decisions (**done 2026-11-26**) | Principle I exception; local PostgreSQL for concurrency tests; no import of local records | Answers are written down | none |
| 1. Data foundation | Finish 007 and 008 on the remote database and repair its migration history; migrations 009 (sessions and overlap rule, hourly booking functions) and 010 (email log alignment); move bookings, receipts, admin pages, expiry and email logs from JSON to the database; switch, starting empty | Today's features work on the database in both languages; overlap and expiry tests pass; JSON file kept as a backup | 0 |
| 2. Wallet core | Migrations 011 and 012; the six functions; direct writes closed; tests including concurrency | All rules in the data model and contract pass; balance equals history after every test | 1 |
| 3. Top-up (US1, US2) | Top-up screens, admin queue and decisions, three emails | Quickstart 1 to 4 pass | 2 |
| 4. Pay from balance (US3) | Quote and payment in the booking summary; confirmation email | Quickstart 5, 6, 9 pass | 3 |
| 5. History, cancel, pay back (US5, US4, US6) | Wallet history; reviewed cancellation screen and links for both payment methods; admin wallet page | Quickstart 7, 8, 10 to 13 pass | 4 |
| 6. Release checks | Security review; legal and accounting answer on holding customer money; verified email domain; scheduled jobs | All answered and signed off | 5 |

**Do not open the wallet to real customers before Stage 6.** Stages 3 and 4 alone would take money that customers cannot yet get back through the site.

### Notes for Stage 1

- The Supabase tool refused to run migration 007 earlier. The owner runs the rest of 007, then 008, in the Supabase SQL Editor after reading them. Do not use `db push` until the migration history is repaired: the remote history names differ from the files, and only part of 007 is recorded.
- 009 also removes an index. The owner runs it the same way.
- Until row level security is enabled on the remote tables, no real customer data goes into that database.
- Take a backup before each remote change.

## Project Structure

### Documentation (this feature)

```text
specs/009-customer-wallet-balance/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── database-functions.md
│   └── app-interfaces.md
├── checklists/requirements.md
└── tasks.md              # created later by /speckit-tasks
```

### Source Code (`media-production/`)

```text
supabase/
├── migrations/           # new: 009_hourly_multi_session, 010_email_log_alignment, 011_wallet, 012_wallet_notifications
└── rollbacks/            # one for each

src/
├── lib/
│   ├── supabase/         # server client (exists, unused today)
│   ├── db/               # json-store.ts is retired after the switch
│   ├── booking/          # rpc.ts calls the database; readers move over
│   ├── slots/            # availability from the database
│   ├── admin/            # readers and decisions move over; top-up review
│   ├── wallet/           # new: actions and readers
│   └── email/            # logs move over; new types
├── app/[locale]/
│   ├── wallet/           # new, with top-up/
│   └── admin/            # new: top-ups/, wallets/[customerId]/
└── components/
    ├── wallet/           # new
    └── ui/               # booking summary, navigation

tests/
├── helpers/booking-db.ts # extend for sessions and wallet
├── integration/          # database rules and concurrency
└── unit/
```

**Structure Decision**: Keep the single Next.js project and its folders. Wallet code gets its own `wallet` folders; booking code stays where it is.

## Risks

| Risk | Effect | Response |
|---|---|---|
| Stage 1 is the largest part and changes every booking path | Existing features could break | Move behind the same function names, run the existing tests against the database, check both languages, keep the JSON backup |
| The local cancellation is wrong today (research findings) | A customer who opens the cancel page by its address can get a wrong result and lose the refund details | Do not rely on it. It can be fixed earlier as separate work under its own approval |
| Plain PostgreSQL cannot serve the app's Supabase calls or file storage | Database tests pass but a screen or upload still fails | Try every stage end to end on a Supabase project before it counts as done |
| One transfer used for a booking deposit and a top-up | Money counted twice | Admin check by hand; recording references for booking receipts is a later improvement |
| Holding customer money | Legal or accounting obligations | Answer before release (Stage 6) |

## Complexity Tracking

No violation needs a justification.
