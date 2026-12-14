import React, { useEffect, useState } from 'react';
import { AlertTriangle, XCircle } from 'lucide-react';

interface CircularUploadProgressProps {
  progress: number;
  label?: string;
  warningText?: string;
  onConfirmCancel?: () => void;
  blocking?: boolean;
}

export const UPLOAD_DO_NOT_CLOSE_WARNING =
  'Please do not refresh or close this page until the upload is complete.';

/**
 * Guards the browser tab against accidental refresh or close while an upload is running.
 */
export function useUploadBeforeUnload(isUploading: boolean): void {
  useEffect(() => {
    if (!isUploading) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = UPLOAD_DO_NOT_CLOSE_WARNING;
      return UPLOAD_DO_NOT_CLOSE_WARNING;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isUploading]);
}

/**
 * Circular loading spinner + determinate percentage progress ring with warning banner,
 * full-screen interaction lock, and cancel confirmation prompt.
 */
export const CircularUploadProgress: React.FC<CircularUploadProgressProps> = ({
  progress,
  label = 'Uploading securely to Google Drive...',
  warningText = UPLOAD_DO_NOT_CLOSE_WARNING,
  onConfirmCancel,
  blocking = true
}) => {
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  useEffect(() => {
    if (!blocking || !onConfirmCancel) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setConfirmingCancel(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [blocking, onConfirmCancel]);

  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const size = 84;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  const card = (
    <div
      className={
        blocking
          ? 'bg-white border border-[#E5E7EB] rounded-sm max-w-sm w-full p-5 shadow-2xl space-y-4'
          : 'p-3.5 bg-[#F9FAFB] border border-[#E5E7EB] rounded-sm space-y-3'
      }
      role="status"
      aria-live="polite"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-col items-center text-center gap-3">
        <div className="relative w-[84px] h-[84px] shrink-0 flex items-center justify-center">
          {/* Outer continuous circular loading animation */}
          <div
            className="absolute inset-0 rounded-full border-2 border-red-100 border-t-[#C62828] animate-spin"
            aria-hidden="true"
          />
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="-rotate-90"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#E5E7EB"
              strokeWidth={strokeWidth}
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#C62828"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-200"
            />
          </svg>
          <span className="absolute text-sm font-bold text-[#222222]">
            {clamped}%
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold text-[#222222]">{label}</p>
          <p className="text-[11px] text-[#6B7280]">
            {clamped >= 100
              ? 'Finalizing upload...'
              : `Upload progress: ${clamped}%`}
          </p>
        </div>
      </div>

      <div className="p-2.5 bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-semibold rounded-xs flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <span>{warningText}</span>
      </div>

      {onConfirmCancel && (
        confirmingCancel ? (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xs space-y-2.5">
            <p className="text-xs font-semibold text-[#991B1B]">
              Are you sure you want to cancel this upload? Any partial progress will be lost.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingCancel(false)}
                className="px-3 py-1.5 bg-white border border-[#E5E7EB] text-xs font-medium text-[#222222] rounded-sm hover:bg-gray-50"
              >
                Continue Upload
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingCancel(false);
                  onConfirmCancel();
                }}
                className="px-3 py-1.5 bg-[#C62828] hover:bg-[#B71C1C] text-white text-xs font-semibold rounded-sm"
              >
                Yes, Cancel Upload
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E7EB] text-xs font-semibold text-[#4B5563] hover:text-[#C62828] hover:border-[#C62828] rounded-sm transition-colors"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Cancel Upload</span>
            </button>
          </div>
        )
      )}
    </div>
  );

  if (!blocking) {
    return card;
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
      aria-modal="true"
      role="dialog"
    >
      {card}
    </div>
  );
};
