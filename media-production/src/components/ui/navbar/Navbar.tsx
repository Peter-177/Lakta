import { SignInButton, Show, UserButton } from '@clerk/nextjs';
import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { walletEnabled } from '@/lib/wallet/enabled';

export function Navbar({ locale }: { locale: string }) {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border-default bg-bg-surface/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link
          href={`/${locale}`}
          aria-label={locale === 'ar' ? 'لقطة - الصفحة الرئيسية' : 'Lakta - Home page'}
          className="flex items-center gap-2.5 rounded-full pe-2 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-accent-violet"
        >
          <Image src="/logo.jpg" alt="" width={44} height={44} loading="eager" className="h-11 w-11 rounded-full" />
          <span className="hidden text-sm font-semibold tracking-wide text-text-primary sm:inline">
            Lakta Media Production
          </span>
        </Link>

        <div className="flex items-center gap-3">
          <Suspense>
            <LanguageSwitcher />
          </Suspense>
          <Suspense>
            <Show when="signed-out">
              <SignInButton mode="redirect">
                <button className="rounded-lg bg-accent-violet px-4 py-1.5 text-sm font-semibold text-white hover:bg-accent-purple transition-colors">
                  Sign in
                </button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              {walletEnabled() && (
                <Link
                  href={`/${locale}/wallet`}
                  className="rounded-full border border-border-default px-3.5 py-1.5 text-sm font-semibold text-text-primary transition-colors hover:border-accent-violet hover:bg-accent-violet/15"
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
