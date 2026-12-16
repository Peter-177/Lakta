import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar/Navbar';
import { requireAdmin } from '@/lib/auth/require-admin';
import { seoLocale } from '@/lib/seo/metadata';

const locales = ['ar', 'en'] as const;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

// Title and description in the page's language for every page below. Nothing about the address
// goes here: it would be inherited, and every page would name the home page as its canonical.
export async function generateMetadata(props: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale: seoLocale(locale), namespace: 'seo' });
  return { title: `${t('home.title')} | ${t('brand')}`, description: t('home.description') };
}

export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params;

  if (!locales.includes(locale as (typeof locales)[number])) {
    notFound();
  }

  const messages = await getMessages();
  // An admin sees the admin pages only: no customer footer with its section links.
  const isAdmin = (await requireAdmin()).ok;

  return (
    <NextIntlClientProvider messages={messages}>
      <Navbar locale={locale} />
      <div className="flex-1 pt-16">{props.children}</div>
      {!isAdmin && <Footer locale={locale} />}
    </NextIntlClientProvider>
  );
}
