import { describe, it, expect } from 'vitest';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';

describe('computeFreeCancellationDeadline', () => {
  it('case 1 — normal window: confirmed > 48h before slot', () => {
    // confirmed + 24h = 2026-12-02T10:00:00Z < slot - 24h = 2026-12-04T10:00:00Z
    const result = computeFreeCancellationDeadline(
      '2026-12-01T10:00:00Z',
      '2026-12-05T10:00:00Z',
    );
    // MIN(2026-12-02T10:00:00Z, 2026-12-04T10:00:00Z) = 2026-12-02T10:00:00Z
    expect(result).toBe('2026-12-02T10:00:00.000Z');
  });

  it('case 2 — tight window: confirmed < 48h before slot but free window exists', () => {
    // confirmed = 2026-12-04T05:00:00Z, slot = 2026-12-05T10:00:00Z
    // confirmed + 24h = 2026-12-05T05:00:00Z > slot - 24h = 2026-12-04T10:00:00Z
    // MIN = 2026-12-04T10:00:00Z > confirmed → window exists
    const result = computeFreeCancellationDeadline(
      '2026-12-04T05:00:00Z',
      '2026-12-05T10:00:00Z',
    );
    expect(result).toBe('2026-12-04T10:00:00.000Z');
  });

  it('case 3 — no window: confirmed + 24h > slot - 24h AND deadline ≤ confirmed', () => {
    // confirmed = 2026-12-04T11:00:00Z, slot = 2026-12-05T10:00:00Z
    // confirmed + 24h = 2026-12-05T11:00:00Z, slot - 24h = 2026-12-04T10:00:00Z
    // MIN = 2026-12-04T10:00:00Z < confirmed (2026-12-04T11:00:00Z) → null
    const result = computeFreeCancellationDeadline(
      '2026-12-04T11:00:00Z',
      '2026-12-05T10:00:00Z',
    );
    expect(result).toBeNull();
  });

  it('case 4 — exact boundary: deadline equals confirmedAt exactly → null', () => {
    // confirmed = 2026-12-04T10:00:00Z, slot = 2026-12-05T10:00:00Z
    // MIN(2026-12-05T10:00:00Z, 2026-12-04T10:00:00Z) = 2026-12-04T10:00:00Z = confirmed → null
    const result = computeFreeCancellationDeadline(
      '2026-12-04T10:00:00Z',
      '2026-12-05T10:00:00Z',
    );
    expect(result).toBeNull();
  });

  it('case 5 — well in advance (slot > 10 days out): deadline = confirmed + 24h', () => {
    const confirmedAt = '2026-12-01T12:00:00Z';
    const slotStart = '2026-12-15T12:00:00Z'; // 14 days out
    const result = computeFreeCancellationDeadline(confirmedAt, slotStart);
    // confirmed + 24h = 2026-12-02T12:00:00Z < slot - 24h = 2026-12-14T12:00:00Z
    expect(result).toBe('2026-12-02T12:00:00.000Z');
  });

  it('case 6 — result is always a UTC ISO string with Z suffix', () => {
    const result = computeFreeCancellationDeadline(
      '2026-12-01T10:00:00Z',
      '2026-12-05T10:00:00Z',
    );
    expect(result).not.toBeNull();
    expect(result).toMatch(/Z$/);
  });

  it('case 7 — formula uses UTC arithmetic only (no locale/timezone side effects)', () => {
    // Both inputs are plain UTC; result should not depend on local system timezone
    const r1 = computeFreeCancellationDeadline(
      '2026-06-01T00:00:00Z',
      '2026-06-10T00:00:00Z',
    );
    const r2 = computeFreeCancellationDeadline(
      '2026-12-01T00:00:00Z',
      '2026-12-10T00:00:00Z',
    );
    // Both should produce confirmed + 24h (since slot is > 48h out)
    expect(r1).toBe('2026-06-02T00:00:00.000Z');
    expect(r2).toBe('2026-12-02T00:00:00.000Z');
  });
});
