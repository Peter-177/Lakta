import { afterEach, describe, expect, it, vi } from 'vitest';
import { siteLinks } from '@/lib/site-links';

describe('siteLinks', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('shows nothing while no link is set', () => {
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', '');
    expect(siteLinks()).toEqual([]);
  });

  it('keeps https links in a fixed order and drops anything else', () => {
    vi.stubEnv('NEXT_PUBLIC_TIKTOK_URL', 'https://www.tiktok.com/@lakta');
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', 'https://wa.me/201000000000');
    vi.stubEnv('NEXT_PUBLIC_FACEBOOK_URL', 'http://facebook.com/lakta');
    vi.stubEnv('NEXT_PUBLIC_YOUTUBE_URL', 'javascript:alert(1)');
    vi.stubEnv('NEXT_PUBLIC_INSTAGRAM_URL', 'not a url');
    expect(siteLinks().map((link) => link.key)).toEqual(['whatsapp', 'tiktok']);
  });
});
