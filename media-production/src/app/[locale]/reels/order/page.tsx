// AI-authored (Claude Code), reels orders (2026-12-18).
import { notFound, redirect } from 'next/navigation';
import { ReelOrderForm } from '@/components/packages/reel-order-form';
import { formatEgp } from '@/components/booking/session-list';
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';
import { PageHeading } from '@/components/ui/page-heading';
import { sendAdminToAdminPages } from '@/lib/auth/admin-redirect';
import { currentUser } from '@/lib/auth/session';
import { findStudio } from '@/lib/db/queries';
import { PACKAGES, packageLabel } from '@/lib/packages';
import { DEFAULT_STUDIO_ID } from '@/lib/studio-id';

export const metadata = { robots: { index: false } };

export default async function ReelOrderPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ package?: string | string[] }>;
}) {
  const { locale } = await props.params;
  const safeLocale = locale === 'en' ? 'en' : 'ar';
  const isAr = safeLocale === 'ar';
  await sendAdminToAdminPages(safeLocale);

  const code = (await props.searchParams).package;
  const pkg = PACKAGES.find((p) => p.code === code && p.kind === 'reels');
  if (!pkg) notFound();

  const user = await currentUser();
  if (!user) {
    const back = `/${safeLocale}/reels/order?package=${pkg.code}`;
    redirect(`/${safeLocale}/sign-in?redirect_url=${encodeURIComponent(back)}`);
  }

  const studio = await findStudio(DEFAULT_STUDIO_ID);
  const price = formatEgp(pkg.priceEgp, safeLocale);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <PageHeading title={isAr ? 'طلب ريلز' : 'Order reels'} />

      <dl className="divide-y divide-border-subtle rounded-3xl border border-border-default bg-bg-elevated px-5 text-sm shadow-card">
        <div className="flex justify-between gap-3 py-3">
          <dt className="text-text-muted">{isAr ? 'الباكدج' : 'Package'}</dt>
          <dd className="font-semibold text-text-primary">{packageLabel(pkg, safeLocale)}</dd>
        </div>
        <div className="flex justify-between gap-3 py-3">
          <dt className="text-text-muted">{isAr ? 'السعر' : 'Price'}</dt>
          <dd className="font-bold text-success">{price}</dd>
        </div>
      </dl>

      {/* Never a made-up account: money would go to the wrong place. */}
      {!studio?.instapay_destination ? (
        <p role="alert" className="rounded-2xl border border-error/40 bg-error/10 p-5 text-sm text-error">
          {isAr
            ? 'بيانات الدفع غير متاحة حالياً. تواصل مع الاستوديو قبل التحويل.'
            : 'Payment details are not available right now. Contact the studio before sending any money.'}
        </p>
      ) : (
        <>
          <InstaPayCard
            accountNumber={studio.instapay_destination}
            accountHolder={studio.instapay_account_holder}
            depositAmount={price}
            locale={safeLocale}
            labels={{
              instructionsHeading: isAr ? 'حوّل سعر الباكدج' : 'Send the package price',
              depositAmountLabel: isAr ? 'المبلغ' : 'Amount',
            }}
            steps={
              isAr
                ? ['حوّل المبلغ كله لحساب الاستوديو عبر إنستاباي.', 'ارفع صورة الإيصال هنا.', 'الاستوديو بيراجع التحويل ويأكد طلبك.']
                : ['Send the whole amount to the studio by InstaPay.', 'Upload the receipt here.', 'The studio checks the transfer and confirms your order.']
            }
          />
          <section className="rounded-3xl border border-border-default bg-bg-elevated p-5 shadow-card sm:p-6">
            <ReelOrderForm
              locale={safeLocale}
              packageCode={pkg.code}
              knownPhone={user.primaryPhoneNumber?.phoneNumber ?? null}
            />
          </section>
        </>
      )}
    </main>
  );
}
