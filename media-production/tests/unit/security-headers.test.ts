// @vitest-environment node
// AI-authored (Claude Code), feature 009. Security review (T077).
import { describe, expect, it } from 'vitest';
import config from '../../next.config';

describe('security headers', () => {
  // Another site must not show an admin's approve or pay-back screen inside its own page.
  // The same origin stays allowed: the admin booking window frames the receipt.
  it('are set on every path', async () => {
    const rules = await config.headers!();

    expect(rules).toEqual([
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ]);
  });
});
