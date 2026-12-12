import React from 'react';
import { AlertCircle } from 'lucide-react';
import { formatTitleCaseName } from '../lib/utils';

export const GUARDIAN_RELATION_OPTIONS = [
  'Uncle',
  'Brother',
  'Grandfather',
  'Grandmother',
  'Aunt',
  'Sister',
  'Legal Guardian',
  'Other',
] as const;

export function detectHasOtherGuardian(rec?: {
  guardianType?: string;
  guardianName?: string;
  guardianNameBn?: string;
  fatherName?: string;
} | null): boolean {
  if (!rec) return false;
  if (rec.guardianType === 'other') return true;
  if (rec.guardianType === 'father') return false;
  if (String(rec.guardianNameBn || '').trim()) return true;
  const g = String(rec.guardianName || '').trim().toLowerCase();
  const f = String(rec.fatherName || '').trim().toLowerCase();
  if (g && f && g !== f) return true;
  return false;
}

interface OtherGuardianFieldsProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  guardianName: string;
  onGuardianNameChange: (value: string) => void;
  guardianNameBn: string;
  onGuardianNameBnChange: (value: string) => void;
  guardianRelation: string;
  onGuardianRelationChange: (value: string) => void;
  error?: string;
  compact?: boolean;
  idPrefix?: string;
  extraFields?: React.ReactNode;
}

export const OtherGuardianFields: React.FC<OtherGuardianFieldsProps> = ({
  checked,
  onCheckedChange,
  guardianName,
  onGuardianNameChange,
  guardianNameBn,
  onGuardianNameBnChange,
  guardianRelation,
  onGuardianRelationChange,
  error,
  compact = false,
  idPrefix = 'other-guardian',
  extraFields,
}) => {
  const inputCls = compact
    ? 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20'
    : 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20';

  const errorInputCls = compact
    ? 'w-full rounded-xl border border-rose-400 bg-rose-50/40 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20'
    : 'w-full rounded-xl border border-rose-400 bg-rose-50/40 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20';

  return (
    <div className="sm:col-span-2">
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 transition-colors">
        <label
          htmlFor={`${idPrefix}-toggle`}
          className="flex cursor-pointer select-none items-start gap-2.5"
        >
          <input
            id={`${idPrefix}-toggle`}
            type="checkbox"
            checked={checked}
            onChange={(e) => {
              const next = e.target.checked;
              onCheckedChange(next);
              if (!next) {
                onGuardianNameChange('');
                onGuardianNameBnChange('');
                onGuardianRelationChange('');
              }
            }}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-slate-800 sm:text-[13px]">
              Other Guardian (পিতা ব্যতীত অন্য অভিভাবক)
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-500">
              {checked
                ? 'Enter Other Guardian details below (required while checked).'
                : 'Unchecked — Father is treated as the default guardian.'}
            </span>
          </div>
        </label>

        {checked && (
          <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${idPrefix}-name-en`}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Other Guardian Name (English) <span className="text-rose-600">*</span>
                </label>
                <input
                  id={`${idPrefix}-name-en`}
                  type="text"
                  required
                  value={guardianName}
                  onChange={(e) => onGuardianNameChange(e.target.value)}
                  onBlur={() => {
                    if (guardianName.trim()) {
                      onGuardianNameChange(formatTitleCaseName(guardianName));
                    }
                  }}
                  placeholder="e.g., Md. Karim Uddin"
                  className={error ? errorInputCls : inputCls}
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-name-bn`}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  অন্য অভিভাবকের নাম (বাংলায় / Bangla)
                </label>
                <input
                  id={`${idPrefix}-name-bn`}
                  type="text"
                  value={guardianNameBn}
                  onChange={(e) => onGuardianNameBnChange(e.target.value)}
                  placeholder="যেমন: মোঃ করিম উদ্দিন"
                  className={inputCls}
                />
              </div>

              <div className={extraFields ? '' : 'sm:col-span-2'}>
                <label
                  htmlFor={`${idPrefix}-relation`}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Relation with Guardian (অভিভাবকের সাথে সম্পর্ক — ঐচ্ছিক)
                </label>
                <select
                  id={`${idPrefix}-relation`}
                  value={guardianRelation}
                  onChange={(e) => onGuardianRelationChange(e.target.value)}
                  className={inputCls}
                >
                  <option value="">-- Select Relation (Optional) --</option>
                  {GUARDIAN_RELATION_OPTIONS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>

              {extraFields}
            </div>

            {error && (
              <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
