'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DateTime } from 'luxon';
import { BookingFlowClient } from '@/components/ui/booking-flow/BookingFlowClient';
import { BalancePayment, type BalancePaymentLabels } from '@/components/wallet/balance-payment';
import { WeekRanges, type WeekDay } from '@/components/ui/booking-calendar/week-ranges';
import { saveSelection, useSavedSelection } from '@/components/ui/booking-calendar/saved-selection';
import { Chevron, formatDay, roundButton } from '@/components/ui/booking-calendar/calendar-format';
import { SessionList, formatEgp, formatHours } from '@/components/booking/session-list';
import {
  MAX_ORDER_HOURS,
  MIN_SESSION_HOURS,
  depositForHours,
  hoursOf,
  mergeHours,
  rangeHours,
  type TimeRange,
} from '@/lib/booking/sessions';
import { operatingDayOf } from '@/lib/admin/operating-calendar';
import { packageLabel, quantityLabel, type StudioPackage } from '@/lib/packages';
import type { SlotWindow } from '@/lib/slots/types';

interface SlotCalendarProps {
  slots: SlotWindow[];
  locale: 'ar' | 'en';
  studioId: string;
  signInUrl: string;
  /** Given only while the wallet is open. The balance itself is read in the browser. */
  balanceLabels?: BalancePaymentLabels;
  /** Booking an hours package: exactly its hours, its whole price by InstaPay, no balance. */
  pkg?: StudioPackage | null;
  labels: {
    available: string;
    reserved: string;
    past: string;
    operatingDay: string;
    sessionTime: string;
    noSlots: string;
    book: string;
    phoneLabel: string;
    phonePlaceholder: string;
    phoneSubmit: string;
    conflict: string;
    existing: string;
    viewExisting: string;
    errorGeneric: string;
  };
}

/** Saturday-to-Friday weeks covering every day that still has an upcoming hour. */
function buildWeeks(slots: SlotWindow[]): WeekDay[][] {
  const upcoming = slots.filter((s) => s.status !== 'past');
  if (upcoming.length === 0) return [];

  const byDate = new Map<string, SlotWindow[]>();
  for (const slot of slots) {
    byDate.set(slot.operatingDayDate, [...(byDate.get(slot.operatingDayDate) ?? []), slot]);
  }

  const dates = upcoming.map((s) => s.operatingDayDate).sort();
  const first = DateTime.fromISO(dates[0]!, { zone: 'utc' });
  const last = DateTime.fromISO(dates[dates.length - 1]!, { zone: 'utc' });
  // luxon weekday: Mon=1 … Sat=6, Sun=7
  let weekStart = first.minus({ days: (first.weekday + 1) % 7 });

  const weeks: WeekDay[][] = [];
  while (weekStart <= last) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const date = weekStart.plus({ days: i }).toISODate()!;
        return { date, slots: byDate.get(date) ?? [] };
      }),
    );
    weekStart = weekStart.plus({ days: 7 });
  }
  return weeks;
}

export function SlotCalendar({
  slots,
  locale,
  studioId,
  signInUrl,
  labels,
  balanceLabels,
  pkg = null,
}: SlotCalendarProps) {
  const isAr = locale === 'ar';
  const router = useRouter();
  const weeks = buildWeeks(slots);
  const openHours = new Set(slots.filter((s) => s.status === 'available').map((s) => s.startUtc));

  const [chosenWeek, setChosenWeek] = useState<number | null>(null);
  const [extraRows, setExtraRows] = useState<ReadonlySet<string>>(new Set());
  const minSession = pkg ? 1 : MIN_SESSION_HOURS;
  const maxHours = pkg ? pkg.quantity : MAX_ORDER_HOURS;
  // Kept in the browser so it survives signing in; a package keeps its own choice.
  const selectionKey = pkg ? `${studioId}:${pkg.code}` : studioId;
  const saved = useSavedSelection(selectionKey);
  const [dialogChoice, setDialogChoice] = useState<boolean | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  // A session is kept only whole: never silently shorten what the customer chose.
  const chosenSessions = mergeHours(saved.hours);
  const sessions = chosenSessions.filter(
    (s) => rangeHours(s) >= minSession && hoursOf(s).every((h) => openHours.has(h)),
  );
  const lostSessions = chosenSessions.length - sessions.length;
  const dialogOpen = dialogChoice ?? saved.resume;
  const selectedHours = sessions.flatMap(hoursOf);
  const hourCount = selectedHours.length;
  const amount = formatEgp(pkg ? pkg.priceEgp : depositForHours(hourCount), locale);
  const amountLabel = pkg ? (isAr ? 'سعر الباكدج' : 'Package price') : isAr ? 'العربون' : 'Deposit';
  // A package is booked with exactly its own number of hours.
  const ready = pkg ? hourCount === pkg.quantity : hourCount > 0;

  if (weeks.length === 0) {
    return (
      <div className="rounded-3xl border border-border-default bg-bg-elevated shadow-card p-10 text-center">
        <p className="text-base text-text-muted">{labels.noSlots}</p>
      </div>
    );
  }

  // After signing in, show the week the customer was booking.
  const resumeDay = saved.resume && sessions[0] ? operatingDayOf(sessions[0].startUtc) : null;
  const resumeWeek = weeks.findIndex((week) => week.some((d) => d.date === resumeDay));
  const openWeek = weeks.findIndex((week) =>
    week.some((d) => d.slots.some((s) => s.status === 'available')),
  );
  const weekIndex = Math.min(
    chosenWeek ?? (resumeWeek >= 0 ? resumeWeek : Math.max(openWeek, 0)),
    weeks.length - 1,
  );
  const week = weeks[weekIndex]!;

  function setPicked(hours: string[], resume = false) {
    saveSelection(selectionKey, { hours, resume });
  }

  function setRow(date: string, present: boolean) {
    const next = new Set(extraRows);
    if (present) next.add(date);
    else next.delete(date);
    setExtraRows(next);
  }

  function changeSession(date: string, previous: TimeRange | null, next: TimeRange | null) {
    const kept = sessions.filter((s) => s.startUtc !== previous?.startUtc);
    // Stay on this week while the selection changes.
    setChosenWeek(weekIndex);
    setDialogChoice(false);
    setConflictMessage(null);
    if (!previous && next) setRow(date, false);
    setPicked([...kept, ...(next ? [next] : [])].flatMap(hoursOf));
  }

  function removeFromDialog(session: TimeRange) {
    const remaining = sessions.filter((s) => s.startUtc !== session.startUtc).flatMap(hoursOf);
    setDialogChoice(remaining.length > 0);
    setPicked(remaining);
  }

  function closeDialog() {
    setDialogChoice(false);
    if (saved.resume) setPicked(selectedHours);
  }

  /** Another customer took one of the chosen hours. */
  function handleConflict() {
    setPicked([]);
    setDialogChoice(false);
    setConflictMessage(labels.conflict);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {conflictMessage && (
        <div role="alert" className="rounded-xl border border-error/40 bg-error/10 px-4 py-3 text-sm text-error">
          {conflictMessage}
        </div>
      )}
      {lostSessions > 0 && (
        <div role="alert" className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-warning">
          {isAr
            ? `مواعيد من اختيارك مابقتش متاحة واتشالت: ${lostSessions.toLocaleString('ar-EG')}. راجع اختيارك قبل التأكيد.`
            : `${lostSessions} of your chosen sessions ${lostSessions === 1 ? 'is' : 'are'} no longer available and ${lostSessions === 1 ? 'was' : 'were'} removed. Check your selection before confirming.`}
        </div>
      )}
      {!pkg && hourCount > MAX_ORDER_HOURS - MIN_SESSION_HOURS && (
        <p role="status" className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-warning">
          {isAr
            ? `الحد الأقصى للطلب الواحد ${MAX_ORDER_HOURS.toLocaleString('ar-EG')} ساعة.`
            : `One order can hold at most ${MAX_ORDER_HOURS} hours.`}
        </p>
      )}

      <div className="rounded-3xl border border-border-default bg-bg-elevated shadow-card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <button
            type="button"
            className={roundButton}
            disabled={weekIndex === 0}
            onClick={() => setChosenWeek(weekIndex - 1)}
            aria-label={isAr ? 'الأسبوع السابق' : 'Previous week'}
          >
            <Chevron direction="previous" />
          </button>
          <div className="text-center" aria-live="polite">
            <h2 className="text-base font-bold text-text-primary sm:text-lg">
              {formatDay(week[0]!.date, locale, 'd LLLL')} – {formatDay(week[6]!.date, locale, 'd LLLL')}
            </h2>
            <p className="text-xs text-text-muted">
              {pkg
                ? isAr
                  ? `اختار ${quantityLabel(pkg, locale)} للباكدج، على يوم أو أكتر · بتوقيت القاهرة`
                  : `Choose ${quantityLabel(pkg, locale)} for the package, on one day or more · Cairo time`
                : isAr
                  ? 'اختار تحت كل يوم من الساعة كام لحد الساعة كام · أقل مدة ساعتين · بتوقيت القاهرة'
                  : 'Under each day, choose from and to · 2 hours minimum · Cairo time'}
            </p>
          </div>
          <button
            type="button"
            className={roundButton}
            disabled={weekIndex >= weeks.length - 1}
            onClick={() => setChosenWeek(weekIndex + 1)}
            aria-label={isAr ? 'الأسبوع التالي' : 'Next week'}
          >
            <Chevron direction="next" />
          </button>
        </div>

        <WeekRanges
          days={week}
          openHours={openHours}
          sessions={sessions}
          sessionsOf={(date) => sessions.filter((s) => operatingDayOf(s.startUtc) === date)}
          extraRows={extraRows}
          onAddRow={(date) => setRow(date, true)}
          onChange={changeSession}
          locale={locale}
          minSession={minSession}
          maxHours={maxHours}
        />
      </div>

      {hourCount > 0 && !dialogOpen && (
        <div className="sticky bottom-3 z-30 flex items-center justify-between gap-3 rounded-full border border-accent-violet/60 bg-bg-overlay py-2 pe-2 ps-5 shadow-2xl">
          <p className="text-sm text-text-primary" aria-live="polite">
            <span className="font-bold">
              {pkg
                ? isAr
                  ? `${hourCount.toLocaleString('ar-EG')} من ${pkg.quantity.toLocaleString('ar-EG')}`
                  : `${hourCount} of ${pkg.quantity}`
                : formatHours(hourCount, locale)}
            </span>
            <span className="text-text-secondary"> · {amountLabel} </span>
            <span className="font-bold text-success">{amount}</span>
          </p>
          <button
            type="button"
            onClick={() => setDialogChoice(true)}
            disabled={!ready}
            className="btn btn-primary shrink-0"
          >
            {isAr ? 'متابعة الحجز' : 'Continue'}
          </button>
        </div>
      )}

      {/* Stays mounted while hidden so a typed phone number is not lost. */}
      {ready && (
        <div
          className={`fixed inset-0 z-50 items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-6 ${dialogOpen ? 'flex' : 'hidden'}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDialog();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeDialog();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-dialog-title"
            className="flex max-h-[92vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-3xl border border-border-default bg-bg-elevated p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="booking-dialog-title" className="text-xl font-bold text-text-primary">
                {isAr ? 'تأكيد الحجز' : 'Confirm your booking'}
              </h3>
              <button
                // Focus moves into the dialog when it opens.
                ref={(node) => {
                  if (node && dialogOpen && !node.closest('[role="dialog"]')!.contains(document.activeElement)) {
                    node.focus();
                  }
                }}
                type="button"
                className={roundButton}
                onClick={closeDialog}
                aria-label={isAr ? 'إغلاق' : 'Close'}
              >
                ✕
              </button>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-bg-base/80 p-4">
              <SessionList sessions={sessions} locale={locale} onRemove={removeFromDialog} />
            </div>

            <dl className="divide-y divide-border-subtle border-y border-border-subtle text-sm">
              {pkg && (
                <div className="flex justify-between gap-3 py-2.5">
                  <dt className="text-text-muted">{isAr ? 'الباكدج' : 'Package'}</dt>
                  <dd className="font-semibold text-text-primary">{packageLabel(pkg, locale)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-text-muted">{isAr ? 'إجمالي المدة' : 'Total time'}</dt>
                <dd className="font-semibold text-text-primary">{formatHours(hourCount, locale)}</dd>
              </div>
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-text-muted">{amountLabel}</dt>
                <dd className="font-bold text-success">{amount}</dd>
              </div>
              <div className="flex justify-between gap-3 py-2.5">
                <dt className="text-text-muted">{isAr ? 'مهلة رفع الإيصال' : 'Time to upload proof'}</dt>
                <dd className="font-semibold text-warning">{isAr ? '١٢ ساعة' : '12 hours'}</dd>
              </div>
            </dl>

            <BookingFlowClient
              hourStartsUtc={selectedHours}
              studioId={studioId}
              packageCode={pkg?.code}
              locale={locale}
              labels={labels}
              signInUrl={signInUrl}
              onClose={closeDialog}
              onSignIn={() => setPicked(selectedHours, true)}
              onBooked={() => setPicked([])}
              onConflict={handleConflict}
              balanceOption={
                pkg || !balanceLabels
                  ? undefined
                  : (form) => (
                      <BalancePayment
                        {...form}
                        active={dialogOpen}
                        studioId={studioId}
                        hourStartsUtc={selectedHours}
                        locale={locale}
                        labels={balanceLabels}
                        onPaid={() => setPicked([])}
                        onConflict={handleConflict}
                        onTopUp={() => setPicked(selectedHours, true)}
                      />
                    )
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
