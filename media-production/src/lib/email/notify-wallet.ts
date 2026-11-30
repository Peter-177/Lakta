// AI-authored (Claude Code), feature 009.
/** Emails about top-up requests. Server only. */
import { findTopUpEntry, findTopupById } from '@/lib/db/queries';
import type { TopupNotificationType } from '@/types/notifications';
import type { TopupStatus, WalletTopup } from '@/lib/wallet/types';
import {
  renderTopUpApprovedEmail,
  renderTopUpRejectedEmail,
  renderTopUpRequestedEmail,
  type RenderedEmail,
} from './templates';
import { sendRecordedEmail, type OutgoingEmail } from './send-notification';

/** The state a request must be in for each email to be true. */
const REPORTS: Record<TopupNotificationType, TopupStatus> = {
  admin_topup_requested: 'pending',
  customer_topup_approved: 'approved',
  customer_topup_rejected: 'rejected',
};

async function render(topup: WalletTopup, type: TopupNotificationType): Promise<RenderedEmail | null> {
  const locale = topup.customer_locale;
  switch (type) {
    case 'admin_topup_requested':
      return renderTopUpRequestedEmail({
        customerName: topup.customer_name ?? '',
        customerEmail: topup.customer_email ?? '',
        declaredAmountEgp: topup.declared_amount_egp,
      });
    case 'customer_topup_approved': {
      // The balance right after this approval, also when the email is sent later.
      const entry = await findTopUpEntry(topup.id);
      return entry
        ? renderTopUpApprovedEmail({
            locale,
            addedEgp: entry.amount_egp,
            declaredEgp: topup.declared_amount_egp,
            balanceEgp: entry.balance_after_egp,
          })
        : null;
    }
    case 'customer_topup_rejected':
      return renderTopUpRejectedEmail({ locale, reason: topup.rejection_reason ?? '' });
  }
}

/** Null when the email would no longer be true of the request. */
export async function buildTopUpEmail(
  topup: WalletTopup,
  type: TopupNotificationType,
): Promise<OutgoingEmail | null> {
  if (topup.status !== REPORTS[type]) return null;
  const email = await render(topup, type);
  return (
    email && {
      type,
      about: { topupId: topup.id },
      customerEmail: topup.customer_email ?? '',
      customerLocale: topup.customer_locale,
      email,
    }
  );
}

/** Reads the request, then sends without making the caller wait for the email. */
export async function queueTopUpNotification(
  topupId: string,
  type: TopupNotificationType,
): Promise<void> {
  const topup = await findTopupById(topupId);
  const outgoing = topup && (await buildTopUpEmail(topup, type));
  if (outgoing) void sendRecordedEmail(outgoing);
}
