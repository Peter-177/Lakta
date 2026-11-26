'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProofUploader } from '@/components/ui/proof-uploader/ProofUploader';
import { uploadPaymentProof } from '@/lib/booking/upload-proof';

interface ProofUploadFormProps {
  bookingId: string;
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

export function ProofUploadForm({ bookingId, locale, labels }: ProofUploadFormProps) {
  const router = useRouter();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  const handleFileSelected = (file: File | null) => {
    setSelectedFile(file);
    setUploadError(null);
  };

  const handleUpload = async (file: File) => {
    setIsUploading(true);
    setUploadError(null);

    try {
      const formData = new FormData();
      formData.append('bookingId', bookingId);
      formData.append('file', file);

      const result = await uploadPaymentProof(formData);

      if (!result.ok) {
        const errorKeyMap: Record<string, string> = {
          INVALID_FILE_TYPE: labels.invalidType,
          FILE_TOO_LARGE: labels.tooLarge,
          FILE_EMPTY: labels.empty,
          HOLD_EXPIRED:
            locale === 'ar'
              ? 'انتهت صلاحية الحجز. يرجى حجز موعد جديد.'
              : 'Your booking reservation has expired.',
          BOOKING_NOT_AWAITING_PAYMENT:
            locale === 'ar'
              ? 'الحجز ليس في حالة انتظار الدفع.'
              : 'Booking is not awaiting payment.',
          NOT_AUTHORIZED:
            locale === 'ar'
              ? 'غير مصرح لك برفع إثبات لهذا الحجز.'
              : 'Not authorized to upload proof for this booking.',
          STORAGE_ERROR:
            locale === 'ar'
              ? 'حدث خطأ أثناء تخزين الملف. يرجى المحاولة مرة أخرى.'
              : 'Error storing file. Please try again.',
          INTERNAL:
            locale === 'ar'
              ? 'حدث خطأ في الخادم. يرجى المحاولة لاحقاً.'
              : 'Server error. Please try again later.',
        };

        setUploadError(errorKeyMap[result.error] ?? (locale === 'ar' ? 'فشل الرفع' : 'Upload failed'));
        return;
      }

      setUploadSuccess(true);
      router.push(`/${locale}/booking/${bookingId}/submitted`);
      router.refresh();
    } catch (err) {
      setUploadError(
        locale === 'ar'
          ? 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.'
          : 'An unexpected error occurred. Please try again.',
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <ProofUploader
      onFileSelected={handleFileSelected}
      onUpload={handleUpload}
      isUploading={isUploading}
      uploadError={uploadError}
      uploadSuccess={uploadSuccess}
      selectedFile={selectedFile}
      locale={locale}
      labels={labels}
    />
  );
}
