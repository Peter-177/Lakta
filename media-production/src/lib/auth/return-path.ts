// AI-authored (Claude Code), feature 010.

/** Holds where to go after Google sends the visitor back. */
export const RETURN_COOKIE = 'auth_return';

/**
 * The page to return to after signing in, as a path on this site. `wanted` comes from the
 * address bar, so anything that leads elsewhere becomes `fallback`.
 */
export function safeReturnPath(wanted: unknown, origin: string, fallback: string): string {
  if (typeof wanted !== 'string' || wanted === '') return fallback;
  let url: URL;
  try {
    url = new URL(wanted, origin);
  } catch {
    return fallback;
  }
  // A path starting with two slashes names another host when a browser follows it.
  if (url.origin !== origin || url.pathname.startsWith('//')) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The origin the visitor is on, from the request's headers. */
export function requestOrigin(headers: Headers): string {
  return (
    headers.get('origin') ??
    `${headers.get('x-forwarded-proto') ?? 'https'}://${headers.get('host')}`
  );
}
