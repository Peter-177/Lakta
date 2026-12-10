// AI-authored (Claude Code), feature 011.
/** The bar's section links and the phone menu. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { navLinks } from '@/components/ui/navbar/links';
import { DesktopLinks, MobileMenu } from '@/components/ui/navbar/nav-links';

const route = vi.hoisted(() => ({ path: '/en' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.path }));

beforeEach(() => {
  route.path = '/en';
});

describe('navLinks', () => {
  it('leads to the sections of the home page in the reader\'s language', () => {
    expect(navLinks('en').map((link) => link.href)).toEqual([
      '/en',
      '/en#services',
      '/en#works',
      '/en#about',
      '/en#pricing',
      '/en#contact',
    ]);
    expect(navLinks('ar')[0]).toEqual({ href: '/ar', label: 'الرئيسية' });
    expect(navLinks('ar').every((link) => link.href.startsWith('/ar'))).toBe(true);
  });
});

describe('DesktopLinks', () => {
  const show = () => render(<DesktopLinks locale="en" links={navLinks('en')} label="Site links" />);

  it('marks Home as the current page on the home page only', () => {
    show();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Services' })).not.toHaveAttribute('aria-current');
  });

  it('marks nothing on another page', () => {
    route.path = '/en/book';
    show();
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });
});

describe('MobileMenu', () => {
  const menu = () => (
    <MobileMenu
      locale="en"
      links={navLinks('en')}
      openLabel="Open the menu"
      closeLabel="Close the menu"
      navLabel="Site links"
    >
      <button type="button">Sign in</button>
    </MobileMenu>
  );

  it('starts closed', () => {
    render(menu());
    expect(screen.getByRole('button', { name: 'Open the menu' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: 'Site links' })).not.toBeInTheDocument();
  });

  it('opens with every link and the account part the server drew', async () => {
    const user = userEvent.setup();
    render(menu());
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    expect(screen.getByRole('button', { name: 'Close the menu' })).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByRole('navigation', { name: 'Site links' });
    expect(panel).toHaveTextContent('Services');
    expect(panel).toHaveTextContent('Contact');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('closes on Escape and gives the focus back to its button', async () => {
    const user = userEvent.setup();
    render(menu());
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('navigation', { name: 'Site links' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the menu' })).toHaveFocus();
  });

  it('closes when a link is chosen', async () => {
    const user = userEvent.setup();
    render(menu());
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));
    await user.click(screen.getByRole('link', { name: 'Our work' }));

    expect(screen.queryByRole('navigation', { name: 'Site links' })).not.toBeInTheDocument();
  });

  it('closes when the page changes under it', async () => {
    const user = userEvent.setup();
    const { rerender } = render(menu());
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    route.path = '/en/book';
    rerender(menu());
    expect(screen.queryByRole('navigation', { name: 'Site links' })).not.toBeInTheDocument();
  });
});
