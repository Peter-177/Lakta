# 010: Google-only sign-in through Supabase Auth (Clerk removed)

**Status**: the owner approved the exception below on 2026-12-08. Built and checked locally, **not pushed**. Waiting for the owner's steps and a real sign-in.

**Owner's decision (2026-12-08)**: remove Clerk completely; people sign in with Google only, through Supabase Auth. Chosen knowing that it is a large change, touches booking and payment files, separates existing bookings and balances from their owners, and needs the admin role set up again. It also removes the need to buy a domain for Clerk's production keys.

## What changes

- `src/lib/auth/session.ts` (new): `auth()` and `currentUser()` with the same shape the app uses today, read from Supabase and checked with the server (`getUser()` or `getClaims()`, never `getSession()`). A user who did not come through Google counts as signed out.
- Sign-in page: one "Continue with Google" button, started by a server action. `/sign-up` sends to it.
- `src/app/api/auth/callback/route.ts` (new): exchanges the code for a session. Where to return is kept in a short-lived cookie and accepted only if it is a path on this site (starts with `/`, not `//`).
- `proxy.ts`: language routing as now, plus session refresh only when a Supabase cookie is present. `first-visit.ts` and its test are removed.
- Top bar: "Sign in", or the name and a sign-out form (POST).
- Admin: `app_metadata.role = 'admin'` (a user cannot change it). The four admin pages that read the role themselves use `requireAdmin()`.
- `@supabase/ssr` is installed again; `@clerk/nextjs` is removed. The service-role data client is unchanged.
- Tests that mock Clerk mock `session.ts` instead.
- No migration is needed. This plan first asked for a 016 to drop the storage policies of 003, which was wrong: 007 already drops them. `supabase/checks/public_access.sql` (read only) shows what a signed-in person could reach directly; it returns nothing on a database built from the migrations.
- The admin's receipt links are signed with the Supabase secret key (they used Clerk's).
- Constitution: amend the auth provider and the Clerk-specific rules.

## Principle I exception asked for

In these files only the line that says where the signed-in user comes from changes; no booking, cancellation or payment logic:

- `src/lib/booking/`: `create-booking.ts`, `cancel-booking.ts`, `upload-proof.ts`, `get-cancellation-preview.ts`
- `src/lib/wallet/`: `pay-with-balance.ts`, `submit-top-up.ts`, `get-balance-quote.ts`, `get-my-wallet.ts`
- `src/components/ui/booking-flow/BookingFlowClient.tsx`: it is told whether the user is signed in instead of asking Clerk
- The customer's booking, bookings and wallet pages: the same one line

AI-authored; the independent security review must cover the whole change.

## Owner's steps, before anything is pushed

0. Run `media-production/supabase/checks/public_access.sql` in the SQL Editor (read only). It must return no rows.
1. Run `media-production/supabase/checks/clear_test_data.sql` and delete the files in Storage `payment-proofs`. **This cannot be undone.** Old rows hold Clerk ids and would belong to nobody.
2. Supabase, Authentication, URL Configuration: Site URL `https://lakta.peterboshra133.workers.dev`; Redirect URLs `https://lakta.peterboshra133.workers.dev/api/auth/callback` and `http://localhost:3000/api/auth/callback`.
3. Supabase, Authentication, Providers: turn **Email** off. It is on today, with sign-ups open.
4. Google Cloud, OAuth consent screen: publish it ("In production"). In "Testing" only listed test users can sign in.
5. Cloudflare: add `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the variables and the build variables. Remove the Clerk variables only after the new version works.
6. After the first Google sign-in, make yourself admin in the SQL Editor:
   `UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' WHERE email = '<your Google address>';`
   then sign out and in again.

## Checked before writing this (2026-12-08)

- Supabase has Google on (its start address reaches Google with a client id) and Email on, sign-ups open.
- 26 files in `src/` and 25 test files use Clerk.
- Not checked: the remote storage policies and function rights (the Supabase tool did not connect), the redirect URL list, Google Cloud.

## Verification

Type check, all tests, `cf:build`. The owner tries Google sign-in, "My Bookings", the admin pages and sign-out on localhost before the push; after it, public pages are requested as Googlebot with no cookie, and the owner signs in on the live site.
