import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { CountdownTimer } from '@/components/ui/countdown-timer/CountdownTimer';

const labels = { expired: 'Booking Expired', minutesLabel: 'min', secondsLabel: 'sec' };

function futureIso(ms: number) {
  return new Date(Date.now() + ms).toISOString();
}

describe('CountdownTimer', () => {
  afterEach(() => vi.restoreAllMocks());

  // Test 1: 30 minutes remaining
  it('shows remaining time when 30 minutes remain', () => {
    render(
      <CountdownTimer expiresAtUtc={futureIso(30 * 60 * 1000)} locale="en" labels={labels} />
    );
    expect(screen.getByRole('timer')).toBeInTheDocument();
    expect(screen.getByText(/29:5\d|30:0\d/)).toBeInTheDocument();
  });

  // Test 2: Already expired
  it('shows expired state immediately when time is past', () => {
    render(
      <CountdownTimer expiresAtUtc="2020-01-01T00:00:00Z" locale="en" labels={labels} />
    );
    expect(screen.getByText('Booking Expired')).toBeInTheDocument();
  });

  // Test 3: Expires during render — calls onExpired
  it('calls onExpired when countdown reaches zero', async () => {
    vi.useFakeTimers();
    const onExpired = vi.fn();
    render(
      <CountdownTimer
        expiresAtUtc={futureIso(1500)} // 1.5 seconds
        locale="en"
        labels={labels}
        onExpired={onExpired}
      />
    );
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  // Test 4: Timezone independent — same output regardless of TZ
  it('output is unaffected by device timezone', () => {
    const original = process.env.TZ;
    process.env.TZ = 'America/New_York';
    const { container: c1 } = render(
      <CountdownTimer expiresAtUtc={futureIso(60 * 60 * 1000)} locale="en" labels={labels} />
    );
    process.env.TZ = 'Asia/Tokyo';
    const { container: c2 } = render(
      <CountdownTimer expiresAtUtc={futureIso(60 * 60 * 1000)} locale="en" labels={labels} />
    );
    process.env.TZ = original;
    // Both should show ~59:59 (not timezone-adjusted)
    const text1 = c1.querySelector('[role="timer"]')?.textContent ?? '';
    const text2 = c2.querySelector('[role="timer"]')?.textContent ?? '';
    // Both should show ~59:59 or 60:00 (never a timezone-shifted value like negative or >61 min)
    expect(text1).toMatch(/^(5\d|60):\d\d$/);
    expect(text2).toMatch(/^(5\d|60):\d\d$/);
  });

  // Test 5: Interval cleanup on unmount
  it('cleans up setInterval on unmount', () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(global, 'clearInterval');
    const { unmount } = render(
      <CountdownTimer expiresAtUtc={futureIso(60000)} locale="en" labels={labels} />
    );
    unmount();
    expect(spy).toHaveBeenCalled();
  });

  // Test 6: ARIA role="timer" present
  it('has role="timer" in DOM', () => {
    render(
      <CountdownTimer expiresAtUtc={futureIso(60000)} locale="en" labels={labels} />
    );
    expect(screen.getByRole('timer')).toBeInTheDocument();
  });

  // Test 7: the time it counts to changes
  it('counts to the new time right away when the expiry changes', async () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <CountdownTimer expiresAtUtc={futureIso(10 * 60 * 1000)} locale="en" labels={labels} />
    );
    expect(screen.getByText(/^(09|10):\d\d$/)).toBeInTheDocument();

    rerender(<CountdownTimer expiresAtUtc={futureIso(30 * 60 * 1000)} locale="en" labels={labels} />);
    // Well under the one second of the ticking interval.
    await act(async () => { vi.advanceTimersByTime(10); });
    expect(screen.getByText(/^(29:5\d|30:00)$/)).toBeInTheDocument();
  });

  // Test 8: it stops ticking once the time is up, and reports it once
  it('reports the end once and shows the expired text', async () => {
    vi.useFakeTimers();
    const onExpired = vi.fn();
    render(
      <CountdownTimer expiresAtUtc={futureIso(1500)} locale="en" labels={labels} onExpired={onExpired} />
    );
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Booking Expired')).toBeInTheDocument();
  });
});
