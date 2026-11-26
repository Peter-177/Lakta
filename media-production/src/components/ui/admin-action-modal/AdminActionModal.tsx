'use client';
import { useState } from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';

export interface AdminBookingDetail {
  bookingRef: string;
  customerName: string;
  slotUtc: string;
  depositAmount: string;
}

export interface AdminActionModalLabels {
  confirmTitle: string;
  rejectTitle: string;
  confirmButton: string;
  rejectButton: string;
  cancelButton: string;
  rejectReasonLabel: string;
  rejectReasonPlaceholder: string;
  reasonRequired: string;
  proofViewerLabel: string;
}

interface AdminActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookingDetails: AdminBookingDetail;
  signedProofUrl: string;
  onConfirm: () => Promise<void>;
  onReject: (reason: string) => Promise<void>;
  isConfirming: boolean;
  isRejecting: boolean;
  locale: 'ar' | 'en';
  labels: AdminActionModalLabels;
}

function isImageUrl(url: string) {
  return /\.(jpe?g|png|webp)(\?|$)/i.test(url);
}

export function AdminActionModal({
  isOpen,
  onClose,
  bookingDetails,
  signedProofUrl,
  onConfirm,
  onReject,
  isConfirming,
  isRejecting,
  locale,
  labels,
}: AdminActionModalProps) {
  const [reason, setReason] = useState('');
  const [showReasonError, setShowReasonError] = useState(false);
  const [mode, setMode] = useState<'confirm' | 'reject' | null>(null);

  if (!isOpen) return null;

  const busy = isConfirming || isRejecting;

  const handleConfirm = async () => {
    setMode('confirm');
    await onConfirm();
    setMode(null);
  };

  const handleReject = async () => {
    if (!reason.trim()) {
      setShowReasonError(true);
      return;
    }
    setMode('reject');
    await onReject(reason.trim());
    setMode(null);
    setReason('');
    setShowReasonError(false);
  };

  const handleClose = () => {
    if (busy) return;
    setReason('');
    setShowReasonError(false);
    setMode(null);
    onClose();
  };

  const isImage = isImageUrl(signedProofUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') handleClose();
      }}
    >
      <div className="flex w-full max-w-2xl flex-col gap-4 rounded-2xl border border-border-default bg-bg-elevated p-4 shadow-2xl sm:p-6 max-h-[92vh] overflow-y-auto">

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
          <div>
            <h2 id="admin-modal-title" className="text-lg font-bold text-text-primary">
              {bookingDetails.bookingRef} — {bookingDetails.customerName}
            </h2>
            <p className="text-sm text-text-secondary">{bookingDetails.slotUtc}</p>
          </div>
          <p className="rounded-full border border-success/30 bg-success/10 px-3 py-1 text-sm font-bold text-success">
            {bookingDetails.depositAmount}
          </p>
        </div>

        {/* Proof viewer */}
        <div
          className="relative shrink-0 overflow-hidden rounded-xl border border-border-default bg-bg-base"
          style={{ minHeight: 220 }}
          aria-label={labels.proofViewerLabel}
        >
          {isImage ? (
            <TransformWrapper>
              <TransformComponent
                wrapperStyle={{ width: '100%', maxHeight: 320 }}
                contentStyle={{ width: '100%' }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={signedProofUrl}
                  alt={labels.proofViewerLabel}
                  className="w-full object-contain"
                  style={{ maxHeight: 320 }}
                />
              </TransformComponent>
            </TransformWrapper>
          ) : (
            <iframe
              src={signedProofUrl}
              title={labels.proofViewerLabel}
              className="h-72 w-full rounded-lg"
            />
          )}
        </div>

        {/* Reject reason textarea */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reject-reason" className="text-sm font-medium text-text-secondary">
            {labels.rejectReasonLabel}
          </label>
          <textarea
            id="reject-reason"
            value={reason}
            onChange={(e) => { setReason(e.target.value); setShowReasonError(false); }}
            placeholder={labels.rejectReasonPlaceholder}
            rows={2}
            maxLength={500}
            disabled={busy}
            className="w-full resize-none rounded-lg border border-border-default bg-bg-base px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-violet focus:outline-none disabled:opacity-50"
            dir="auto"
          />
          {showReasonError && (
            <p className="text-xs text-error" role="alert">{labels.reasonRequired}</p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            onClick={handleConfirm}
            disabled={busy}
            data-testid="confirm-button"
            className="flex-[2] rounded-xl bg-accent-magenta px-4 py-3 text-sm font-bold text-white shadow-lg shadow-accent-magenta/25 transition-colors hover:bg-cta-hover disabled:opacity-50"
          >
            {isConfirming ? '…' : labels.confirmButton}
          </button>
          <button
            onClick={handleReject}
            disabled={busy}
            data-testid="reject-button"
            className="flex-1 rounded-xl border border-error/50 px-4 py-3 text-sm font-semibold text-error transition-colors hover:bg-error/10 disabled:opacity-50"
          >
            {isRejecting ? '…' : labels.rejectButton}
          </button>
          <button
            onClick={handleClose}
            disabled={busy}
            data-testid="cancel-button"
            autoFocus
            className="rounded-xl px-5 py-3 text-sm font-semibold text-text-secondary transition-colors hover:bg-neutral-800 hover:text-text-primary disabled:opacity-50"
          >
            {labels.cancelButton}
          </button>
        </div>
      </div>
    </div>
  );
}
