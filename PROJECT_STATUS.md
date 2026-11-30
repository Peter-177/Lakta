# Project status: Lakta Media Production

Studio booking site, Arabic (RTL) and English. App in `media-production/` (Next.js 16, Clerk, Supabase, Resend). Specs in `specs/`.

**Last updated**: 2026-11-30. This file can be behind: check `git log` before relying on it. Update it at the end of each block of work.

## ملخص بالعربي

- الموقع شغال على Supabase (حجز، إيصال، أدمن، إلغاء، استرداد، إيميلات)، واتجرب من المتصفح.
- رصيد العميل: طلب الشحن من جوه صفحة "رصيدي"، وشاشة الأدمن للموافقة أو الرفض، خلصوا. `011` و`012` **اتشغّلوا على Supabase** واتأكدنا من صلاحياتهم. والدفع من الرصيد (المرحلة 5) اتكتب واتجرب بالاختبارات، **بس لسه مفيش أي دفع حقيقي على Supabase**. وسجل حركة الرصيد في صفحة "رصيدي" (المرحلة 6) خلص، ولسه ماظهرش فيه أي حركة حقيقية. وإلغاء حجز الرصيد (المرحلة 7) خلص: المبلغ بيرجع للرصيد على طول، ولسه ماتجربش على Supabase لأن مفيش حجز رصيد هناك.
- الرصيد مقفول إلا لو `WALLET_ENABLED=true` (مفعّل على جهاز التطوير بس).
- **وقفنا عند:** تجربة الشحن والموافقة والدفع والإلغاء بجد على Supabase، ومحتاجة موافقة صاحب المشروع، لأن سجلات الرصيد مابتتمسحش من الموقع.

## Where work stopped

**Waiting for the owner: permission to try the wallet on the development database** (Quickstart 1 to 9: request, approve, reject, pay from the balance, cancel). Any wallet row is permanent: the database refuses to remove requests and history entries, and rollback 011 then refuses too. Clearing them later means the owner switching those triggers off in the SQL Editor.

011 and 012 are applied (2026-11-30) and passed 27 API checks: `stage2-validation.md`. **Still to do for T044**: recheck the Supabase security advisors (dashboard, or sign the Supabase tool in with `/mcp`).

Phases 5 to 7 are finished in code (`phase5-validation.md`, `phase6-validation.md`, `phase7-validation.md`). **Next, only when asked:** Phase 8, the admin pays balance back (T072 to T074).

## Done

| Work | State |
|---|---|
| 009 Phase 7: cancel a balance booking (T067 to T069, T071); receipt wording removed from cancelled balance bookings; 2 fixes from review | 894 tests, 31 concurrency tests, type check, build passed. The amounts function checked read only on Supabase; the screen looked at with made-up markup only. **No real cancellation has run**: `phase7-validation.md` |
| 009 Phase 6: balance history on "My Balance" (T064 to T066); 1 older flaky test fixed | 818 tests, 31 concurrency tests, type check, build passed. Empty history checked read only in a browser; four made-up entries looked at in the browser only. `phase6-validation.md` |
| 009 Phase 5: quote and payment from the balance, the balance box in the booking dialog, its email, every screen says how a booking was paid (T058 to T063); 1 fix from review | 795 tests, 31 concurrency tests, type check, build passed. The dialog with balance 0 checked read only in a browser. **No payment has run on Supabase**: `phase5-validation.md` |
| Features 001 to 008: booking, receipts, admin review, cancellation, email, Arabic and English, design | Built; later moved to the database and changed to hourly bookings |
| Hourly orders: 2 hours at least per session, several sessions per order, deposit 100 EGP per hour, 12-hour hold | Live on the development database (migration 009) |
| 009 Stage 1: app moved from a local JSON file to Supabase (T001 to T013, T015 to T030) | Tried end to end in a browser: `stage1-validation.md` |
| UI gaps from that run: cancel link (T070), refund recording screen, cancel page wording | Fixed and tried in a browser |
| 009 Stage 2: wallet core, migrations 011 and 012, wallet reads (T031 to T043, T045, T046) | Local only: 543 tests and 31 concurrency tests passed. `stage2-validation.md` |
| 009 Phase 4: admin approves or rejects a top-up, private receipt link, customer emails (T053 to T057); the top-up form moved inside "My Balance" (owner request); 1 fix from review (a lost answer left the customer without an email) | 700 tests, 31 concurrency tests, type check, lint, build passed. The screens load on the real database (read only: `stage2-validation.md`); no request or decision has been sent there |
| 009 Phase 3: customer asks to top up, "My Balance", studio email (T047 to T052), then 2 fixes from a code review | 629 tests, 31 concurrency tests, type check, lint, build passed. Not tried with data in a browser (needs T044) |

**69 of 81 tasks** are done in `specs/009-customer-wallet-balance/tasks.md`. Remote database: migrations 001 to 012.

## Open

| Item | Who |
|---|---|
| T044: security advisors (above) | Owner |
| Decide: should a very large approval, far above what the customer wrote, be blocked or confirmed twice? Today only the confirmation step and its warning protect against an extra zero | Owner |
| Small review findings left open in Phase 7: listed at the end of `phase7-validation.md` | Later |
| Small review findings left open in Phase 6: listed at the end of `phase6-validation.md` | Later |
| Phase 8: the pay-back screen must tell the admin that the customer reads the reason (the history shows it) | Later |
| Small review findings left open in Phase 5: listed at the end of `phase5-validation.md` (the main ones: Enter in the phone field sends the InstaPay form; a repeated payment request sends the email again) | Later |
| ESLint on all of `src` and `tests`: 11 errors and 4 warnings in older files (test files use `any`; one effect in `CountdownTimer.tsx`) | Later |
| Small review findings left open in Phase 4: receipt links stop after 15 minutes on an open admin page with no hint; the Arabic rejection subject has no studio name; the admin does not see the new balance after approving; admin menu labels are not in the message files; an unknown retry type is dropped without a log line; after a lost answer, a reference typed in Persian digits is reported as unknown (safe) and the customer gets no email; the confirm step has no guard test for a missing amount (not reachable today) | Later |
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
| Phase 8: paying balance back. Phase 9 (T075 to T081): release checks, security review, legal question about holding customer money, verified email domain, scheduled jobs | Later |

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
- `specs/009-customer-wallet-balance/phase7-validation.md`, `phase6-validation.md`, `phase5-validation.md` and `stage2-validation.md`: what is proven and what is not.
- `media-production/CLAUDE.md`: how the code is organised.
