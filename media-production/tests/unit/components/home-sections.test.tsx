// AI-authored (Claude Code), feature 011.
/** The sections of the home page, and that every link of the bar has a section to reach. */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { About, ContactBand, Hero, Pricing, Services, WhyUs, Works } from '@/components/home/sections';
import { navLinks } from '@/components/ui/navbar/links';

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />,
}));

afterEach(() => vi.unstubAllEnvs());

function page(locale: 'ar' | 'en') {
  const isAr = locale === 'ar';
  return render(
    <main>
      <Hero isAr={isAr} locale={locale} />
      <Services isAr={isAr} />
      <About isAr={isAr} />
      <Works isAr={isAr} />
      <WhyUs isAr={isAr} />
      <Pricing isAr={isAr}>
        <p>prices</p>
      </Pricing>
      <ContactBand isAr={isAr} locale={locale} />
    </main>,
  );
}

describe.each(['ar', 'en'] as const)('the home page (%s)', (locale) => {
  it('has a section for every link of the bar that points into the page', () => {
    const { container } = page(locale);
    for (const link of navLinks(locale)) {
      const id = link.href.split('#')[1];
      if (id) expect(container.querySelector(`#${id}`), `${link.label} -> #${id}`).not.toBeNull();
    }
  });

  it('names each section by its own heading', () => {
    page(locale);
    const regions = screen.getAllByRole('region');
    expect(regions.length).toBeGreaterThanOrEqual(6);
    for (const region of regions) expect(region).toHaveAccessibleName();
  });

  it('leads to booking from the first screen and from the last band', () => {
    page(locale);
    const links = screen.getAllByRole('link').filter((link) => link.getAttribute('href') === `/${locale}/book`);
    expect(links).toHaveLength(2);
  });

  it('has one main heading and a description for each picture', () => {
    page(locale);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const pictures = screen.getAllByRole('img');
    expect(pictures).toHaveLength(7);
    for (const picture of pictures) expect(picture).toHaveAccessibleName();
  });
});

describe('Hero', () => {
  it('greets a signed-in visitor, and no one else', () => {
    const { rerender } = render(<Hero isAr={false} locale="en" />);
    expect(screen.queryByText('Welcome, Mona')).not.toBeInTheDocument();
    rerender(<Hero isAr={false} locale="en" greeting="Welcome, Mona" />);
    expect(screen.getByText('Welcome, Mona')).toBeInTheDocument();
  });
});

describe('ContactBand', () => {
  it('offers contact accounts only when the studio has set some', () => {
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', '');
    const { unmount } = render(<ContactBand isAr={false} locale="en" />);
    expect(screen.queryByText('Contact us')).not.toBeInTheDocument();
    unmount();

    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_URL', 'https://wa.me/201000000000');
    render(<ContactBand isAr={false} locale="en" />);
    expect(screen.getByText('Contact us')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/201000000000');
  });
});
