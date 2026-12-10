# 011: Lakta redesign from the owner's mock-up (2026-12-09)

Look only. No booking, payment or wallet logic changed. Branch `011-lakta-redesign`, off `main` after feature 010 (not pushed).
AI-authored. The one change in a booking file: `booking-page-view.tsx`, a `min-h` class (3.5rem to 4rem, the taller bar).

## What changed

- **Palette** (`globals.css`), sampled from the mock-up image: lavender-white ground `#F8F7FE`, navy ink `#0B1240`, footer navy `#0B1146`, violet gradient `#9428B2` to `#432D8E` on filled buttons (`btn-primary`, `bg-brand-gradient`), solid violet `#5A2D9C` for text and borders, red `#F2152B` only for the dot of the logo. Every page takes it through the tokens (same names as before).
- **Bar and footer on every page:** `navbar/Navbar.tsx` (links to the home sections, language, account, "Book now"), `nav-links.tsx` (client: active pill, phone menu, below 1280 px), `ui/footer.tsx`.
- **Home page** (`components/home/sections.tsx`): hero, services, about, our work, why Lakta, pricing, account links, violet booking band. Section ids: `services`, `about`, `works`, `why`, `pricing`, `contact`.
- **Photos** (`public/images/`): cut from the mock-up image (1024 px wide), so they are small. Replace them with the originals under the same names. Since feature 012 (2026-12-10) the pages load WebP copies of `hero-camera.jpg`, `studio.jpg` and `logo.jpg`: after replacing one, run `node scripts/shrink-images.mjs` in `media-production/`, or nothing changes on screen.
- **Icons:** `react-icons` 5 (Lucide set `react-icons/lu`, Font Awesome 6 for the brand marks). Installed exact.
- **Contact links:** `lib/site-links.ts` reads `NEXT_PUBLIC_WHATSAPP_URL`, `_FACEBOOK_URL`, `_YOUTUBE_URL`, `_INSTAGRAM_URL`, `_TIKTOK_URL` (https only). Empty: the icons and the "Contact us" block are left out. No number or account is invented. Add them as Cloudflare variables **and** build variables.
- **Skill:** `ui-ux-pro-max` (MIT, nextlevelbuilder) in `media-production/.claude/skills/`. Its generated design system (black and white) did not fit the mock-up, so only its rules were used: contrast, 44 px targets, mobile first, reduced motion, RTL.

## Checked

1075 tests plus 2 new (`site-links`), type check, translations, `cf:build` (Worker 1940 KiB gzip, was about the same). On the dev server: home in both languages at 390, 768 and 1440 px, no sideways scroll, no console error; the phone menu opens, closes on a link and on Escape; axe (WCAG 2 A/AA and best practice) clean on the home page (both languages, 390 and 1440), the booking page (390) and the studio page (1440). **Not checked:** signed-in pages and admin pages in the new look, the English home page at 768, a real phone, the deployed Worker.

## Not done on purpose

The mock-up's film strip and 3D clapperboard, and "free consultation" (the site has no such flow). The wordmark is set in the site's display font, not the logo image (no transparent logo exists).

## Part 2 (2026-12-09): signed-in and admin pages

Look only again: the diffs of the booking, checkout, wallet and admin component files are the added class `shadow-card` and nothing else (checked line by line). Two pages changed more, in markup only: `bookings/page.tsx` and `wallet/page.tsx` (title block is the new `ui/page-heading.tsx`; the balance is a violet card with white text). Both are booking or wallet files under Principle I: no logic, query or text changed.

- **Weights:** the text face now loads 700 (it stopped at 600, so bold was faked); `--font-weight-bold` 700, `--font-weight-extrabold` 800 (real in the display face).
- **Cards:** soft shadow (`shadow-card`, `shadow-lift` tokens) on every white card; the admin section tabs are pills like the bar; `PageHeading` gives every page the same title and violet rule.
- **Bar fix found by the preview:** signed in, the desktop bar wrapped its words onto two lines (links, "Book now"). Now `whitespace-nowrap`, tighter pills, and the bar and footer are `max-w-7xl`.
- **How it was looked at:** a temporary Turbopack alias (`PREVIEW_MOCK=1`) swapped the session and eight data functions for made-up data, then it was deleted (`next.config.ts` is unchanged in git). One list, "customers with a balance" on the top-ups page, still came from the real database (a read); nothing was written.
- **Checked:** the bookings, wallet, review queue, dashboard, top-ups, refunds, checkout, upload and submitted pages, in Arabic at 390 and 1440 px (English on bookings and wallet): no sideways scroll, no console error, axe clean. 1077 tests, type check, `cf:build` (Worker 1941 KiB gzip).
- **Not looked at:** the cancel page, the admin booking page, the admin customer-wallet page (their data was not mocked; they only took the shadow class), and everything with real data and a real Google session.
