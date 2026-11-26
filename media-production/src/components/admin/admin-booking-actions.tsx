'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminActionModal, type AdminActionModalLabels } from '@/components/ui/admin-action-modal/AdminActionModal';
import { confirmBooking } from '@/lib/admin/confirm-booking';
import { rejectBooking } from '@/lib/admin/reject-booking';

interface AdminBookingActionsProps {
  bookingId: string;
  currentProofId: string;
  signedProofUrl: string | null;
  bookingRef: string;
  customerName: string;
  sessionLabel: string;
  depositLabel: string;
  locale: 'ar' | 'en';
  labels: AdminActionModalLabels & {
    confirmTitle: string;
    rejectTitle: string;
  };
}

export function AdminBookingActions({
  bookingId,
  currentProofId,
  signedProofUrl,
  bookingRef,
  customerName,
  sessionLabel,
  depositLabel,
  locale,
  labels,
}: AdminBookingActionsProps) {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const isAr = locale === 'ar';

  // The modal covers the page, so close it to show why the decision was refused.
  function showError(message: string) {
    setModalOpen(false);
    setActionError(message);
  }

  function decisionError(code: string, fallback: string): string {
    const messages: Record<string, string> = {
      ALREADY_DECIDED: isAr
        ? 'تمت معالجة هذا الحجز بالفعل بواسطة مسؤول آخر.'
        : 'Booking was already processed by another administrator.',
      STALE_STATE: isAr
        ? 'تغيرت حالة الحجز أو تم رفع إيصال أحدث. حدّث الصفحة وراجعه.'
        : 'The booking or its receipt has changed. Refresh and review it again.',
      SESSION_ALREADY_STARTED: isAr
        ? 'موعد الجلسة بدأ، ولم يعد الرفض متاحاً. يمكنك التأكيد فقط.'
        : 'The session has started, so rejecting is no longer possible. You can only confirm.',
      REASON_REQUIRED: isAr ? 'سبب الرفض مطلوب.' : 'Rejection reason is required.',
      NOT_AUTHORIZED: isAr ? 'غير مصرح لك بهذا الإجراء.' : 'Not authorized.',
    };
    return messages[code] ?? fallback;
  }

  const handleConfirm = async () => {
    setIsConfirming(true);
    setActionError(null);
    try {
      const result = await confirmBooking({
        bookingId,
        expectedProofId: currentProofId,
      });

      if (!result.ok) {
        showError(decisionError(result.error, isAr ? 'حدث خطأ أثناء التأكيد.' : 'Error confirming booking.'));
        return;
      }

      setModalOpen(false);
      router.refresh();
    } catch {
      showError(isAr ? 'حدث خطأ غير متوقع.' : 'Unexpected error.');
    } finally {
      setIsConfirming(false);
    }
  };

  const handleReject = async (reason: string) => {
    setIsRejecting(true);
    setActionError(null);
    try {
      const result = await rejectBooking({
        bookingId,
        expectedProofId: currentProofId,
        reason,
      });

      if (!result.ok) {
        showError(decisionError(result.error, isAr ? 'حدث خطأ أثناء الرفض.' : 'Error rejecting booking.'));
        return;
      }

      setModalOpen(false);
      router.refresh();
    } catch {
      showError(isAr ? 'حدث خطأ غير متوقع.' : 'Unexpected error.');
    } finally {
      setIsRejecting(false);
    }
  };

  if (!signedProofUrl) {
    return (
      <div className="mb-6 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
        {isAr ? 'لم يتم رفع إثبات دفع بعد' : 'No payment proof uploaded yet'}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {actionError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-error/40 bg-error/10 px-4 py-2.5 text-sm text-error">
          <span>{actionError}</span>
          <button
            type="button"
            className="shrink-0 font-semibold underline"
            onClick={() => {
              setActionError(null);
              router.refresh();
            }}
          >
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      )}

      <button
        onClick={() => {
          setActionError(null);
          setModalOpen(true);
        }}
        className="w-full rounded-xl bg-accent-magenta px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 transition-colors hover:bg-cta-hover"
      >
        {isAr ? 'مراجعة الإيصال واتخاذ القرار' : 'Review receipt and decide'}
      </button>

      <AdminActionModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        bookingDetails={{
          bookingRef,
          customerName,
          slotUtc: sessionLabel,
          depositAmount: depositLabel,
        }}
        signedProofUrl={signedProofUrl}
        onConfirm={handleConfirm}
        onReject={handleReject}
        isConfirming={isConfirming}
        isRejecting={isRejecting}
        locale={locale}
        labels={labels}
      />
    </div>
  );
}
