/**
 * The studio's public contact links. Each is set in the environment (NEXT_PUBLIC_*, also as a
 * build variable) and left out of the pages while it is empty: no number or account is invented.
 * Only https links are accepted.
 */
export type SiteLink = { key: 'whatsapp' | 'facebook' | 'youtube' | 'instagram' | 'tiktok'; href: string };

function https(value: string | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    return new URL(text).protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
}

export function siteLinks(): SiteLink[] {
  // Each variable is named in full so the build can put its value into the page.
  const found: Array<[SiteLink['key'], string | null]> = [
    ['whatsapp', https(process.env.NEXT_PUBLIC_WHATSAPP_URL)],
    ['facebook', https(process.env.NEXT_PUBLIC_FACEBOOK_URL)],
    ['youtube', https(process.env.NEXT_PUBLIC_YOUTUBE_URL)],
    ['instagram', https(process.env.NEXT_PUBLIC_INSTAGRAM_URL)],
    ['tiktok', https(process.env.NEXT_PUBLIC_TIKTOK_URL)],
  ];
  return found.flatMap(([key, href]) => (href ? [{ key, href }] : []));
}
