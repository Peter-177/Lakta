'use client';

// AI-authored (Claude Code), reels orders (2026-12-18).
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProofUploader } from '@/components/ui/proof-uploader/ProofUploader';
import { MAX_REEL_NOTES } from '@/lib/packages';
import { submitReelOrder, type SubmitReelOrderError } from '@/lib/reels/actions';

const TEXT = {
  ar: {
    phone: 'رقم الموبايل',
    notes: 'تفاصيل الريل (اختياري)',
    notesHint: 'فكرة الريل، أو لينك الفيديو اللي هنعمل عليه المونتاج.',
    uploader: {
      dragDropTitle: 'ارفع صورة إيصال التحويل',
      acceptedFormats: 'JPG أو PNG أو WEBP',
      maxSize: 'بحد أقصى ١٠ ميجا',
      invalidType: 'الملف لازم يكون صورة JPG أو PNG أو WEBP.',
      tooLarge: 'الصورة أكبر من ١٠ ميجا.',
      empty: 'اختار صورة الإيصال الأول.',
    },
    errors: {
      NOT_AUTHENTICATED: 'سجّل دخولك الأول.',
      PACKAGE_NOT_FOUND: 'الباكدج ده مش متاح. ارجع لصفحة الباكدجات.',
      MISSING_PHONE: 'اكتب رقم موبايل صحيح.',
      NOTES_TOO_LONG: 'التفاصيل أطول من المسموح.',
      FILE_EMPTY: 'اختار صورة الإيصال الأول.',
      FILE_TOO_LARGE: 'الصورة أكبر من ١٠ ميجا.',
      INVALID_FILE_TYPE: 'الملف لازم يكون صورة JPG أو PNG أو WEBP.',
      ORDER_PENDING: 'عندك طلب ريلز لسه بيتراجع. استنى قرار الاستوديو الأول.',
      STORAGE_ERROR: 'الإيصال ما اترفعش. جرّب تاني.',
      INTERNAL: 'حصلت مشكلة، ومش متأكدين الطلب اتسجّل. افتح "حجوزاتي" قبل ما تبعت تاني.',
    },
  },
  en: {
    phone: 'Mobile number',
    notes: 'About the reel (optional)',
    notesHint: 'The idea of the reel, or a link to the video we will edit.',
    uploader: {
      dragDropTitle: 'Upload the transfer receipt',
      acceptedFormats: 'JPG, PNG or WEBP',
      maxSize: 'Up to 10 MB',
      invalidType: 'The file must be a JPG, PNG or WEBP image.',
      tooLarge: 'The image is larger than 10 MB.',
      empty: 'Choose the receipt image first.',
    },
    errors: {
      NOT_AUTHENTICATED: 'Sign in first.',
      PACKAGE_NOT_FOUND: 'This package is not available. Go back to the packages page.',
      MISSING_PHONE: 'Enter a valid mobile number.',
      NOTES_TOO_LONG: 'The details are too long.',
      FILE_EMPTY: 'Choose the receipt image first.',
      FILE_TOO_LARGE: 'The image is larger than 10 MB.',
      INVALID_FILE_TYPE: 'The file must be a JPG, PNG or WEBP image.',
      ORDER_PENDING: 'You have a reels order under review. Wait for the studio’s decision first.',
      STORAGE_ERROR: 'The receipt was not uploaded. Try again.',
      INTERNAL: 'Something went wrong and the order may or may not be saved. Open "My Bookings" before sending again.',
    },
  },
} satisfies Record<'ar' | 'en', { errors: Record<SubmitReelOrderError, string> } & Record<string, unknown>>;

/** Phone, an optional note and the receipt: the order is sent with the receipt. */
export function ReelOrderForm({
  locale,
  packageCode,
  knownPhone,
}: {
  locale: 'ar' | 'en';
  packageCode: string;
  /** The account's phone, when it has one. */
  knownPhone: string | null;
}) {
  const t = TEXT[locale];
  const router = useRouter();
  const phoneId = useId();
  const notesId = useId();
  const hintId = useId();
  const [phone, setPhone] = useState(knownPhone ?? '');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function send(receipt: File) {
    setError(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append('package', packageCode);
      form.append('phone', phone.trim());
      form.append('notes', notes);
      form.append('locale', locale);
      form.append('file', receipt);
      const result = await submitReelOrder(form);
      if (result.ok) {
        setDone(true);
        router.push(`/${locale}/bookings`);
        router.refresh();
      } else {
        setError(t.errors[result.error]);
      }
    } catch {
      setError(t.errors.INTERNAL);
    } finally {
      setBusy(false);
    }
  }

  const field =
    'w-full rounded-xl border border-border-default bg-bg-elevated px-4 py-3 text-text-primary shadow-card focus:border-accent-violet focus:outline-none';

  return (
    <div className="flex flex-col gap-5">
      <div>
        <label htmlFor={phoneId} className="mb-1 block text-sm font-semibold text-text-primary">
          {t.phone}
        </label>
        <input
          id={phoneId}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          maxLength={20}
          value={phone}
          disabled={busy || done}
          onChange={(e) => setPhone(e.target.value)}
          className={`${field} font-mono`}
        />
      </div>
      <div>
        <label htmlFor={notesId} className="mb-1 block text-sm font-semibold text-text-primary">
          {t.notes}
        </label>
        <textarea
          id={notesId}
          rows={3}
          dir="auto"
          maxLength={MAX_REEL_NOTES}
          value={notes}
          disabled={busy || done}
          aria-describedby={hintId}
          onChange={(e) => setNotes(e.target.value)}
          className={field}
        />
        <p id={hintId} className="mt-1 text-xs text-text-muted">
          {t.notesHint}
        </p>
      </div>
      <ProofUploader
        onFileSelected={(selected) => {
          setFile(selected);
          setError(null);
        }}
        onUpload={send}
        isUploading={busy}
        uploadError={error}
        uploadSuccess={done}
        selectedFile={file}
        locale={locale}
        labels={t.uploader}
      />
    </div>
  );
}
