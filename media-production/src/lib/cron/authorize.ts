/**
 * Accepts the `x-cron-secret` header, or `Authorization: Bearer <secret>` as sent by
 * Vercel Cron. Refuses everything when CRON_SECRET is not configured.
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return (
    request.headers.get('x-cron-secret') === secret ||
    request.headers.get('authorization') === `Bearer ${secret}`
  );
}
