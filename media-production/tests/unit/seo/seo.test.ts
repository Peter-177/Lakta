import { describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { buildMetadata, PUBLIC_PATHS } from '@/lib/seo/metadata';
import { jsonLd, studioSchema } from '@/lib/seo/studio-schema';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

const input = {
  locale: 'ar' as const,
  canonicalPath: '/book',
  title: 'احجز جلسة',
  description: 'وصف',
  brand: 'لقطة',
};

describe('page metadata', () => {
  it('points the canonical and the language links at the page itself, with ar as the default', () => {
    const m = buildMetadata(input);
    expect(m.alternates).toEqual({
      canonical: '/ar/book',
      languages: { ar: '/ar/book', en: '/en/book', 'x-default': '/ar/book' },
    });
  });

  it('gives the whole share block, so a page never loses the picture it would inherit', () => {
    const m = buildMetadata({ ...input, locale: 'en' });
    expect(m.openGraph).toMatchObject({ url: '/en/book', locale: 'en_US', alternateLocale: 'ar_EG', siteName: 'لقطة' });
    expect(m.openGraph).toHaveProperty('images');
    expect(m.twitter).toMatchObject({ card: 'summary', images: ['/logo.jpg'] });
  });

  it('writes the title with the brand and keeps the layout from adding it again', () => {
    expect(buildMetadata(input).title).toEqual({ absolute: 'احجز جلسة | لقطة' });
  });
});

describe('sitemap and robots', () => {
  it('lists the public pages in both languages and nothing private', () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toHaveLength(PUBLIC_PATHS.length * 2);
    expect(urls).toContain('http://localhost:3000/ar');
    expect(urls).toContain('http://localhost:3000/en/studio');
    expect(urls.join(' ')).not.toMatch(/admin|wallet|bookings|booking\/|sign-|api/);
    for (const e of sitemap()) expect(Object.keys(e.alternates?.languages ?? {})).toEqual(['ar', 'en']);
  });

  it('closes only /api and names the sitemap', () => {
    const r = robots();
    expect(r.rules).toMatchObject({ userAgent: '*', allow: '/', disallow: '/api/' });
    expect(r.sitemap).toBe('http://localhost:3000/sitemap.xml');
  });
});

describe('studio schema', () => {
  it('states only what the site shows: a city, the hours, no phone, street or price', () => {
    const data = studioSchema('en', 'https://example.test', { ar: 'لقطة', en: 'Lakta' }, 'desc');
    expect(data).toMatchObject({
      '@type': 'LocalBusiness',
      name: 'Lakta',
      alternateName: 'لقطة',
      url: 'https://example.test/en',
      address: { addressLocality: 'Alexandria', addressCountry: 'EG' },
    });
    expect(Object.keys(data)).not.toEqual(expect.arrayContaining(['telephone', 'priceRange', 'geo']));
    expect(Object.keys(data.address)).not.toContain('streetAddress');
  });

  it('escapes < so a name cannot close the script tag, and still parses back', () => {
    const data = studioSchema('en', 'https://example.test', { ar: 'x', en: '</script><b>' }, 'd');
    const out = jsonLd(data);
    expect(out).not.toContain('<');
    expect(JSON.parse(out).name).toBe('</script><b>');
  });
});

describe('seo messages', () => {
  it.each([
    ['ar', ar],
    ['en', en],
  ])('has a title and a description for every public page in %s', (_l, messages) => {
    for (const page of ['home', 'studio', 'book'] as const) {
      expect(messages.seo[page].title.length).toBeGreaterThan(5);
      // Search results cut a description at about 160 characters.
      expect(messages.seo[page].description.length).toBeLessThanOrEqual(200);
    }
  });
});
