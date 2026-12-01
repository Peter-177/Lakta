import { DateTime } from 'luxon';
import { operatingDayOf } from '@/lib/admin/operating-calendar';
import { rangeHours, type TimeRange } from '@/lib/booking/sessions';

type Locale = 'ar' | 'en';
const intl = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en-US');

export function formatHours(hours: number, locale: Locale): string {
  if (locale === 'en') return hours === 1 ? '1 hour' : `${hours} hours`;
  if (hours === 1) return 'ساعة';
  if (hours === 2) return 'ساعتان';
  const n = hours.toLocaleString('ar-EG');
  return hours <= 10 ? `${n} ساعات` : `${n} ساعة`;
}

export function formatEgp(amount: number, locale: Locale): string {
  return locale === 'ar' ? `${amount.toLocaleString('ar-EG')} ج.م` : `${amount} EGP`;
}

function cairoTime(utc: string, locale: Locale): string {
  return DateTime.fromISO(utc, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(intl(locale))
    .toLocaleString(DateTime.TIME_SIMPLE);
}

/** The operating day of a session, its Cairo times and its length. */
export function describeSession(session: TimeRange, locale: Locale) {
  const afterMidnight =
    DateTime.fromISO(session.startUtc, { zone: 'utc' }).setZone('Africa/Cairo').hour < 4;
  return {
    day: DateTime.fromISO(operatingDayOf(session.startUtc)).setLocale(intl(locale)).toFormat('cccc d LLLL'),
    time: `${cairoTime(session.startUtc, locale)} – ${cairoTime(session.endUtc, locale)}`,
    length: formatHours(rangeHours(session), locale),
    note: afterMidnight
      ? locale === 'ar'
        ? 'بعد منتصف الليل: التاريخ الفعلي هو اليوم التالي'
        : 'After midnight: this falls on the following calendar date'
      : null,
  };
}

export function SessionList({
  sessions,
  locale,
  onRemove,
}: {
  sessions: TimeRange[];
  locale: Locale;
  onRemove?: (session: TimeRange) => void;
}) {
  return (
    <ul className="flex flex-col divide-y divide-border-subtle">
      {sessions.map((session) => {
        const text = describeSession(session, locale);
        return (
          <li key={session.startUtc} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
            <div>
              <p className="text-sm font-semibold text-text-primary">{text.day}</p>
              <p className="text-sm text-text-secondary">
                {text.time} · {text.length}
              </p>
              {text.note && <p className="text-xs text-warning">{text.note}</p>}
            </div>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(session)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-neutral-800 hover:text-text-primary"
                aria-label={`${locale === 'ar' ? 'حذف' : 'Remove'}: ${text.day} ${text.time}`}
              >
                ✕
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
