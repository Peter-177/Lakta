import { currentUser } from '@clerk/nextjs/server';
import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { FactStrip, studioFacts } from '@/components/studio/studio-facts';
import { Chevron } from '@/components/ui/booking-calendar/calendar-format';
import { requireAdmin } from '@/lib/auth/require-admin';
import { publicPageMetadata, siteUrl } from '@/lib/seo/metadata';
import { jsonLd, studioSchema } from '@/lib/seo/studio-schema';
import { walletEnabled } from '@/lib/wallet/enabled';


type IconName = 'list' | 'wallet' | 'inbox' | 'topup' | 'chart' | 'refund';

// A different icon for each destination.
const ICON_PATHS: Record<IconName, string> = {
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  wallet: 'M4 7h14a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Zm0 0 11-3v3M16 13.5h.01',
  inbox: 'M4 13h4l1.500 3h5L16 13h4M5.500 5h13L20 13v6H4v-6L5.500 5Z',
  topup: 'M12 5v14M5 12h14',
  chart: 'M5 20V10M12 20V4M19 20v-7',
  refund: 'M9 7 4 12l5 5M4 12h11a5 5 0 0 0 0-10h-1',
};

export async function generateMetadata(props: PageProps<'/[locale]'>) {
  const { locale } = await props.params;
  return publicPageMetadata(locale, 'home', '');
}

/** The hub for every page. It shows nothing private, so visitors can open it too. */
export default async function HomePage(props: PageProps<'/[locale]'>) {
  const { locale } = await props.params;
  const safeLocale = locale === 'ar' ? 'ar' : 'en';
  const isAr = safeLocale === 'ar';
  const [seoAr, seoEn] = await Promise.all([
    getTranslations({ locale: 'ar', namespace: 'seo' }),
    getTranslations({ locale: 'en', namespace: 'seo' }),
  ]);
  const schema = studioSchema(
    safeLocale,
    siteUrl(),
    { ar: seoAr('brand'), en: seoEn('brand') },
    (isAr ? seoAr : seoEn)('home.description'),
  );
  const user = await currentUser();
  // Decides only which links are shown; each admin page checks the role itself.
  const isAdmin = user ? (await requireAdmin()).ok : false;

  const showWallet = Boolean(user) && walletEnabled();

  const firstName = user?.firstName ?? user?.emailAddresses[0]?.emailAddress;
  const facts = studioFacts(safeLocale);

  return (
    <main className="min-h-[calc(100vh-3.5rem)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 py-10 sm:gap-12 sm:px-6 sm:py-14">
        <section className="grid items-center gap-10 lg:grid-cols-[7fr_5fr] lg:gap-14">
          <div className="flex flex-col items-start gap-5">
            {user && (
              <p className="text-base font-medium text-text-secondary">
                {isAr ? `أهلاً، ${firstName ?? ''}` : `Welcome, ${firstName ?? ''}`}
              </p>
            )}
            <h1 className="text-[2rem] font-bold text-text-primary sm:text-[2.75rem]">
              {isAr
                ? 'استوديو تصوير حصص للمدرسين ومونتاجها، بالساعة، في الإسكندرية'
                : 'A studio where teachers film their lessons, with editing, by the hour in Alexandria'}
            </h1>
            <p className="max-w-[46ch] text-lg text-text-secondary">
              {isAr
                ? 'تعالى اشرح وصوّر حصتك، والمونتاج علينا. اختار مواعيدك أونلاين وأكّد الحجز بعربون عبر إنستاباي.'
                : 'Come teach and film your lesson, and we edit it. Pick your times online, then confirm with an InstaPay deposit.'}
            </p>
            <div className="mt-1 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link href={`/${locale}/book`} className="btn btn-primary min-h-12 px-7 text-base">
                {isAr ? 'احجز جلسة' : 'Book a session'}
              </Link>
              <Link href={`/${locale}/studio`} className="btn btn-secondary min-h-12 px-6 text-base">
                {isAr ? 'معلومات الاستوديو' : 'Studio info'}
              </Link>
            </div>
          </div>

          {/* The logo on its own ground, framed like the viewfinder drawn in it. */}
          <div className="relative hidden aspect-square rounded-3xl bg-brand-night p-14 lg:block">
            <span aria-hidden="true" className="absolute start-6 top-6 h-10 w-10 rounded-ss-lg border-s-2 border-t-2 border-white/60" />
            <span aria-hidden="true" className="absolute end-6 top-6 h-10 w-10 rounded-se-lg border-e-2 border-t-2 border-white/60" />
            <span aria-hidden="true" className="absolute bottom-6 start-6 h-10 w-10 rounded-es-lg border-b-2 border-s-2 border-white/60" />
            <span aria-hidden="true" className="absolute bottom-6 end-6 h-10 w-10 rounded-ee-lg border-b-2 border-e-2 border-white/60" />
            <Image
              src="/logo.jpg"
              alt={isAr ? 'لوجو لقطة للإنتاج الإعلامي' : 'Lakta Media Production logo'}
              width={320}
              height={320}
              loading="eager"
              className="h-full w-full rounded-full object-cover"
            />
          </div>
        </section>

        <FactStrip facts={[facts.price, facts.deposit, facts.hours]} />

        <section aria-label={isAr ? 'حسابك' : 'Your account'}>
          <ul className={`grid gap-3 ${showWallet ? 'sm:grid-cols-2' : ''}`}>
            <PageRow
              icon="list"
              title={isAr ? 'حجوزاتي' : 'My Bookings'}
              description={isAr ? 'تابع حالة حجوزاتك الحالية والسابقة' : 'Track your current and past bookings'}
              href={`/${locale}/bookings`}
              note={user ? undefined : isAr ? 'يحتاج تسجيل دخول' : 'Sign-in required'}
            />
            {showWallet && (
              <PageRow
                icon="wallet"
                title={isAr ? 'رصيدي' : 'My Balance'}
                description={isAr ? 'اشحن رصيدك وتابع طلب الشحن' : 'Add money and follow your request'}
                href={`/${locale}/wallet`}
              />
            )}
          </ul>
        </section>

        {isAdmin && (
          <section className="flex flex-col gap-4 border-t border-border-default pt-8">
            <h2 className="text-xl font-bold text-text-primary">{isAr ? 'الإدارة' : 'Admin'}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              <PageRow
                icon="inbox"
                title={isAr ? 'قائمة المراجعة' : 'Review queue'}
                description={isAr ? 'إيصالات منتظرة قرارك' : 'Receipts waiting for your decision'}
                href={`/${locale}/admin`}
              />
              <PageRow
                icon="topup"
                title={isAr ? 'طلبات الشحن' : 'Top-ups'}
                description={isAr ? 'طلبات رصيد منتظرة قرارك' : 'Balance requests waiting for your decision'}
                href={`/${locale}/admin/top-ups`}
              />
              <PageRow
                icon="chart"
                title={isAr ? 'لوحة التحكم' : 'Dashboard'}
                description={isAr ? 'أرقام وفلترة الحجوزات' : 'Figures and booking filters'}
                href={`/${locale}/admin/dashboard`}
              />
              <PageRow
                icon="refund"
                title={isAr ? 'الاسترداد' : 'Refunds'}
                description={isAr ? 'الاستردادات المعلقة' : 'Pending refunds'}
                href={`/${locale}/admin/refunds`}
              />
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}

function PageRow({
  icon,
  title,
  description,
  href,
  note,
}: {
  icon: IconName;
  title: string;
  description: string;
  href: string;
  note?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex h-full items-center gap-4 rounded-2xl border border-border-default bg-bg-elevated px-5 py-4 transition-colors hover:border-accent-violet"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 shrink-0 text-accent-violet">
          <path d={ICON_PATHS[icon]} />
        </svg>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-heading font-semibold text-text-primary">{title}</span>
          <span className="text-sm text-text-secondary">{description}</span>
          {note && <span className="text-sm text-text-muted">{note}</span>}
        </span>
        <span aria-hidden="true" className="text-text-muted transition-colors group-hover:text-accent-violet">
          <Chevron direction="next" />
        </span>
      </Link>
    </li>
  );
}
