// @vitest-environment node
// AI-authored (Claude Code), feature 009. Security review (T077).
import { describe, expect, it } from 'vitest';
import config from '../../next.config';

describe('security headers', () => {
  // Another site must not show an admin's approve or pay-back screen inside its own page.
  // The same origin stays allowed: the admin booking window frames the receipt.
  it('are set on every path', async () => {
    const rules = await config.headers!();

    expect(rules[0]).toEqual({
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
      ],
    });
  });

  // Search engines must not list a signed-in person's pages. A header and not robots.txt, which
  // would keep the crawler from ever seeing it. Checked live on the running site (SEO task).
  it('keeps the private pages out of search results, and only those', async () => {
    const rules = await config.headers!();

    expect(rules).toHaveLength(2);
    expect(rules[1].headers).toEqual([{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]);
    for (const page of ['admin', 'wallet', 'bookings', 'booking', 'sign-in', 'sign-up']) {
      expect(rules[1].source).toContain(page);
    }
    for (const page of ['studio', 'book)', '|book|']) expect(rules[1].source).not.toContain(page);
  });
});
