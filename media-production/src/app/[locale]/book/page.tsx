import { connection } from 'next/server';
import { BookingPageView } from '@/components/booking/booking-page-view';
import { sendAdminToAdminPages } from '@/lib/auth/admin-redirect';
import { publicPageMetadata } from '@/lib/seo/metadata';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';
import { findHoursPackage } from '@/lib/packages';


export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  return publicPageMetadata(locale, 'book', '/book');
}

export default async function BookSessionPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ package?: string | string[] }>;
}) {
  await connection();
  const { locale } = await props.params;
  await sendAdminToAdminPages(locale);
  // `?package=hours-vip-5` books that package; anything unknown books normally.
  const pkg = findHoursPackage((await props.searchParams).package);

  return <BookingPageView locale={locale as 'ar' | 'en'} studioId={DEFAULT_STUDIO_ID} pkg={pkg} />;
}
