// @vitest-environment node
// AI-authored (Claude Code), feature 010.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as callback } from '@/app/api/auth/callback/route';
import { signInWithGoogle } from '@/lib/auth/actions';
import { safeReturnPath } from '@/lib/auth/return-path';
import { auth, currentUser, toSessionUser } from '@/lib/auth/session';
import proxy from '@/proxy';

const SITE = 'https://studio.example';
const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  user: null as unknown,
  exchangeError: null as { message: string } | null,
  calls: [] as string[],
  redirectTo: '',
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.jar].map(([name, value]) => ({ name, value })),
    get: (name: string) => (state.jar.has(name) ? { name, value: state.jar.get(name)! } : undefined),
    set: (name: string, value: string) => void state.jar.set(name, value),
    delete: (name: string) => void state.jar.delete(name),
  }),
  headers: async () => new Headers({ origin: SITE }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock('next-intl/middleware', async () => {
  const { NextResponse } = await import('next/server');
  return { default: () => () => NextResponse.next() };
});
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => {
        state.calls.push('getUser');
        return { data: { user: state.user }, error: state.user ? null : { message: 'no' } };
      },
      getClaims: async () => void state.calls.push('getClaims'),
      exchangeCodeForSession: async () => ({ error: state.exchangeError }),
      signInWithOAuth: async ({ options }: { options: { redirectTo: string } }) => {
        state.redirectTo = options.redirectTo;
        return { data: { url: 'https://auth.example/google' }, error: null };
      },
    },
  }),
}));

const account = (over: Record<string, unknown> = {}) => ({
  id: '5f0c5c0e-0000-4000-8000-000000000001',
  email: 'mona@example.com',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { full_name: 'Mona Adel Samir' },
  ...over,
});

beforeEach(() => {
  state.jar.clear();
  state.user = null;
  state.exchangeError = null;
  state.calls = [];
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.example');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'public-key');
});

describe('who is signed in', () => {
  it('reads the name and email Google gave', () => {
    expect(toSessionUser(account() as never)).toMatchObject({
      firstName: 'Mona',
      lastName: 'Adel Samir',
      primaryEmailAddress: { emailAddress: 'mona@example.com' },
      primaryPhoneNumber: null,
      publicMetadata: {},
    });
  });

  it('takes the admin role only from what the account holder cannot change', () => {
    const claimed = account({ user_metadata: { role: 'admin' } });
    expect(toSessionUser(claimed as never)!.publicMetadata).toEqual({});

    const given = account({ app_metadata: { providers: ['google'], role: 'admin' } });
    expect(toSessionUser(given as never)!.publicMetadata).toEqual({ role: 'admin' });
  });

  it.each([{ provider: 'email', providers: ['email'] }, { provider: 'anonymous' }, {}])(
    'refuses an account that did not come through Google: %o',
    (app_metadata) => {
      expect(toSessionUser(account({ app_metadata }) as never)).toBeNull();
    },
  );

  it('asks Supabase nothing for a visitor with no session cookie', async () => {
    state.user = account();
    expect(await currentUser()).toBeNull();
    expect(await auth()).toEqual({ userId: null });
    expect(state.calls).toEqual([]);
  });

  it('checks a session cookie with Supabase, and refuses one Supabase does not accept', async () => {
    state.jar.set('sb-project-auth-token.0', 'forged');
    expect(await currentUser()).toBeNull();
    expect(state.calls).toContain('getUser');

    state.user = account();
    expect(await auth()).toEqual({ userId: '5f0c5c0e-0000-4000-8000-000000000001' });
  });
});

describe('where sign-in returns to', () => {
  it.each([
    ['/en/book', '/en/book'],
    [`${SITE}/ar/booking/1/upload?x=1`, '/ar/booking/1/upload?x=1'],
    ['https://evil.example/ar', '/ar'],
    ['//evil.example', '/ar'],
    [`${SITE}//evil.example`, '/ar'],
    ['/\\evil.example', '/ar'],
    ['javascript:alert(1)', '/ar'],
    ['', '/ar'],
    [null, '/ar'],
  ])('%s -> %s', (wanted, expected) => {
    expect(safeReturnPath(wanted, SITE, '/ar')).toBe(expected);
  });

  it('starts Google with the callback of this site and remembers the page', async () => {
    const form = new FormData();
    form.set('locale', 'en');
    form.set('redirect_url', 'https://evil.example/');
    await expect(signInWithGoogle(form)).rejects.toThrow('REDIRECT https://auth.example/google');
    expect(state.redirectTo).toBe(`${SITE}/api/auth/callback`);
    expect(state.jar.get('auth_return')).toBe('/en');
  });
});

describe('coming back from Google', () => {
  const back = (query: string) => callback(new NextRequest(`${SITE}/api/auth/callback${query}`));

  it('goes to the remembered page', async () => {
    state.jar.set('auth_return', '/en/book');
    const response = await back('?code=abc');
    expect(response.headers.get('location')).toBe('/en/book');
    expect(state.jar.has('auth_return')).toBe(false);
  });

  it.each([
    ['a cancelled sign-in', '?error=access_denied', null],
    ['a code Supabase refuses', '?code=abc', { message: 'bad code' }],
  ])('returns to the sign-in page after %s', async (_name, query, exchangeError) => {
    state.jar.set('auth_return', '/en/book');
    state.exchangeError = exchangeError;
    const response = await back(query);
    expect(response.headers.get('location')).toBe('/en/sign-in?error=google&redirect_url=%2Fen%2Fbook');
  });
});

describe('the proxy', () => {
  const visit = (path: string, cookie = '') =>
    proxy(new NextRequest(`${SITE}${path}`, { headers: { accept: 'text/html', cookie } }));

  it('serves a visitor with no session without calling Supabase or redirecting', async () => {
    const response = await visit('/ar', 'NEXT_LOCALE=ar');
    expect(response.headers.get('location')).toBeNull();
    expect(state.calls).toEqual([]);
  });

  it('refreshes the session of a visitor who has one', async () => {
    await visit('/ar', 'sb-project-auth-token=value');
    expect(state.calls).toEqual(['getClaims']);
  });
});
