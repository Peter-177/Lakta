import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import HomePage from '@/app/[locale]/page';

const session = vi.hoisted(() => ({ user: null as null | { role?: string } }));

vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: session.user ? 'u' : null, sessionClaims: null }),
  currentUser: async () =>
    session.user && { firstName: 'Mona', emailAddresses: [], publicMetadata: { role: session.user.role } },
}));

// Under Vitest next-intl/server loads its client build, which refuses getTranslations. This one
// reads the real message files, so the test still sees the real wording.
vi.mock('next-intl/server', async () => {
  const messages = {
    ar: (await import('../../../messages/ar.json')).default,
    en: (await import('../../../messages/en.json')).default,
  } as Record<string, Record<string, unknown>>;
  return {
    getTranslations:
      async ({ locale, namespace }: { locale: string; namespace: string }) =>
      (key: string) =>
        key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], messages[locale][namespace]),
  };
});

const html = async () =>
  renderToStaticMarkup(await HomePage({ params: Promise.resolve({ locale: 'en' }) } as never));

describe('home page', () => {
  beforeEach(() => {
    session.user = null;
    vi.stubEnv('WALLET_ENABLED', 'true');
  });

  it('opens for a visitor with the customer pages and no admin links', async () => {
    const page = await html();
    for (const href of ['/en/book', '/en/bookings', '/en/studio', '/en/packages']) expect(page).toContain(`href="${href}"`);
    expect(page).toContain('Sign-in required');
    expect(page).not.toContain('/en/admin');
  });

  it('tells search engines about the studio in the page language, for a visitor too', async () => {
    const page = await html();
    const json = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(page)?.[1];
    expect(json).toBeDefined();
    expect(JSON.parse(json!)).toMatchObject({
      '@type': 'LocalBusiness',
      name: 'Lakta Media Production',
      alternateName: 'لقطة للإنتاج الإعلامي',
    });
  });

  it('greets a customer and still hides admin links', async () => {
    session.user = {};
    const page = await html();
    expect(page).toContain('Welcome, Mona');
    expect(page).not.toContain('/en/admin');
  });

  it('offers "My Balance" to signed-in users only (FR-027)', async () => {
    expect(await html()).not.toContain('/en/wallet');
    session.user = {};
    const page = await html();
    expect(page).toContain('href="/en/wallet"');
    expect(page).toContain('My Balance');
  });

  it('hides the balance card while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    session.user = {};
    expect(await html()).not.toContain('/en/wallet');
  });

  it('sends an admin to the admin pages instead of the customer page', async () => {
    session.user = { role: 'admin' };
    await expect(html()).rejects.toMatchObject({ digest: expect.stringContaining('/en/admin') });
  });
});
