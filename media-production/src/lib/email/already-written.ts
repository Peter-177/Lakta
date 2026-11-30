// AI-authored (Claude Code) under a Principle I exception.
import { hasBookingEmailRecord } from '@/lib/db/queries';
import type { BookingNotificationType } from '@/types/notifications';

/**
 * After a lost answer, an earlier request may be the one that saved the change and
 * already wrote the email, and a second copy could read as a second change. When the
 * records cannot be read, a second copy is still better than none.
 */
export async function emailAlreadyWritten(
  bookingId: string,
  type: BookingNotificationType,
  afterUtc?: string,
): Promise<boolean> {
  try {
    return await hasBookingEmailRecord(bookingId, type, afterUtc);
  } catch (err) {
    console.error('[email] could not check the email records:', err);
    return false;
  }
}
