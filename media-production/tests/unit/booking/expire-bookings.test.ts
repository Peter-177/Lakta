import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isAuthorizedCronRequest } from '@/lib/cron/authorize';
import { GET } from '@/app/api/cron/expire-bookings/route';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';

vi.mock('@/lib/booking/hold-expiry', () => ({
  releaseExpiredHolds: vi.fn(),
}));

describe('isAuthorizedCronRequest', () => {
  const originalEnv = process.env.CRON_SECRET;

  beforeEach(() => {
    process.env.CRON_SECRET = 'super-secret-cron-token-123';
  });

  afterAll(() => {
    process.env.CRON_SECRET = originalEnv;
  });

  it('returns false when CRON_SECRET is not configured', () => {
    delete process.env.CRON_SECRET;
    const req = new Request('http://localhost/api/cron/expire-bookings', {
      headers: { 'x-cron-secret': 'super-secret-cron-token-123' },
    });
    expect(isAuthorizedCronRequest(req)).toBe(false);
  });

  it('returns false when neither x-cron-secret nor authorization match', () => {
    const req = new Request('http://localhost/api/cron/expire-bookings', {
      headers: { 'x-cron-secret': 'wrong-token' },
    });
    expect(isAuthorizedCronRequest(req)).toBe(false);
  });

  it('returns true when x-cron-secret header matches', () => {
    const req = new Request('http://localhost/api/cron/expire-bookings', {
      headers: { 'x-cron-secret': 'super-secret-cron-token-123' },
    });
    expect(isAuthorizedCronRequest(req)).toBe(true);
  });

  it('returns true when authorization Bearer header matches', () => {
    const req = new Request('http://localhost/api/cron/expire-bookings', {
      headers: { authorization: 'Bearer super-secret-cron-token-123' },
    });
    expect(isAuthorizedCronRequest(req)).toBe(true);
  });
});

describe('GET /api/cron/expire-bookings Route Handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'secret-test-key';
  });

  const authorized = () =>
    new Request('http://localhost/api/cron/expire-bookings', {
      headers: { 'x-cron-secret': 'secret-test-key' },
    });

  it('returns 401 Unauthorized when request has no valid secret', async () => {
    const response = await GET(new Request('http://localhost/api/cron/expire-bookings'));

    expect(response.status).toBe(401);
    expect(await response.text()).toBe('Unauthorized');
    expect(releaseExpiredHolds).not.toHaveBeenCalled();
  });

  it('releases overdue holds and returns how many expired', async () => {
    vi.mocked(releaseExpiredHolds).mockReturnValue(3);

    const response = await GET(authorized());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ expired: 3 });
  });

  it('returns 500 when the store fails', async () => {
    vi.mocked(releaseExpiredHolds).mockImplementation(() => {
      throw new Error('disk failure');
    });

    const response = await GET(authorized());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'INTERNAL' });
  });
});
