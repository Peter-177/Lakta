import { SignInButton, Show, UserButton } from '@clerk/nextjs';
import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { walletEnabled } from '@/lib/wallet/enabled';

export function Navbar({ locale }: { locale: string }) {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border-default bg-bg-elevated">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link
          href={`/${locale}`}
          aria-label={locale === 'ar' ? 'لقطة - الصفحة الرئيسية' : 'Lakta - Home page'}
          className="group flex min-h-11 items-center gap-2.5 rounded-full pe-2"
        >
          <Image src="/logo.jpg" alt="" width={40} height={40} loading="eager" className="h-10 w-10 rounded-full" />
          <span className="hidden font-heading text-sm font-semibold text-text-primary underline-offset-4 group-hover:underline sm:inline">
            {locale === 'ar' ? 'لقطة للإنتاج الإعلامي' : 'Lakta Media Production'}
          </span>
        </Link>

        <div className="flex items-center gap-2 sm:gap-3">
          <Suspense>
            <LanguageSwitcher />
          </Suspense>
          <Suspense>
            <Show when="signed-out">
              <SignInButton mode="redirect">
                <button className="btn btn-primary">
                  {locale === 'ar' ? 'تسجيل الدخول' : 'Sign in'}
                </button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              {walletEnabled() && (
                <Link
                  href={`/${locale}/wallet`}
                  className="btn btn-secondary px-3.5"
                >
                  {locale === 'ar' ? 'رصيدي' : 'My Balance'}
                </Link>
              )}
              <UserButton />
            </Show>
          </Suspense>
        </div>
      </div>
    </header>
  );
}
