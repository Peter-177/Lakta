/** The choices offered by the "from" and "to" fields. The server re-checks every rule. */
import { MIN_SESSION_HOURS, canStartAt, shiftHour } from './sessions';

/**
 * Start times that leave room for a minimum session.
 * `taken` holds the hours of the customer's other sessions; `budget` the hours still allowed.
 */
export function fromOptions(
  dayHours: string[],
  openHours: ReadonlySet<string>,
  taken: ReadonlySet<string>,
  budget: number,
  minHours = MIN_SESSION_HOURS,
): string[] {
  if (budget < minHours) return [];
  return dayHours.filter((hour) => canStartAt(hour, minHours, openHours, taken));
}

/** End times reachable from `from` through free, back-to-back hours. */
export function toOptions(
  from: string,
  openHours: ReadonlySet<string>,
  taken: ReadonlySet<string>,
  budget: number,
  minHours = MIN_SESSION_HOURS,
): string[] {
  const ends: string[] = [];
  for (let length = 1; length <= budget; length++) {
    const hour = shiftHour(from, length - 1);
    if (!openHours.has(hour) || taken.has(hour)) break;
    if (length >= minHours) ends.push(shiftHour(from, length));
  }
  return ends;
}
