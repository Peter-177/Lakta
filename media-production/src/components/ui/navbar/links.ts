export type NavLink = { href: string; label: string };

/**
 * The links of the bar and of the footer. Each section id is on the home page, so from another
 * page they lead back to it.
 */
export function navLinks(locale: string): NavLink[] {
  const isAr = locale === 'ar';
  const home = `/${locale}`;
  return [
    { href: home, label: isAr ? 'الرئيسية' : 'Home' },
    { href: `${home}#services`, label: isAr ? 'خدماتنا' : 'Services' },
    { href: `${home}#works`, label: isAr ? 'أعمالنا' : 'Our work' },
    { href: `${home}#about`, label: isAr ? 'من نحن' : 'About us' },
    { href: `${home}#pricing`, label: isAr ? 'الأسعار' : 'Pricing' },
    { href: `${home}#contact`, label: isAr ? 'تواصل معنا' : 'Contact' },
  ];
}
