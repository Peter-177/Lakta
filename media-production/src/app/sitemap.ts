import type { MetadataRoute } from 'next';
import { PUBLIC_PATHS, SEO_LOCALES, siteUrl } from '@/lib/seo/metadata';

// No lastModified: the pages do not record when they changed, and a made-up date is worse than none.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return PUBLIC_PATHS.flatMap((path) =>
    SEO_LOCALES.map((locale) => ({
      url: `${base}/${locale}${path}`,
      alternates: { languages: { ar: `${base}/ar${path}`, en: `${base}/en${path}` } },
    })),
  );
}
