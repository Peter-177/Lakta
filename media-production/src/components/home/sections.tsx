import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { IconType } from 'react-icons';
import {
  LuArrowUpLeft,
  LuArrowUpRight,
  LuAward,
  LuCalendarCheck,
  LuClapperboard,
  LuFilm,
  LuHeadset,
  LuMegaphone,
  LuPenTool,
  LuPresentation,
  LuSettings,
  LuShieldCheck,
  LuTimer,
  LuUsers,
  LuZap,
} from 'react-icons/lu';
import { SocialLinks } from '@/components/ui/social-links';
import { siteLinks } from '@/lib/site-links';

type Props = { isAr: boolean; locale: string };

/** A heading with a fading line on each side, as in the design. */
function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <span aria-hidden="true" className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-transparent to-brand-indigo/50" />
      <h2 id={id} className="text-center font-heading text-2xl font-black text-text-primary sm:text-3xl">
        {children}
      </h2>
      <span aria-hidden="true" className="h-0.5 flex-1 rounded-full bg-gradient-to-l from-transparent to-brand-indigo/50" />
    </div>
  );
}

/** The width and spacing every section shares. `scroll-mt` keeps the heading under the fixed bar. */
function Section({ id, label, children, className = '' }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6 sm:py-14 ${className}`}>
      <div className="flex flex-col gap-8 sm:gap-10">
        <SectionHeading id={`${id}-title`}>{label}</SectionHeading>
        {children}
      </div>
    </section>
  );
}

/** Corner brackets like the camera's viewfinder drawn around the name. */
function Viewfinder() {
  const corner = 'pointer-events-none absolute h-7 w-7 border-brand-indigo';
  return (
    <>
      <span aria-hidden="true" className={`${corner} start-0 top-0 rounded-ss-md border-s-[3px] border-t-[3px]`} />
      <span aria-hidden="true" className={`${corner} bottom-0 end-0 rounded-ee-md border-b-[3px] border-e-[3px]`} />
    </>
  );
}

export function Hero({ isAr, locale, greeting }: Props & { greeting?: string }) {
  return (
    <section className="relative isolate overflow-hidden">
      {/* Soft violet washes behind the hero, like the design's waves. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60rem_28rem_at_0%_70%,rgb(148_40_178/0.16),transparent_70%),radial-gradient(40rem_24rem_at_100%_0%,rgb(67_45_142/0.12),transparent_70%)] [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"
      />
      <div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-2 lg:gap-12 lg:py-16">
        <div className="flex flex-col items-start gap-5">
          {greeting && <p className="text-base font-medium text-text-secondary">{greeting}</p>}

          <div className="relative px-6 py-4">
            <Viewfinder />
            <p className="font-heading text-6xl font-black leading-none text-brand-night sm:text-7xl">
              {isAr ? 'لقطة' : 'Lakta'}
              <span aria-hidden="true" className="ms-1.5 inline-block h-4 w-4 -translate-y-6 rounded-full bg-brand-red sm:h-5 sm:w-5 sm:-translate-y-8" />
            </p>
          </div>

          <h1 className="text-2xl font-black text-text-primary sm:text-3xl lg:text-[2rem]">
            {isAr
              ? 'استوديو تصوير حصص للمدرسين ومونتاجها، بالساعة، في الإسكندرية'
              : 'A studio where teachers film their lessons, with editing, by the hour in Alexandria'}
          </h1>
          <span aria-hidden="true" className="-mt-2 h-1 w-24 rounded-full bg-gradient-to-l from-brand-magenta to-brand-indigo" />

          <p className="max-w-[46ch] text-lg text-text-secondary">
            {isAr
              ? 'تعالى اشرح وصوّر حصتك، والمونتاج علينا. اختار مواعيدك أونلاين وأكّد الحجز بعربون عبر إنستاباي.'
              : 'Come teach and film your lesson, and we edit it. Pick your times online, then confirm with an InstaPay deposit.'}
          </p>

          <div className="mt-1 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link href={`/${locale}/book`} className="btn btn-primary min-h-12 px-7 text-base">
              <LuCalendarCheck aria-hidden="true" className="h-5 w-5" />
              {isAr ? 'احجز جلسة' : 'Book a session'}
            </Link>
            <Link href={`/${locale}/studio`} className="btn btn-secondary min-h-12 px-6 text-base">
              {isAr ? 'معلومات الاستوديو' : 'Studio info'}
            </Link>
          </div>
        </div>

        <div className="relative">
          <div className="relative aspect-[10/7] overflow-hidden rounded-3xl border border-white shadow-[var(--shadow-lift)] ring-1 ring-border-default">
            <Image
              src="/images/hero-camera.webp"
              alt={isAr ? 'كاميرا احترافية داخل استوديو لقطة' : 'A professional camera inside the Lakta studio'}
              fill
              priority
              sizes="(min-width: 1152px) 560px, (min-width: 1024px) 45vw, 100vw"
              className="object-cover"
            />
            <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-brand-indigo/45 to-transparent" />
          </div>
        </div>
      </div>
    </section>
  );
}

const SERVICES: Array<{ Icon: IconType; ar: [string, string]; en: [string, string] }> = [
  { Icon: LuPresentation, ar: ['تصوير سبورات', 'بأعلى جودة'], en: ['Whiteboard filming', 'Top quality'] },
  { Icon: LuClapperboard, ar: ['تصوير ريلز', 'محتوى جذاب'], en: ['Reels filming', 'Content that grabs'] },
  { Icon: LuPenTool, ar: ['تصميمات جرافيك', 'بأفكار مبدعة'], en: ['Graphic design', 'Creative ideas'] },
  { Icon: LuFilm, ar: ['مونتاج وفيديوهات', 'بجودة عالية'], en: ['Editing and video', 'High quality'] },
  { Icon: LuMegaphone, ar: ['تصوير الإعلانات', 'بأسلوب احترافي'], en: ['Ad filming', 'Professional style'] },
];

export function Services({ isAr }: Pick<Props, 'isAr'>) {
  return (
    <Section id="services" label={isAr ? 'خدماتنا' : 'Our services'}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        {SERVICES.map(({ Icon, ar, en }, index) => {
          const [title, note] = isAr ? ar : en;
          return (
            <li
              key={title}
              className={`group flex flex-col items-center gap-3 rounded-2xl border border-border-default bg-gradient-to-b from-white to-bg-surface/60 p-4 text-center shadow-[var(--shadow-card)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] sm:p-5 ${
                index === SERVICES.length - 1 ? 'max-sm:col-span-2' : ''
              }`}
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-bg-surface text-brand-indigo transition-colors group-hover:bg-brand-indigo group-hover:text-white">
                <Icon aria-hidden="true" className="h-7 w-7" />
              </span>
              <span className="font-heading text-base font-bold text-text-primary">{title}</span>
              <span className="text-sm text-text-secondary">{note}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

const ABOUT_POINTS: Array<{ Icon: IconType; ar: string; en: string }> = [
  { Icon: LuShieldCheck, ar: 'جودة عالية', en: 'High quality' },
  { Icon: LuZap, ar: 'سرعة في التسليم', en: 'Fast delivery' },
  { Icon: LuUsers, ar: 'فريق عمل محترف', en: 'A professional team' },
  { Icon: LuHeadset, ar: 'دعم مستمر', en: 'Ongoing support' },
];

export function About({ isAr }: Pick<Props, 'isAr'>) {
  return (
    <Section id="about" label={isAr ? 'من نحن' : 'About us'}>
      <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <div className="flex flex-col gap-6">
          <p className="text-lg leading-8 text-text-secondary">
            {isAr
              ? 'لقطة هو استوديو إعلامي متكامل. نساعد المعلمين والمؤسسات على تقديم محتوى تعليمي وإعلامي احترافي بجودة عالية وبأحدث التقنيات.'
              : 'Lakta is a full media studio. We help teachers and organisations present professional educational and media content, in high quality and with the latest technology.'}
          </p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ABOUT_POINTS.map(({ Icon, ar, en }) => (
              <li key={ar} className="flex flex-col items-center gap-2 rounded-2xl border border-border-default bg-bg-elevated px-2 py-4 text-center">
                <Icon aria-hidden="true" className="h-7 w-7 text-brand-indigo" />
                <span className="text-sm font-semibold text-text-primary">{isAr ? ar : en}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          {/* A violet frame offset behind the photo, as in the design. */}
          <span aria-hidden="true" className="absolute inset-0 -translate-x-2 translate-y-2 rounded-[2rem] border-2 border-brand-indigo/60" />
          <div className="relative aspect-[505/222] overflow-hidden rounded-[2rem] shadow-[var(--shadow-lift)]">
            <Image
              src="/images/studio.webp"
              alt={isAr ? 'داخل استوديو لقطة: كاميرا وإضاءة ومكتب أمام شاشة بشعار لقطة' : 'Inside the Lakta studio: camera, lights and a desk in front of a screen with the Lakta logo'}
              fill
              sizes="(min-width: 1152px) 560px, (min-width: 1024px) 45vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

const WORKS: Array<{ src: string; ar: string; en: string }> = [
  { src: 'work-1', ar: 'كاميرا احترافية على حامل ثلاثي', en: 'A professional camera on a tripod' },
  { src: 'work-2', ar: 'مونتاج فيديو على الحاسوب', en: 'Video editing on a laptop' },
  { src: 'work-3', ar: 'شرح على سبورة ذكية', en: 'A lesson on a smart whiteboard' },
  { src: 'work-4', ar: 'استوديو لقطة من الداخل', en: 'Inside the Lakta studio' },
  { src: 'work-5', ar: 'إضاءة وكاميرات داخل الاستوديو', en: 'Lights and cameras in the studio' },
];

export function Works({ isAr }: Pick<Props, 'isAr'>) {
  return (
    <Section id="works" label={isAr ? 'أعمالنا' : 'Our work'}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-6 sm:gap-4 lg:grid-cols-5">
        {WORKS.map((work, index) => (
          <li
            key={work.src}
            className={`group relative overflow-hidden rounded-2xl border border-border-default shadow-[var(--shadow-card)] ${
              index === 0 ? 'col-span-2 aspect-[16/9] sm:aspect-[4/3]' : 'aspect-[4/3]'
            } ${index >= 3 ? 'sm:col-span-3' : 'sm:col-span-2'} lg:col-span-1`}
          >
            <Image
              src={`/images/${work.src}.jpg`}
              alt={isAr ? work.ar : work.en}
              fill
              sizes="(min-width: 1024px) 20vw, (min-width: 640px) 33vw, 50vw"
              className="object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}

const WHY: Array<{ Icon: IconType; ar: string; en: string }> = [
  { Icon: LuAward, ar: 'خبرة واحترافية', en: 'Experience and craft' },
  { Icon: LuTimer, ar: 'التزام بالمواعيد', en: 'On-time delivery' },
  { Icon: LuSettings, ar: 'معدات حديثة', en: 'Modern equipment' },
  { Icon: LuHeadset, ar: 'دعم فني دائم', en: 'Always-on support' },
];

export function WhyUs({ isAr }: Pick<Props, 'isAr'>) {
  return (
    <Section id="why" label={isAr ? 'ليه لقطة؟' : 'Why Lakta?'}>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {WHY.map(({ Icon, ar, en }) => (
          <li key={ar} className="flex flex-col items-center gap-3 rounded-2xl border border-border-default bg-bg-elevated p-5 text-center shadow-[var(--shadow-card)]">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-gradient text-white">
              <Icon aria-hidden="true" className="h-7 w-7" />
            </span>
            <span className="font-heading text-base font-bold text-text-primary">{isAr ? ar : en}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** The violet band: book, and (once the studio sets them) its accounts. */
export function ContactBand({ isAr, locale }: Props) {
  const hasAccounts = siteLinks().length > 0;
  const Arrow = isAr ? LuArrowUpLeft : LuArrowUpRight;

  return (
    <section id="contact" aria-labelledby="contact-title" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6 sm:py-14">
      <div className="relative overflow-hidden rounded-3xl bg-brand-gradient px-6 py-8 text-white shadow-[var(--shadow-lift)] sm:px-10 sm:py-10">
        <div aria-hidden="true" className="pointer-events-none absolute -end-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-2">
            <h2 id="contact-title" className="font-heading text-2xl font-black sm:text-3xl">
              {isAr ? 'احجز معانا الآن' : 'Book with us now'}
            </h2>
            <p className="max-w-[44ch] text-base text-white/90">
              {isAr ? 'اختار مواعيدك أونلاين وأكّد الحجز بعربون عبر إنستاباي.' : 'Pick your times online and confirm with an InstaPay deposit.'}
            </p>
          </div>

          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-8">
            <Link
              href={`/${locale}/book`}
              className="btn min-h-12 bg-white px-7 text-base text-brand-indigo hover:bg-bg-surface"
            >
              {isAr ? 'احجز الآن' : 'Book now'}
              <Arrow aria-hidden="true" className="h-5 w-5" />
            </Link>
            {hasAccounts && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-semibold text-white/90">{isAr ? 'تواصل معنا' : 'Contact us'}</p>
                <SocialLinks locale={locale} />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Wraps the price facts so the "Pricing" link of the bar has a place to go. */
export function Pricing({ isAr, children }: { isAr: boolean; children: ReactNode }) {
  return (
    <Section id="pricing" label={isAr ? 'الأسعار' : 'Pricing'}>
      {children}
    </Section>
  );
}
