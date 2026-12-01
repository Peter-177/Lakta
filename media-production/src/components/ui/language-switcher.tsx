'use client';
import { useRouter, usePathname } from 'next/navigation';
import { useLocale } from 'next-intl';

export function LanguageSwitcher() {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();

  function switchLocale(newLocale: 'ar' | 'en') {
    const newPath = pathname.replace(/^\/(ar|en)/, `/${newLocale}`);
    // Write NEXT_LOCALE cookie — the ONLY place it is written (1-year, same-site Lax)
    document.cookie = `NEXT_LOCALE=${newLocale}; max-age=${60 * 60 * 24 * 365}; path=/; samesite=lax`;
    router.replace(newPath);
  }

  return (
    <button
      onClick={() => switchLocale(locale === 'ar' ? 'en' : 'ar')}
      aria-label={locale === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
      className="min-h-11 rounded-lg px-2.5 text-sm font-medium text-text-secondary underline-offset-4 transition-colors hover:text-text-primary hover:underline"
    >
      {locale === 'ar' ? 'English' : 'العربية'}
    </button>
  );
}
