// AI-authored (Claude Code), feature 009.
/** T052: signed-in users reach "My Balance" from the main navigation (FR-027). */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '@/components/ui/navbar/Navbar';

const session = vi.hoisted(() => ({ signedIn: false }));

vi.mock('@clerk/nextjs', () => ({
  Show: ({ when, children }: { when: string; children: React.ReactNode }) =>
    (when === 'signed-in') === session.signedIn ? <>{children}</> : null,
  SignInButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  UserButton: () => <button type="button">account</button>,
}));
vi.mock('@/components/ui/language-switcher', () => ({ LanguageSwitcher: () => null }));
vi.mock('next/image', () => ({ default: () => null }));

beforeEach(() => {
  session.signedIn = false;
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('Navbar', () => {
  it('shows no balance link to a visitor', () => {
    render(<Navbar locale="en" />);
    expect(screen.queryByRole('link', { name: 'My Balance' })).not.toBeInTheDocument();
  });

  it('shows no balance link while the wallet is closed', () => {
    vi.stubEnv('WALLET_ENABLED', '');
    session.signedIn = true;
    render(<Navbar locale="en" />);
    expect(screen.queryByRole('link', { name: 'My Balance' })).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'My Balance'],
    ['ar', 'رصيدي'],
  ])('links a signed-in user to their balance (%s)', (locale, name) => {
    session.signedIn = true;
    render(<Navbar locale={locale} />);
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', `/${locale}/wallet`);
  });
});
