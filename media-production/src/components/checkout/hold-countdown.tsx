'use client';

import { useRouter } from 'next/navigation';
import { DateTime } from 'luxon';
import { CountdownTimer } from '@/components/ui/countdown-timer/CountdownTimer';

/** The time left to upload a receipt, with the exact Cairo deadline under it. */
export function HoldCountdown({
  expiresAtUtc,
  locale,
  labels,
}: {
  expiresAtUtc: string;
  locale: 'ar' | 'en';
  labels: { label: string; expired: string; minutesLabel: string; secondsLabel: string };
}) {
  const router = useRouter();
  const deadline = DateTime.fromISO(expiresAtUtc, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(locale === 'ar' ? 'ar-EG' : 'en-US');
  const time = deadline.toLocaleString(DateTime.TIME_SIMPLE);
  const day = deadline.toFormat('cccc d LLLL');

  return (
    <div className="flex flex-col items-center gap-1 rounded-3xl border border-accent-violet/40 bg-accent-violet/10 px-5 py-4 text-center">
      <p className="text-sm font-medium text-text-secondary">{labels.label}</p>
      <CountdownTimer
        expiresAtUtc={expiresAtUtc}
        locale={locale}
        labels={labels}
        onExpired={() => router.refresh()}
      />
      <p className="text-xs text-text-muted">
        {locale === 'ar' ? `لحد ${day} الساعة ${time} بتوقيت القاهرة` : `Until ${day} at ${time}, Cairo time`}
      </p>
    </div>
  );
}
