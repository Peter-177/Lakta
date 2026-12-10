import Image from 'next/image';
import Link from 'next/link';
import { navLinks } from '@/components/ui/navbar/Navbar';
import { SocialLinks } from '@/components/ui/social-links';

/** The navy band at the foot of every page, as in the design. */
export function Footer({ locale }: { locale: string }) {
  const isAr = locale === 'ar';

  return (
    <footer className="mt-auto bg-brand-night text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Image src="/logo-144.webp" alt="" width={48} height={48} className="h-12 w-12 rounded-full" />
          <div className="flex flex-col leading-tight">
            <span className="font-heading text-xl font-black">
              {isAr ? 'لقطة' : 'Lakta'}
              <span aria-hidden="true" className="text-brand-red">.</span>
            </span>
            <span className="text-sm text-white/75">{isAr ? 'استوديو ميديا متكامل' : 'Full media studio'}</span>
          </div>
        </div>

        <p className="font-heading text-lg font-bold lg:text-center">
          {isAr ? 'نحوّل فكرتك إلى محتوى احترافي' : 'We turn your idea into professional content'}
        </p>

        <nav aria-label={isAr ? 'روابط سريعة' : 'Quick links'}>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {navLinks(locale).map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="inline-flex min-h-11 items-center text-sm text-white/80 transition-colors hover:text-white hover:underline">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-5 sm:flex-row sm:items-center sm:px-6">
          <p className="text-sm text-white/75">
            {isAr ? '© لقطة. جميع الحقوق محفوظة' : '© Lakta. All rights reserved'}
          </p>
          <SocialLinks locale={locale} tone="dark" />
        </div>
      </div>
    </footer>
  );
}
