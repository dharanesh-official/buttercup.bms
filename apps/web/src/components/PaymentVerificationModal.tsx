import React from 'react';
import { CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';

export interface PaymentVerificationModalState {
  phase: 'checking' | 'success' | 'error';
  eventName?: string;
  message: string;
}

interface PaymentVerificationModalProps {
  state: PaymentVerificationModalState | null;
  onClose: () => void;
}

export const PaymentVerificationModal: React.FC<PaymentVerificationModalProps> = ({
  state,
  onClose
}) => {
  if (!state) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-black/45 flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E7EB] rounded-sm shadow-xl w-full max-w-xs p-5 text-center space-y-3 relative">
        {state.phase !== 'checking' && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 text-gray-400 hover:text-[#222222]"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex justify-center">
          {state.phase === 'checking' && (
            <div className="w-10 h-10 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-amber-600 animate-spin" />
            </div>
          )}
          {state.phase === 'success' && (
            <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            </div>
          )}
          {state.phase === 'error' && (
            <div className="w-10 h-10 rounded-full bg-[#FEF2F2] border border-red-200 flex items-center justify-center">
              <AlertCircle className="w-5 h-5 text-[#C62828]" />
            </div>
          )}
        </div>

        {state.eventName && (
          <p className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-wider truncate px-4">
            {state.eventName}
          </p>
        )}

        <p
          className={`text-xs font-semibold leading-relaxed ${
            state.phase === 'success'
              ? 'text-emerald-800'
              : state.phase === 'error'
              ? 'text-[#C62828]'
              : 'text-[#222222]'
          }`}
        >
          {state.message}
        </p>

        {state.phase !== 'checking' && (
          <button
            type="button"
            onClick={onClose}
            className={`w-full py-1.5 text-xs font-semibold rounded-sm text-white transition-colors ${
              state.phase === 'success'
                ? 'bg-emerald-700 hover:bg-emerald-800'
                : 'bg-[#C62828] hover:bg-[#B71C1C]'
            }`}
          >
            OK
          </button>
        )}
      </div>
    </div>
  );
};
