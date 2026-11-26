import { getRequestConfig } from 'next-intl/server';

export default getRequestConfig(async ({ locale, requestLocale }) => {
  const resolvedLocale = (locale ?? (await requestLocale)) === 'en' ? 'en' : 'ar';
  return {
    locale: resolvedLocale,
    messages: (await import(`./messages/${resolvedLocale}.json`)).default,
    getMessageFallback: ({ key }) => key, // show key as readable fallback, never blank (FR-009)
  };
});
