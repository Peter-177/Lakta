# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

All commands are run from the `media-production/` directory:

```bash
npm run dev       # Start Turbopack dev server at http://localhost:3000 (hot reload enabled)
npm run build     # Create production build to .next/
npm start         # Run production server (requires build first)
npm run lint      # Run ESLint — reports violations but does not fix
```

No test infrastructure is currently configured. If adding tests, choose a framework (vitest or jest for unit tests, playwright or cypress for e2e) and update this section.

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

### No External Infrastructure Yet
- No database, ORM, or backend integration
- No environment variables configured
- No API routes or server actions yet
- ESLint v9 flat config (not legacy `.eslintrc.*`) — do not convert it

## Common Pitfalls

1. **Don't assume old Next.js patterns work.** Next.js 16 has breaking changes. Always verify patterns against the bundled docs before implementing.
2. **Tailwind v4 is CSS-first.** Don't look for `tailwind.config.js` — customization goes in `globals.css` or component style blocks.
3. **Path aliasing is `@/`, not `~/`** — always use `import ... from "@/..."`
4. **No transpilation step for custom utilities.** Utility code should live in `src/` and be co-located with features or in a shared `src/lib/` directory.

## When to Revisit This File

- When adding testing (choose a framework and document its commands)
- When adding a new major dependency or build tool
- When establishing conventions for a new feature area (e.g., API routes, database models, authentication)
