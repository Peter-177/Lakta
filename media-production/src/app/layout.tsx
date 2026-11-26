import { ClerkProvider } from '@clerk/nextjs';
import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import './globals.css';

// <html lang dir> comes from the request's locale, so this layout renders per request.
export const instant = false;

export const metadata: Metadata = {
  title: 'Lakta Media Production',
  description: 'Book your session with Lakta Media Production',
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const locale = await getLocale();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';

  return (
    <html lang={locale} dir={dir} className="h-full">
      <body className="min-h-full flex flex-col antialiased">
        <ClerkProvider>
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}