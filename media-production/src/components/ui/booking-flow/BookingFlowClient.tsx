'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/use-auth';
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
  /** Booking an hours package (its whole price is paid by InstaPay). */
  packageCode?: string;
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
  packageCode,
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
  const { isSignedIn } = useAuth();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [existingBookingId, setExistingBookingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [balanceBusy, setBalanceBusy] = useState(false);

  if (!isSignedIn) {
    const returnUrl = encodeURIComponent(
      typeof window !== 'undefined' ? window.location.href : '/',
    );
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-border-default bg-bg-elevated shadow-card p-4">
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
          className="btn btn-primary"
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
        ...(packageCode ? { packageCode } : {}),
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
        PACKAGE_HOURS_MISMATCH: isAr ? 'عدد الساعات لازم يساوي ساعات الباكدج.' : 'Choose exactly the hours of the package.',
        PACKAGE_NOT_FOUND: isAr ? 'الباكدج ده مش متاح. ارجع لصفحة الباكدجات.' : 'This package is not available. Go back to the packages page.',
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
            className="btn btn-primary flex-1"
          >
            {labels.viewExisting}
          </button>
          <button
            onClick={onClose}
            className="btn btn-secondary flex-1"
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
          className="min-h-11 rounded-xl border border-border-default bg-bg-elevated shadow-card px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-violet focus:outline-none"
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
        className="btn btn-primary min-h-12"
      >
        {isPending ? '…' : labels.phoneSubmit}
      </button>
    </form>
  );
}
