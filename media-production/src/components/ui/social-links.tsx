import type { IconType } from 'react-icons';
import { FaFacebookF, FaInstagram, FaTiktok, FaWhatsapp, FaYoutube } from 'react-icons/fa6';
import { siteLinks, type SiteLink } from '@/lib/site-links';

const ICONS: Record<SiteLink['key'], { Icon: IconType; ar: string; en: string }> = {
  whatsapp: { Icon: FaWhatsapp, ar: 'واتساب', en: 'WhatsApp' },
  facebook: { Icon: FaFacebookF, ar: 'فيسبوك', en: 'Facebook' },
  youtube: { Icon: FaYoutube, ar: 'يوتيوب', en: 'YouTube' },
  instagram: { Icon: FaInstagram, ar: 'إنستجرام', en: 'Instagram' },
  tiktok: { Icon: FaTiktok, ar: 'تيك توك', en: 'TikTok' },
};

/** Round icon links to the studio's accounts. Draws nothing while none is set. */
export function SocialLinks({ locale, tone = 'light' }: { locale: string; tone?: 'light' | 'dark' }) {
  const links = siteLinks();
  if (links.length === 0) return null;

  return (
    <ul className="flex items-center gap-2.5">
      {links.map(({ key, href }) => {
        const { Icon, ar, en } = ICONS[key];
        return (
          <li key={key}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={locale === 'ar' ? ar : en}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-transform hover:-translate-y-0.5 ${
                tone === 'light'
                  ? 'bg-white text-brand-indigo hover:bg-bg-surface'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Icon aria-hidden="true" className="h-5 w-5" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
