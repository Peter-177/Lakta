import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import StudioInfoPage from '@/app/[locale]/studio/page';
import { studioFacts } from '@/components/studio/studio-facts';

describe('studio page questions', () => {
  it.each(['ar', 'en'] as const)('answers with the facts the site shows (%s)', async (locale) => {
    render(await StudioInfoPage({ params: Promise.resolve({ locale }) }));

    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(6);
    const { price, hours, deposit } = studioFacts(locale);
    expect(screen.getByText((text) => text.includes(price.value) && text.includes(price.note))).toBeInTheDocument();
    expect(screen.getByText((text) => text.includes(deposit.value) && text.includes(deposit.note))).toBeInTheDocument();
    expect(screen.getByText((text) => text.includes(hours.value) && text.includes(hours.note))).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', `/${locale}/book`);
  });
});
