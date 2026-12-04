import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, ShieldAlert, X } from 'lucide-react';
import { fmtDigits, tx, type AppLang } from '../lib/i18n';
import type { AdmissionRecord } from '../types';

interface AdmissionOverrideModalProps {
  admission: AdmissionRecord;
  language: AppLang;
  busy?: boolean;
  onCancel: () => void;
  onFixFirst?: () => void;
  onConfirmOverride: (overrideReason: string) => Promise<void> | void;
}

export const AdmissionOverrideModal: React.FC<AdmissionOverrideModalProps> = ({
  admission,
  language,
  busy = false,
  onCancel,
  onFixFirst,
  onConfirmOverride,
}) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const unresolvedMismatches = (admission.verificationMismatches || []).filter((m) => !m.resolved);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError(
        tx(
          language,
          'Please enter a clear override reason (at least 3 characters) before approving without resolving the red-marked errors.',
          'লাল চিহ্নিত ত্রুটিগুলো সমাধান না করে অনুমোদন করার জন্য অনুগ্রহ করে সুস্পষ্ট কারণ (কমপক্ষে ৩ অক্ষর) লিখুন।'
        )
      );
      return;
    }
    setError('');
    await onConfirmOverride(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={() => !busy && onCancel()}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-lg max-h-[100dvh] sm:max-h-[92dvh] flex flex-col bg-white rounded-2xl shadow-2xl border-2 border-rose-300 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-rose-600 text-white rounded-t-2xl flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-6 h-6 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-extrabold leading-tight">
                {tx(
                  language,
                  'Unresolved Red-Marked Errors Detected',
                  'অসমাধিত লাল চিহ্নিত ত্রুটি রয়েছে'
                )}
              </h3>
              <p className="text-xs text-rose-100 mt-0.5 truncate">
                {admission.applicantName}
                {admission.applicantNameBn ? ` (${admission.applicantNameBn})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 p-5 pb-[120px] overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain space-y-4">
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-2">
            <div className="flex items-start gap-2 font-bold text-rose-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>
                {tx(
                  language,
                  `This admission application still has ${fmtDigits(unresolvedMismatches.length, language)} unresolved document/typing mismatch(es). We strongly recommend fixing these red-marked errors first.`,
                  `এই ভর্তি আবেদনে এখনো ${fmtDigits(unresolvedMismatches.length, language)}টি অসমাধিত নথি/টাইপিং ত্রুটি রয়েছে। অনুমোদনের আগে এই লাল চিহ্নিত ত্রুটিগুলো সমাধান করার পরামর্শ দেওয়া হচ্ছে।`
                )}
              </span>
            </div>
            {unresolvedMismatches.length > 0 && (
              <ul className="list-disc pl-6 space-y-1 text-[11px] text-rose-800 max-h-32 overflow-y-auto">
                {unresolvedMismatches.map((m, i) => (
                  <li key={`${m.field}-${i}`}>
                    <span className="font-bold">
                      {language === 'bn' ? m.labelBn || m.labelEn : m.labelEn}:
                    </span>{' '}
                    {language === 'bn' ? m.issueBn || m.issueEn : m.issueEn}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {onFixFirst && (
            <button
              type="button"
              disabled={busy}
              onClick={onFixFirst}
              className="w-full py-2.5 px-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-sm font-bold hover:bg-amber-100 flex items-center justify-center gap-2"
            >
              <Edit3 className="w-4 h-4" />
              {tx(
                language,
                'Fix / Resolve Red-Marked Errors First (Recommended)',
                'আগে লাল চিহ্নিত ত্রুটিগুলো সমাধান করুন (প্রস্তাবিত)'
              )}
            </button>
          )}

          <div>
            <label className="block text-xs font-extrabold text-slate-700 mb-1.5">
              {tx(
                language,
                'Mandatory Override Reason (Required to approve without fixing) *',
                'সমাধান না করে অনুমোদনের বাধ্যতামূলক কারণ লিখুন *'
              )}
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              placeholder={tx(
                language,
                'Example: Guardian verified spelling in person and promised corrected birth certificate within 7 days...',
                'উদাহরণ: অভিভাবক সরাসরি এসে তথ্য নিশ্চিত করেছেন এবং ৭ দিনের মধ্যে সংশোধিত জন্ম সনদ জমা দেবেন...'
              )}
              className="w-full rounded-xl border-2 border-rose-200 focus:border-rose-500 focus:outline-none px-3.5 py-2.5 text-sm text-slate-900 bg-white"
              required
            />
            {error && <p className="text-xs font-bold text-rose-600 mt-1">{error}</p>}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold hover:bg-slate-200"
            >
              {tx(language, 'Cancel', 'বাতিল করুন')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 text-white text-sm font-bold hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {busy
                ? tx(language, 'Approving...', 'অনুমোদন হচ্ছে...')
                : tx(language, 'Approve with Override Reason', 'কারণসহ অনুমোদন করুন')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
