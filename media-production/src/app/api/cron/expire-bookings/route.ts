import { isAuthorizedCronRequest } from '@/lib/cron/authorize';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';

/**
 * Scheduled trigger for hold expiry. Pages and booking operations also apply expiry
 * themselves, so a late or missing schedule never leaves freed hours looking taken.
 * Only unpaid holds past their deadline plus 60 seconds are expired.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    return Response.json({ expired: await releaseExpiredHolds() });
  } catch (err) {
    console.error('[cron] expire-bookings failed:', err);
    return Response.json({ error: 'INTERNAL' }, { status: 500 });
  }
}
