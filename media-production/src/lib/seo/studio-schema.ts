import type { SeoLocale } from "./metadata";

type Names = { ar: string; en: string };

/**
 * What the site already says in public, as schema.org data. Nothing else goes here: no phone,
 * no street and no price (none is confirmed), so Google cannot offer a local-business panel
 * until the owner supplies an address. The hours repeat `studioFacts` (Sat to Thu, 08:00 until
 * 04:00 the next morning); change both together.
 */
export function studioSchema(
  locale: SeoLocale,
  base: string,
  names: Names,
  description: string,
) {
  const other = locale === "ar" ? "en" : "ar";
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${base}/#studio`,
    name: names[locale],
    alternateName: names[other],
    description,
    url: `${base}/${locale}`,
    logo: `${base}/logo.jpg`,
    image: `${base}/logo.jpg`,
    address: {
      "@type": "PostalAddress",
      addressLocality: "Alexandria",
      addressCountry: "EG",
    },
    openingHoursSpecification: [
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: [
          "Saturday",
          "Sunday",
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
        ],
        opens: "08:00",
        closes: "04:00",
      },
    ],
  };
}

/** JSON for a script tag: `<` is escaped so a name can never close the tag. */
export function jsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
