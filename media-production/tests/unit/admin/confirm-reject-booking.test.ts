import { describe, it, expect, vi, beforeEach } from 'vitest';
import { confirmBooking } from '@/lib/admin/confirm-booking';
import { rejectBooking } from '@/lib/admin/reject-booking';
import * as requireAdminModule from '@/lib/auth/require-admin';
import * as rpcModule from '@/lib/booking/rpc';
import * as notifyModule from '@/lib/email/notify-booking';

vi.mock('@/lib/auth/require-admin', () => ({
  requireAdmin: vi.fn(),
}));

vi.mock('@/lib/booking/rpc', () => ({
  callBookingFunction: vi.fn(),
}));

vi.mock('@/lib/email/notify-booking', () => ({
  queueBookingNotification: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

describe('Admin Booking Actions (confirmBooking & rejectBooking)', () => {
  const validBookingId = '00000000-0000-0000-0000-000000000001';
  const validProofId = '00000000-0000-0000-0000-000000000002';
  const adminUserId = 'user_admin_123';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('confirmBooking', () => {
    it('returns NOT_AUTHENTICATED or NOT_AUTHORIZED when admin check fails', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: false,
        error: 'NOT_AUTHORIZED',
      });

      const res = await confirmBooking({
        bookingId: validBookingId,
        expectedProofId: validProofId,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe('NOT_AUTHORIZED');
      expect(rpcModule.callBookingFunction).not.toHaveBeenCalled();
    });

    it('returns BOOKING_NOT_FOUND when bookingId is invalid uuid', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: true,
        userId: adminUserId,
      });

      const res = await confirmBooking({
        bookingId: 'invalid-id',
        expectedProofId: validProofId,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe('BOOKING_NOT_FOUND');
    });

    it('returns STALE_STATE when expectedProofId is invalid uuid', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: true,
        userId: adminUserId,
      });

      const res = await confirmBooking({
        bookingId: validBookingId,
        expectedProofId: 'not-a-uuid',
      });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe('STALE_STATE');
    });

    it('successfully confirms booking and queues notification', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: true,
        userId: adminUserId,
      });
      vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
        ok: true,
      });

      const res = await confirmBooking({
        bookingId: validBookingId,
        expectedProofId: validProofId,
      });

      expect(res.ok).toBe(true);
      expect(rpcModule.callBookingFunction).toHaveBeenCalledWith('booking_confirm', {
        p_booking_id: validBookingId,
        p_admin_id: adminUserId,
        p_proof_id: validProofId,
      });
      expect(notifyModule.queueBookingNotification).toHaveBeenCalledWith(
        validBookingId,
        'customer_confirmed',
      );
    });

    it('handles concurrency: ALREADY_DECIDED returned from RPC', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: true,
        userId: adminUserId,
      });
      vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
        ok: false,
        error: 'ALREADY_DECIDED',
      });

      const res = await confirmBooking({
        bookingId: validBookingId,
        expectedProofId: validProofId,
      });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe('ALREADY_DECIDED');
    });
  });

  describe('rejectBooking', () => {
    it('returns REASON_REQUIRED when reason is empty or whitespace', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: true,
        userId: adminUserId,
      });

      const res = await rejectBooking({
        bookingId: validBookingId,
        expectedProofId: validProofId,
        reason: '   ',
      });

      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe('REASON_REQUIRED');
      expect(rpcModule.callBookingFunction).not.toHaveBeenCalled();
    });

    it('successfully rejects booking and queues notification', async () => {
      vi.mocked(requireAdminModule.requireAdmin).mockResolvedValue({
        ok: true,
        userId: adminUserId,
      });
      vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
        ok: true,
      });

      const res = await rejectBooking({
        bookingId: validBookingId,
        expectedProofId: validProofId,
        reason: 'Payment screenshot illegible',
      });

      expect(res.ok).toBe(true);
      expect(rpcModule.callBookingFunction).toHaveBeenCalledWith('booking_reject', {
        p_booking_id: validBookingId,
        p_admin_id: adminUserId,
        p_proof_id: validProofId,
        p_reason: 'Payment screenshot illegible',
      });
      expect(notifyModule.queueBookingNotification).toHaveBeenCalledWith(
        validBookingId,
        'customer_rejected',
      );
    });
  });
});
