import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import HomePage from '@/app/[locale]/page';

const session = vi.hoisted(() => ({ user: null as null | { role?: string } }));

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: session.user ? 'u' : null, sessionClaims: null }),
  currentUser: async () =>
    session.user && { firstName: 'Mona', emailAddresses: [], publicMetadata: { role: session.user.role } },
}));

const html = async () =>
  renderToStaticMarkup(await HomePage({ params: Promise.resolve({ locale: 'en' }) } as never));

describe('home page', () => {
  beforeEach(() => {
    session.user = null;
    vi.stubEnv('WALLET_ENABLED', 'true');
  });

  it('opens for a visitor with the customer pages and no admin links', async () => {
    const page = await html();
    for (const href of ['/en/book', '/en/bookings', '/en/studio']) expect(page).toContain(`href="${href}"`);
    expect(page).toContain('Sign-in required');
    expect(page).not.toContain('/en/admin');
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

  it('shows the admin pages to an admin', async () => {
    session.user = { role: 'admin' };
    const page = await html();
    for (const href of ['/en/admin', '/en/admin/top-ups', '/en/admin/dashboard', '/en/admin/refunds']) {
      expect(page).toContain(`href="${href}"`);
    }
  });
});
