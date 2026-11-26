import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import * as clerkServer from '@clerk/nextjs/server';
import * as rpcModule from '@/lib/booking/rpc';
import * as notifyModule from '@/lib/email/notify-booking';

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn(),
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

describe('cancelBooking Server Action', () => {
  const validBookingId = '00000000-0000-0000-0000-000000000001';
  const customerId = 'user_customer_456';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns NOT_AUTHENTICATED when user is not signed in', async () => {
    vi.mocked(clerkServer.auth).mockResolvedValue({ userId: null } as any);

    const res = await cancelBooking({
      bookingId: validBookingId,
      acceptedOutcome: 'refundable',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('NOT_AUTHENTICATED');
  });

  it('validates InstaPay destination for refundable cancellation', async () => {
    vi.mocked(clerkServer.auth).mockResolvedValue({ userId: customerId } as any);

    const res = await cancelBooking({
      bookingId: validBookingId,
      acceptedOutcome: 'refundable',
      instapayDestination: 'invalid-address-without-at-or-digits',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('INVALID_INSTAPAY_DESTINATION');
  });

  it('succeeds for refundable cancellation with valid phone destination', async () => {
    vi.mocked(clerkServer.auth).mockResolvedValue({ userId: customerId } as any);
    vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
      ok: true,
      outcome: 'refundable',
    });

    const res = await cancelBooking({
      bookingId: validBookingId,
      acceptedOutcome: 'refundable',
      instapayDestination: '01012345678',
      reason: 'Schedule conflict',
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.outcome).toBe('refundable');
    expect(notifyModule.queueBookingNotification).toHaveBeenCalledWith(
      validBookingId,
      'customer_cancelled_refundable',
    );
  });

  it('succeeds for forfeited cancellation without destination', async () => {
    vi.mocked(clerkServer.auth).mockResolvedValue({ userId: customerId } as any);
    vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
      ok: true,
      outcome: 'forfeited',
    });

    const res = await cancelBooking({
      bookingId: validBookingId,
      acceptedOutcome: 'forfeited',
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.outcome).toBe('forfeited');
    expect(notifyModule.queueBookingNotification).toHaveBeenCalledWith(
      validBookingId,
      'customer_cancelled_forfeited',
    );
  });

  it('returns OUTCOME_CHANGED when database outcome contradicts accepted outcome', async () => {
    vi.mocked(clerkServer.auth).mockResolvedValue({ userId: customerId } as any);
    vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
      ok: false,
      error: 'OUTCOME_CHANGED',
      actual_outcome: 'forfeited',
    });

    const res = await cancelBooking({
      bookingId: validBookingId,
      acceptedOutcome: 'refundable',
      instapayDestination: '01012345678',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe('OUTCOME_CHANGED');
      expect(res.actualOutcome).toBe('forfeited');
    }
  });
});
