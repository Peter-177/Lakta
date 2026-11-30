'use client';

// AI-authored (Claude Code), feature 009.
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProofUploader } from '@/components/ui/proof-uploader/ProofUploader';
import { submitTopUp, type SubmitTopUpError } from '@/lib/wallet/submit-top-up';
import { normalizeDigits } from '@/lib/i18n/normalize-digits';

export interface TopUpFormLabels {
  amountLabel: string;
  amountHint: string;
  invalidAmount: string;
  notSignedIn: string;
  storage: string;
  /** The wallet is closed: no money should be sent. */
  closed: string;
  /** Used when the request may or may not have been saved. */
  internal: string;
  uploader: {
    dragDropTitle: string;
    acceptedFormats: string;
    maxSize: string;
    invalidType: string;
    tooLarge: string;
    empty: string;
  };
}

/** The amount the customer says they sent, and the receipt that shows it. */
export function TopUpForm({ locale, labels }: { locale: 'ar' | 'en'; labels: TopUpFormLabels }) {
  const router = useRouter();
  const amountId = useId();
  const hintId = useId();
  const [amount, setAmount] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  const messages: Record<Exclude<SubmitTopUpError, 'TOPUP_PENDING'>, string> = {
    NOT_AVAILABLE: labels.closed,
    NOT_AUTHENTICATED: labels.notSignedIn,
    INVALID_AMOUNT: labels.invalidAmount,
    FILE_EMPTY: labels.uploader.empty,
    FILE_TOO_LARGE: labels.uploader.tooLarge,
    INVALID_FILE_TYPE: labels.uploader.invalidType,
    STORAGE_ERROR: labels.storage,
    INTERNAL: labels.internal,
  };

  const showBalance = () => {
    router.push(`/${locale}/wallet`);
    router.refresh();
  };

  const send = async (file: File) => {
    setUploadError(null);
    // The server checks again. This only saves a wasted upload.
    const digits = normalizeDigits(amount).trim();
    if (!/^\d{1,7}$/.test(digits) || Number(digits) < 1) {
      setUploadError(labels.invalidAmount);
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('amount', digits);
      formData.append('locale', locale);
      formData.append('file', file);
      const result = await submitTopUp(formData);

      if (result.ok) {
        setUploadSuccess(true);
        showBalance();
      } else if (result.error === 'TOPUP_PENDING') {
        // The balance page shows the request that is already waiting.
        showBalance();
      } else {
        setUploadError(messages[result.error]);
      }
    } catch {
      setUploadError(labels.internal);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <label htmlFor={amountId} className="mb-1 block text-sm font-semibold text-text-primary">
          {labels.amountLabel}
        </label>
        <input
          id={amountId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          dir="ltr"
          maxLength={7}
          value={amount}
          disabled={isUploading || uploadSuccess}
          aria-describedby={hintId}
          onChange={(e) => {
            setAmount(e.target.value);
            setUploadError(null);
          }}
          className="w-full rounded-xl border border-border-default bg-bg-surface px-4 py-3 font-mono text-xl font-bold text-text-primary focus:border-accent-violet focus:outline-none"
        />
        <p id={hintId} className="mt-1 text-xs text-text-muted">
          {labels.amountHint}
        </p>
      </div>

      <ProofUploader
        onFileSelected={(file) => {
          setSelectedFile(file);
          setUploadError(null);
        }}
        onUpload={send}
        isUploading={isUploading}
        uploadError={uploadError}
        uploadSuccess={uploadSuccess}
        selectedFile={selectedFile}
        locale={locale}
        labels={labels.uploader}
      />
    </div>
  );
}
