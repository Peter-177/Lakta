# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

All commands are run from the `media-production/` directory:

```bash
npm run dev       # Start Turbopack dev server at http://localhost:3000 (hot reload enabled)
npm run build     # Create production build to .next/
npm start         # Run production server (requires build first)
npm run lint      # Run ESLint — reports violations but does not fix
npx vitest run    # Unit and integration tests (in-process Postgres; no network, no real data)
npm run test:db   # Concurrency tests on a temporary local PostgreSQL (needs PG_BIN in .env.local)
```

On Windows, run `vitest` from PowerShell. From Git Bash it can fail with "failed to find the current suite".

## Project Structure

```
src/app/           Next.js App Router — route files, layouts, server components live here
  page.tsx         Home page
  layout.tsx       Root layout (HTML wrapper, metadata, fonts)
  globals.css      Global styles — Tailwind v4 CSS-first configuration
public/            Static assets served at / (images, fonts, manifests)
```

The `@/` path alias resolves to `src/`, so `import X from "@/components/Foo"` loads from `src/components/Foo`.

## Critical Architecture Notes

### Next.js 16 Breaking Changes
This project uses Next.js 16, which has breaking API and convention changes from earlier versions. **Before writing any Next.js code (components, server actions, routes), read the bundled docs:**
```bash
# From the media-production/ directory, run:
npm run dev
# Then check: node_modules/next/dist/docs/
```
The docs are auto-generated and invaluable. The `AGENTS.md` file also surfaces key changes.

### Tailwind CSS v4 (CSS-First Config)
Tailwind v4 replaced `tailwind.config.js` with CSS-based configuration. All theme customization goes into `globals.css`:
- `@import "tailwindcss";` loads the framework
- `@theme { ... }` blocks customize colors, spacing, etc.
- Do **not** create a `tailwind.config.js` — it is ignored in v4

The project uses Turbopack with the `@tailwindcss/turbopack` plugin for fast compilation.

### App Router (No Pages Directory)
Routing, layouts, and server components all use App Router (`src/app/`). There is no `pages/` directory. Understand:
- `layout.tsx` files define layout hierarchy and persist across route changes
- `page.tsx` files are the route endpoints
- `LayoutProps<"/">` is the typed layout API (Next.js 16) — different from earlier versions
- Colocation of related files (server components, client components, utilities) within feature folders is encouraged

### TypeScript
`tsconfig.json` has strict mode enabled. All code must be fully typed — no `any` or implicit `unknown` without justification.

### Data (Supabase)
- All booking data is in Supabase Postgres; receipts are in the private `payment-proofs` bucket. There is no ORM. `data/` holds the old JSON store as a backup and no code reads it.
- Reads go through `src/lib/db/queries.ts`. A failed read throws; never replace it with empty data.
- Every booking status change is one database function (`supabase/migrations/`), called through `src/lib/booking/rpc.ts`. Check the identity or admin role first.
- `SUPABASE_SERVICE_ROLE_KEY` is the project's secret key. Server only; it bypasses row level security. Row level security has no policies, so the public key reads nothing.
- Migrations on the remote database are applied by the project owner or with their approval. Read `specs/009-customer-wallet-balance/research.md` first: the remote migration history does not match the files yet, so do not run `supabase db push`.
- The customer's wallet screens and actions work only when `WALLET_ENABLED` is `true` (`src/lib/wallet/enabled.ts`); new ones must check it. Admin top-up and pay-back screens and actions do not: money a customer already sent must stay decidable and returnable. Cancelling an existing balance booking does not either: it only gives back what was paid.
- A cancelled balance booking is `cancelled_refundable` or `cancelled_forfeited` like a receipt one, but no InstaPay refund exists for it. Screens and emails must not use the receipt wording: label it by `payment_method` and show the returned and kept amounts.
- Top-up receipts have their own admin route, keyed by request id (`/api/admin/top-ups/[topupId]/receipt`), apart from the booking receipt route.
- Wallet (migration 011): a balance changes only by inserting a row in the append-only `wallet_entries`. The app can read the wallet tables but not write them; each money action is one database function. Code that existing features run must keep working on a database without 011 and 012 until the owner has applied them (T044).

### Tests
- Tests never touch the remote database or `data/`. App tests mock `@/lib/supabase/server` with `tests/helpers/app-db.ts`, which runs the real migrations on PGlite.
- The wallet tables refuse removal. To empty a test database, use `RESET_SQL` from `tests/helpers/booking-db.ts`.
- `tests/helpers/fake-supabase.ts` implements only the part of supabase-js the app uses. A new query method or table relationship must be added there. It is not PostgREST, so try new query syntax against a Supabase project too.

### Other
- Authentication is Supabase Auth, Google only (`src/lib/auth/session.ts`: `currentUser()`, `auth()`, `requireAdmin()` in `require-admin.ts`). The admin role is the account's `app_metadata.role`. Never trust a session read from the cookie alone. Client components learn only whether someone is signed in (`src/components/auth/use-auth.tsx`).
- Emails go through Resend; environment variables are listed in `.env.example`.
- ESLint v9 flat config (not legacy `.eslintrc.*`) — do not convert it

## Common Pitfalls

1. **Don't assume old Next.js patterns work.** Next.js 16 has breaking changes. Always verify patterns against the bundled docs before implementing.
2. **Tailwind v4 is CSS-first.** Don't look for `tailwind.config.js` — customization goes in `globals.css` or component style blocks.
3. **Path aliasing is `@/`, not `~/`** — always use `import ... from "@/..."`
4. **No transpilation step for custom utilities.** Utility code should live in `src/` and be co-located with features or in a shared `src/lib/` directory.

## When to Revisit This File

- When changing how tests run or how the app reaches the database
- When adding a new major dependency or build tool
- When establishing conventions for a new feature area (e.g., API routes, database models, authentication)
