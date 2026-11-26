export type NotificationType =
  | 'admin_proof_uploaded'
  | 'customer_confirmed'
  | 'customer_rejected'
  | 'customer_cancelled_refundable'
  | 'customer_cancelled_forfeited';

export interface NotificationPayload {
  type: NotificationType;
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
  freeCancellationDeadlineUtc?: string | null;
  rejectionReason?: string;
  reuploadDeadlineUtc?: string;
  studioDirections?: string | null;
  preparationGuidelines?: string | null;
}
