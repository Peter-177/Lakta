import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/seo/metadata';

// Only /api is closed here. Private pages carry a noindex header instead (next.config.ts):
// a page blocked in robots.txt is never fetched, so its noindex would never be seen.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
