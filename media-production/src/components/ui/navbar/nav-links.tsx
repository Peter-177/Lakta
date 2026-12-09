'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LuMenu, LuX } from 'react-icons/lu';

export type NavLink = { href: string; label: string };

/** The home page is the only page the section links point into, so only it can be "active". */
function useIsHome(locale: string) {
  const pathname = usePathname();
  return pathname === `/${locale}`;
}

const pillBase =
  'inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-3 text-sm font-semibold transition-colors';

/** The links of the bar, from the large-screen width up. */
export function DesktopLinks({ locale, links, label }: { locale: string; links: NavLink[]; label: string }) {
  const isHome = useIsHome(locale);

  return (
    <nav aria-label={label} className="hidden xl:block">
      <ul className="flex items-center gap-0.5">
        {links.map((link, index) => {
          const active = index === 0 && isHome;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={`${pillBase} ${
                  active
                    ? 'bg-brand-indigo text-text-inverse'
                    : 'text-text-primary hover:bg-bg-surface hover:text-accent-purple'
                }`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The menu button and panel for phones and tablets. `children` is the account part, drawn by the server. */
export function MobileMenu({
  locale,
  links,
  openLabel,
  closeLabel,
  navLabel,
  children,
}: {
  locale: string;
  links: NavLink[];
  openLabel: string;
  closeLabel: string;
  navLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const isHome = pathname === `/${locale}`;
  // The bar stays mounted while the page changes: close the panel when the page does.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="xl:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? closeLabel : openLabel}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-border-default bg-bg-elevated text-text-primary transition-colors hover:border-accent-violet"
      >
        {open ? <LuX aria-hidden="true" className="h-5 w-5" /> : <LuMenu aria-hidden="true" className="h-5 w-5" />}
      </button>

      {open && (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border-default bg-bg-elevated shadow-[var(--shadow-lift)]"
        >
          <nav aria-label={navLabel} className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
            <ul className="flex flex-col">
              {links.map((link, index) => {
                const active = index === 0 && isHome;
                return (
                  <li key={link.href} className="border-b border-border-subtle last:border-b-0">
                    <Link
                      href={link.href}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setOpen(false)}
                      className={`flex min-h-12 items-center text-base font-semibold ${
                        active ? 'text-accent-purple' : 'text-text-primary'
                      }`}
                    >
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex flex-col gap-2 pb-2">
              {children}
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}
