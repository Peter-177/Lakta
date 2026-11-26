import { connection } from 'next/server';
import { BookingPageView } from '@/components/booking/booking-page-view';

export const instant = false;

export default async function StudioBookingPage(props: PageProps<'/[locale]/studio/[studioId]'>) {
  await connection();
  const { locale, studioId } = await props.params;

  return <BookingPageView locale={locale as 'ar' | 'en'} studioId={studioId} />;
}
