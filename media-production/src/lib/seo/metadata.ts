import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export type SeoLocale = 'ar' | 'en';

export const SEO_LOCALES: SeoLocale[] = ['ar', 'en'];

/** The pages a search engine may list. Everything else answers with noindex (next.config.ts). */
export const PUBLIC_PATHS = ['', '/studio', '/book'] as const;

export const seoLocale = (locale: string): SeoLocale => (locale === 'en' ? 'en' : 'ar');

/**
 * The public address of the site. Set NEXT_PUBLIC_APP_URL to the real domain before launch:
 * every canonical, language link, sitemap line and share card is built from it.
 */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

type PageInput = {
  locale: SeoLocale;
  /** The page this is for. Another page's path makes this page point to that one. */
  canonicalPath: string;
  title: string;
  description: string;
  brand: string;
};

/**
 * Addresses are relative: `metadataBase` in the root layout makes them whole. Next.js merges
 * `openGraph` and `twitter` as one block (the page's replaces the layout's), so each page
 * returns all of both.
 */
export function buildMetadata({ locale, canonicalPath, title, description, brand }: PageInput): Metadata {
  const fullTitle = `${title} | ${brand}`;
  const canonical = `/${locale}${canonicalPath}`;
  const logo = { url: '/logo.jpg', width: 256, height: 256, alt: brand };

  return {
    title: { absolute: fullTitle },
    description,
    alternates: {
      canonical,
      languages: {
        ar: `/ar${canonicalPath}`,
        en: `/en${canonicalPath}`,
        'x-default': `/ar${canonicalPath}`,
      },
    },
    openGraph: {
      type: 'website',
      siteName: brand,
      title: fullTitle,
      description,
      url: canonical,
      locale: locale === 'ar' ? 'ar_EG' : 'en_US',
      alternateLocale: locale === 'ar' ? 'en_US' : 'ar_EG',
      images: [logo],
    },
    twitter: { card: 'summary', title: fullTitle, description, images: ['/logo.jpg'] },
  };
}

/** Title and description of one public page, in the page's language (messages: `seo`). */
export async function publicPageMetadata(
  rawLocale: string,
  page: 'home' | 'studio' | 'book',
  canonicalPath: string,
): Promise<Metadata> {
  const locale = seoLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: 'seo' });
  return buildMetadata({
    locale,
    canonicalPath,
    title: t(`${page}.title`),
    description: t(`${page}.description`),
    brand: t('brand'),
  });
}
