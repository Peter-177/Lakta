// AI-authored (Claude Code), features 009 and 010.
/** T052: signed-in users reach "My Balance" from the main navigation (FR-027). */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '@/components/ui/navbar/Navbar';

const session = vi.hoisted(() => ({ signedIn: false, admin: false, path: '/en/studio' }));

vi.mock('@/lib/auth/session', () => ({
  currentUser: async () =>
    session.signedIn ? { id: 'customer_1', publicMetadata: session.admin ? { role: 'admin' } : {} } : null,
  auth: async () => ({ userId: session.signedIn ? 'customer_1' : null }),
}));
vi.mock('@/lib/auth/actions', () => ({ signOut: vi.fn() }));
vi.mock('@/lib/admin/alerts', () => ({
  getAdminAlerts: async () => ({ receipts: 1, topUps: 0, reels: 1, awaitingPayment: 0 }),
}));
vi.mock('next/navigation', () => ({ usePathname: () => session.path }));
vi.mock('@/components/ui/language-switcher', () => ({ LanguageSwitcher: () => null }));
vi.mock('next/image', () => ({ default: () => null }));

const show = async (locale: string) => render(await Navbar({ locale }));

beforeEach(() => {
  session.signedIn = false;
  session.admin = false;
  session.path = '/en/studio';
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('Navbar', () => {
  it('offers a visitor sign-in that comes back to this page, and no balance link', async () => {
    await show('en');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/en/sign-in?redirect_url=%2Fen%2Fstudio',
    );
    expect(screen.queryByRole('link', { name: 'My Balance' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('does not send the sign-in page back to itself', async () => {
    session.path = '/ar/sign-in';
    await show('ar');
    expect(screen.getByRole('link', { name: 'تسجيل الدخول' })).toHaveAttribute('href', '/ar/sign-in');
  });

  it('shows no balance link while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    session.signedIn = true;
    await show('en');
    expect(screen.queryByRole('link', { name: 'My Balance' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it.each([
    ['en', 'My Balance'],
    ['ar', 'رصيدي'],
  ])('links a signed-in user to their balance (%s)', async (locale, name) => {
    session.signedIn = true;
    await show(locale);
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', `/${locale}/wallet`);
  });

  it.each([
    ['en', 'Admin'],
    ['ar', 'الإدارة'],
  ])('links an admin to the admin pages (%s)', async (locale, name) => {
    session.signedIn = true;
    session.admin = true;
    await show(locale);
    expect(screen.getAllByRole('link', { name })[0]).toHaveAttribute('href', `/${locale}/admin`);
  });

  it('shows an admin the admin pages only: no customer links, no booking button, no site sections', async () => {
    session.signedIn = true;
    session.admin = true;
    await show('en');
    expect(screen.getAllByRole('link', { name: 'Admin' })[0]).toHaveAttribute('href', '/en/admin');
    expect(screen.getByRole('link', { name: 'Lakta - Admin' })).toHaveAttribute('href', '/en/admin');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alerts, 2 waiting' })).toBeInTheDocument();
    for (const name of ['My Bookings', 'My Balance', 'Book now', 'Home', 'Services', 'Pricing']) {
      expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    }
  });

  it('shows no admin link to a customer or a visitor', async () => {
    await show('en');
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    session.signedIn = true;
    await show('en');
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });
});
