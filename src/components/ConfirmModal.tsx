import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { restoreBodyScroll } from '../lib/scrollRecovery';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const { language } = useSchool();
  useEffect(() => {
    if (!open) {
      restoreBodyScroll();
    }
    return () => {
      restoreBodyScroll();
    };
  }, [open]);

  if (!open) return null;

  const resolvedConfirm = confirmLabel || tx(language, 'Confirm', 'নিশ্চিত করুন');
  const resolvedCancel = cancelLabel || tx(language, 'Cancel', 'বাতিল');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-[92dvh] flex flex-col my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E4E6EB]">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                destructive ? 'bg-red-50 text-[#E41E3F]' : 'bg-[#E7F3FF] text-[#1877F2]'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id="confirm-modal-title" className="text-base font-bold text-[#050505]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="w-9 h-9 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#65676B] transition-colors"
            aria-label={tx(language, 'Close confirmation dialog', 'ডায়ালগ বন্ধ করুন')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4">
          <p className="text-sm text-[#050505] leading-relaxed whitespace-pre-line">{message}</p>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 bg-[#F7F8FA] border-t border-[#E4E6EB]">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[42px] px-4 rounded-lg bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-sm font-semibold transition-colors whitespace-nowrap"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={busy}
            className={`min-h-[42px] px-4 rounded-lg text-white text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
              destructive
                ? 'bg-[#E41E3F] hover:bg-[#C81936]'
                : 'bg-[#1877F2] hover:bg-[#166FE5]'
            }`}
          >
            {busy ? tx(language, 'Processing...', 'প্রক্রিয়াকরণ হচ্ছে...') : resolvedConfirm}
          </button>
        </div>
      </div>
    </div>
  );
};
