// AI-authored (Claude Code), feature 009.
/**
 * Shapes of the wallet rows (specs/009-customer-wallet-balance/data-model.md).
 * Amounts are whole Egyptian pounds; times are UTC ISO strings.
 * Type-only: safe to import anywhere.
 */

export type PaymentMethod = 'receipt' | 'balance';

export type TopupStatus = 'pending' | 'approved' | 'rejected';

export type WalletEntryType = 'top_up' | 'booking_payment' | 'cancellation_return' | 'pay_back';

/** One permanent change of a balance. */
export interface WalletEntry {
  id: string;
  /** Increases with every change: the order of the history. */
  seq: number;
  customer_id: string;
  type: WalletEntryType;
  /** Positive when money comes in, negative when it goes out. */
  amount_egp: number;
  balance_after_egp: number;
  actor_type: 'customer' | 'admin';
  actor_id: string;
  topup_id: string | null;
  booking_id: string | null;
  /** Both set for a payment back only. */
  transfer_reference: string | null;
  reason: string | null;
  created_at: string;
}

export interface WalletTopup {
  id: string;
  customer_id: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_locale: 'ar' | 'en';
  /** What the customer said they sent. It never changes a balance. */
  declared_amount_egp: number;
  /** Path of the receipt inside the private bucket. */
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  status: TopupStatus;
  /** What the admin saw arrive. Set when approved. */
  received_amount_egp: number | null;
  transfer_reference: string | null;
  rejection_reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}
