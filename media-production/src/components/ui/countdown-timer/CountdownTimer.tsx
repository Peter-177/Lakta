'use client';
import { useState, useEffect, useRef } from 'react';

interface CountdownTimerProps {
  expiresAtUtc: string;
  onExpired?: () => void;
  locale: 'ar' | 'en';
  labels: {
    expired: string;
    minutesLabel: string;
    secondsLabel: string;
  };
}

function getRemainingMs(expiresAtUtc: string): number {
  return new Date(expiresAtUtc).getTime() - Date.now();
}

function formatRemaining(ms: number, locale: 'ar' | 'en'): string {
  if (ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  // Over an hour reads as H:MM:SS; up to an hour stays MM:SS.
  const hours = totalSeconds > 3600 ? Math.floor(totalSeconds / 3600) : 0;
  const minutes = Math.floor((totalSeconds - hours * 3600) / 60);
  const clock = `${hours > 0 ? `${hours}:` : ''}${pad(minutes)}:${pad(totalSeconds % 60)}`;

  if (locale === 'ar') {
    // Convert to Arabic-Indic digits
    return clock.replace(/\d/g, (d) => String.fromCharCode(0x0660 + parseInt(d)));
  }
  return clock;
}

export function CountdownTimer({
  expiresAtUtc,
  onExpired,
  locale,
  labels,
}: CountdownTimerProps) {
  const [remainingMs, setRemainingMs] = useState(() => getRemainingMs(expiresAtUtc));
  const expiredCalledRef = useRef(false);

  useEffect(() => {
    expiredCalledRef.current = false;
    // A reading right away: the page may have waited a while before it came alive, or the
    // time it counts to may have changed. Taken from a timer, not set inside the effect itself.
    const firstReading = setTimeout(() => setRemainingMs(getRemainingMs(expiresAtUtc)), 0);

    const id = setInterval(() => {
      const ms = getRemainingMs(expiresAtUtc);
      setRemainingMs(ms);
      if (ms <= 0 && !expiredCalledRef.current) {
        expiredCalledRef.current = true;
        onExpired?.();
        clearInterval(id);
      }
    }, 1000);

    return () => {
      clearTimeout(firstReading);
      clearInterval(id);
    };
  }, [expiresAtUtc, onExpired]);

  const isExpired = remainingMs <= 0;
  const isUrgent = remainingMs <= 30 * 60 * 1000;

  return (
    <div role="timer" aria-live="off" className="flex flex-col items-center gap-2">
      {isExpired ? (
        <span role="status" className="text-error font-semibold text-lg">{labels.expired}</span>
      ) : (
        <span
          dir="ltr"
          // The server and browser clocks differ by a moment on first render.
          suppressHydrationWarning
          className={`font-mono text-4xl font-bold tabular-nums ${isUrgent ? 'text-warning' : 'text-text-primary'}`}
        >
          {formatRemaining(remainingMs, locale)}
        </span>
      )}
    </div>
  );
}
