import { connection } from 'next/server';
import { BookingPageView } from '@/components/booking/booking-page-view';

export const instant = false;

const DEFAULT_STUDIO_ID = '00000000-0000-0000-0000-000000000001';

export default async function BookSessionPage(props: {
  params: Promise<{ locale: string }>;
}) {
  await connection();
  const { locale } = await props.params;

  return <BookingPageView locale={locale as 'ar' | 'en'} studioId={DEFAULT_STUDIO_ID} />;
}
