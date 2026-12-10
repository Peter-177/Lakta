// AI-authored (Claude Code), feature 011.
/** The footer, its optional contact icons, and the title block of the signed-in pages. */
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Footer } from '@/components/ui/footer';
import { PageHeading } from '@/components/ui/page-heading';
import { SocialLinks } from '@/components/ui/social-links';

vi.mock('next/image', () => ({ default: () => null }));

afterEach(() => vi.unstubAllEnvs());

describe('SocialLinks', () => {
  it('draws nothing while no account is set', () => {
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', '');
    const { container } = render(<SocialLinks locale="en" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('draws one labelled link for each account that is set, opening in a new tab', () => {
    vi.stubEnv('NEXT_PUBLIC_TIKTOK_URL', 'https://www.tiktok.com/@lakta');
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', 'https://wa.me/201000000000');
    render(<SocialLinks locale="ar" />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['واتساب', 'تيك توك']);
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });
});

describe('Footer', () => {
  it.each([
    ['en', 'Quick links', 'We turn your idea into professional content'],
    ['ar', 'روابط سريعة', 'نحوّل فكرتك إلى محتوى احترافي'],
  ])('shows the section links and the tagline (%s)', (locale, navName, tagline) => {
    render(<Footer locale={locale} />);
    const nav = screen.getByRole('navigation', { name: navName });
    expect(within(nav).getAllByRole('link')).toHaveLength(6);
    expect(screen.getByText(tagline)).toBeInTheDocument();
  });

  it('shows no list of accounts when none is set', () => {
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', '');
    render(<Footer locale="en" />);
    expect(screen.queryByRole('link', { name: 'WhatsApp' })).not.toBeInTheDocument();
  });
});

describe('PageHeading', () => {
  it('shows the title as the page heading, with the description when given', () => {
    render(<PageHeading title="My Bookings" description="Track your bookings" />);
    expect(screen.getByRole('heading', { level: 1, name: 'My Bookings' })).toBeInTheDocument();
    expect(screen.getByText('Track your bookings')).toBeInTheDocument();
  });

  it('shows an action beside the title, and no description when there is none', () => {
    const { container } = render(
      <PageHeading title="My Bookings">
        <button type="button">New booking</button>
      </PageHeading>,
    );
    expect(screen.getByRole('button', { name: 'New booking' })).toBeInTheDocument();
    expect(container.querySelector('p')).toBeNull();
  });
});
