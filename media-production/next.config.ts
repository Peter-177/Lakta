import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./i18n.ts');

const nextConfig: NextConfig = {
  /* config options here */
  // The Worker has no image resizer: /_next/image sent every picture back unchanged, with no
  // cache header. Pages ask for the files themselves, already sized (scripts/shrink-images.mjs).
  images: { unoptimized: true },
  // Other sites cannot frame a page (an admin's approve button), and files are not re-typed.
  // SAMEORIGIN, not DENY: the admin booking window frames the receipt.
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
      ],
    },
    // Pages of one signed-in person, or of the studio, are never listed. A header, not a
    // robots.txt rule: a page blocked there is never fetched, so its noindex would go unseen.
    {
      source: '/:locale(ar|en)/:page(admin|wallet|bookings|booking|sign-in|sign-up)/:rest*',
      headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
    },
  ],
  experimental: {
    cpus: 1,
    // Payment receipts may be up to 10 MB; both limits leave room for the multipart overhead.
    serverActions: { bodySizeLimit: '11mb' },
    proxyClientMaxBodySize: '11mb',
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
