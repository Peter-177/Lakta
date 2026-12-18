// AI-authored (Claude Code), admin alerts (2026-12-18).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALERTS_POLL_MS, AdminAlertsBell } from '@/components/admin/admin-alerts';
import * as alerts from '@/lib/admin/alerts';

vi.mock('@/lib/admin/alerts', () => ({ getAdminAlerts: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/en/admin' }));

const shown = vi.fn();
class FakeNotification {
  static permission: NotificationPermission = 'granted';
  static requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
  constructor(title: string, options?: NotificationOptions) {
    shown(title, options?.body);
  }
}

const tones = vi.fn();
class FakeAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  async resume() {
    this.state = 'running';
  }
  async close() {
    this.state = 'closed';
  }
  createGain() {
    const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    return { gain: param, connect: (to: unknown) => to };
  }
  createOscillator() {
    return { frequency: { value: 0 }, connect: (to: unknown) => to, start: tones, stop: vi.fn() };
  }
}

const base = { receipts: 1, topUps: 0, reels: 2, awaitingPayment: 5 };

beforeEach(() => {
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  tones.mockClear();
  shown.mockClear();
  document.title = 'Admin | Lakta';
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the admin alerts bell', () => {
  it('counts what waits for a decision, not the unpaid holds, and lists each with its page', async () => {
    render(<AdminAlertsBell locale="en" initial={base} />);
    const bell = screen.getByRole('button', { name: 'Alerts, 3 waiting' });
    expect(document.title).toBe('(3) Admin | Lakta');

    await userEvent.click(bell);
    expect(screen.getByRole('link', { name: /Booking receipts to review/ })).toHaveAttribute('href', '/en/admin');
    expect(screen.getByRole('link', { name: /Reels orders to review/ })).toHaveAttribute('href', '/en/admin/reels');
    expect(screen.getByRole('link', { name: /Bookings not paid yet\s*5/ })).toBeInTheDocument();
  });

  it('asks again every minute and alerts the device when something new arrives', async () => {
    vi.useFakeTimers();
    vi.mocked(alerts.getAdminAlerts).mockResolvedValue({ ...base, topUps: 1 });
    render(<AdminAlertsBell locale="en" initial={base} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERTS_POLL_MS);
    });
    expect(shown).toHaveBeenCalledWith('Lakta: something new', '4 waiting for your decision.');
    expect(screen.getByRole('button', { name: 'Alerts, 4 waiting' })).toBeInTheDocument();
    expect(document.title).toBe('(4) Admin | Lakta');

    // Nothing new: no second alert.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERTS_POLL_MS);
    });
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it('plays a chime for something new once the admin has clicked on the page, and only then', async () => {
    vi.useFakeTimers();
    vi.mocked(alerts.getAdminAlerts).mockResolvedValueOnce({ ...base, reels: 3 });
    render(<AdminAlertsBell locale="en" initial={base} />);

    // No click yet: the browser would refuse sound, so none is tried.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERTS_POLL_MS);
    });
    expect(tones).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.pointerDown(document.body);
    });
    vi.mocked(alerts.getAdminAlerts).mockResolvedValueOnce({ ...base, reels: 4 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERTS_POLL_MS);
    });
    expect(tones).toHaveBeenCalledTimes(2);

    // The same number again: silent.
    vi.mocked(alerts.getAdminAlerts).mockResolvedValueOnce({ ...base, reels: 4 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERTS_POLL_MS);
    });
    expect(tones).toHaveBeenCalledTimes(2);
  });

  it('shows no number when nothing waits', () => {
    render(<AdminAlertsBell locale="ar" initial={{ receipts: 0, topUps: 0, reels: 0, awaitingPayment: 2 }} />);
    expect(screen.getByRole('button', { name: 'التنبيهات' })).toBeInTheDocument();
    expect(document.title).toBe('Admin | Lakta');
  });
});
