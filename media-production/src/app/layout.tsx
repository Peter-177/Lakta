import { ClerkProvider } from '@clerk/nextjs';
import type { Metadata } from 'next';
import { Alexandria, IBM_Plex_Sans_Arabic } from 'next/font/google';
import { getLocale } from 'next-intl/server';
import { siteUrl } from '@/lib/seo/metadata';
import './globals.css';

// Both faces draw Arabic and Latin. Their variables must sit on <html>: the rules in
// globals.css read them from there.
const textFace = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600'],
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

  return (
    <html lang={locale} dir={dir} className={`h-full ${textFace.variable} ${displayFace.variable}`}>
      <body className="min-h-full flex flex-col antialiased">
        {/* Clerk's own screens take the site's accent, face and corners. */}
        <ClerkProvider
          // The site's own pages, in the reader's language. Without these, a host with no
          // NEXT_PUBLIC_CLERK_SIGN_IN_URL sends "Sign in" to Clerk's hosted page on another site.
          signInUrl={`/${locale}/sign-in`}
          signUpUrl={`/${locale}/sign-up`}
          // With several providers Clerk shows bare icons, or the name alone in one row. Here each
          // is a full-width button of its own that says "Continue with ...".
          localization={{ socialButtonsBlockButtonManyInView: 'Continue with {{provider|titleize}}' }}
          appearance={{
            options: { socialButtonsVariant: 'blockButton' },
            elements: { socialButtons: { display: 'flex', flexDirection: 'column' } },
            variables: {
              colorPrimary: '#6D28D9',
              fontFamily: 'var(--font-face-text), system-ui, sans-serif',
              borderRadius: '0.75rem',
            },
          }}
        >
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}