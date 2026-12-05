import Link from 'next/link';
import { studioFacts } from '@/components/studio/studio-facts';
import { publicPageMetadata } from '@/lib/seo/metadata';
import { walletEnabled } from '@/lib/wallet/enabled';


export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return publicPageMetadata(locale, 'studio', '/studio');
}

export default async function StudioInfoPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = (locale === 'ar' || locale === 'en' ? locale : 'en') as 'ar' | 'en';
  const isAr = safeLocale === 'ar';
  const facts = studioFacts(safeLocale);

  const rows = [
    {
      term: isAr ? 'المكان' : 'Location',
      value: isAr ? 'الإسكندرية، مصر' : 'Alexandria, Egypt',
      note: undefined,
    },
    facts.price,
    facts.hours,
    facts.length,
    facts.deposit,
    facts.hold,
  ];

  const steps = isAr
    ? ['اختار ميعاد متاح', 'ادفع العربون عبر إنستاباي', 'ارفع إثبات الدفع', 'استنى تأكيد الحجز']
    : ['Pick an available time', 'Pay the deposit via InstaPay', 'Upload the payment receipt', 'Wait for the booking to be confirmed'];

  // Questions as people ask them, each answer whole on its own, so a search or AI answer can quote
  // it. Every figure comes from studioFacts: nothing is stated here that the site does not show.
  const { price, hours, length, deposit, hold } = facts;
  // Said only where the balance can be used.
  const fromBalance = !walletEnabled() ? '' : isAr ? ' ولو بتدفع من رصيدك، المبلغ كله بيتخصم وقت الحجز.' : ' If you pay from your balance, the full price is taken when you book.';
  const faq = isAr
    ? [
        ['استوديو لقطة فين وبيعمل إيه؟', 'استوديو لقطة للإنتاج الإعلامي في الإسكندرية، مصر. المدرس بييجي يشرح ويصوّر حصته، وإحنا بنعمل المونتاج.'],
        ['سعر الساعة كام؟', `ساعة التصوير في استوديو لقطة بـ${price.value}، ${price.note}.`],
        ['مواعيد الاستوديو إيه؟', `الاستوديو بيشتغل من ${hours.value}، ${hours.note}.`],
        ['أقل مدة للحجز كام؟', `مدة الحجز في استوديو لقطة ${length.value}، ${length.note}.`],
        ['العربون كام وبيتدفع إزاي؟', `العربون ${deposit.value}، ${deposit.note}.${fromBalance}`],
        ['إزاي أحجز استوديو لقطة؟', `${steps.join('، ثم ')}. ${hold.term}: ${hold.value}، ${hold.note}.`],
      ]
    : [
        ['Where is the Lakta studio and what does it do?', 'Lakta Media Production is a studio in Alexandria, Egypt. Teachers come to teach and film their lessons, and the studio edits them.'],
        ['How much is an hour?', `An hour at the Lakta studio is ${price.value}. ${price.note}.`],
        ['When is the studio open?', `The studio is open from ${hours.value}, ${hours.note}.`],
        ['What is the shortest booking?', `A booking at the Lakta studio is ${length.value}. ${length.note}.`],
        ['How much is the deposit and how is it paid?', `The deposit is ${deposit.value}. ${deposit.note}.${fromBalance}`],
        ['How do I book the Lakta studio?', `${steps.join('. ')}. ${hold.term}: ${hold.value}. ${hold.note}.`],
      ];

  const bookHref = `/${locale}/book`;
  const bookLabel = isAr ? 'احجز جلسة' : 'Book a session';

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="text-[2rem] font-bold text-text-primary sm:text-[2.75rem]">
          {isAr ? 'لقطة للإنتاج الإعلامي' : 'Lakta Media Production'}
        </h1>
        <p className="max-w-[52ch] text-lg text-text-secondary">
          {isAr
            ? `لقطة للإنتاج الإعلامي استوديو في الإسكندرية للمدرسين: بتيجي تشرح وتصوّر حصتك، وإحنا بنعمل المونتاج. الساعة بـ${facts.price.value} شاملة كل حاجة، وأقل حجز ${facts.length.value}.`
            : `Lakta Media Production is a studio in Alexandria where teachers film their lessons and the studio edits them. An hour is ${facts.price.value} with everything included, and a booking is ${facts.length.value}.`}
        </p>
      </header>

      {/* Term on one side, value on the other, a hairline between rows. */}
      <dl className="divide-y divide-border-default border-y border-border-default">
        {rows.map((row) => (
          <div key={row.term} className="grid gap-1 py-5 sm:grid-cols-[14rem_1fr] sm:gap-8">
            <dt className="text-text-muted">{row.term}</dt>
            <dd className="font-heading text-lg font-semibold text-text-primary">
              {row.value}
              {row.note && <span className="block font-sans text-base font-normal text-text-secondary">{row.note}</span>}
            </dd>
          </div>
        ))}
      </dl>

      <section className="flex flex-col gap-6">
        <h2 className="text-2xl font-bold text-text-primary">{isAr ? 'طريقة الحجز' : 'How to book'}</h2>
        {/* The order matters here, so the steps are numbered along one line. */}
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step} className="flex flex-col gap-2 border-t-2 border-border-strong pt-4">
              <span aria-hidden="true" className="font-heading text-3xl font-semibold text-accent-violet">
                {(index + 1).toLocaleString(isAr ? 'ar-EG' : 'en-US')}
              </span>
              <span className="text-text-primary">{step}</span>
            </li>
          ))}
        </ol>
        <Link href={bookHref} className="btn btn-primary min-h-12 self-stretch px-7 text-base sm:self-start">
          {bookLabel}
        </Link>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-2xl font-bold text-text-primary">{isAr ? 'أسئلة شائعة' : 'Common questions'}</h2>
        <div className="divide-y divide-border-default border-y border-border-default">
          {faq.map(([question, answer]) => (
            <div key={question} className="flex flex-col gap-2 py-5">
              <h3 className="text-lg font-semibold text-text-primary">{question}</h3>
              <p className="max-w-[65ch] text-text-secondary">{answer}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
