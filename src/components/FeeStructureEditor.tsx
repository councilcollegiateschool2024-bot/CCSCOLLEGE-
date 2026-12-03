import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Coins, Save } from 'lucide-react';
import {
  CLASS_LIST,
  EXAM_FEE_OPTIONS,
  type ClassFeeStructure,
  type ExamFeeKey,
  type FeeStructureByYear,
} from '../types';
import { useSchool } from '../context/SchoolContext';
import {
  extractEducationYear,
  getClassYearlyFeeTotal,
  getEducationYearOptions,
  normalizeFeeStructure,
  resolveClassFeeStructure,
} from '../lib/utils';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';

type FeeCategoryKey = 'monthly' | 'admission' | 'exam' | 'session' | 'others';

interface FeeStructureEditorProps {
  educationYear?: string;
  onEducationYearChange?: (year: string) => void;
}

export const FeeStructureEditor: React.FC<FeeStructureEditorProps> = ({
  educationYear: externalYear,
  onEducationYearChange,
}) => {
  const { settings, saveSettings, effectiveRole, language } = useSchool();
  const canEdit = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  const activeYear = extractEducationYear(externalYear || settings.academicSession);
  const [selectedYear, setSelectedYear] = useState<string>(activeYear);
  const [selectedClass, setSelectedClass] = useState<string>(CLASS_LIST[0]);
  const [feeType, setFeeType] = useState<FeeCategoryKey>('monthly');
  const [selectedExamKey, setSelectedExamKey] = useState<ExamFeeKey>('first_terminal');
  const [amountInput, setAmountInput] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string>('');

  useEffect(() => {
    if (externalYear) {
      const yr = extractEducationYear(externalYear);
      if (yr) setSelectedYear(yr);
    }
  }, [externalYear]);

  const yearOptions = useMemo(
    () => getEducationYearOptions(externalYear || settings.academicSession, settings.feeStructure),
    [externalYear, settings.academicSession, settings.feeStructure]
  );

  const currentClassFee: ClassFeeStructure = useMemo(
    () => resolveClassFeeStructure(settings, selectedYear, selectedClass),
    [settings, selectedYear, selectedClass]
  );

  const currentSelectedValue = useMemo(() => {
    switch (feeType) {
      case 'monthly':
        return currentClassFee.monthlyFee;
      case 'admission':
        return currentClassFee.admissionFee;
      case 'exam':
        return currentClassFee.examFees[selectedExamKey] ?? 0;
      case 'session':
        return currentClassFee.sessionFee;
      case 'others':
        return currentClassFee.othersFee;
      default:
        return 0;
    }
  }, [currentClassFee, feeType, selectedExamKey]);

  useEffect(() => {
    setAmountInput(String(currentSelectedValue));
  }, [currentSelectedValue, selectedYear, selectedClass, feeType, selectedExamKey]);

  const handleYearSelect = (yr: string) => {
    setSelectedYear(yr);
    onEducationYearChange?.(yr);
    setSavedNotice('');
  };

  const handleSaveSingleFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const parsed = Math.max(0, Math.min(1000000, Math.round(Number(amountInput) || 0)));

    setSaving(true);
    setSavedNotice('');
    try {
      const normalized: FeeStructureByYear = normalizeFeeStructure(settings.feeStructure, settings);
      const yearMap = { ...(normalized[selectedYear] || {}) };
      const existingClass: ClassFeeStructure = resolveClassFeeStructure(
        settings,
        selectedYear,
        selectedClass
      );
      const updatedClass: ClassFeeStructure = {
        ...existingClass,
        examFees: { ...existingClass.examFees },
      };

      if (feeType === 'monthly') {
        updatedClass.monthlyFee = parsed;
      } else if (feeType === 'admission') {
        updatedClass.admissionFee = parsed;
      } else if (feeType === 'exam') {
        updatedClass.examFees[selectedExamKey] = parsed;
      } else if (feeType === 'session') {
        updatedClass.sessionFee = parsed;
      } else if (feeType === 'others') {
        updatedClass.othersFee = parsed;
      }

      yearMap[selectedClass] = updatedClass;
      const nextFeeStructure: FeeStructureByYear = {
        ...normalized,
        [selectedYear]: yearMap,
      };

      await saveSettings({ feeStructure: nextFeeStructure });
      setSavedNotice(
        tx(
          language,
          `Saved ৳${parsed.toLocaleString()} for Class ${selectedClass} (${selectedYear}).`,
          `শ্রেণি ${localizeClassName(selectedClass, 'bn')} (${fmtDigits(selectedYear, 'bn')}) এর জন্য ৳${fmtDigits(parsed.toLocaleString(), 'bn')} স্থায়ীভাবে সংরক্ষিত হয়েছে।`
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const yearlyTotalExclAdmission = useMemo(
    () => getClassYearlyFeeTotal(currentClassFee, null, false),
    [currentClassFee]
  );

  const yearlyTotalInclAdmission = useMemo(
    () => getClassYearlyFeeTotal(currentClassFee, null, true),
    [currentClassFee]
  );

  const feeTypeOptions: Array<{ key: FeeCategoryKey; labelEn: string; labelBn: string }> = [
    { key: 'monthly', labelEn: 'Monthly Fee', labelBn: 'মাসিক বেতন' },
    { key: 'admission', labelEn: 'Admission Fee', labelBn: 'ভর্তি ফি' },
    { key: 'exam', labelEn: 'Exam Fee', labelBn: 'পরীক্ষার ফি' },
    { key: 'session', labelEn: 'Session Fee', labelBn: 'সেশন ফি' },
    { key: 'others', labelEn: 'Others Fee', labelBn: 'অন্যান্য ফি' },
  ];

  const formatTk = (n: number) => `৳${fmtDigits(n.toLocaleString(), language)}`;

  return (
    <div className="mt-4 pt-4 border-t border-[#E4E6EB] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-[14px] font-bold text-[#1C1E21] leading-tight">
              {tx(
                language,
                'Education Year Fee Configuration',
                'শিক্ষাবর্ষের ডিফল্ট ফি সেটআপ'
              )}
            </h4>
            <p className="text-[11.5px] text-[#65676B]">
              {tx(
                language,
                'Set permanent class-wise default fees for Monthly, Admission, Exams, Session, and Others.',
                'শ্রেণিভিত্তিক মাসিক বেতন, ভর্তি ফি, পরীক্ষার ফি, সেশন ফি ও অন্যান্য ফি স্থায়ীভাবে নির্ধারণ করুন।'
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <label className="text-[11.5px] font-semibold text-[#65676B]">
            {tx(language, 'Education Year:', 'শিক্ষাবর্ষ:')}
          </label>
          <select
            value={selectedYear}
            onChange={(e) => handleYearSelect(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[#F0F2F5] border border-[#CED0D4] text-[12.5px] font-bold text-[#1C1E21]"
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {fmtDigits(yr, language)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Cascading Dropdowns Form */}
      <form
        onSubmit={handleSaveSingleFee}
        className="rounded-xl border border-[#E4E6EB] bg-[#F7F8FA] p-3 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Dropdown 1: Class */}
          <div>
            <label className="block text-[11.5px] font-semibold text-[#65676B] mb-1">
              {tx(language, '1. Select Class', '১. শ্রেণি নির্বাচন করুন')}
            </label>
            <select
              value={selectedClass}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setSavedNotice('');
              }}
              className="w-full h-10 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13.5px] font-semibold text-[#1C1E21]"
            >
              {CLASS_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {tx(language, `Class ${cls}`, `শ্রেণি ${localizeClassName(cls, 'bn')}`)}
                </option>
              ))}
            </select>
          </div>

          {/* Dropdown 2: Fee Type */}
          <div>
            <label className="block text-[11.5px] font-semibold text-[#65676B] mb-1">
              {tx(language, '2. Select Fee Type', '২. ফি-এর ধরন নির্বাচন করুন')}
            </label>
            <select
              value={feeType}
              onChange={(e) => {
                setFeeType(e.target.value as FeeCategoryKey);
                setSavedNotice('');
              }}
              className="w-full h-10 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13.5px] font-semibold text-[#1C1E21]"
            >
              {feeTypeOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {tx(language, opt.labelEn, opt.labelBn)}
                </option>
              ))}
            </select>
          </div>

          {/* Dropdown 3 (Conditional): Exam Selector when Fee Type === 'exam' */}
          {feeType === 'exam' && (
            <div className="sm:col-span-2">
              <label className="block text-[11.5px] font-semibold text-[#65676B] mb-1">
                {tx(language, '3. Select Examination', '৩. পরীক্ষা নির্বাচন করুন')}
              </label>
              <select
                value={selectedExamKey}
                onChange={(e) => {
                  setSelectedExamKey(e.target.value as ExamFeeKey);
                  setSavedNotice('');
                }}
                className="w-full h-10 px-3 rounded-lg bg-white border border-[#1877F2]/50 text-[13.5px] font-semibold text-[#1C1E21]"
              >
                {EXAM_FEE_OPTIONS.map((ex) => (
                  <option key={ex.key} value={ex.key}>
                    {tx(
                      language,
                      `${ex.nameEn} ${selectedYear}`,
                      `${ex.nameBn} ${fmtDigits(selectedYear, 'bn')}`
                    )}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Amount Input */}
          <div className={feeType === 'exam' ? 'sm:col-span-2' : 'sm:col-span-2'}>
            <label className="block text-[11.5px] font-semibold text-[#65676B] mb-1">
              {tx(language, 'Default Amount (৳ BDT)', 'নির্ধারিত পরিমাণ (৳ টাকা)')}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={1000000}
                step={1}
                disabled={!canEdit}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0"
                className="flex-1 h-10 px-3 rounded-lg bg-white border border-[#CED0D4] text-[14px] font-bold text-[#1C1E21] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!canEdit || saving}
                className="h-10 px-4 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white font-semibold text-[13px] inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                <Save className="w-4 h-4" />
                {saving
                  ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx(language, 'Save Fee', 'ফি সংরক্ষণ করুন')}
              </button>
            </div>
          </div>
        </div>

        {savedNotice && (
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#2E7D32] bg-[#E8F5E9] border border-[#C8E6C9] rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}
      </form>

      {/* Live Saved Fee Summary for Selected Class & Education Year */}
      <div className="rounded-xl border border-[#E4E6EB] bg-white overflow-hidden">
        <div className="px-3 py-2.5 bg-[#F7F8FA] border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12.5px] font-bold text-[#1C1E21]">
            {tx(
              language,
              `Saved Default Fees — Class ${selectedClass} (${selectedYear})`,
              `সংরক্ষিত ডিফল্ট ফি — শ্রেণি ${localizeClassName(selectedClass, 'bn')} (${fmtDigits(selectedYear, 'bn')})`
            )}
          </div>
          <span className="text-[11px] font-semibold text-[#65676B]">
            {tx(language, 'Click any row to edit', 'সম্পাদনা করতে যেকোনো সারিতে ক্লিক করুন')}
          </span>
        </div>

        <div className="divide-y divide-[#F0F2F5] text-[12.5px]">
          <button
            type="button"
            onClick={() => setFeeType('monthly')}
            className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[#F7F8FA] ${
              feeType === 'monthly' ? 'bg-[#E7F3FF]/50' : ''
            }`}
          >
            <div>
              <span className="font-semibold text-[#1C1E21]">
                {tx(language, 'Monthly Fee', 'মাসিক বেতন')}
              </span>
              <span className="ml-2 text-[11px] text-[#65676B]">
                ({tx(language, '12 months =', '১২ মাসে =')} {formatTk(currentClassFee.monthlyFee * 12)})
              </span>
            </div>
            <span className="font-bold text-[#1877F2]">
              {formatTk(currentClassFee.monthlyFee)}
              <span className="text-[11px] font-normal text-[#65676B]">
                /{tx(language, 'mo', 'মাস')}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFeeType('admission')}
            className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[#F7F8FA] ${
              feeType === 'admission' ? 'bg-[#E7F3FF]/50' : ''
            }`}
          >
            <div>
              <span className="font-semibold text-[#1C1E21]">
                {tx(language, 'Admission Fee', 'ভর্তি ফি')}
              </span>
              <span className="ml-2 text-[11px] text-[#65676B]">
                ({tx(language, 'for new admissions', 'নতুন ভর্তির জন্য')})
              </span>
            </div>
            <span className="font-bold text-[#1C1E21]">{formatTk(currentClassFee.admissionFee)}</span>
          </button>

          {EXAM_FEE_OPTIONS.map((ex) => (
            <button
              key={ex.key}
              type="button"
              onClick={() => {
                setFeeType('exam');
                setSelectedExamKey(ex.key);
              }}
              className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[#F7F8FA] ${
                feeType === 'exam' && selectedExamKey === ex.key ? 'bg-[#E7F3FF]/50' : ''
              }`}
            >
              <span className="font-semibold text-[#1C1E21]">
                {tx(language, `${ex.nameEn} Fee`, `${ex.nameBn} ফি`)}
              </span>
              <span className="font-bold text-[#1C1E21]">
                {formatTk(currentClassFee.examFees[ex.key] || 0)}
              </span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setFeeType('session')}
            className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[#F7F8FA] ${
              feeType === 'session' ? 'bg-[#E7F3FF]/50' : ''
            }`}
          >
            <span className="font-semibold text-[#1C1E21]">
              {tx(language, 'Session Fee', 'সেশন ফি')}
            </span>
            <span className="font-bold text-[#1C1E21]">{formatTk(currentClassFee.sessionFee)}</span>
          </button>

          <button
            type="button"
            onClick={() => setFeeType('others')}
            className={`w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[#F7F8FA] ${
              feeType === 'others' ? 'bg-[#E7F3FF]/50' : ''
            }`}
          >
            <span className="font-semibold text-[#1C1E21]">
              {tx(language, 'Others Fee', 'অন্যান্য ফি')}
            </span>
            <span className="font-bold text-[#1C1E21]">{formatTk(currentClassFee.othersFee)}</span>
          </button>
        </div>

        <div className="px-3 py-2.5 bg-[#F0F7FF] border-t border-[#D8E8FC] flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
          <div>
            <div className="font-bold text-[#1877F2]">
              {tx(language, 'Standard Yearly Total (Regular)', 'বার্ষিক মোট ফি (নিয়মিত শিক্ষার্থী)')}
            </div>
            {currentClassFee.admissionFee > 0 && (
              <div className="text-[11px] text-[#65676B]">
                {tx(language, 'With Admission Fee (New):', 'ভর্তি ফি সহ (নতুন ভর্তি):')}{' '}
                <span className="font-bold text-[#1C1E21]">
                  {formatTk(yearlyTotalInclAdmission)}
                </span>
              </div>
            )}
          </div>
          <div className="text-[16px] font-extrabold text-[#1877F2]">
            {formatTk(yearlyTotalExclAdmission)}
          </div>
        </div>
      </div>
    </div>
  );
};
