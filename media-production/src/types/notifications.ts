export type BookingNotificationType =
  | 'admin_proof_uploaded'
  | 'customer_confirmed'
  | 'customer_rejected'
  | 'customer_cancelled_refundable'
  | 'customer_cancelled_forfeited';

/** Emails about a request to add money (009). */
export type TopupNotificationType =
  | 'admin_topup_requested'
  | 'customer_topup_approved'
  | 'customer_topup_rejected';

export type NotificationType = BookingNotificationType | TopupNotificationType;

/** What an email about a booking is written from. */
export interface NotificationPayload {
  type: BookingNotificationType;
  bookingId: string;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  customerLocale: 'ar' | 'en';
  slotStartUtc: string;
  /** Every session in the order. */
  sessions?: { startUtc: string; endUtc: string }[];
  referenceCode?: string;
  depositAmountEgp?: number;
  /** Set for a booking paid from the balance: the deposit wording does not apply (009). */
  balancePayment?: { totalPaidEgp: number; balanceAfterEgp: number };
  freeCancellationDeadlineUtc?: string | null;
  rejectionReason?: string;
  reuploadDeadlineUtc?: string;
  studioDirections?: string | null;
  preparationGuidelines?: string | null;
}
