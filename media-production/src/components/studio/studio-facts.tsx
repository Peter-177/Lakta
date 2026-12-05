import { formatEgp } from '@/components/booking/session-list';
import { depositForHours } from '@/lib/booking/sessions';

/**
 * What the studio charges, as shown to visitors. The database charges its own
 * `studios.hour_price_egp` from the balance: change both together, and the price and deposit
 * written out in the `seo` descriptions of `messages/{ar,en}.json`.
 */
export const HOURLY_PRICE_EGP = 100;

/**
 * The studio facts shown on the public pages, written once. The hours are those of
 * generateHourSlots() and booking_hour_is_open(): 08:00 until 04:00 the next morning.
 */
export function studioFacts(locale: 'ar' | 'en') {
  const isAr = locale === 'ar';
  const hourlyDeposit = formatEgp(depositForHours(1), locale);
  return {
    price: {
      term: isAr ? 'سعر الساعة' : 'Price per hour',
      value: formatEgp(HOURLY_PRICE_EGP, locale),
      note: isAr ? 'شامل كل حاجة، ومعاها المونتاج' : 'Everything included, editing too',
    },
    hours: {
      term: isAr ? 'مواعيد العمل' : 'Opening hours',
      value: isAr ? '٨ الصبح لـ ٤ الفجر' : '8 AM to 4 AM',
      note: isAr ? 'السبت – الخميس بتوقيت القاهرة، والجمعة مغلق' : 'Sat – Thu, Cairo time. Closed Friday',
    },
    length: {
      term: isAr ? 'مدة الحجز' : 'Booking length',
      value: isAr ? 'ساعتين على الأقل' : '2 hours or more',
      note: isAr ? 'والحجز بالساعة' : 'Booked by the hour',
    },
    deposit: {
      term: isAr ? 'العربون' : 'Deposit',
      value: isAr ? `${hourlyDeposit} لكل ساعة` : `${hourlyDeposit} per hour`,
      note: isAr ? 'عبر إنستاباي، والباقي لما تيجي' : 'By InstaPay, the rest when you come',
    },
    hold: {
      term: isAr ? 'مهلة رفع الإيصال' : 'Time to upload the receipt',
      value: isAr ? '١٢ ساعة' : '12 hours',
      note: isAr ? 'بنحجز لك المواعيد خلالها' : 'Your times are held meanwhile',
    },
  };
}

export type StudioFact = { term: string; value: string; note?: string };

/** Facts side by side, divided by hairlines: a spec sheet, not a row of cards. */
export function FactStrip({ facts }: { facts: StudioFact[] }) {
  return (
    <dl
      // Two to a row on a phone, so the calendar stays near the top; an odd last one spans.
      className={`grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border-default bg-border-default ${
        facts.length === 3 ? 'sm:grid-cols-3 max-sm:*:last:col-span-2' : 'lg:grid-cols-4'
      }`}
    >
      {facts.map((fact) => (
        <div key={fact.term} className="flex flex-col gap-1 bg-bg-elevated px-4 py-3 sm:px-5 sm:py-4">
          <dt className="text-[0.8125rem] text-text-muted sm:text-sm">{fact.term}</dt>
          <dd className="font-heading text-sm font-semibold text-text-primary sm:text-base">{fact.value}</dd>
          {fact.note && <dd className="text-[0.8125rem] leading-snug text-text-secondary sm:text-sm">{fact.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
