// AI-authored (Claude Code), feature 009.
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Arguments of the database functions (migrations 007 and 009). */
export interface BookingFunctionArgs {
  booking_create: {
    p_studio_id: string;
    p_customer_id: string;
    /** UTC start of every selected hour. */
    p_hour_starts: string[];
    p_customer_name: string;
    p_customer_email: string;
    p_customer_phone: string;
    p_locale: string;
  };
  /** Migration 016: an hours package; the database charges the package's price. */
  booking_create_package: BookingFunctionArgs['booking_create'] & { p_package_code: string };
  booking_submit_proof: {
    p_booking_id: string;
    p_customer_id: string;
    p_storage_path: string;
    p_file_name: string;
    p_mime_type: string;
    p_file_size: number;
  };
  /** `p_proof_id` is the receipt the admin reviewed. */
  booking_confirm: { p_booking_id: string; p_admin_id: string; p_proof_id: string };
  booking_reject: { p_booking_id: string; p_admin_id: string; p_proof_id: string; p_reason: string };
  booking_cancel: {
    p_booking_id: string;
    p_customer_id: string;
    p_accepted_outcome: string;
    p_destination: string | null;
    p_reason: string | null;
  };
  refund_complete: { p_refund_id: string; p_admin_id: string; p_reference: string };
  /** Migration 011. */
  booking_cancel_balance: {
    p_booking_id: string;
    p_customer_id: string;
    /** What the customer saw. The database refuses if it would return another amount. */
    p_accepted_return: number;
    p_reason: string | null;
  };
  /** Migration 011. */
  booking_pay_with_balance: {
    p_studio_id: string;
    p_customer_id: string;
    p_hour_starts: string[];
    p_customer_name: string;
    p_customer_email: string;
    p_customer_phone: string;
    p_locale: string;
    /** What the customer saw. The database refuses if its own total differs. */
    p_expected_total: number;
    p_request_id: string;
  };
  wallet_topup_approve: {
    p_topup_id: string;
    p_admin_id: string;
    p_received_amount: number;
    p_reference: string;
  };
  wallet_topup_reject: { p_topup_id: string; p_admin_id: string; p_reason: string };
  wallet_pay_back: {
    p_customer_id: string;
    p_admin_id: string;
    p_amount: number;
    p_reference: string;
    p_reason: string;
    /** The same id again, with the same amount and reference, records nothing more. */
    p_request_id: string;
  };
  wallet_topup_request: {
    p_customer_id: string;
    p_customer_name: string | null;
    p_customer_email: string | null;
    p_locale: string;
    p_declared_amount: number;
    p_storage_path: string;
    p_file_name: string;
    p_mime_type: string;
    p_file_size: number;
  };
  /** Migration 017: a reels order with its receipt; the database charges the package's price. */
  reel_order_create: {
    p_customer_id: string;
    p_customer_name: string | null;
    p_customer_email: string | null;
    p_customer_phone: string;
    p_locale: string;
    p_package_code: string;
    p_notes: string | null;
    p_storage_path: string;
    p_file_name: string;
    p_mime_type: string;
    p_file_size: number;
  };
  reel_order_decide: { p_order_id: string; p_admin_id: string; p_decision: 'confirmed' | 'rejected'; p_reason: string | null };
}

export type RpcOutcome<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      error: string;
      actual_outcome?: string;
      existing_booking_id?: string;
      /** From booking_pay_with_balance. */
      booking_id?: string;
      total_egp?: number;
      balance_egp?: number;
      /** From booking_cancel_balance, when the amounts changed. */
      returned_egp?: number;
      kept_egp?: number;
    };

const INTERNAL = { ok: false, error: 'INTERNAL' } as const;

/**
 * Runs one database function. Each does its checks and changes in one transaction
 * and answers `{ ok, error? }`. SERVER ONLY: check the caller's identity first.
 *
 * INTERNAL means no answer was read, so the change may or may not have happened.
 */
export async function callBookingFunction<T = Record<string, unknown>>(
  name: keyof BookingFunctionArgs,
  args: BookingFunctionArgs[keyof BookingFunctionArgs],
): Promise<RpcOutcome<T>> {
  try {
    const { data, error } = await createSupabaseServerClient().rpc(name, args);
    if (error) {
      console.error(`[db] ${name} failed:`, error.code, error.message);
      return INTERNAL;
    }
    if (typeof (data as { ok?: unknown } | null)?.ok !== 'boolean') {
      console.error(`[db] ${name} gave an unexpected answer`);
      return INTERNAL;
    }
    return data as RpcOutcome<T>;
  } catch (err) {
    console.error(`[db] ${name} failed:`, err);
    return INTERNAL;
  }
}
