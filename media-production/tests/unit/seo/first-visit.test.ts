// @vitest-environment node
// AI-authored (Claude Code).
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { asFirstVisit } from '@/lib/auth/first-visit';

const PAGE = { accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document' };

const request = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new NextRequest(`https://studio.example${path}`, { method, headers: { ...PAGE, ...headers } });

// Clerk's development keys redirect a page request that has no cookie to another site, for ever
// for a client that keeps none, such as a search engine.
describe('a first visit to a public page', () => {
  it.each(['/', '/ar', '/en/', '/ar/studio', '/en/book', '/studio', '/book?utm_source=x'])(
    'is not handed to Clerk as a page request: %s',
    (path) => {
      const out = asFirstVisit(request(path, { cookie: 'NEXT_LOCALE=ar', 'user-agent': 'anything' }));
      expect(out.headers.get('accept')).toBe('*/*');
      expect(out.headers.has('sec-fetch-dest')).toBe(false);
      expect(out.headers.get('cookie')).toBe('NEXT_LOCALE=ar');
      expect(out.url).toBe(`https://studio.example${path}`);
    },
  );

  it.each([
    '__client_uat=0',
    '__client_uat_Ab12=1700000000',
    '__session=token',
    '__clerk_db_jwt_Ab12=token',
    '__refresh_Ab12=token',
    'NEXT_LOCALE=ar; __session_Ab12=token',
  ])('leaves a visitor with a Clerk cookie alone: %s', (cookie) => {
    const input = request('/ar', { cookie });
    expect(asFirstVisit(input)).toBe(input);
  });

  it.each([
    '/ar?__clerk_handshake=abc',
    '/ar?__clerk_db_jwt=abc',
    '/ar/bookings',
    '/ar/admin',
    '/ar/sign-in',
    '/ar/wallet',
    '/ar/booking/123/upload',
    '/api/anything',
  ])('leaves these alone: %s', (path) => {
    const input = request(path);
    expect(asFirstVisit(input)).toBe(input);
  });

  it('leaves a form post and a request with its own token alone', () => {
    const post = request('/ar/book', {}, 'POST');
    expect(asFirstVisit(post)).toBe(post);
    const bearer = request('/ar', { authorization: 'Bearer abc' });
    expect(asFirstVisit(bearer)).toBe(bearer);
  });
});
