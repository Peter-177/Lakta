/**
 * The public address of the site, without a trailing slash. Set NEXT_PUBLIC_APP_URL to the real
 * domain before launch: every canonical and language link, sitemap line, share card and the links
 * in emails are built from it. It says localhost until then.
 */
export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}
