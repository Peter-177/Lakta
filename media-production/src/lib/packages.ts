// AI-authored (Claude Code), packages (2026-12-18).
/**
 * The packages the site shows. The database holds the same list (table `packages`, migration
 * 016) and charges its own price: change both together.
 */
export type PackageKind = 'hours' | 'reels';
export type PackageTier = 'normal' | 'vip' | 'regular' | 'viral';

export interface StudioPackage {
  code: string;
  kind: PackageKind;
  tier: PackageTier;
  /** Hours, or reels. */
  quantity: number;
  priceEgp: number;
  /** Against the one-unit price, as the owner's price list shows it. */
  savePercent: number | null;
}

/** An hours package may hold this many hours in one order (normal orders: MAX_ORDER_HOURS). */
export const PACKAGE_MAX_HOURS = 30;

const tierRows = (
  kind: PackageKind,
  tier: PackageTier,
  rows: [quantity: number, priceEgp: number, savePercent: number | null][],
): StudioPackage[] =>
  rows.map(([quantity, priceEgp, savePercent]) => ({
    code: `${kind}-${tier}-${quantity}`,
    kind,
    tier,
    quantity,
    priceEgp,
    savePercent,
  }));

export const PACKAGES: StudioPackage[] = [
  ...tierRows('hours', 'normal', [[1, 200, null], [5, 850, 15], [10, 1500, 25], [20, 2600, 35], [30, 3600, 40]]),
  ...tierRows('hours', 'vip', [[1, 250, null], [5, 1000, 20], [10, 1800, 28], [20, 3200, 36], [30, 4200, 44]]),
  ...tierRows('reels', 'regular', [[1, 400, null], [2, 700, 12], [5, 1800, 10]]),
  ...tierRows('reels', 'viral', [[1, 700, null], [2, 1300, 7], [5, 2500, 29]]),
];

/** The package a booking was made with, if it still exists in this list. */
export const findPackage = (code: string | null | undefined): StudioPackage | null =>
  PACKAGES.find((p) => p.code === code) ?? null;

/** An hours package the calendar can book, or null for anything else. */
export function findHoursPackage(code: unknown): StudioPackage | null {
  return PACKAGES.find((p) => p.code === code && p.kind === 'hours') ?? null;
}

const TIER_NAMES: Record<PackageTier, { ar: string; en: string }> = {
  normal: { ar: 'الباكدج العادي', en: 'Standard package' },
  vip: { ar: 'باكدج VIP', en: 'VIP package' },
  regular: { ar: 'ريل عادي', en: 'Regular reel' },
  viral: { ar: 'ريل Viral', en: 'Viral reel' },
};

export const tierName = (tier: PackageTier, locale: 'ar' | 'en') => TIER_NAMES[tier][locale];

/** "5 hours", "2 reels", in the reader's language. */
export function quantityLabel(pkg: Pick<StudioPackage, 'kind' | 'quantity'>, locale: 'ar' | 'en'): string {
  const n = pkg.quantity;
  if (locale === 'en') {
    const unit = pkg.kind === 'hours' ? 'hour' : 'reel';
    return `${n} ${unit}${n === 1 ? '' : 's'}`;
  }
  const ar = n.toLocaleString('ar-EG');
  if (pkg.kind === 'hours') return n === 1 ? 'ساعة واحدة' : n <= 10 ? `${ar} ساعات` : `${ar} ساعة`;
  return n === 1 ? 'ريل واحد' : `${ar} ريلز`;
}

/** "VIP package · 5 hours". */
export const packageLabel = (pkg: StudioPackage, locale: 'ar' | 'en') =>
  `${tierName(pkg.tier, locale)} · ${quantityLabel(pkg, locale)}`;

/** The longest note a reels order may carry (the database refuses longer). */
export const MAX_REEL_NOTES = 1000;
