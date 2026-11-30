import { connection } from 'next/server';
import { BookingPageView } from '@/components/booking/booking-page-view';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';

export const instant = false;


export default async function BookSessionPage(props: {
  params: Promise<{ locale: string }>;
}) {
  await connection();
  const { locale } = await props.params;

  return <BookingPageView locale={locale as 'ar' | 'en'} studioId={DEFAULT_STUDIO_ID} />;
}
