import { isAuthorizedCronRequest } from '@/lib/cron/authorize';
import { retryDueNotifications } from '@/lib/email/retry-notifications';

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const result = await retryDueNotifications();
  if (!result.ok) return Response.json({ error: 'INTERNAL' }, { status: 500 });

  return Response.json(result.summary);
}
