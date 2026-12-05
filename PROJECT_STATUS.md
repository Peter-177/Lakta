# Project status: Lakta Media Production

Studio booking site, Arabic (RTL) and English. App in `media-production/` (Next.js 16, Clerk, Supabase, Resend). Specs in `specs/`.

**Last updated**: 2026-12-05. This file can be behind: check `git log` before relying on it. Update it at the end of each block of work.

## ملخص بالعربي

- الموقع شغال على Supabase (حجز، إيصال، أدمن، إلغاء، استرداد، إيميلات)، واتجرب من المتصفح.
- رصيد العميل: طلب الشحن من جوه صفحة "رصيدي"، وشاشة الأدمن للموافقة أو الرفض، خلصوا. `011` و`012` **اتشغّلوا على Supabase** واتأكدنا من صلاحياتهم. والدفع من الرصيد (المرحلة 5) اتكتب واتجرب بالاختبارات، **بس لسه مفيش أي دفع حقيقي على Supabase**. وسجل حركة الرصيد في صفحة "رصيدي" (المرحلة 6) خلص، ولسه ماتشافش في صفحة العميل بحركة حقيقية. وإلغاء حجز الرصيد (المرحلة 7) خلص: المبلغ بيرجع للرصيد على طول، ولسه ماتجربش على Supabase لأن مفيش حجز رصيد هناك. وصفحة الأدمن لرصيد العميل وتسجيل الفلوس الراجعة (المرحلة 8) خلصت، ولسه ماتسجلش أي مبلغ راجع بجد. **وفيه أول شحن حقيقي:** صاحب المشروع جرّب طلب 600 جنيه واتوافق عليه على Supabase يوم 2026-11-30. **وبعدها غيّر الموافقة:** الأدمن مابقاش يكتب المبلغ، وبالتأكيد بيتضاف المبلغ اللي العميل كتبه.
- الرصيد مقفول إلا لو `WALLET_ENABLED=true` (مفعّل على جهاز التطوير بس).
- **وقفنا عند:** المرحلة 9 مش مقفولة. فحص قراءة فقط يوم 2026-12-05: **`013` و`014` و`015` اتطبّقوا على Supabase، وسعر الساعة بقى 100 والعربون 50**. لسه مفيش حجز اتعمل بالأرقام الجديدة، والدفع والإلغاء والرفض وتسجيل مبلغ راجع لسه ماتجربوش بجد على Supabase.
- **التصميم الجديد** اتدمج في فرع `009-customer-wallet-balance` يوم 2026-12-01 (**صفحات العميل والأدمن الحقيقية لسه ماتشافتش**): خطوط الموقع بقت بتتحمّل، وألوان مريحة، وصفحة رئيسية وصفحة استوديو جديدة. منطق الحجز والدفع زي ما هو.
- **سعر الساعة 100 جنيه والعربون 50 لكل ساعة** (قرار صاحب المشروع)، والاتنين متطبّقين على Supabase. الدفع من الرصيد بياخد السعر كله، والإلغاء المتأخر بيخصم العربون بس. الحجوزات اللي اتعملت قبل كده بتفضل بأرقامها القديمة.
- **حالات التزامن:** مفيش حجز مزدوج ولا رصيد غلط في أي اختبار. اتثبتت 3 ثغرات و**اتصلحوا كلهم في الكود**، و`014` اتطبّقت على Supabase (فحص 2026-12-05).

## Where work stopped

**Search engines could not read the live site (found 2026-12-05); fixed locally, NOT pushed: the owner tests sign-in first.** Cause: the live site runs on Clerk **development** keys, which redirect a page request with no Clerk cookie to `clerk.accounts.dev`. A client that keeps no cookies loops for ever (shown with curl as Googlebot, bingbot, OAI-SearchBot, with `Accept: text/html`); a browser gets there after 3 redirects. What Googlebot itself gets is to be confirmed by Search Console's live URL test. Fix: `src/lib/auth/first-visit.ts` (called by `proxy.ts`): a cookie-less GET of a public page is handed to Clerk as a plain request, so it is served signed out; it goes by cookies, never by user agent. next-intl's `Link` header is off (its default-language link named a redirect). Checked locally on the dev server and on the built Worker (`wrangler dev`): public pages 200 at once, private pages and visitors with a Clerk cookie unchanged, sign-up page loads, no page errors. **Not checked: signing in** (creating a test account was refused by the permission check; the Clerk tool needs signing in again). 1069 of 1072 tests (the 3 rollback ones), type check, lint on the new files, `cf:build` passed. The lasting fix is a domain the owner controls and Clerk production keys; remove `first-visit.ts` then.

**Search Console: verification file is live (2026-12-05).** URL-prefix property for the workers.dev address; `media-production/public/google7bf5f596ea73fffb.html` and `"html_handling": "none"` (`wrangler.jsonc`) pushed alone (`cea30fa`), checked live: 200, no redirect, exact content. Do not remove the file: Google keeps checking it. Next (owner): press Verify; after the redirect fix is pushed, submit `sitemap.xml` and run the live URL test on `/ar`. Checked live the same day: `/` and `/ar` still redirect to `clerk.accounts.dev` for a cookie-less page request, because that fix is still local.

**Price and business (owner, 2026-12-05): site texts rewritten and pushed.** The studio is for teachers who film their lessons there; the studio edits them (not podcasts). 100 an hour with everything included, deposit 50 on the site, the rest when the teacher comes; from the balance the full price is taken, a free-window cancel returns it, a late one keeps the deposit. The free window stays as it is (none under 24 hours before the start). The booking and payment code already does this; only titles, home, studio and booking page texts changed, with `HOURLY_PRICE_EGP` (`studio-facts.tsx`, display only: change it together with `studios.hour_price_egp`). 1047 of 1050 tests (the 3 older date-dependent rollback tests fail), type check and translations passed. Read only check 2026-12-05, after the owner ran `supabase/checks/apply_015_and_price_100.sql`: **013, 014 and 015 are applied** (both fingerprints are those of 015), the deposit is **50**, the hour price **100**, and neither function is open to the public roles. No booking made since. Deployed (`4cccf8c`) and checked live on the home, studio and booking pages in both languages: new titles, price 100, deposit 50, no old wording. **The wallet is closed on the deployed site** (the studio page, rendered per request, leaves out the balance sentence): so teachers cannot pay from a balance there yet. Opening it (`WALLET_ENABLED=true` in Cloudflare) is the owner's decision, planned for after Phase 9.

**The studio is in Alexandria (owner, 2026-12-05).** Titles, descriptions, home and studio pages and the schema data say Alexandria. The time-zone labels still say "Cairo time" (the zone is `Africa/Cairo`, the same for all Egypt).

**Visibility in ChatGPT and other AI search (2026-12-05).** Found on the live site: every canonical link, sitemap line, robots `Sitemap:` line and schema address said `localhost:3000`. Fixed with `media-production/.env.production` (public `NEXT_PUBLIC_APP_URL`, the workers.dev address; change it for the real domain). The studio page now opens with a whole sentence of facts and has five questions and answers built from `studioFacts`; its description is the facts; its button goes to `/book`. **Correction:** the note here that crawlers got the full HTML was wrong: that check did not ask for HTML as a crawler does (see above). No `llms.txt`, on purpose. The database and the site now agree (100 an hour, deposit 50). Submit the site to Bing and Google only after the redirect fix above is live. Type check and translations passed; 3 older tests (rollback 013, 014, 015) fail on some dates because two test days land on the same day when one is a Friday; not fixed. ChatGPT results not measured.

**Speed (2026-12-03).** The deployed site answers 200. Measured from the owner's machine, median of 5, noisy: `robots.txt` 0.55 s, `/ar/book` 0.78 s, single runs up to 2.7 s. The click on "Book a session" showed nothing until the page arrived, so `src/app/[locale]/loading.tsx` was added (a loading screen at once). Build, type check, 1048 tests passed. Then, with the owner's approval (a Principle I exception for these two only): `getAvailability` reads the studio and the closed days together and no longer calls `releaseExpiredHolds`; four database round trips in a row became two. It relies on the pg_cron job of migration 008 (checked read only on Supabase: active, every minute, 60 runs and 0 failures in the last hour), so an expired hold can show as reserved for up to about a minute longer; booking still expires holds itself. 1048 tests and the type check passed. The gain on the deployed site is not measured.

**Cloudflare Workers deploy (2026-12-02).** The owner's Cloudflare build failed twice: no packages installed, then no Worker config. Fixed: the root `build` script installs and builds with OpenNext (`@opennextjs/cloudflare` 1.20.19); `wrangler.jsonc` (Worker name `lakta`) sits at the repo root. **Cache Components were turned off** (OpenNext does not support them yet; open issue) and the 21 `export const instant = false` lines, which need them, were removed: every page was already dynamic, nothing used `use cache`. 1048 tests and the type check passed on a clean copy; the Worker is 2.4 MiB gzip (free plan limit about 3 MiB). Not done: the two cron jobs of `vercel.json` do not run on Workers (email retry stops; hold expiry is in the database). Needs in the Cloudflare settings: the app's environment variables, `NEXT_PUBLIC_*` also as build variables. `proxy.ts` (Clerk) runs through OpenNext's experimental Node middleware.

**Deposit 50 EGP per hour (2026-12-02), the owner's decision, written under a new Principle I exception for this one number.** It was 100. The deposit is stored by two database functions (`c_deposit_per_hour` in `booking_create` and `booking_pay_with_balance`), not by the app, so the change is the app constant `HOURLY_DEPOSIT_EGP` (`src/lib/booking/sessions.ts`) **and** migration `015_deposit_50.sql` with its rollback. 015 stops, changing nothing, unless both functions are exactly those of 014. A late cancellation of a balance booking keeps the same deposit (009 FR-020), so it keeps 50 an hour now. Old bookings keep the deposit stored on them. Read only check 2026-12-05, after the owner ran `supabase/checks/apply_015_and_price_100.sql`: **013, 014 and 015 are applied** (both fingerprints are those of 015), the deposit is **50**, the hour price **100**, and neither function is open to the public roles. No booking made since. H1 is closed in the database.

**Redesign (2026-12-01): merged into `009-customer-wallet-balance` at the owner's request** (fast-forward of `010-site-redesign`, which is kept; 1027 tests and the type check passed after the merge). Look only: no booking or payment logic changed. The project fonts now load (they never did), neutral colours with the logo violet as the only accent, one button pair, new home and studio pages, clearer calendar fields, Clerk screens in the site's colour. Fixed on the way: the studio page said the studio closes at 2 AM (it is 4 AM), and "Sign in" was English on Arabic pages. Checked as a visitor: axe, keyboard, hover, 320 to 1440 px. Signed-in and admin screens: 24 of them checked at 1440 and 390 px **with made-up test data** put into the running site (no axe violation, no sideways scroll, no control under 44 px after class-only fixes; some pictures looked at). **The real signed-in pages were not opened**: the Clerk tool asked to sign in again. Details: `specs/008-design-system-ui/spec.md`, amendment 2026-12-01.

**Concurrency edge cases (2026-11-30): three gaps proven, all fixed in the code** (`specs/009-customer-wallet-balance/concurrency-edge-cases.md`; the owner approved each fix). No double booking and no wrong balance in any run. Gap 3 (lost database answer, lost email): app code, `af2d5e4`. Gaps 1 and 2 (a rare deadlock around an overdue hold; InstaPay reserving an hour that started during a wait): migration `014_reservation_races.sql`, `0d4bdde`. **013, 014 and 015 are on Supabase (read-only check 2026-12-05)** (steps in that file, "Running 013 and 014"). 014 refuses to run unless the two functions there are exactly those of 013 and 011. The app works with or without them.

**All six user stories are built** (Phases 3 to 8). **Phase 9 (release checks) is not closed.**

**Migration `013_one_open_order.sql` is on Supabase** (read-only check 2026-12-05; High finding H1: one order waiting for payment or review; fixed in code, `79eaecb`). Not tried from the site since.

Done in Phase 9: T075, T080, T081. Open: T076 (only quickstart 12 run by Claude), T077 (H1: 013 applied, record it in `security-review.md`; L1 undecided), T078 and T079 (owner): `release-validation.md`.

**First real wallet use (2026-11-30, the owner's own test):** one top-up of 600 was sent and approved on the development database; read only afterwards: one history entry, balance 600, both emails recorded as sent. **Not run there yet:** reject, pay from the balance, cancel, pay back (Quickstart 4 to 11). Claude still needs the owner's permission before running any of them: every wallet row is permanent (the database refuses to remove it, rollback 011 then refuses too, and clearing means the owner switching those triggers off in the SQL Editor).

011 and 012 are applied (2026-11-30) and passed 27 API checks: `stage2-validation.md`. **Still to do for T044**: recheck the Supabase security advisors (dashboard, or sign the Supabase tool in with `/mcp`).

Phases 5 to 8 are finished in code (`phase5-validation.md` to `phase8-validation.md`).

## Done

| Work | State |
|---|---|
| Deposit 50 EGP per hour (2026-12-02): app constant, migration 015 with rollback and guard, ten tests that expected 100 corrected one by one, a new test that the database stores what the app shows, rollback tests that take 015 off first, spec 009 and 002 amendments | 1048 tests, 63 concurrency tests, type check, translations, lint passed. 1000 free races and the mutation script not rerun (no lock or order changed). Applied to Supabase (checked 2026-12-05); the build was not rerun (one constant changed) |
| Cleanup (2026-12-01): 22 unused tracked files removed (15 source files nothing imported, the create-next-app page, README and icons) with their 2 test cases | 1025 tests, type check, build passed. Every file under `src/` is now reached by the app |
| SEO and AI search (2026-12-01, `claude-seo` skill, version 2.6.3): each public page has a title and description in its own language (they were English on both languages), its own canonical and language links, and share tags; `robots.txt` and `sitemap.xml` (6 public pages); signed-in and admin pages answer `noindex`; `LocalBusiness` data on the home page with only what the site already shows; `/studio/<id>` points to `/book`. Two things were skipped on purpose: `llms.txt` (Google says it does nothing) and any price in the data | 1036 tests, type check, translations, lint, build passed. Looked at on the running site: the head of 5 pages, the headers of 8 private paths, both files |
| Cleanup, second part (2026-12-01, the owner's choice): the old Playwright test, its config and the `test:e2e` scripts removed; `@supabase/ssr` uninstalled; the `.next` cache deleted. The Playwright package is kept for browser checks. There is no end-to-end test now | 1025 tests, type check, translations, build from an empty cache passed; 4 public pages answered 200 |
| Gaps 1 and 2 fix: migration 014 with rollback; reservations expire overdue holds after their locks, and `booking_create` checks the start again | 1027 tests, 63 concurrency tests, type check passed. Applied to Supabase (checked 2026-12-05) |
| Gap 3 fix: confirm, reject and receipt cancellation read what was saved when no answer arrives, and write the email once | 1019 tests, type check, build passed; the two new reads tried on Supabase, read only. Not seen in a browser. Concurrency tests not run again (no SQL change) |
| Concurrency edge cases: pair matrix, new race and lost-answer tests, a check that removes one database guard at a time (21 of 30 make a test fail), a read-only query to compare Supabase with the files | 998 tests, 61 concurrency tests, type check passed. No app or SQL change. Nothing run on Supabase |
| H1 fix: one order per customer waiting for payment, or under review with a time ahead (migration 013 and rollback; message to the refused customer) | 994 tests, 32 concurrency tests, type check, build passed. Applied to Supabase (checked 2026-12-05) |
| Owner's change to top-up approval: the admin types no amount; confirming adds the amount on the request (FR-008) | 985 tests, 31 concurrency tests, type check, build passed. Not seen in a browser: no request is waiting on Supabase |
| 009 Phase 9, in part: accessibility checks on the wallet screens and a message check that reads every level (T075); security review with 1 header fix (T077, not closed); amendments to 002 and 005 (T080); 4 unused studio files removed (T081); quickstart 12 | 995 tests, 31 concurrency tests, type check, build passed. `security-review.md`, `release-validation.md` |
| 009 Phase 8: the admin's customer balance page and recording money paid back (T072 to T074); a list of customers with money; 4 fixes from review and the browser | 978 tests, 31 concurrency tests, type check, build passed. The page looked at with the real 600 balance, read only, posts blocked. **No payment back has been recorded**: `phase8-validation.md` |
| 009 Phase 7: cancel a balance booking (T067 to T069, T071); receipt wording removed from cancelled balance bookings; 2 fixes from review | 894 tests, 31 concurrency tests, type check, build passed. The amounts function checked read only on Supabase; the screen looked at with made-up markup only. **No real cancellation has run**: `phase7-validation.md` |
| 009 Phase 6: balance history on "My Balance" (T064 to T066); 1 older flaky test fixed | 818 tests, 31 concurrency tests, type check, build passed. Empty history checked read only in a browser; four made-up entries looked at in the browser only. `phase6-validation.md` |
| 009 Phase 5: quote and payment from the balance, the balance box in the booking dialog, its email, every screen says how a booking was paid (T058 to T063); 1 fix from review | 795 tests, 31 concurrency tests, type check, build passed. The dialog with balance 0 checked read only in a browser. **No payment has run on Supabase**: `phase5-validation.md` |
| Features 001 to 008: booking, receipts, admin review, cancellation, email, Arabic and English, design | Built; later moved to the database and changed to hourly bookings |
| Hourly orders: 2 hours at least per session, several sessions per order, deposit 100 EGP per hour, 12-hour hold | Live on the development database (migration 009) |
| 009 Stage 1: app moved from a local JSON file to Supabase (T001 to T013, T015 to T030) | Tried end to end in a browser: `stage1-validation.md` |
| UI gaps from that run: cancel link (T070), refund recording screen, cancel page wording | Fixed and tried in a browser |
| 009 Stage 2: wallet core, migrations 011 and 012, wallet reads (T031 to T043, T045, T046) | Local only: 543 tests and 31 concurrency tests passed. `stage2-validation.md` |
| 009 Phase 4: admin approves or rejects a top-up, private receipt link, customer emails (T053 to T057); the top-up form moved inside "My Balance" (owner request); 1 fix from review (a lost answer left the customer without an email) | 700 tests, 31 concurrency tests, type check, lint, build passed. The screens load on the real database (read only: `stage2-validation.md`). One real request and approval ran there later on 2026-11-30 (above) |
| 009 Phase 3: customer asks to top up, "My Balance", studio email (T047 to T052), then 2 fixes from a code review | 629 tests, 31 concurrency tests, type check, lint, build passed. Not tried with data in a browser (needs T044) |

**75 of 81 tasks** are done in `specs/009-customer-wallet-balance/tasks.md`. Remote database: migrations 001 to 012.

## Open

| Item | Who |
|---|---|
| Look at the redesigned customer and admin pages with real data (never opened; merged on a made-up-data check), without pressing buttons that write; send real photographs of the studio and one line on what it offers | Owner |
| Clerk screens are in English on Arabic pages (needs `@clerk/localizations`) | Later |
| Run `media-production/supabase/checks/compare_definitions.sql` on Supabase (read only) and compare with `expected_001_012.txt` | Owner |
| L1: an admin can approve or pay back their own balance; refuse it, or accept it | Owner decides |
| Turn on bot protection in Clerk for production (off on development; sign-up is open) | Owner |
| Write the studio directions and preparation guidelines (`media-production/src/content/studio/`); emails say "contact the studio" until then | Owner |
| T044: security advisors (above) | Owner |
| Small review findings left open in Phase 7: listed at the end of `phase7-validation.md` | Later |
| Small review findings left open in Phase 6: listed at the end of `phase6-validation.md` | Later |
| Decide: the studio sends the money first and records it after. If the customer books from the balance in between, the record is refused. Should the amount be held, or is the manual process enough? (`phase8-validation.md`) | Owner |
| Small review findings left open in Phase 8: listed at the end of `phase8-validation.md` | Later |
| Small review findings left open in Phase 5: listed at the end of `phase5-validation.md` (the main ones: Enter in the phone field sends the InstaPay form; a repeated payment request sends the email again) | Later |
| `npm audit` (2026-12-01): one critical finding in a development package, `cross-spawn` 7.0.6, used by ESLint. The packages the site ships have none. Fix: `npm audit fix` | Owner decides |
| ESLint on all of `src` and `tests`: 11 errors and 4 warnings in older files (test files use `any`; one effect in `CountdownTimer.tsx`) | Later |
| Small review findings left open in Phase 4: receipt links stop after 15 minutes on an open admin page with no hint; the Arabic rejection subject has no studio name; the admin does not see the new balance after approving; admin menu labels are not in the message files; an unknown retry type is dropped without a log line; after a lost answer, a reference typed in Persian digits is reported as unknown (safe) and the customer gets no email; the confirm step has no guard test for a missing amount (not reachable today) | Later |
| Small review findings left open in Phase 3: old approval or rejection box has no date; a refused second request gives no message; a receipt file can be left unused in storage after a lost reply; menu labels are not in the message files; no fallback text for an unknown form error; admin email has no date; booking payment page not re-checked in a browser | Later |
| `graphify-out/` has not read the documents changed on 2026-11-30 (`/graphify . --update`, costs tokens) | Optional |
| T014: remote migration history does not match the files. **Do not run `supabase db push`.** | Owner |
| **Replace the Supabase secret key and the Resend key**: both were sent in a chat. Before any real data. | Owner |
| Confirm the studio's InstaPay number receives transfers (the `name@instapay` address is empty on purpose) | Owner |
| Look at the test emails in the inbox: delivery and appearance were never checked | Owner |
| `STUDIO_ADMIN_EMAIL`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET` are not set in `.env.local`. **`NEXT_PUBLIC_APP_URL` must be the real domain at launch:** every canonical link, language link, sitemap line, share card and the schema data is built from it, and says `localhost` until then | Owner |
| SEO and AI search, what only the owner can supply: the studio's street or district (without it Google cannot offer a local-business panel; the schema holds only the city), a Google Business Profile, real photographs (the share card is the 256 px logo), the phone number if it may be public, and Search Console once the domain exists. Checks that need a public domain were not run: backlinks, field speed data, indexing, local ranking | Owner |
| Clear the test data before real customers: 5 bookings and their receipts (counted 2026-11-30), and the 600 top-up, whose rows are permanent | Before release |
| Not tried: sign-in and sign-up screens, most pages on phones, browsers other than Chromium | Before release |
| T078 and T079: legal question about holding customer money, verified email domain, production settings, the email retry job (hold expiry already runs in the database, migration 008) | Owner |

**Real customers use the wallet only after Phase 9.**

## Rules that always apply

- **Authorship**: the constitution (Principle I) says booking, cancellation and payment logic is human-written. The owner approved exceptions one at a time. In force: feature 009 and its plan, and (2026-11-30) the lost-answer fix in confirm, reject and receipt cancellation, and migration 014, and (2026-12-03) the two calendar read changes in `getAvailability`, and (2026-12-02) the deposit of 50 EGP an hour: the one number in `booking_create`, `booking_pay_with_balance` (migration 015) and `HOURLY_DEPOSIT_EGP`. Only those. Anything else needs a new approval. Say the code is AI-authored; a security review is required before release.
- **Remote database**: read first, back up first; the owner runs changes, or approves them. If a tool refuses a change, do not find another way around it.
- **Tests** never touch the remote database or `media-production/data/`. Never touch the owner's installed PostgreSQL service (`postgresql-x64-19`); tests start their own temporary server.
- **Secrets** stay in `.env.local`. Never print them.
- Work is on `main`, pushed to `github.com/Peter-177/Lakta`; a push deploys to `lakta.peterboshra133.workers.dev`. No `Co-Authored-By: Claude` trailer.

## How to check

From `media-production/`, in PowerShell (Vitest can fail from Git Bash): `npm run dev`, `npx vitest run`, `npm run test:db`, `npx tsc --noEmit`, `npm run build`.

## Read next

- `specs/009-customer-wallet-balance/tasks.md`: the task list and its rules.
- `specs/009-customer-wallet-balance/research.md`: decisions and remote checks.
- `specs/009-customer-wallet-balance/security-review.md` and `release-validation.md`: open findings and what has run.
- `specs/009-customer-wallet-balance/phase8-validation.md`, `phase7-validation.md`, `phase6-validation.md`, `phase5-validation.md` and `stage2-validation.md`: what is proven and what is not.
- `media-production/CLAUDE.md`: how the code is organised.
