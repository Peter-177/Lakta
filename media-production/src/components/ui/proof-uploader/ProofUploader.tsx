'use client';
import { useCallback } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';

const ACCEPTED_MIME = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};
const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

interface ProofUploaderProps {
  /** null clears the selection. */
  onFileSelected: (file: File | null) => void;
  onUpload: (file: File) => Promise<void>;
  isUploading: boolean;
  uploadError: string | null;
  uploadSuccess: boolean;
  selectedFile: File | null;
  locale: 'ar' | 'en';
  labels: {
    dragDropTitle: string;
    acceptedFormats: string;
    maxSize: string;
    invalidType: string;
    tooLarge: string;
    empty: string;
  };
}

function fileSizeLabel(bytes: number, locale: 'ar' | 'en'): string {
  const isKb = bytes < 1024 * 1024;
  const value = isKb ? Math.max(1, Math.round(bytes / 1024)) : Number((bytes / 1024 / 1024).toFixed(1));
  const unit = locale === 'ar' ? (isKb ? 'ك.ب' : 'م.ب') : isKb ? 'KB' : 'MB';
  return `${value.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US')} ${unit}`;
}

export function ProofUploader({
  onFileSelected,
  onUpload,
  isUploading,
  uploadError,
  uploadSuccess,
  selectedFile,
  locale,
  labels,
}: ProofUploaderProps) {
  const isAr = locale === 'ar';
  const onDrop = useCallback(
    (accepted: File[], rejected: FileRejection[]) => {
      // A refused file also clears the old one, so it cannot be uploaded by mistake.
      if (rejected.length > 0) onFileSelected(null);
      else if (accepted[0]) onFileSelected(accepted[0]);
    },
    [onFileSelected]
  );

  const { getRootProps, getInputProps, isDragActive, fileRejections, open } = useDropzone({
    onDrop,
    accept: ACCEPTED_MIME,
    maxSize: MAX_SIZE_BYTES,
    multiple: false,
    disabled: isUploading,
  });

  // Shows the chosen image from memory; the object URL is released with the element.
  const showPreview = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image || !selectedFile || typeof URL.createObjectURL !== 'function') return;
      const url = URL.createObjectURL(selectedFile);
      image.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [selectedFile],
  );

  const tooLargeError = fileRejections.some((r) =>
    r.errors.some((e) => e.code === 'file-too-large')
  );
  const invalidTypeError = fileRejections.some((r) =>
    r.errors.some((e) => e.code === 'file-invalid-type')
  );

  if (uploadSuccess) {
    return (
      <div
        className="flex flex-col items-center gap-3 rounded-2xl border border-success/40 bg-success/10 p-8 text-center"
        data-testid="proof-uploader-success"
      >
        <span className="text-success text-4xl" role="img" aria-label="success">✓</span>
        <p className="text-success font-semibold">{isAr ? 'تم الرفع بنجاح' : 'Upload successful'}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* The dropzone stays mounted so a different file can be dropped onto it. */}
      <div
        {...getRootProps()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed text-center transition-colors focus-visible:outline-2 focus-visible:outline-accent-violet ${
          selectedFile ? 'p-3' : 'px-6 py-12'
        } ${
          isDragActive
            ? 'border-accent-violet bg-accent-violet/10'
            : 'border-border-default hover:border-accent-violet/60 hover:bg-accent-violet/5'
        }`}
        data-testid="proof-uploader-dropzone"
      >
        <input {...getInputProps()} data-testid="proof-uploader-input" aria-label={labels.dragDropTitle} />
        {selectedFile ? (
          // A local preview of the customer's own file.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={showPreview}
            alt={isAr ? 'معاينة الإيصال المختار' : 'Preview of the chosen receipt'}
            className="mx-auto max-h-96 w-full rounded-xl object-contain"
          />
        ) : (
          <>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="mx-auto mb-3 h-10 w-10 text-accent-violet">
              <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 16.500V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="font-semibold text-text-primary">{labels.dragDropTitle}</p>
            <p className="mt-1 text-sm text-text-secondary">
              {isAr ? 'اضغط لاختيار صورة، أو اسحبها هنا' : 'Click to choose an image, or drag it here'}
            </p>
            <p className="mt-3 text-xs text-text-muted">{labels.acceptedFormats}</p>
            <p className="text-xs text-text-muted">{labels.maxSize}</p>
          </>
        )}
      </div>

      {/* Client-side validation errors */}
      {invalidTypeError && (
        <p className="rounded-xl border border-error/40 bg-error/10 px-4 py-2.5 text-sm text-error" role="alert" data-testid="error-invalid-type">
          {labels.invalidType}
        </p>
      )}
      {tooLargeError && (
        <p className="rounded-xl border border-error/40 bg-error/10 px-4 py-2.5 text-sm text-error" role="alert" data-testid="error-too-large">
          {labels.tooLarge}
        </p>
      )}

      {/* Server / upload error */}
      {uploadError && (
        <p className="rounded-xl border border-error/40 bg-error/10 px-4 py-2.5 text-sm text-error" role="alert" data-testid="error-upload">
          {uploadError}
        </p>
      )}

      {selectedFile && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-base/80 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p dir="auto" className="truncate text-sm font-medium text-text-primary">{selectedFile.name}</p>
              <p className="text-xs text-text-muted">{fileSizeLabel(selectedFile.size, locale)}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={open}
                disabled={isUploading}
                className="rounded-full border border-border-default px-4 py-1.5 text-xs font-semibold text-text-primary hover:border-accent-violet disabled:opacity-40"
              >
                {isAr ? 'تغيير' : 'Change'}
              </button>
              <button
                type="button"
                onClick={() => onFileSelected(null)}
                disabled={isUploading}
                className="rounded-full px-3 py-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-40"
              >
                {isAr ? 'إزالة' : 'Remove'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onUpload(selectedFile)}
            disabled={isUploading}
            aria-busy={isUploading}
            className="flex items-center justify-center gap-2 rounded-full bg-accent-magenta px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 transition-colors hover:bg-cta-hover disabled:cursor-wait disabled:opacity-60"
            data-testid="upload-button"
          >
            {isUploading && (
              <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            )}
            {isUploading
              ? isAr ? 'جارٍ الرفع...' : 'Uploading...'
              : isAr ? 'رفع' : 'Upload'}
          </button>
        </>
      )}
    </div>
  );
}
