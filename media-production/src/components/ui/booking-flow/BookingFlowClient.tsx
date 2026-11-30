'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { createBooking } from '@/lib/booking/create-booking';

interface Labels {
  book: string;
  phoneLabel: string;
  phonePlaceholder: string;
  phoneSubmit: string;
  conflict: string;
  existing: string;
  viewExisting: string;
  errorGeneric: string;
}

interface BookingFlowClientProps {
  hourStartsUtc: string[];
  studioId: string;
  locale: 'ar' | 'en';
  labels: Labels;
  onClose: () => void;
  /** Another customer took one of the selected hours. */
  onConflict: () => void;
  /** Called just before leaving for the sign-in page. */
  onSignIn: () => void;
  /** Called once the booking is created. */
  onBooked: () => void;
  signInUrl: string;
  /** The wallet's way of paying (009). It shares the phone field. */
  balanceOption?: (state: {
    phone: string;
    disabled: boolean;
    onBusyChange: (busy: boolean) => void;
  }) => ReactNode;
}

export function BookingFlowClient({
  hourStartsUtc,
  studioId,
  locale,
  labels,
  onClose,
  onConflict,
  onSignIn,
  onBooked,
  signInUrl,
  balanceOption,
}: BookingFlowClientProps) {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [existingBookingId, setExistingBookingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [balanceBusy, setBalanceBusy] = useState(false);

  // Right after returning from sign-in, do not ask to sign in again while Clerk loads.
  if (!isLoaded) {
    return (
      <p role="status" className="py-3 text-center text-sm text-text-muted">
        {locale === 'ar' ? 'جارٍ التحقق من تسجيل الدخول…' : 'Checking your sign-in…'}
      </p>
    );
  }

  if (!isSignedIn) {
    const returnUrl = encodeURIComponent(
      typeof window !== 'undefined' ? window.location.href : '/',
    );
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-border-default bg-bg-elevated p-4">
        <p className="text-sm text-text-secondary">
          {locale === 'ar'
            ? 'يرجى تسجيل الدخول أولاً لتأكيد الحجز وتخصيص الموعد لك.'
            : 'Please sign in to complete your reservation and secure this slot.'}
        </p>
        <button
          type="button"
          onClick={() => {
            onSignIn();
            router.push(`${signInUrl}?redirect_url=${returnUrl}`);
          }}
          className="rounded-xl bg-accent-magenta px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 hover:bg-cta-hover transition-all"
        >
          {locale === 'ar' ? 'تسجيل الدخول للمتابعة' : 'Sign in to continue'}
        </button>
      </div>
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setExistingBookingId(null);
    startTransition(async () => {
      const result = await createBooking({
        studioId,
        hourStartsUtc,
        phoneNumber: phone.trim() || undefined,
        locale,
      });

      if (result.ok) {
        router.push(`/${locale}/booking/${result.bookingId}/checkout`);
        onBooked();
        return;
      }

      if (result.error === 'SLOT_CONFLICT') {
        onConflict();
        return;
      }

      if (result.error === 'EXISTING_PENDING_BOOKING' && result.existingBookingId) {
        setExistingBookingId(result.existingBookingId);
        return;
      }

      const isAr = locale === 'ar';
      const messages: Partial<Record<typeof result.error, string>> = {
        MISSING_PHONE: isAr ? 'اكتب رقم موبايل صحيح.' : 'Enter a valid phone number.',
        SLOT_IN_PAST: isAr
          ? 'فيه ساعة من اختيارك بدأت بالفعل. حدّث الصفحة واختار تاني.'
          : 'One of your hours has already started. Refresh and choose again.',
        SESSION_TOO_SHORT: isAr ? 'أقل مدة لكل ميعاد ساعتين.' : 'Each session must be at least 2 hours.',
        TOO_MANY_HOURS: isAr ? 'عدد الساعات أكبر من المسموح للطلب الواحد.' : 'Too many hours for one order.',
      };
      setError(messages[result.error] ?? labels.errorGeneric);
    });
  }

  if (existingBookingId) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-secondary">{labels.existing}</p>
        <div className="flex gap-3">
          <button
            onClick={() => router.push(`/${locale}/booking/${existingBookingId}/checkout`)}
            className="flex-1 rounded-xl bg-accent-magenta px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 hover:bg-cta-hover transition-all"
          >
            {labels.viewExisting}
          </button>
          <button
            onClick={onClose}
            className="flex-1 rounded-xl border border-border-default px-4 py-2.5 text-sm text-text-secondary hover:border-accent-violet/60 transition-colors"
          >
            ✕
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="rounded-xl border border-error/40 bg-error/10 px-3 py-2 text-sm text-error">
          {error}
        </p>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-text-secondary">{labels.phoneLabel}</span>
        <input
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder={labels.phonePlaceholder}
          className="rounded-xl border border-border-default bg-bg-elevated px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-violet focus:outline-none"
        />
        <span className="text-xs text-text-muted">
          {locale === 'ar'
            ? 'يُستخدم رقم الهاتف للتواصل معك ولتأكيد إيصال إنستاباي'
            : 'Used for session coordination and InstaPay verification'}
        </span>
      </label>
      {balanceOption?.({ phone, disabled: isPending, onBusyChange: setBalanceBusy })}
      <button
        type="submit"
        disabled={isPending || balanceBusy}
        className="rounded-xl bg-accent-magenta px-5 py-3 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 hover:bg-cta-hover active:scale-[0.98] transition-all disabled:opacity-50"
      >
        {isPending ? '…' : labels.phoneSubmit}
      </button>
    </form>
  );
}
