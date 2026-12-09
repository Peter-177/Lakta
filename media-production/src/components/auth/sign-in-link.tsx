'use client';
// AI-authored (Claude Code), feature 010.
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** "Sign in", remembering the page the visitor is on so they come back to it. */
export function SignInLink({ locale, label }: { locale: string; label: string }) {
  const pathname = usePathname();
  const back =
    pathname && !pathname.endsWith('/sign-in') ? `?redirect_url=${encodeURIComponent(pathname)}` : '';

  return (
    <Link href={`/${locale}/sign-in${back}`} prefetch={false} className="btn btn-secondary whitespace-nowrap">
      {label}
    </Link>
  );
}
