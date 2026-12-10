import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createBooking } from '@/lib/booking/create-booking';
import * as sessionModule from '@/lib/auth/session';
import type { SessionUser } from '@/lib/auth/session';
import * as rpcModule from '@/lib/booking/rpc';

vi.mock('@/lib/auth/session', () => ({
  currentUser: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/booking/rpc', () => ({
  callBookingFunction: vi.fn(),
}));

describe('createBooking Server Action', () => {
  const validStudioId = '00000000-0000-0000-0000-000000000001';
  const mockUser: SessionUser = {
    id: 'user_clerk_123',
    firstName: 'Ahmed',
    lastName: 'Ali',
    emailAddresses: [{ emailAddress: 'ahmed@example.com' }],
    primaryEmailAddress: { emailAddress: 'ahmed@example.com' },
    primaryPhoneNumber: { phoneNumber: '+201012345678' },
    publicMetadata: {},
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns NOT_AUTHENTICATED when user is not signed in', async () => {
    vi.mocked(sessionModule.currentUser).mockResolvedValue(null);

    const result = await createBooking({
      studioId: validStudioId,
      hourStartsUtc: ['2026-12-05T12:00:00.000Z', '2026-12-05T13:00:00.000Z'],
      phoneNumber: '01012345678',
    });

    expect(result).toEqual({ ok: false, error: 'NOT_AUTHENTICATED' });
  });

  it('returns STUDIO_NOT_FOUND when studioId is not a valid UUID', async () => {
    vi.mocked(sessionModule.currentUser).mockResolvedValue(mockUser);

    const result = await createBooking({
      studioId: 'invalid-uuid',
      hourStartsUtc: ['2026-12-05T12:00:00.000Z', '2026-12-05T13:00:00.000Z'],
      phoneNumber: '01012345678',
    });

    expect(result).toEqual({ ok: false, error: 'STUDIO_NOT_FOUND' });
  });

  it('returns INVALID_SLOT_TIME when an hour is not a date', async () => {
    vi.mocked(sessionModule.currentUser).mockResolvedValue(mockUser);

    const result = await createBooking({
      studioId: validStudioId,
      hourStartsUtc: ['not-a-date'],
      phoneNumber: '01012345678',
    });

    expect(result).toEqual({ ok: false, error: 'INVALID_SLOT_TIME' });
  });

  it('returns MISSING_PHONE when no phone is provided and the account has no phone', async () => {
    vi.mocked(sessionModule.currentUser).mockResolvedValue({
      ...mockUser,
      primaryPhoneNumber: null,
    });

    const result = await createBooking({
      studioId: validStudioId,
      hourStartsUtc: ['2026-12-05T12:00:00.000Z', '2026-12-05T13:00:00.000Z'],
      phoneNumber: '',
    });

    expect(result).toEqual({ ok: false, error: 'MISSING_PHONE' });
  });

  it('calls booking_create RPC with normalized Egyptian phone number and customer details', async () => {
    vi.mocked(sessionModule.currentUser).mockResolvedValue(mockUser);
    vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
      ok: true,
      booking_id: 'bk-123',
      reference_code: 'LK-ABC123',
      expires_at: '2026-12-05T20:00:00.000Z',
    });

    const result = await createBooking({
      studioId: validStudioId,
      hourStartsUtc: ['2026-12-05T12:00:00.000Z', '2026-12-05T13:00:00.000Z'],
      phoneNumber: '01012345678',
      locale: 'ar',
    });

    expect(rpcModule.callBookingFunction).toHaveBeenCalledWith('booking_create', {
      p_studio_id: validStudioId,
      p_customer_id: 'user_clerk_123',
      p_hour_starts: ['2026-12-05T12:00:00.000Z', '2026-12-05T13:00:00.000Z'],
      p_customer_name: 'Ahmed',
      p_customer_email: 'ahmed@example.com',
      p_customer_phone: '01012345678',
      p_locale: 'ar',
    });

    expect(result).toEqual({
      ok: true,
      bookingId: 'bk-123',
      referenceCode: 'LK-ABC123',
      expiresAtUtc: '2026-12-05T20:00:00.000Z',
    });
  });

  it('handles SLOT_CONFLICT and EXISTING_PENDING_BOOKING errors from RPC', async () => {
    vi.mocked(sessionModule.currentUser).mockResolvedValue(mockUser);
    vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
      ok: false,
      error: 'EXISTING_PENDING_BOOKING',
      existing_booking_id: 'existing-bk-999',
    });

    const result = await createBooking({
      studioId: validStudioId,
      hourStartsUtc: ['2026-12-05T12:00:00.000Z', '2026-12-05T13:00:00.000Z'],
      phoneNumber: '01012345678',
    });

    expect(result).toEqual({
      ok: false,
      error: 'EXISTING_PENDING_BOOKING',
      existingBookingId: 'existing-bk-999',
    });
  });
});
