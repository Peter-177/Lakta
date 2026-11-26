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

  it('shows the admin pages to an admin', async () => {
    session.user = { role: 'admin' };
    const page = await html();
    for (const href of ['/en/admin', '/en/admin/dashboard', '/en/admin/refunds']) {
      expect(page).toContain(`href="${href}"`);
    }
  });
});
