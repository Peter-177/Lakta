'use client';

// AI-authored (Claude Code), admin alerts (2026-12-18).
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LuBell } from 'react-icons/lu';
import { getAdminAlerts, type AdminAlerts } from '@/lib/admin/alerts';

/** How often an open admin page asks again. */
export const ALERTS_POLL_MS = 60_000;

const waiting = (a: AdminAlerts) => a.receipts + a.topUps + a.reels;
const digits = (n: number, isAr: boolean) => n.toLocaleString(isAr ? 'ar-EG' : 'en-US');

/** Two short rising tones, made in the browser (no sound file). */
function chime(ctx: AudioContext) {
  const t = ctx.currentTime;
  [880, 1320].forEach((freq, i) => {
    const at = t + i * 0.18;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.45);
  });
}

/** The bell of the admin bar: what waits for a decision, kept fresh while the page is open. */
export function AdminAlertsBell({ locale, initial }: { locale: 'ar' | 'en'; initial: AdminAlerts }) {
  const isAr = locale === 'ar';
  const [alerts, setAlerts] = useState(initial);
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const last = useRef(waiting(initial));
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const total = waiting(alerts);

  // Close the panel when the page changes.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    const read = () => setPermission('Notification' in window ? Notification.permission : 'unsupported');
    const first = setTimeout(read, 0);
    return () => clearTimeout(first);
  }, []);

  // Browsers play sound only after the person has clicked or typed on the page, so the
  // sound is switched on at their first click or key and kept for the chime.
  const sound = useRef<AudioContext | null>(null);
  useEffect(() => {
    const unlock = () => {
      if (!('AudioContext' in window)) return;
      sound.current ??= new AudioContext();
      void sound.current.resume().catch(() => {});
    };
    document.addEventListener('pointerdown', unlock);
    document.addEventListener('keydown', unlock);
    return () => {
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
      void sound.current?.close().catch(() => {});
      sound.current = null;
    };
  }, []);

  useEffect(() => {
    async function refresh() {
      const next = await getAdminAlerts().catch(() => null);
      if (!next) return;
      const now = waiting(next);
      if (now > last.current && sound.current?.state === 'running') chime(sound.current);
      if (now > last.current && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(isAr ? 'لقطة: طلب جديد' : 'Lakta: something new', {
          body: isAr ? `فيه ${digits(now, true)} مستني قرارك.` : `${now} waiting for your decision.`,
          tag: 'lakta-admin',
        });
      }
      last.current = now;
      setAlerts(next);
    }
    const timer = setInterval(refresh, ALERTS_POLL_MS);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [isAr]);

  // The tab's title shows the number too, so a tab in the background still tells.
  useEffect(() => {
    const plain = document.title.replace(/^\(\d+\) /, '');
    document.title = total > 0 ? `(${total}) ${plain}` : plain;
  }, [total, pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const rows = [
    { n: alerts.receipts, href: `/${locale}/admin`, label: isAr ? 'إيصالات حجز منتظرة المراجعة' : 'Booking receipts to review' },
    { n: alerts.reels, href: `/${locale}/admin/reels`, label: isAr ? 'طلبات ريلز منتظرة' : 'Reels orders to review' },
    { n: alerts.topUps, href: `/${locale}/admin/top-ups`, label: isAr ? 'طلبات شحن رصيد' : 'Top-up requests' },
    { n: alerts.awaitingPayment, href: `/${locale}/admin/dashboard`, label: isAr ? 'حجوزات لسه مستنية الدفع' : 'Bookings not paid yet' },
  ];

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="admin-alerts"
        aria-label={
          isAr
            ? `التنبيهات${total > 0 ? `، ${digits(total, true)} مستني قرارك` : ''}`
            : `Alerts${total > 0 ? `, ${total} waiting` : ''}`
        }
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-border-default bg-bg-elevated text-text-primary transition-colors hover:border-accent-violet"
      >
        <LuBell aria-hidden="true" className="h-5 w-5" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-red px-1 text-xs font-bold text-white"
          >
            {digits(total, isAr)}
          </span>
        )}
      </button>

      {open && (
        <div
          id="admin-alerts"
          className="absolute end-0 top-full z-50 mt-2 w-72 rounded-2xl border border-border-default bg-bg-elevated p-2 shadow-[var(--shadow-lift)]"
        >
          <ul className="flex flex-col">
            {rows.map((row) => (
              <li key={row.href + row.label}>
                <Link
                  href={row.href}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 text-sm text-text-primary hover:bg-bg-surface"
                >
                  <span>{row.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                      row.n > 0 ? 'bg-brand-red text-white' : 'bg-bg-surface text-text-muted'
                    }`}
                  >
                    {digits(row.n, isAr)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {permission === 'default' && (
            <button
              type="button"
              onClick={async () => setPermission(await Notification.requestPermission())}
              className="mt-1 min-h-11 w-full rounded-xl px-3 text-start text-sm font-semibold text-accent-violet hover:bg-accent-violet/10"
            >
              {isAr ? 'نبّهني على الجهاز لما يجي طلب جديد' : 'Alert me on this device when something new comes'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
