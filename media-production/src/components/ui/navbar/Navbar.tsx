import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { LuCalendarCheck, LuLayoutDashboard, LuWallet } from 'react-icons/lu';
import { SignInLink } from '@/components/auth/sign-in-link';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { signOut } from '@/lib/auth/actions';
import { requireAdmin } from '@/lib/auth/require-admin';
import { currentUser } from '@/lib/auth/session';
import { walletEnabled } from '@/lib/wallet/enabled';
import { DesktopLinks, MobileMenu, type NavLink } from './nav-links';

/** The links of the bar. Each section id is on the home page, so from another page they lead back to it. */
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

export async function Navbar({ locale }: { locale: string }) {
  const user = await currentUser();
  const isAr = locale === 'ar';
  const showWallet = Boolean(user) && walletEnabled();
  // Only decides whether the link is shown; every admin page checks the role again itself.
  const isAdmin = user ? (await requireAdmin()).ok : false;

  const bookLink = (
    <Link href={`/${locale}/book`} className="btn btn-primary whitespace-nowrap px-4">
      <LuCalendarCheck aria-hidden="true" className="h-4 w-4" />
      {isAr ? 'احجز الآن' : 'Book now'}
    </Link>
  );

  // The account part, drawn once for the bar and once for the phone menu.
  const account = (
    <>
      {user ? (
        <>
          {isAdmin && (
            <Link
              href={`/${locale}/admin`}
              className="btn btn-secondary whitespace-nowrap border-accent-violet px-3.5 text-accent-purple"
            >
              <LuLayoutDashboard aria-hidden="true" className="h-4 w-4" />
              {isAr ? 'الإدارة' : 'Admin'}
            </Link>
          )}
          <Link href={`/${locale}/bookings`} className="btn btn-secondary whitespace-nowrap px-3.5">
            {isAr ? 'حجوزاتي' : 'My Bookings'}
          </Link>
          {showWallet && (
            <Link href={`/${locale}/wallet`} className="btn btn-secondary whitespace-nowrap px-3.5">
              <LuWallet aria-hidden="true" className="h-4 w-4" />
              {isAr ? 'رصيدي' : 'My Balance'}
            </Link>
          )}
          <form action={signOut} className="contents">
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" className="btn btn-secondary whitespace-nowrap px-3.5">
              {isAr ? 'تسجيل الخروج' : 'Sign out'}
            </button>
          </form>
        </>
      ) : (
        <Suspense>
          <SignInLink locale={locale} label={isAr ? 'تسجيل الدخول' : 'Sign in'} />
        </Suspense>
      )}
    </>
  );

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border-default bg-bg-elevated/95 backdrop-blur supports-[backdrop-filter]:bg-bg-elevated/85">
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href={`/${locale}`}
          aria-label={isAr ? 'لقطة - الصفحة الرئيسية' : 'Lakta - Home page'}
          className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-full"
        >
          <Image src="/logo-144.webp" alt="" width={44} height={44} loading="eager" className="h-11 w-11 rounded-full" />
          <span className="flex flex-col leading-tight">
            <span className="font-heading text-lg font-black text-text-primary">
              {isAr ? 'لقطة' : 'Lakta'}
              <span aria-hidden="true" className="text-brand-red">.</span>
            </span>
            <span className="hidden text-xs font-medium text-text-secondary min-[400px]:block">
              {isAr ? 'استوديو ميديا متكامل' : 'Full media studio'}
            </span>
          </span>
        </Link>

        <DesktopLinks locale={locale} links={navLinks(locale)} label={isAr ? 'روابط الموقع' : 'Site links'} />

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Suspense>
            <LanguageSwitcher />
          </Suspense>
          <div className="hidden items-center gap-2 xl:flex">
            {account}
            {bookLink}
          </div>
          <MobileMenu
            locale={locale}
            links={navLinks(locale)}
            openLabel={isAr ? 'فتح القائمة' : 'Open the menu'}
            closeLabel={isAr ? 'إغلاق القائمة' : 'Close the menu'}
            navLabel={isAr ? 'روابط الموقع' : 'Site links'}
          >
            {account}
            {bookLink}
          </MobileMenu>
        </div>
      </div>
    </header>
  );
}
