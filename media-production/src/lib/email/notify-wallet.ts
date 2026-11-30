// AI-authored (Claude Code), feature 009.
/** Emails about top-up requests. Server only. The approval and rejection emails come with US2. */
import { findTopupById } from '@/lib/db/queries';
import type { WalletTopup } from '@/lib/wallet/types';
import { renderTopUpRequestedEmail } from './templates';
import { sendRecordedEmail, type OutgoingEmail } from './send-notification';

export function buildTopUpEmail(topup: WalletTopup, type: 'admin_topup_requested'): OutgoingEmail {
  return {
    type,
    about: { topupId: topup.id },
    customerEmail: topup.customer_email ?? '',
    customerLocale: topup.customer_locale,
    email: renderTopUpRequestedEmail({
      customerName: topup.customer_name ?? '',
      customerEmail: topup.customer_email ?? '',
      declaredAmountEgp: topup.declared_amount_egp,
    }),
  };
}

/** Reads the request, then sends without making the caller wait for the email. */
export async function queueTopUpNotification(
  topupId: string,
  type: 'admin_topup_requested',
): Promise<void> {
  const topup = await findTopupById(topupId);
  if (!topup) return;
  void sendRecordedEmail(buildTopUpEmail(topup, type));
}
