# 012: faster pages on a phone (2026-12-10)

The owner's request: make `/ar` and `/ar/book` faster on a mid-range phone over 4G, measured before and after. Targets: largest paint (LCP) under 2.5 s, layout shift (CLS) under 0.1, a tap answered under 200 ms (INP). Constraints: no booking, payment or availability logic changed; no database change; the look unchanged; no push without approval.

AI-authored. Pushed 2026-12-10 (`b43a90d`).

## Result on the live site

Median of 7 runs, same script, before the push (`live-before.json`) and after (`live-after.json`).

| Page | | Before | After |
|---|---|---|---|
| `/ar` | largest paint | 3.30 s | **1.64 s** |
| | layout shift | 0.061 | 0 |
| | downloaded | 582 KB | 423 KB |
| `/ar/book` | largest paint | 2.32 s | **1.80 s** |
| | layout shift | 0.016 | 0.014 |
| | downloaded | 528 KB | 410 KB |

Every one of the 14 runs after the push was under 2.5 s (the slowest 2.26 s).

## How it was measured

`media-production/scripts/measure-speed.mjs`: Chromium as a Pixel 5, 150 ms latency, 1.6 Mbps down, CPU four times slower (the profile of PageSpeed Insights' lab test), an empty cache each run, the median of 7 runs.

- **Live:** `node scripts/measure-speed.mjs --runs 7` (`live-before.json`).
- **Before and after a change:** the built Worker under `wrangler dev` with a small HTTP/2 proxy in front, because `wrangler dev` speaks HTTP/1.1 and that changes the order files arrive in. Its "before" matched the live page (568 KB against 582 KB, the same order of files); it lacks the trip to Cloudflare (about 0.3 s).

## Local copy, while working (same method before and after)

| Page | | Before | After |
|---|---|---|---|
| `/ar` | largest paint | 3.01 s | **1.37 s** |
| | layout shift | 0.061 | 0 |
| | downloaded | 568 KB | 409 KB |
| `/ar/book` | largest paint | 2.43 s | **1.87 s** |
| | layout shift | 0.016 | 0.014 |
| | downloaded | 515 KB | 398 KB |

A tap on the menu was answered in about 50 ms before and after.

## What was slow, by measured cost (live `/ar`, 3.30 s)

1. **Fonts, up to 1.5 s** (1.82 s with fonts blocked). Ten files, 256 KB, were all preloaded at once and shared the line with the stylesheet and the main picture. The bold of the text face (700, 47 KB) is used on no visitor page.
2. **Pictures, over 0.3 s for the logo alone.** `/_next/image` on this Worker resized nothing: a 43 KB logo was sent for a 44 px circle, the 46 KB hero came back as the original JPEG, and neither answer had a cache header.
3. **JavaScript, up to 0.8 s**, mostly React and Next themselves. Not changed: the targets were met without it.

Checked and ruled out:

- **Algorithms and data structures.** The calendar's own work for 31 days (620 hours, 40 bookings) takes 21 ms on this machine, and its data is 2 KB compressed. Nothing to gain; not changed.
- **Distance to the database.** It is in Frankfurt (`eu-central-1`); the Worker answered from Paris.
- **Server time.** The booking page is complete about 0.3 s after its first byte on the live site. Each of its three reads takes about 120 ms from this computer (mostly the distance); from the Worker they were not timed.

## What changed

1. `src/app/layout.tsx`: the text face has `preload: false`. Each file is fetched when text needs it; every weight is still there, and the bold now loads only where it is used. `/ar` 3.01 → 2.47 s, `/ar/book` 2.43 → 1.88 s.
2. Pictures: WebP copies at the size shown (`logo-144.webp` 7.8 KB, `hero-camera.webp` 23 KB, `studio.webp` 19 KB) and `images.unoptimized` in `next.config.ts`, so they come straight from Cloudflare. The `.jpg` originals stay (the share card and search data use `logo.jpg`). `/ar` 2.47 → 1.37 s.

**After replacing a photo:** put the new `.jpg` over the old one and run `node scripts/shrink-images.mjs`, or the site keeps showing the old `.webp`.

## Checked

1080 tests, type check, translations, lint on the changed files. Worker 1939 KiB gzip (limit about 3 MiB; before 1941). Screenshots of `/ar`, `/ar/book` and `/en` at phone and desktop width, old against new: same page sizes, under 0.05% of pixels clearly different (the re-encoded pictures). Every font weight that visible text asks for is loaded. `/en`, `/ar/studio` and `/ar/sign-in` (new copy against the live site) are faster too, and none shifts more than before.

## Not measured

- Real visitors (field data): the site has too few for Google to report them.
- A real phone in Egypt, and any browser other than Chromium.
- INP as Google defines it: only one tap in the lab.
- Signed-in and admin pages.

## To check it yourself

1. Open <https://pagespeed.web.dev>, paste the page's address, choose "Mobile". Do it for `/ar` and `/ar/book`, two or three times each (it varies).
2. Or run `node scripts/measure-speed.mjs --runs 7` in `media-production/` and compare with `live-after.json`.
