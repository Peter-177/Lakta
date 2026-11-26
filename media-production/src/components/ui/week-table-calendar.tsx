'use client';

import { DateTime } from 'luxon';
import type { SlotWindow } from '@/lib/slots/types';

const FRIDAY = 5; // luxon weekday

export interface WeekDay {
  /** Cairo operating day, YYYY-MM-DD */
  date: string;
  slots: SlotWindow[];
}

interface WeekTableCalendarProps {
  days: WeekDay[];
  activeDate: string;
  onActiveDateChange: (date: string) => void;
  /** UTC starts of the selected hours */
  selected: ReadonlySet<string>;
  onToggle: (startUtc: string) => void;
  locale: 'ar' | 'en';
  labels: { available: string; reserved: string; past: string; sessionTime: string };
}

export function formatDay(date: string, locale: 'ar' | 'en', format: string): string {
  return DateTime.fromISO(date).setLocale(locale === 'ar' ? 'ar-EG' : 'en-US').toFormat(format);
}

export function formatSlotTime(utcIso: string, locale: 'ar' | 'en'): string {
  return DateTime.fromISO(utcIso, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(locale === 'ar' ? 'ar-EG' : 'en-US')
    .toLocaleString(DateTime.TIME_SIMPLE);
}

const openCount = (day: WeekDay) => day.slots.filter((s) => s.status === 'available').length;

/** A table row per wall-clock hour. A repeated hour on a clock-change night gets its own row. */
function keyedSlots(day: WeekDay) {
  const seen = new Map<string, number>();
  return day.slots.map((slot) => {
    const repeat = seen.get(slot.startCairoTime) ?? 0;
    seen.set(slot.startCairoTime, repeat + 1);
    const hour = Number(slot.startCairoTime.slice(0, 2));
    return { key: `${slot.startCairoTime}#${repeat}`, order: (hour < 8 ? hour + 24 : hour) + repeat / 10, slot };
  });
}

export function WeekTableCalendar({
  days,
  activeDate,
  onActiveDateChange,
  selected,
  onToggle,
  locale,
  labels,
}: WeekTableCalendarProps) {
  const isAr = locale === 'ar';
  const keyed = new Map(days.map((day) => [day.date, keyedSlots(day)]));
  const rows = [...new Map([...keyed.values()].flat().map((row) => [row.key, row])).values()].sort(
    (a, b) => a.order - b.order,
  );
  const activeDay = days.find((d) => d.date === activeDate) ?? days[0]!;
  const selectedCount = (day: WeekDay) => day.slots.filter((s) => selected.has(s.startUtc)).length;
  const number = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : 'en-US');

  function emptyDayLabel(date: string): string {
    if (DateTime.fromISO(date).weekday === FRIDAY) return isAr ? 'مغلق' : 'Closed';
    if (date < DateTime.now().setZone('Africa/Cairo').toISODate()!) return labels.past;
    return isAr ? 'غير متاح' : 'Unavailable';
  }

  function daySummary(day: WeekDay): string {
    if (day.slots.length === 0) return emptyDayLabel(day.date);
    const chosen = selectedCount(day);
    if (chosen > 0) return isAr ? `اخترت ${number(chosen)}` : `${chosen} selected`;
    const count = openCount(day);
    if (count > 0) return isAr ? `${number(count)} متاح` : `${count} open`;
    if (day.slots.every((s) => s.status === 'past')) return labels.past;
    return isAr ? 'مكتمل' : 'Full';
  }

  const summaryClass = (day: WeekDay) =>
    selectedCount(day) > 0 ? 'text-accent-rose' : openCount(day) > 0 ? 'text-success' : 'text-text-muted';

  function renderSlot(slot: SlotWindow, text: string, height: string) {
    const isSelected = selected.has(slot.startUtc);
    const isAvailable = slot.status === 'available';
    const statusLabel =
      slot.status === 'available'
        ? labels.available
        : slot.status === 'past'
          ? labels.past
          : labels.reserved;
    const fullLabel = `${formatDay(slot.operatingDayDate, locale, 'cccc d LLLL')} ${formatSlotTime(slot.startUtc, locale)} – ${formatSlotTime(slot.endUtc, locale)} — ${statusLabel}`;

    return (
      <button
        type="button"
        disabled={!isAvailable}
        aria-pressed={isAvailable ? isSelected : undefined}
        aria-label={fullLabel}
        onClick={() => onToggle(slot.startUtc)}
        className={[
          `flex ${height} w-full items-center justify-center rounded-md border px-1 text-xs font-semibold transition-colors`,
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-violet',
          isSelected
            ? 'border-accent-magenta bg-accent-magenta text-white'
            : isAvailable
              ? 'cursor-pointer border-success/40 bg-success/10 text-text-primary hover:border-success hover:bg-success/20'
              : slot.status === 'reserved'
                ? 'cursor-not-allowed border-warning/30 bg-warning/10 text-warning'
                : 'cursor-not-allowed border-transparent bg-neutral-900/40 text-text-muted opacity-60',
        ].join(' ')}
      >
        {isSelected ? `✓ ${text}` : text}
      </button>
    );
  }

  return (
    <>
      {/* Desktop and tablet: full week grid */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-170 table-fixed border-separate border-spacing-1">
          <caption className="sr-only">{labels.sessionTime}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-24 pb-2 text-xs font-medium text-text-muted">
                {isAr ? 'من الساعة' : 'From'}
              </th>
              {days.map((day) => (
                <th key={day.date} scope="col" className="pb-2 align-top">
                  <span className="block text-xs font-medium text-text-secondary">
                    {formatDay(day.date, locale, isAr ? 'cccc' : 'ccc')}
                  </span>
                  <span className="block text-base font-bold text-text-primary">
                    {formatDay(day.date, locale, 'd LLL')}
                  </span>
                  <span className={`mt-0.5 block text-[11px] font-medium ${summaryClass(day)}`}>
                    {daySummary(day)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={row.key}>
                <th scope="row" className="whitespace-nowrap pe-2 text-end text-xs font-medium text-text-secondary">
                  {formatSlotTime(row.slot.startUtc, locale)}
                  {row.slot.startCairoTime === '00:00' && (
                    <span className="block text-[10px] font-normal text-text-muted">
                      {isAr ? 'بعد منتصف الليل' : 'after midnight'}
                    </span>
                  )}
                </th>
                {days.map((day) => {
                  const slot = keyed.get(day.date)!.find((entry) => entry.key === row.key)?.slot;
                  if (slot) {
                    const text =
                      slot.status === 'available'
                        ? labels.available
                        : slot.status === 'reserved'
                          ? labels.reserved
                          : '—';
                    return <td key={day.date}>{renderSlot(slot, text, 'h-9')}</td>;
                  }
                  if (day.slots.length > 0) return <td key={day.date} />;
                  // A closed day is one merged cell spanning every time row.
                  if (rowIndex === 0) {
                    return (
                      <td
                        key={day.date}
                        rowSpan={rows.length}
                        className="rounded-lg border border-dashed border-border-default bg-bg-subtle text-center text-xs font-medium text-text-muted"
                      >
                        {emptyDayLabel(day.date)}
                      </td>
                    );
                  }
                  return null;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: pick a day, then hours */}
      <div className="flex flex-col gap-4 md:hidden">
        <div className="grid grid-cols-4 gap-2">
          {days.map((day) => {
            const isActive = day.date === activeDay.date;
            return (
              <button
                key={day.date}
                type="button"
                aria-pressed={isActive}
                onClick={() => onActiveDateChange(day.date)}
                className={[
                  'flex min-h-16 flex-col items-center justify-center rounded-xl border px-1 py-2 transition-colors',
                  isActive ? 'border-accent-violet bg-accent-violet/20' : 'border-border-default bg-bg-base',
                ].join(' ')}
              >
                <span className="text-[11px] text-text-secondary">{formatDay(day.date, locale, 'ccc')}</span>
                <span className="text-sm font-bold text-text-primary">{formatDay(day.date, locale, 'd LLL')}</span>
                <span className={`text-[10px] ${summaryClass(day)}`}>{daySummary(day)}</span>
              </button>
            );
          })}
        </div>

        {activeDay.slots.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border-default p-6 text-center text-sm text-text-muted">
            {emptyDayLabel(activeDay.date)}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {activeDay.slots.map((slot) => (
              <div key={slot.startUtc}>
                {renderSlot(
                  slot,
                  `${formatSlotTime(slot.startUtc, locale)}${slot.status === 'reserved' ? ` · ${labels.reserved}` : ''}`,
                  'h-11',
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
