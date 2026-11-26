import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Noto_Sans_Arabic, Geist } from 'next/font/google';
import { Navbar } from '@/components/ui/navbar';

const notoSansArabic = Noto_Sans_Arabic({
  subsets: ['arabic'],
  variable: '--font-arabic',
  display: 'swap',
});

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-latin',
  display: 'swap',
});

const locales = ['ar', 'en'] as const;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout(props: LayoutProps<'/[locale]'>) {
  const { locale } = await props.params;

  if (!locales.includes(locale as (typeof locales)[number])) {
    notFound();
  }

  const messages = await getMessages();

  return (
    <NextIntlClientProvider messages={messages}>
      <div className={`${notoSansArabic.variable} ${geist.variable} contents`}>
        <Navbar locale={locale} />
        <div className="pt-14">
          {props.children}
        </div>
      </div>
    </NextIntlClientProvider>
  );
}
