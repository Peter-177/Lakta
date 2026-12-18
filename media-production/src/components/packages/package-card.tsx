// AI-authored (Claude Code), packages (2026-12-18).
import Link from 'next/link';
import type { IconType } from 'react-icons';
import { LuCheck } from 'react-icons/lu';
import { formatEgp } from '@/components/booking/session-list';
import { quantityLabel, tierName, type StudioPackage } from '@/lib/packages';

type Locale = 'ar' | 'en';

const digits = (n: number, locale: Locale) => n.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US');

/** One tier: its name, what it includes, and a row for each size with its price. */
export function PackageCard({
  locale,
  packages,
  Icon,
  features,
  dark = false,
  badge,
  bookable,
}: {
  locale: Locale;
  /** One tier, smallest first. */
  packages: StudioPackage[];
  Icon: IconType;
  features?: string[];
  /** The featured tier, on the night colour. */
  dark?: boolean;
  badge?: string;
  /** Hours packages open the calendar; reels are shown only. */
  bookable: boolean;
}) {
  const isAr = locale === 'ar';
  const first = packages[0]!;
  const unit = first.kind === 'hours' ? (isAr ? 'الساعة' : 'hour') : isAr ? 'الريل' : 'reel';
  const muted = dark ? 'text-white/70' : 'text-text-muted';

  return (
    <article
      className={`relative flex flex-col gap-5 rounded-3xl border p-5 sm:p-6 ${
        dark
          ? 'overflow-hidden border-brand-indigo bg-brand-night text-white shadow-[var(--shadow-lift)]'
          : 'border-border-default bg-bg-elevated shadow-[var(--shadow-card)]'
      }`}
    >
      {dark && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(40rem_30rem_at_0%_100%,rgb(148_40_178/0.45),transparent_70%)]"
        />
      )}
      {badge && (
        <span className="absolute end-5 top-4 rounded-full bg-brand-red px-3 py-1 text-xs font-bold text-white">{badge}</span>
      )}

      <header className="relative flex items-center gap-3">
        <span
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
            dark ? 'bg-amber-400 text-brand-night' : 'bg-bg-surface text-brand-indigo'
          }`}
        >
          <Icon aria-hidden="true" className="h-6 w-6" />
        </span>
        <h3 className="font-heading text-2xl font-black">{tierName(first.tier, locale)}</h3>
      </header>

      {features && (
        <ul
          className={`relative grid gap-x-4 gap-y-2.5 rounded-2xl p-4 text-sm font-semibold sm:grid-cols-2 ${
            dark ? 'border border-dashed border-white/20' : 'bg-bg-surface/70'
          }`}
        >
          {features.map((feature, index) => (
            <li
              key={feature}
              className={`flex items-center gap-2 ${index === 0 && dark ? 'text-amber-300 sm:col-span-2' : ''}`}
            >
              <LuCheck aria-hidden="true" className={`h-4 w-4 shrink-0 ${dark ? 'text-amber-300' : 'text-brand-indigo'}`} />
              {feature}
            </li>
          ))}
        </ul>
      )}

      <ul className="relative flex flex-col gap-3">
        {packages.map((pkg) => {
          const content = (
            <>
              <span
                aria-hidden="true"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-heading text-lg font-black ${
                  dark ? 'bg-white/10 text-amber-300' : 'border border-border-default bg-bg-elevated text-brand-indigo'
                }`}
              >
                {digits(pkg.quantity, locale)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-heading font-bold">{quantityLabel(pkg, locale)}</span>
                <span className={`text-sm ${muted}`}>
                  {formatEgp(Math.round(pkg.priceEgp / pkg.quantity), locale)} / {unit}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                {pkg.savePercent ? (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      dark ? 'bg-amber-400/15 text-amber-300' : 'bg-success/10 text-success'
                    }`}
                  >
                    {isAr ? `وفّر ${digits(pkg.savePercent, locale)}٪` : `Save ${pkg.savePercent}%`}
                  </span>
                ) : (
                  <span className={`text-xs ${muted}`}>{isAr ? 'السعر الأساسي' : 'Base price'}</span>
                )}
                <span className="font-heading text-2xl font-black">{formatEgp(pkg.priceEgp, locale)}</span>
              </span>
            </>
          );
          const row = `flex items-center gap-3 rounded-2xl border p-3 sm:p-4 ${
            dark ? 'border-white/10 bg-white/5' : 'border-border-default bg-bg-base/60'
          }`;

          return (
            <li key={pkg.code}>
              {bookable ? (
                <Link
                  href={`/${locale}/book?package=${pkg.code}`}
                  aria-label={`${isAr ? 'احجز' : 'Book'} ${tierName(pkg.tier, locale)}: ${quantityLabel(pkg, locale)}، ${formatEgp(pkg.priceEgp, locale)}`}
                  className={`${row} transition-[border-color,transform] hover:-translate-y-0.5 ${
                    dark ? 'hover:border-amber-300/60' : 'hover:border-accent-violet'
                  }`}
                >
                  {content}
                </Link>
              ) : (
                <div className={row}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/** A row of what every package of a kind includes. */
export function PerkStrip({
  title,
  perks,
}: {
  title: string;
  perks: { Icon: IconType; text: string }[];
}) {
  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-border-default bg-bg-elevated p-5 shadow-[var(--shadow-card)] sm:p-6">
      <h3 className="font-heading text-xl font-black text-text-primary">{title}</h3>
      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {perks.map(({ Icon, text }) => (
          <li key={text} className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-gradient text-white">
              <Icon aria-hidden="true" className="h-6 w-6" />
            </span>
            <span className="font-heading text-sm font-bold text-text-primary sm:text-base">{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
