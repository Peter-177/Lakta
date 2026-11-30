# Project status: Lakta Media Production

Studio booking site, Arabic (RTL) and English. App in `media-production/` (Next.js 16, Clerk, Supabase, Resend). Specs in `specs/`.

**Last updated**: 2026-11-30. This file can be behind: check `git log` before relying on it. Update it at the end of each block of work.

## ملخص بالعربي

- الموقع شغال على Supabase (حجز، إيصال، أدمن، إلغاء، استرداد، إيميلات)، واتجرب من المتصفح.
- رصيد العميل: القاعدة وشاشات طلب الشحن خلصوا على الجهاز. **القاعدة لسه مش على Supabase**، ولسه مفيش شاشة أدمن للموافقة، ولا دفع من الرصيد.
- الرصيد مقفول إلا لو `WALLET_ENABLED=true` (مفعّل على جهاز التطوير بس).
- **وقفنا عند:** صاحب المشروع يشغّل `011` وبعدين `012` في Supabase SQL Editor (T044). وبعدها شاشة الأدمن (المرحلة 4).

## Where work stopped

**Waiting for the owner: T044.** Run `media-production/supabase/migrations/011_wallet.sql`, then `012_wallet_notifications.sql`, in the Supabase SQL Editor of the development project. If 011 fails, do not run 012.
Checked read only on 2026-11-26: **neither is applied yet.**

After the owner says it is done: verify read only (function rights, row level security, security advisors), try the new functions through the real API, record it in `stage2-validation.md`, mark T044.

Checked again over the API on 2026-11-30: still not applied. Until then the wallet pages show "balance not available".

**Then, only after asking:** Phase 4, the admin reviews a top-up (T053 to T057). Live trial of Quickstart 1 and 2 also waits for T044.

## Done

| Work | State |
|---|---|
| Features 001 to 008: booking, receipts, admin review, cancellation, email, Arabic and English, design | Built; later moved to the database and changed to hourly bookings |
| Hourly orders: 2 hours at least per session, several sessions per order, deposit 100 EGP per hour, 12-hour hold | Live on the development database (migration 009) |
| 009 Stage 1: app moved from a local JSON file to Supabase (T001 to T013, T015 to T030) | Tried end to end in a browser: `stage1-validation.md` |
| UI gaps from that run: cancel link (T070), refund recording screen, cancel page wording | Fixed and tried in a browser |
| 009 Stage 2: wallet core, migrations 011 and 012, wallet reads (T031 to T043, T045, T046) | Local only: 543 tests and 31 concurrency tests passed. `stage2-validation.md` |
| 009 Phase 3: customer asks to top up, "My Balance", studio email (T047 to T052), then 2 fixes from a code review | 629 tests, 31 concurrency tests, type check, lint, build passed. Not tried with data in a browser (needs T044) |

**51 of 81 tasks** are done in `specs/009-customer-wallet-balance/tasks.md`. Remote database: migrations 001 to 010.

## Open

| Item | Who |
|---|---|
| T044 (above) | Owner |
| Small review findings left open in Phase 3: old approval or rejection box has no date; a refused second request gives no message; a receipt file can be left unused in storage after a lost reply; menu labels are not in the message files; no fallback text for an unknown form error; admin email has no date; booking payment page not re-checked in a browser | Later |
| `graphify-out/` has not read the documents changed on 2026-11-30 (`/graphify . --update`, costs tokens) | Optional |
| T014: remote migration history does not match the files. **Do not run `supabase db push`.** | Owner |
| **Replace the Supabase secret key and the Resend key**: both were sent in a chat. Before any real data. | Owner |
| Confirm the studio's InstaPay number receives transfers (the `name@instapay` address is empty on purpose) | Owner |
| Look at the test emails in the inbox: delivery and appearance were never checked | Owner |
| `STUDIO_ADMIN_EMAIL`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET` are not set in `.env.local` | Owner |
| Clear the test data (4 test bookings and their receipts) before real customers | Before release |
| Delete the unused `media-production/src/components/ui/week-table-calendar.tsx` (a removal by Claude was blocked) | Owner |
| Not tried: sign-in and sign-up screens, most pages on phones, browsers other than Chromium | Before release |
| Phases 3 to 8: wallet screens. Phase 9 (T075 to T081): release checks, security review, legal question about holding customer money, verified email domain, scheduled jobs | Later |

**Real customers use the wallet only after Phase 9.**

## Rules that always apply

- **Authorship**: the constitution (Principle I) says booking, cancellation and payment logic is human-written. The owner approved exceptions one at a time; the one in force covers feature 009 and its plan only. Anything else needs a new approval. Say the code is AI-authored; a security review is required before release.
- **Remote database**: read first, back up first; the owner runs changes, or approves them. If a tool refuses a change, do not find another way around it.
- **Tests** never touch the remote database or `media-production/data/`. Never touch the owner's installed PostgreSQL service (`postgresql-x64-19`); tests start their own temporary server.
- **Secrets** stay in `.env.local`. Never print them.
- Git has no remote. Work is on the branch `009-customer-wallet-balance`.

## How to check

From `media-production/`, in PowerShell (Vitest can fail from Git Bash): `npm run dev`, `npx vitest run`, `npm run test:db`, `npx tsc --noEmit`, `npm run build`.

## Read next

- `specs/009-customer-wallet-balance/tasks.md`: the task list and its rules.
- `specs/009-customer-wallet-balance/research.md`: decisions and remote checks.
- `specs/009-customer-wallet-balance/stage2-validation.md`: what is proven and what is not.
- `media-production/CLAUDE.md`: how the code is organised.
