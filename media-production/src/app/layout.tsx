import type { Metadata } from 'next';
import { Alexandria, IBM_Plex_Sans_Arabic } from 'next/font/google';
import { getLocale } from 'next-intl/server';
import { SignedInProvider } from '@/components/auth/use-auth';
import { currentUser } from '@/lib/auth/session';
import { siteUrl } from '@/lib/seo/metadata';
import './globals.css';

// Both faces draw Arabic and Latin. Their variables must sit on <html>: the rules in
// globals.css read them from there.
const textFace = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-face-text',
  display: 'swap',
});

const displayFace = Alexandria({
  subsets: ['arabic', 'latin'],
  variable: '--font-face-display',
  display: 'swap',
});


// The language pages set their own title and description (src/lib/seo/metadata.ts).
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: 'Lakta Media Production',
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const locale = await getLocale();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const user = await currentUser();

  return (
    <html lang={locale} dir={dir} className={`h-full ${textFace.variable} ${displayFace.variable}`}>
      <body className="min-h-full flex flex-col antialiased">
        <SignedInProvider signedIn={Boolean(user)}>{children}</SignedInProvider>
      </body>
    </html>
  );
}