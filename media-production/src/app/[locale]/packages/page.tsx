// AI-authored (Claude Code), packages (2026-12-18).
import {
  LuCalendarCheck,
  LuClapperboard,
  LuClock,
  LuCrown,
  LuFilm,
  LuHeadset,
  LuPencil,
  LuRocket,
  LuShieldCheck,
  LuUser,
  LuZap,
} from 'react-icons/lu';
import { PackageCard, PerkStrip } from '@/components/packages/package-card';
import { PageHeading } from '@/components/ui/page-heading';
import { sendAdminToAdminPages } from '@/lib/auth/admin-redirect';
import { PACKAGES, type PackageTier } from '@/lib/packages';
import { publicPageMetadata } from '@/lib/seo/metadata';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  return publicPageMetadata(locale, 'packages', '/packages');
}

const tier = (name: PackageTier) => PACKAGES.filter((p) => p.tier === name);

export default async function PackagesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await sendAdminToAdminPages(locale);
  const safeLocale = locale === 'en' ? 'en' : 'ar';
  const isAr = safeLocale === 'ar';
  const book = (code: string) => `/${safeLocale}/book?package=${code}`;
  const order = (code: string) => `/${safeLocale}/reels/order?package=${code}`;
  const sectionTitle = 'font-heading text-2xl font-black text-text-primary sm:text-3xl';

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 py-10 sm:px-6 sm:py-14">
      <PageHeading title={isAr ? 'الباكدجات' : 'Packages'} />

      <section aria-labelledby="hours-packages" className="flex flex-col gap-6">
        <h2 id="hours-packages" className={sectionTitle}>
          {isAr ? 'تصوير + مونتاج بالساعة' : 'Filming + editing by the hour'}
        </h2>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <PackageCard locale={safeLocale} packages={tier('normal')} Icon={LuUser} href={book} />
          <PackageCard
            locale={safeLocale}
            packages={tier('vip')}
            Icon={LuCrown}
            dark
            badge={isAr ? 'الأكثر طلبًا' : 'Most booked'}
            href={book}
          />
        </div>
        <PerkStrip
          title={isAr ? 'مميزات VIP' : 'VIP extras'}
          perks={[
            { Icon: LuPencil, text: isAr ? 'أي تعديلات مطلوبة' : 'Any edits you ask for' },
            { Icon: LuClapperboard, text: isAr ? '2 فيديو شورت من كل حصة' : '2 short videos from every lesson' },
            { Icon: LuRocket, text: isAr ? 'تسليم أسرع' : 'Faster delivery' },
            { Icon: LuCalendarCheck, text: isAr ? 'أولوية في المواعيد' : 'Priority booking' },
          ]}
        />
      </section>

      <section aria-labelledby="reel-packages" className="flex flex-col gap-6">
        <h2 id="reel-packages" className={sectionTitle}>
          {isAr ? 'باكدجات الريل' : 'Reel packages'}
        </h2>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <PackageCard
            locale={safeLocale}
            packages={tier('regular')}
            Icon={LuFilm}
            href={order}
            features={
              isAr
                ? ['تحسين الألوان والإضاءة', 'موسيقى خفيفة', 'كابشن لو مطلوب', 'تصدير بجودة 4K']
                : ['Colour and light correction', 'Light music', 'Captions on request', '4K export']
            }
          />
          <PackageCard
            locale={safeLocale}
            packages={tier('viral')}
            Icon={LuZap}
            dark
            badge={isAr ? 'للانتشار' : 'To go viral'}
            href={order}
            features={
              isAr
                ? ['كل مميزات الريل العادي', 'B-Roll', 'Sound Effects', 'AI Enhancements', 'Motion Graphics', 'مونتاج سريع وإيقاعي']
                : ['Everything in the regular reel', 'B-Roll', 'Sound effects', 'AI enhancements', 'Motion graphics', 'Fast, rhythmic editing']
            }
          />
        </div>
        <PerkStrip
          title={isAr ? 'في كل الباكدجات' : 'In every package'}
          perks={[
            { Icon: LuShieldCheck, text: isAr ? 'جودة عالية 4K' : 'High quality, 4K' },
            { Icon: LuClock, text: isAr ? 'تسليم سريع' : 'Fast delivery' },
            { Icon: LuHeadset, text: isAr ? 'دعم وتواصل مستمر' : 'Ongoing support' },
            { Icon: LuPencil, text: isAr ? 'تعديلات بسيطة بعد التسليم' : 'Small edits after delivery' },
          ]}
        />
      </section>
    </main>
  );
}
