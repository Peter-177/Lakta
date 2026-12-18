'use client';

import { DateTime } from 'luxon';
import { formatHours } from '@/components/booking/session-list';
import { fromOptions, toOptions } from '@/lib/booking/range-options';
import { MAX_ORDER_HOURS, MIN_SESSION_HOURS, hoursOf, rangeHours, shiftHour, type TimeRange } from '@/lib/booking/sessions';
import type { SlotWindow } from '@/lib/slots/types';
import { formatClock, formatDay, type Locale } from './calendar-format';
import { TimeSelect, type TimeOption } from './time-select';

const FRIDAY = 5; // luxon weekday

export interface WeekDay {
  /** Cairo operating day, YYYY-MM-DD */
  date: string;
  slots: SlotWindow[];
}

interface WeekRangesProps {
  days: WeekDay[];
  openHours: ReadonlySet<string>;
  /** Every chosen session, from any week. */
  sessions: TimeRange[];
  sessionsOf: (date: string) => TimeRange[];
  /** Days showing an extra empty from/to row. */
  extraRows: ReadonlySet<string>;
  onAddRow: (date: string) => void;
  /** Replaces `previous` (null for a new row) with `next` (null to delete). */
  onChange: (date: string, previous: TimeRange | null, next: TimeRange | null) => void;
  locale: Locale;
  /** A package books sessions of one hour and up to its own number of hours. */
  minSession?: number;
  maxHours?: number;
}

/** Days across the top; under each one the customer picks "from" and "to". */
export function WeekRanges({
  days,
  openHours,
  sessions,
  sessionsOf,
  extraRows,
  onAddRow,
  onChange,
  locale,
  minSession = MIN_SESSION_HOURS,
  maxHours = MAX_ORDER_HOURS,
}: WeekRangesProps) {
  const isAr = locale === 'ar';
  const today = DateTime.now().setZone('Africa/Cairo').toISODate()!;
  const totalChosen = sessions.reduce((sum, s) => sum + rangeHours(s), 0);

  function option(utc: string, date: string, hint?: string): TimeOption {
    const nextDay = DateTime.fromISO(utc, { zone: 'utc' }).setZone('Africa/Cairo').toISODate()! > date;
    const notes = [hint, nextDay ? (isAr ? 'اليوم التالي' : 'next day') : null].filter(Boolean);
    return { value: utc, label: formatClock(utc, locale), hint: notes.join(' · ') || undefined };
  }

  function emptyLabel(day: WeekDay): string {
    if (DateTime.fromISO(day.date).weekday === FRIDAY) return isAr ? 'مغلق' : 'Closed';
    if (day.date < today) return isAr ? 'منتهي' : 'Past';
    return isAr ? 'غير متاح' : 'Unavailable';
  }

  return (
    <div className="flex flex-col divide-y divide-border-subtle lg:grid lg:grid-cols-7 lg:divide-x lg:divide-y-0 lg:rtl:divide-x-reverse">
      {days.map((day) => {
        const chosen = sessionsOf(day.date);
        const dayHours = day.slots.map((s) => s.startUtc);
        const chosenHours = new Set(sessions.flatMap(hoursOf));
        const canAddMore =
          fromOptions(dayHours, openHours, chosenHours, maxHours - totalChosen, minSession).length > 0;
        const hasFreeTime =
          chosen.length > 0 || fromOptions(dayHours, openHours, new Set(), maxHours, minSession).length > 0;
        const rows: (TimeRange | null)[] =
          chosen.length === 0 || extraRows.has(day.date) ? [...chosen, null] : chosen;
        const dayName = formatDay(day.date, locale, 'cccc d LLLL');

        return (
          <section
            key={day.date}
            data-day={day.date}
            aria-label={dayName}
            className={`flex gap-3 lg:min-w-0 lg:flex-col lg:items-stretch lg:px-1.5 lg:py-0 ${
              // A day with nothing to book takes one quiet line on a phone.
              hasFreeTime ? 'items-start py-3' : 'items-center py-2'
            }`}
          >
            <header
              className={`shrink-0 lg:block lg:w-auto lg:border-b lg:border-border-subtle lg:pb-3 lg:pt-0 lg:text-center ${
                hasFreeTime ? 'w-16 pt-1' : 'flex w-32 items-baseline gap-1.5 text-text-muted'
              }`}
            >
              <p className="text-xs font-semibold text-text-secondary">
                {formatDay(day.date, locale, isAr ? 'cccc' : 'ccc')}
              </p>
              <p
                className={`font-heading font-semibold lg:text-2xl ${hasFreeTime ? 'text-2xl' : 'text-base lg:text-text-muted'} ${
                  chosen.length > 0 ? 'text-accent-violet' : hasFreeTime ? 'text-text-primary' : 'text-text-muted'
                }`}
              >
                {formatDay(day.date, locale, 'd')}
              </p>
              <p className="text-xs text-text-muted">{formatDay(day.date, locale, 'LLL')}</p>
            </header>

            <div className="flex min-w-0 flex-1 flex-col gap-3 lg:pt-1">
              {!hasFreeTime ? (
                <p className="text-sm text-text-muted lg:py-3 lg:text-center">{emptyLabel(day)}</p>
              ) : (
                rows.map((session, index) => {
                  // Hours held by the customer's other sessions cannot be reused.
                  const others = sessions.filter((s) => s.startUtc !== session?.startUtc);
                  const taken = new Set(others.flatMap(hoursOf));
                  const budget = maxHours - others.reduce((sum, s) => sum + rangeHours(s), 0);
                  const starts = fromOptions(dayHours, openHours, taken, budget, minSession);
                  const ends = session ? toOptions(session.startUtc, openHours, taken, budget, minSession) : [];
                  const suffix = rows.length > 1 ? ` (${index + 1})` : '';

                  return (
                    <div
                      key={session?.startUtc ?? 'new'}
                      data-row={session?.startUtc ?? 'new'}
                      className={`flex items-center gap-2 lg:flex-col lg:items-stretch lg:gap-1 ${
                        index > 0 ? 'lg:border-t lg:border-border-subtle lg:pt-3' : ''
                      }`}
                    >
                      <TimeSelect
                        label={`${dayName} ${isAr ? 'من' : 'from'}${suffix}`}
                        placeholder={isAr ? 'من' : 'From'}
                        value={session?.startUtc ?? null}
                        valueLabel={session ? formatClock(session.startUtc, locale) : null}
                        options={starts.map((utc) => option(utc, day.date))}
                        onChange={(start) => {
                          const reachable = toOptions(start, openHours, taken, budget, minSession);
                          // Keep the chosen end when it still works; otherwise use the minimum.
                          const end =
                            session && reachable.includes(session.endUtc)
                              ? session.endUtc
                              : shiftHour(start, minSession);
                          onChange(day.date, session, { startUtc: start, endUtc: end });
                        }}
                      />
                      <span aria-hidden="true" className="text-center leading-none text-text-muted">
                        –
                      </span>
                      <TimeSelect
                        label={`${dayName} ${isAr ? 'إلى' : 'to'}${suffix}`}
                        placeholder={isAr ? 'إلى' : 'To'}
                        value={session?.endUtc ?? null}
                        valueLabel={session ? formatClock(session.endUtc, locale) : null}
                        disabled={!session}
                        options={ends.map((utc) =>
                          option(utc, day.date, formatHours(rangeHours({ startUtc: session!.startUtc, endUtc: utc }), locale)),
                        )}
                        onChange={(end) =>
                          onChange(day.date, session, { startUtc: session!.startUtc, endUtc: end })
                        }
                      />
                      {session && (
                        <button
                          type="button"
                          onClick={() => onChange(day.date, session, null)}
                          aria-label={`${isAr ? 'مسح' : 'Clear'} ${dayName}${suffix}`}
                          className="min-h-11 min-w-11 shrink-0 rounded-lg px-2 text-xs text-text-muted hover:bg-neutral-900 hover:text-text-primary"
                        >
                          <span aria-hidden="true">✕</span>
                          <span className="hidden lg:inline"> {formatHours(rangeHours(session), locale)}</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
              {chosen.length > 0 && !extraRows.has(day.date) && canAddMore && (
                <button
                  type="button"
                  onClick={() => onAddRow(day.date)}
                  className="min-h-11 self-start rounded-lg px-3 text-sm font-semibold text-accent-violet hover:bg-accent-violet/10 lg:self-center"
                >
                  {isAr ? '+ فترة تانية' : '+ Add period'}
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
