import { connection } from 'next/server';
import { BookingPageView } from '@/components/booking/booking-page-view';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const instant = false;

// The same calendar as /book: that address is the one to list.
export async function generateMetadata(props: PageProps<'/[locale]/studio/[studioId]'>) {
  const { locale } = await props.params;
  return publicPageMetadata(locale, 'book', '/book');
}

export default async function StudioBookingPage(props: PageProps<'/[locale]/studio/[studioId]'>) {
  await connection();
  const { locale, studioId } = await props.params;

  return <BookingPageView locale={locale as 'ar' | 'en'} studioId={studioId} />;
}
