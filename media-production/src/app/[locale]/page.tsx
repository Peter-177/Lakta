import { currentUser } from '@clerk/nextjs/server';
import Image from 'next/image';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth/require-admin';
import { walletEnabled } from '@/lib/wallet/enabled';

export const instant = false;

type IconName = 'calendar' | 'list' | 'wallet' | 'pin' | 'inbox' | 'chart' | 'refund';

const ICON_PATHS: Record<IconName, string> = {
  calendar: 'M8 3v4M16 3v4M4 10h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  wallet: 'M4 7h14a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Zm0 0 11-3v3M16 13.5h.01',
  pin: 'M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.500 7 11 7 11Zm0-8.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z',
  inbox: 'M4 13h4l1.500 3h5L16 13h4M5.500 5h13L20 13v6H4v-6L5.500 5Z',
  chart: 'M5 20V10M12 20V4M19 20v-7',
  refund: 'M9 7 4 12l5 5M4 12h11a5 5 0 0 0 0-10h-1',
};

/** The hub for every page. It shows nothing private, so visitors can open it too. */
export default async function HomePage(props: PageProps<'/[locale]'>) {
  const { locale } = await props.params;
  const isAr = locale === 'ar';
  const user = await currentUser();
  // Decides only which links are shown; each admin page checks the role itself.
  const isAdmin = user ? (await requireAdmin()).ok : false;

  const showWallet = Boolean(user) && walletEnabled();

  const firstName = user?.firstName ?? user?.emailAddresses[0]?.emailAddress;

  return (
    <main className="relative flex min-h-[calc(100vh-3.5rem)] flex-col bg-bg-base">
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6">
        <section className="flex flex-col items-center gap-4 text-center">
          <Image
            src="/logo.jpg"
            alt={isAr ? 'لوجو لقطة للإنتاج الإعلامي' : 'Lakta Media Production logo'}
            width={160}
            height={160}
            loading="eager"
            className="h-32 w-32 rounded-full shadow-2xl shadow-accent-violet/30 sm:h-40 sm:w-40"
          />
          <h1 className="text-3xl font-extrabold text-text-primary sm:text-4xl">
            {user
              ? isAr ? `أهلاً، ${firstName ?? ''}` : `Welcome, ${firstName ?? ''}`
              : isAr ? 'أهلاً بيك في لقطة' : 'Welcome to Lakta'}
          </h1>
          <p className="max-w-prose text-text-secondary">
            {isAr ? 'اختار الصفحة اللي محتاجها.' : 'Choose where you want to go.'}
          </p>
        </section>

        <section className={`grid gap-4 ${showWallet ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
          <PageCard
            icon="calendar"
            title={isAr ? 'حجز جلسة' : 'Book a Session'}
            description={isAr ? 'اختار مواعيدك وادفع العربون عبر إنستاباي' : 'Choose your times and pay the deposit via InstaPay'}
            href={`/${locale}/book`}
            accent
          />
          <PageCard
            icon="list"
            title={isAr ? 'حجوزاتي' : 'My Bookings'}
            description={isAr ? 'تابع حالة حجوزاتك الحالية والسابقة' : 'Track your current and past bookings'}
            href={`/${locale}/bookings`}
            note={user ? undefined : isAr ? 'يحتاج تسجيل دخول' : 'Sign-in required'}
          />
          {showWallet && (
            <PageCard
              icon="wallet"
              title={isAr ? 'رصيدي' : 'My Balance'}
              description={isAr ? 'اشحن رصيدك وتابع طلب الشحن' : 'Add money and follow your request'}
              href={`/${locale}/wallet`}
            />
          )}
          <PageCard
            icon="pin"
            title={isAr ? 'معلومات الاستوديو' : 'Studio Info'}
            description={isAr ? 'المكان ومواعيد العمل وخطوات الحجز' : 'Location, opening hours and how to book'}
            href={`/${locale}/studio`}
          />
        </section>

        {isAdmin && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-bold text-text-primary">{isAr ? 'الإدارة' : 'Admin'}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <PageCard
                icon="inbox"
                title={isAr ? 'قائمة المراجعة' : 'Review queue'}
                description={isAr ? 'إيصالات منتظرة قرارك' : 'Receipts waiting for your decision'}
                href={`/${locale}/admin`}
              />
              <PageCard
                icon="wallet"
                title={isAr ? 'طلبات الشحن' : 'Top-ups'}
                description={isAr ? 'طلبات رصيد منتظرة قرارك' : 'Balance requests waiting for your decision'}
                href={`/${locale}/admin/top-ups`}
              />
              <PageCard
                icon="chart"
                title={isAr ? 'لوحة التحكم' : 'Dashboard'}
                description={isAr ? 'أرقام وفلترة الحجوزات' : 'Figures and booking filters'}
                href={`/${locale}/admin/dashboard`}
              />
              <PageCard
                icon="refund"
                title={isAr ? 'الاسترداد' : 'Refunds'}
                description={isAr ? 'الاستردادات المعلقة' : 'Pending refunds'}
                href={`/${locale}/admin/refunds`}
              />
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function PageCard({
  icon,
  title,
  description,
  href,
  note,
  accent = false,
}: {
  icon: IconName;
  title: string;
  description: string;
  href: string;
  note?: string;
  accent?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group flex flex-col gap-3 rounded-3xl border p-6 transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-accent-violet ${
        accent
          ? 'border-accent-violet/50 bg-accent-violet/10 hover:border-accent-violet'
          : 'border-border-default bg-bg-elevated hover:border-accent-violet/60'
      }`}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-violet/20">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 text-text-primary">
          <path d={ICON_PATHS[icon]} />
        </svg>
      </span>
      <div>
        <h3 className="font-bold text-text-primary">{title}</h3>
        <p className="mt-1 text-sm text-text-secondary">{description}</p>
        {note && <p className="mt-2 text-xs text-text-muted">{note}</p>}
      </div>
    </Link>
  );
}
