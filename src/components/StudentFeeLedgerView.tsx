import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Edit3,
  PlusCircle,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { FeeReceiptRecord, StudentRecord } from '../types';
import { useSchool } from '../context/SchoolContext';
import {
  calculateStudentFeeSummary,
  extractEducationYear,
  formatDateDMYDash,
  getEducationYearOptions,
} from '../lib/utils';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';

interface StudentFeeLedgerViewProps {
  student: StudentRecord;
  allFees: FeeReceiptRecord[];
  educationYear?: string;
  onEducationYearChange?: (year: string) => void;
  canEditCustomFee?: boolean;
  canManageExtraDue?: boolean;
  canCollectFee?: boolean;
  onQuickCollect?: (prefill: {
    studentId: string;
    feeType: string;
    month: string;
    amount: number;
    notes?: string;
  }) => void;
}

export const StudentFeeLedgerView: React.FC<StudentFeeLedgerViewProps> = ({
  student,
  allFees,
  educationYear: externalYear,
  onEducationYearChange,
  canEditCustomFee = false,
  canManageExtraDue,
  canCollectFee = false,
  onQuickCollect,
}) => {
  const {
    effectiveRole,
    settings,
    language,
    updateStudent,
    addStudentExtraDue,
    removeStudentExtraDue,
    pushToast,
  } = useSchool();
  const allowExtraDue =
    canManageExtraDue ??
    (effectiveRole === 'headteacher' ||
      effectiveRole === 'admin' ||
      effectiveRole === 'accountant');
  const defaultYear = extractEducationYear(externalYear || student.session || settings.academicSession);
  const [selectedYear, setSelectedYear] = useState<string>(defaultYear);
  const [showFullSchedule, setShowFullSchedule] = useState(false);

  // Previous / Extra Due Fee addition state
  const [showExtraDueForm, setShowExtraDueForm] = useState(false);
  const [extraDueAmount, setExtraDueAmount] = useState('');
  const [extraDueNote, setExtraDueNote] = useState('');
  const [savingExtraDue, setSavingExtraDue] = useState(false);
  const [removingExtraDueId, setRemovingExtraDueId] = useState<string | null>(null);

  // Admin/Headteacher DAF & DMF Discount Fee editor state
  const [editingCustom, setEditingCustom] = useState(false);
  const [dafChecked, setDafChecked] = useState<boolean>(
    Boolean(student.dafEnabled && student.customAdmissionFee !== undefined && student.customAdmissionFee !== null)
  );
  const [customAdmissionInput, setCustomAdmissionInput] = useState<string>(
    student.customAdmissionFee !== undefined && student.customAdmissionFee !== null
      ? String(student.customAdmissionFee)
      : ''
  );
  const [dmfChecked, setDmfChecked] = useState<boolean>(
    Boolean(student.customMonthlyFee !== undefined && student.customMonthlyFee !== null)
  );
  const [customFeeInput, setCustomFeeInput] = useState<string>(
    student.customMonthlyFee !== undefined && student.customMonthlyFee !== null
      ? String(student.customMonthlyFee)
      : ''
  );
  const [savingCustom, setSavingCustom] = useState(false);

  const yearOptions = useMemo(
    () => getEducationYearOptions(settings.academicSession, settings.feeStructure),
    [settings.academicSession, settings.feeStructure]
  );

  const summary = useMemo(
    () => calculateStudentFeeSummary(student, allFees, settings, selectedYear),
    [student, allFees, settings, selectedYear]
  );

  useEffect(() => {
    if (externalYear) {
      setSelectedYear(extractEducationYear(externalYear));
    }
  }, [externalYear]);

  useEffect(() => {
    setDafChecked(summary.hasCustomAdmissionFee);
    setCustomAdmissionInput(
      student.customAdmissionFee !== undefined && student.customAdmissionFee !== null
        ? String(student.customAdmissionFee)
        : ''
    );
    setDmfChecked(summary.hasCustomMonthlyFee);
    setCustomFeeInput(
      student.customMonthlyFee !== undefined && student.customMonthlyFee !== null
        ? String(student.customMonthlyFee)
        : ''
    );
    setEditingCustom(false);
  }, [
    student.id,
    student.dafEnabled,
    student.customAdmissionFee,
    student.dmfEnabled,
    student.customMonthlyFee,
    summary.hasCustomAdmissionFee,
    summary.hasCustomMonthlyFee,
    selectedYear,
  ]);

  const formatTk = (amount: number) => `৳${fmtDigits(Math.round(amount).toLocaleString(), language)}`;

  const paidPercent =
    summary.yearlyTotal > 0
      ? Math.min(100, Math.round((summary.totalPaid / summary.yearlyTotal) * 100))
      : summary.totalPaid > 0
        ? 100
        : 0;

  const handleYearChange = (yr: string) => {
    setSelectedYear(yr);
    onEducationYearChange?.(yr);
  };

  const handleSaveCustomFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCustomFee) return;
    setSavingCustom(true);
    try {
      const admTrim = customAdmissionInput.trim();
      const nextCustomAdmission =
        dafChecked && admTrim !== ''
          ? Math.max(0, Math.min(1000000, Math.round(Number(admTrim) || 0)))
          : null;
      const monthlyTrim = customFeeInput.trim();
      const nextCustomMonthly =
        dmfChecked && monthlyTrim !== ''
          ? Math.max(0, Math.min(1000000, Math.round(Number(monthlyTrim) || 0)))
          : null;
      await updateStudent(student.id, {
        dafEnabled: dafChecked && nextCustomAdmission !== null,
        customAdmissionFee: nextCustomAdmission,
        dmfEnabled: dmfChecked && nextCustomMonthly !== null,
        customMonthlyFee: nextCustomMonthly,
      });
      setEditingCustom(false);
    } finally {
      setSavingCustom(false);
    }
  };

  const handleResetToClassDefault = async () => {
    if (!canEditCustomFee) return;
    setSavingCustom(true);
    try {
      await updateStudent(student.id, {
        dafEnabled: false,
        customAdmissionFee: null,
        dmfEnabled: false,
        customMonthlyFee: null,
      });
      setDafChecked(false);
      setCustomAdmissionInput('');
      setDmfChecked(false);
      setCustomFeeInput('');
      setEditingCustom(false);
    } finally {
      setSavingCustom(false);
    }
  };

  const handleAddExtraDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowExtraDue) return;
    const numericAmt = Math.round(Number(extraDueAmount) || 0);
    if (numericAmt <= 0) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid due fee amount.', 'অনুগ্রহ করে সঠিক বকেয়া ফি-এর পরিমাণ লিখুন।')
      );
      return;
    }
    setSavingExtraDue(true);
    try {
      await addStudentExtraDue(student.id, {
        amount: numericAmt,
        note: extraDueNote.trim() || tx(language, 'Previous / Extra Due Fee', 'পূর্ববর্তী / বকেয়া ফি'),
        educationYear: selectedYear,
      });
      setExtraDueAmount('');
      setExtraDueNote('');
      setShowExtraDueForm(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to add due fee.', 'বকেয়া ফি যোগ করা যায়নি।')
      );
    } finally {
      setSavingExtraDue(false);
    }
  };

  const handleRemoveExtraDue = async (itemId: string) => {
    if (!allowExtraDue) return;
    setRemovingExtraDueId(itemId);
    try {
      await removeStudentExtraDue(student.id, itemId);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to remove due fee.', 'বকেয়া ফি মুছে ফেলা যায়নি।')
      );
    } finally {
      setRemovingExtraDueId(null);
    }
  };

  const presentMonthLabel = tx(
    language,
    `${summary.presentMonth.monthNameEn} ${summary.educationYear}`,
    `${summary.presentMonth.monthNameBn} ${fmtDigits(summary.educationYear, 'bn')}`
  );

  const displayName =
    language === 'bn' && student.fullNameBn ? student.fullNameBn : student.fullName;

  return (
    <div className="space-y-3">
      {/* Header Row with Student Identity & Education Year Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-[#E4E6EB] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-bold text-[#1C1E21] truncate">{displayName}</h3>
            <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[11px] font-bold">
              {tx(
                language,
                `Class ${student.className} · Roll ${student.rollNumber}`,
                `শ্রেণি ${localizeClassName(student.className, 'bn')} · রোল ${fmtDigits(student.rollNumber, 'bn')}`
              )}
            </span>
            {summary.hasCustomAdmissionFee && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold font-mono-num">
                DAF: {formatTk(summary.admissionFeeApplied)}
              </span>
            )}
            {summary.hasCustomMonthlyFee && (
              <span className="px-2 py-0.5 rounded-md bg-[#F3E5F5] text-[#6A1B9A] text-[11px] font-bold font-mono-num">
                DMF: {formatTk(summary.applicableMonthlyFee)}/mo
              </span>
            )}
          </div>
          <p className="text-[11.5px] text-[#65676B] mt-0.5">
            {tx(
              language,
              `Monthly Rate: ${formatTk(summary.applicableMonthlyFee)}/mo`,
              `প্রযোজ্য মাসিক বেতন: ${formatTk(summary.applicableMonthlyFee)}/মাস`
            )}
            {summary.hasCustomMonthlyFee && (
              <span className="ml-1.5 text-[#65676B]">
                ({tx(language, 'Class Default:', 'শ্রেণির ডিফল্ট:')} {formatTk(summary.classDefaultMonthlyFee)})
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-[11.5px] font-semibold text-[#65676B]">
            {tx(language, 'Year:', 'শিক্ষাবর্ষ:')}
          </label>
          <select
            value={selectedYear}
            onChange={(e) => handleYearChange(e.target.value)}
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

      {/* TOP SUMMARY CARD: Yearly Total Fee, Total Paid, Remaining Yearly Balance */}
      <div className="rounded-xl bg-gradient-to-br from-[#1877F2] via-[#1565C0] to-[#0D47A1] text-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-white/85 text-[11.5px] font-semibold uppercase tracking-wide">
              <Wallet className="w-3.5 h-3.5" />
              <span>
                {tx(
                  language,
                  `Yearly Total Fee (${summary.educationYear})`,
                  `বার্ষিক মোট ফি (${fmtDigits(summary.educationYear, 'bn')})`
                )}
              </span>
            </div>
            <div className="text-[28px] font-extrabold leading-tight mt-1">
              {formatTk(summary.yearlyTotal)}
            </div>
            <div className="text-[11.5px] text-white/80 mt-1">
              {(() => {
                const examsTotal =
                  summary.classFeeStructure.examFees.first_terminal +
                  summary.classFeeStructure.examFees.second_terminal +
                  summary.classFeeStructure.examFees.pre_test +
                  summary.classFeeStructure.examFees.annual;
                const extraDueSuffix =
                  summary.extraDuesTotal > 0
                    ? tx(
                        language,
                        ` + Extra Due (${formatTk(summary.extraDuesTotal)})`,
                        ` + বকেয়া ফি (${formatTk(summary.extraDuesTotal)})`
                      )
                    : '';
                if (summary.isNewAdmission) {
                  return (
                    tx(
                      language,
                      `Admission (${formatTk(summary.admissionFeeApplied)}) + 12 × ${formatTk(summary.applicableMonthlyFee)} Monthly + Exams (${formatTk(examsTotal)}) + Session (${formatTk(summary.classFeeStructure.sessionFee)}) + Others (${formatTk(summary.classFeeStructure.othersFee)})`,
                      `ভর্তি (${formatTk(summary.admissionFeeApplied)}) + ১২ × ${formatTk(summary.applicableMonthlyFee)} মাসিক + পরীক্ষা (${formatTk(examsTotal)}) + সেশন (${formatTk(summary.classFeeStructure.sessionFee)}) + অন্যান্য (${formatTk(summary.classFeeStructure.othersFee)})`
                    ) + extraDueSuffix
                  );
                }
                return (
                  tx(
                    language,
                    `12 × ${formatTk(summary.applicableMonthlyFee)} Monthly + Exams (${formatTk(examsTotal)}) + Session (${formatTk(summary.classFeeStructure.sessionFee)}) + Others (${formatTk(summary.classFeeStructure.othersFee)}) · Admission Fee: ৳0 (Regular Student)`,
                    `১২ × ${formatTk(summary.applicableMonthlyFee)} মাসিক + পরীক্ষা (${formatTk(examsTotal)}) + সেশন (${formatTk(summary.classFeeStructure.sessionFee)}) + অন্যান্য (${formatTk(summary.classFeeStructure.othersFee)}) · ভর্তি ফি: ৳০ (নিয়মিত শিক্ষার্থী)`
                  ) + extraDueSuffix
                );
              })()}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:min-w-[260px]">
            <div className="rounded-lg bg-white/15 backdrop-blur-sm px-3 py-2">
              <div className="text-[11px] font-semibold text-white/80">
                {tx(language, 'Total Paid', 'মোট পরিশোধিত')}
              </div>
              <div className="text-[17px] font-extrabold text-[#B9F6CA]">
                {formatTk(summary.totalPaid)}
              </div>
            </div>
            <div className="rounded-lg bg-white/15 backdrop-blur-sm px-3 py-2">
              <div className="text-[11px] font-semibold text-white/80">
                {tx(language, 'Remaining Yearly Balance', 'বার্ষিক অবশিষ্ট বকেয়া')}
              </div>
              <div className="text-[17px] font-extrabold text-[#FFE082]">
                {formatTk(summary.remainingYearlyBalance)}
              </div>
            </div>
          </div>
        </div>

        {/* Yearly Payment Progress Bar */}
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] text-white/85 mb-1">
            <span>{tx(language, 'Annual Payment Progress', 'বার্ষিক পরিশোধের অগ্রগতি')}</span>
            <span className="font-bold">{fmtDigits(paidPercent, language)}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#69F0AE] transition-all duration-300"
              style={{ width: `${paidPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* SIDE-BY-SIDE BREAKDOWN: Left = Previous Dues | Right = Present Month */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* LEFT SECTION: Previous Dues (বকেয়া / Due) */}
        <div className="bg-white rounded-xl border border-[#E4E6EB] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2.5 bg-[#FFF5F5] border-b border-[#FFCDD2] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#C62828] shrink-0" />
              <h4 className="text-[13.5px] font-bold text-[#B71C1C]">
                {tx(language, 'Previous Dues (Due)', 'পূর্ববর্তী বকেয়া (বকেয়া)')}
              </h4>
            </div>
            <span
              className={`text-[15px] font-extrabold ${
                summary.previousDuesTotal > 0 ? 'text-[#C62828]' : 'text-[#2E7D32]'
              }`}
            >
              {formatTk(summary.previousDuesTotal)}
            </span>
          </div>

          <div className="p-3 flex-1">
            {summary.previousDueItems.length === 0 ? (
              <div className="h-full min-h-[108px] flex flex-col items-center justify-center text-center py-3">
                <CheckCircle2 className="w-7 h-7 text-[#2E7D32] mb-1.5" />
                <div className="text-[13px] font-bold text-[#2E7D32]">
                  {tx(language, 'No Previous Dues!', 'কোনো পূর্ববর্তী বকেয়া নেই!')}
                </div>
                <p className="text-[11.5px] text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'All prior months and scheduled fees are cleared.',
                    'পূর্ববর্তী সকল মাস এবং নির্ধারিত ফি পরিশোধিত।'
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[240px] overflow-y-auto pr-0.5">
                {summary.previousDueItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#F7F8FA] border border-[#E4E6EB]"
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-[#1C1E21] truncate">
                        {tx(language, item.labelEn, item.labelBn)}
                      </div>
                      {item.paid > 0 && (
                        <div className="text-[10.5px] text-[#65676B]">
                          {tx(language, 'Paid:', 'পরিশোধ:')} {formatTk(item.paid)} /{' '}
                          {formatTk(item.payable)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[13px] font-bold text-[#C62828]">
                        {formatTk(item.due)}
                      </span>
                      {canCollectFee && onQuickCollect && (
                        <button
                          type="button"
                          onClick={() => {
                            const monthMatch = item.id.startsWith('month-')
                              ? `${summary.monthlyLedger.find((m) => `month-${m.monthIndex}` === item.id)?.monthNameEn || ''} ${summary.educationYear}`.trim()
                              : `${summary.presentMonth.monthNameEn} ${summary.educationYear}`;
                            const feeTypeStr =
                              item.category === 'month'
                                ? 'Monthly Fee'
                                : item.category === 'admission'
                                  ? 'Admission Fee'
                                  : item.category === 'session'
                                    ? 'Session Fee'
                                    : item.category === 'others'
                                      ? 'Others Fee'
                                      : item.category === 'extra_due'
                                        ? 'Previous / Extra Due Fee'
                                        : item.labelEn;
                            onQuickCollect({
                              studentId: student.id,
                              feeType: feeTypeStr,
                              month: monthMatch,
                              amount: item.due,
                              ...(item.category === 'extra_due' ? { notes: item.labelEn } : {}),
                            });
                          }}
                          className="px-2 py-1 rounded-md bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-semibold"
                        >
                          {tx(language, 'Pay', 'আদায়')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT SECTION: Present Month (চলতি মাস / Present Month) */}
        <div className="bg-white rounded-xl border border-[#E4E6EB] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2.5 bg-[#E7F3FF] border-b border-[#BBDEFB] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1877F2] shrink-0" />
              <h4 className="text-[13.5px] font-bold text-[#1565C0]">
                {tx(language, 'Present Month', 'চলতি মাস')}
              </h4>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                summary.presentMonth.status === 'paid'
                  ? 'bg-[#E8F5E9] text-[#2E7D32]'
                  : summary.presentMonth.status === 'partial'
                    ? 'bg-[#FFF3E0] text-[#E65100]'
                    : 'bg-[#FFEBEE] text-[#C62828]'
              }`}
            >
              {summary.presentMonth.status === 'paid'
                ? tx(language, 'Paid', 'পরিশোধিত')
                : summary.presentMonth.status === 'partial'
                  ? tx(language, 'Partial', 'আংশিক পরিশোধিত')
                  : tx(language, 'Unpaid', 'অপরিশোধিত')}
            </span>
          </div>

          <div className="p-3.5 flex-1 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[16px] font-extrabold text-[#1C1E21]">
                  {presentMonthLabel}
                </span>
                <span className="text-[12px] font-semibold text-[#65676B] inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-[#1877F2]" />
                  {tx(language, 'Monthly Fee', 'মাসিক বেতন')}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3">
                <div className="rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] p-2.5">
                  <div className="text-[10.5px] font-semibold text-[#65676B]">
                    {tx(language, 'Month Fee', 'মাসিক ফি')}
                  </div>
                  <div className="text-[14px] font-extrabold text-[#1C1E21] mt-0.5">
                    {formatTk(summary.presentMonth.payable)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#E8F5E9]/70 border border-[#C8E6C9] p-2.5">
                  <div className="text-[10.5px] font-semibold text-[#2E7D32]">
                    {tx(language, 'Paid', 'পরিশোধ')}
                  </div>
                  <div className="text-[14px] font-extrabold text-[#2E7D32] mt-0.5">
                    {formatTk(summary.presentMonth.paid)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#FFF5F5] border border-[#FFCDD2] p-2.5">
                  <div className="text-[10.5px] font-semibold text-[#C62828]">
                    {tx(language, 'Due', 'বাকি')}
                  </div>
                  <div className="text-[14px] font-extrabold text-[#C62828] mt-0.5">
                    {formatTk(summary.presentMonth.due)}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F0F2F5]">
              <div className="text-[11.5px] text-[#65676B]">
                {summary.hasCustomMonthlyFee
                  ? tx(
                      language,
                      `Discounted Custom Monthly Fee active (Default ${formatTk(summary.classDefaultMonthlyFee)})`,
                      `বিশেষ মাসিক বেতন চালু আছে (ডিফল্ট ${formatTk(summary.classDefaultMonthlyFee)})`
                    )
                  : tx(
                      language,
                      'Standard class default monthly fee applied',
                      'শ্রেণির নির্ধারিত ডিফল্ট মাসিক বেতন প্রযোজ্য'
                    )}
              </div>
              {canCollectFee && onQuickCollect && summary.presentMonth.due > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onQuickCollect({
                      studentId: student.id,
                      feeType: 'Monthly Fee',
                      month: `${summary.presentMonth.monthNameEn} ${summary.educationYear}`,
                      amount: summary.presentMonth.due,
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-[12px] font-semibold"
                >
                  {tx(language, 'Collect Present Month', 'চলতি মাসের ফি আদায়')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* STUDENT PREVIOUS / EXTRA DUE FEE SECTION (বকেয়া ফি যোগ করুন) */}
      {(allowExtraDue || summary.extraDueRows.length > 0) && (
        <div className="bg-white rounded-xl border border-[#FFCDD2] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#FFF5F5] text-[#C62828] flex items-center justify-center shrink-0">
                <PlusCircle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[13.5px] font-bold text-[#1C1E21]">
                  {tx(language, 'Previous / Extra Due Fees', 'পূর্ববর্তী / অতিরিক্ত বকেয়া ফি')}
                </h4>
                <p className="text-[11.5px] text-[#65676B]">
                  {summary.extraDuesTotal > 0
                    ? tx(
                        language,
                        `Added: ${formatTk(summary.extraDuesTotal)} · Paid: ${formatTk(summary.extraDuesPaid)} · Remaining Due: ${formatTk(summary.extraDuesDue)}`,
                        `যোগকৃত: ${formatTk(summary.extraDuesTotal)} · পরিশোধ: ${formatTk(summary.extraDuesPaid)} · অবশিষ্ট বকেয়া: ${formatTk(summary.extraDuesDue)}`
                      )
                    : tx(
                        language,
                        'Add previous year dues, fine, or extra payable fees for this student.',
                        'এই শিক্ষার্থীর পূর্ববর্তী বছরের বকেয়া বা অতিরিক্ত প্রদেয় ফি যোগ করুন।'
                      )}
                </p>
              </div>
            </div>
            {allowExtraDue && (
              <button
                type="button"
                onClick={() => setShowExtraDueForm((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] text-white font-semibold text-[12px] inline-flex items-center gap-1.5"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                {showExtraDueForm
                  ? tx(language, 'Close Form', 'ফর্ম বন্ধ করুন')
                  : tx(language, 'Add Due Fee', 'বকেয়া ফি যোগ করুন')}
              </button>
            )}
          </div>

          {allowExtraDue && showExtraDueForm && (
            <form
              onSubmit={handleAddExtraDue}
              className="rounded-xl bg-[#FFF8F8] border border-[#FFCDD2] p-3 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Due Amount (৳) *', 'বকেয়া পরিমাণ (৳) *')}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000000}
                    placeholder="e.g. 1200"
                    value={extraDueAmount}
                    onChange={(e) => setExtraDueAmount(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13px] font-bold font-mono-num text-[#1C1E21]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Reason / Note *', 'কারণ / বিবরণ *')}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    placeholder={tx(
                      language,
                      'e.g. Previous year tuition due, transport fee, fine...',
                      'যেমন: গত বছরের বকেয়া বেতন, পরিবহন ফি, জরিমানা...'
                    )}
                    value={extraDueNote}
                    onChange={(e) => setExtraDueNote(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13px] text-[#1C1E21]"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="submit"
                  disabled={savingExtraDue}
                  className="px-3.5 py-1.5 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] disabled:opacity-60 text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingExtraDue
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save Due Fee', 'বকেয়া ফি সংরক্ষণ করুন')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowExtraDueForm(false)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#CED0D4] text-[#65676B] text-[12px] font-semibold"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
              </div>
            </form>
          )}

          {summary.extraDueRows.length > 0 && (
            <div className="space-y-1.5">
              {summary.extraDueRows.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12.5px] font-bold text-[#1C1E21]">{row.note}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          row.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : row.status === 'partial'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {row.status === 'paid'
                          ? tx(language, 'Paid', 'পরিশোধিত')
                          : row.status === 'partial'
                            ? tx(language, 'Partial', 'আংশিক')
                            : tx(language, 'Due', 'বকেয়া')}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#65676B] mt-0.5">
                      {tx(language, 'Total:', 'মোট:')} {formatTk(row.amount)} ·{' '}
                      {tx(language, 'Paid:', 'পরিশোধ:')} {formatTk(row.paid)}
                      {row.addedAt ? ` · ${formatDateDMYDash(row.addedAt, language)}` : ''}
                      {row.addedByName ? ` · ${row.addedByName}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[13px] font-extrabold font-mono-num ${
                        row.due > 0 ? 'text-[#C62828]' : 'text-[#2E7D32]'
                      }`}
                    >
                      {row.due > 0 ? formatTk(row.due) : tx(language, 'Cleared', 'পরিশোধ')}
                    </span>
                    {canCollectFee && onQuickCollect && row.due > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onQuickCollect({
                            studentId: student.id,
                            feeType: 'Previous / Extra Due Fee',
                            month: `${summary.presentMonth.monthNameEn} ${summary.educationYear}`,
                            amount: row.due,
                            notes: row.note,
                          })
                        }
                        className="px-2 py-1 rounded-md bg-[#1877F2] hover:bg-[#166FE5] text-white text-[11px] font-semibold"
                      >
                        {tx(language, 'Pay', 'আদায়')}
                      </button>
                    )}
                    {allowExtraDue && (
                      <button
                        type="button"
                        disabled={removingExtraDueId === row.id}
                        onClick={() => void handleRemoveExtraDue(row.id)}
                        title={tx(language, 'Remove Due Item', 'বকেয়া মুছে ফেলুন')}
                        className="p-1.5 rounded-md bg-rose-50 hover:bg-rose-100 text-[#E41E3F] disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ADMIN / HEADTEACHER ONLY: Custom / Discounted Monthly Fee Override */}
      {canEditCustomFee && (
        <div className="bg-white rounded-xl border border-[#D8B4FE] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#F3E5F5] text-[#6A1B9A] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[13.5px] font-bold text-[#1C1E21]">
                  {tx(
                    language,
                    'DAF & DMF Fee Discounts (Admin & Headteacher)',
                    'DAF ও DMF ফি ডিসকাউন্ট (অ্যাডমিন ও প্রধান শিক্ষক)'
                  )}
                </h4>
                <p className="text-[11.5px] text-[#65676B]">
                  {summary.hasCustomAdmissionFee || summary.hasCustomMonthlyFee
                    ? tx(
                        language,
                        `${summary.hasCustomAdmissionFee ? `DAF Admission: ${formatTk(summary.admissionFeeApplied)}` : `Admission: ${formatTk(summary.classDefaultAdmissionFee)}`} · ${summary.hasCustomMonthlyFee ? `DMF Monthly: ${formatTk(summary.applicableMonthlyFee)}/mo (12× = ${formatTk(12 * summary.applicableMonthlyFee)})` : `Monthly: ${formatTk(summary.classDefaultMonthlyFee)}/mo`}`,
                        `${summary.hasCustomAdmissionFee ? `DAF ভর্তি ফি: ${formatTk(summary.admissionFeeApplied)}` : `ভর্তি ফি: ${formatTk(summary.classDefaultAdmissionFee)}`} · ${summary.hasCustomMonthlyFee ? `DMF মাসিক: ${formatTk(summary.applicableMonthlyFee)}/মাস (১২× = ${formatTk(12 * summary.applicableMonthlyFee)})` : `মাসিক: ${formatTk(summary.classDefaultMonthlyFee)}/মাস`}`
                      )
                    : tx(
                        language,
                        `Using Class Default fees (Admission ${formatTk(summary.classDefaultAdmissionFee)}, Monthly ${formatTk(summary.classDefaultMonthlyFee)}/mo).`,
                        `শ্রেণির ডিফল্ট ফি চালু আছে (ভর্তি ${formatTk(summary.classDefaultAdmissionFee)}, মাসিক ${formatTk(summary.classDefaultMonthlyFee)}/মাস)।`
                      )}
                </p>
              </div>
            </div>
            {!editingCustom && (
              <button
                type="button"
                onClick={() => setEditingCustom(true)}
                className="px-3 py-1.5 rounded-lg bg-[#F3E5F5] hover:bg-[#E1BEE7] text-[#6A1B9A] font-semibold text-[12px] inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {tx(language, 'Edit DAF / DMF', 'DAF / DMF সম্পাদনা')}
              </button>
            )}
          </div>

          {editingCustom && (
            <form
              onSubmit={handleSaveCustomFee}
              className="mt-3 pt-3 border-t border-[#F0F2F5] space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-slate-200 bg-[#F7F8FA] p-2.5 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={dafChecked}
                      onChange={(e) => {
                        setDafChecked(e.target.checked);
                        if (e.target.checked && !customAdmissionInput) {
                          setCustomAdmissionInput(String(summary.classDefaultAdmissionFee));
                        }
                      }}
                      className="w-4 h-4 rounded accent-[#6A1B9A]"
                    />
                    <span className="text-xs font-extrabold text-[#1C1E21]">
                      DAF — {tx(language, 'Discount Admission Fee', 'ছাড়কৃত ভর্তি ফি')}
                    </span>
                  </label>
                  {dafChecked && (
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={customAdmissionInput}
                      onChange={(e) => setCustomAdmissionInput(e.target.value)}
                      placeholder={String(summary.classDefaultAdmissionFee)}
                      className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13.5px] font-bold font-mono-num text-[#1C1E21]"
                    />
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-[#F7F8FA] p-2.5 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={dmfChecked}
                      onChange={(e) => {
                        setDmfChecked(e.target.checked);
                        if (e.target.checked && !customFeeInput) {
                          setCustomFeeInput(String(summary.classDefaultMonthlyFee));
                        }
                      }}
                      className="w-4 h-4 rounded accent-[#6A1B9A]"
                    />
                    <span className="text-xs font-extrabold text-[#1C1E21]">
                      DMF — {tx(language, 'Discount Monthly Fee', 'ছাড়কৃত মাসিক বেতন')}
                    </span>
                  </label>
                  {dmfChecked && (
                    <div>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        value={customFeeInput}
                        onChange={(e) => setCustomFeeInput(e.target.value)}
                        placeholder={String(summary.classDefaultMonthlyFee)}
                        className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13.5px] font-bold font-mono-num text-[#1C1E21]"
                      />
                      <p className="text-[10.5px] font-bold text-emerald-700 font-mono-num mt-1">
                        12 × {formatTk(Math.max(0, Number(customFeeInput) || 0))} ={' '}
                        {formatTk(12 * Math.max(0, Number(customFeeInput) || 0))}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingCustom}
                  className="px-3.5 py-1.5 rounded-lg bg-[#6A1B9A] hover:bg-[#4A148C] text-white font-semibold text-[12.5px] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingCustom
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save Student Fee', 'সংরক্ষণ করুন')}
                </button>
                {(summary.hasCustomMonthlyFee || summary.hasCustomAdmissionFee) && (
                  <button
                    type="button"
                    disabled={savingCustom}
                    onClick={handleResetToClassDefault}
                    className="px-3 py-1.5 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#1C1E21] font-semibold text-[12px] inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {tx(language, 'Reset to Default', 'ডিফল্ট ফিরিয়ে আনুন')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingCustom(false)}
                  className="px-3 py-1.5 rounded-lg text-[#65676B] hover:bg-[#F0F2F5] font-semibold text-[12px]"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* EXPANDABLE FULL 12-MONTH & ANNUAL FEE SCHEDULE */}
      <div className="bg-white rounded-xl border border-[#E4E6EB] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowFullSchedule((prev) => !prev)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
        >
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-[#1877F2]" />
            <span className="text-[13px] font-bold text-[#1C1E21]">
              {tx(
                language,
                `Full ${summary.educationYear} Monthly & Annual Fee Breakdown`,
                `${fmtDigits(summary.educationYear, 'bn')} সালের সম্পূর্ণ ১২ মাস ও বার্ষিক ফি বিবরণী`
              )}
            </span>
          </div>
          {showFullSchedule ? (
            <ChevronUp className="w-4 h-4 text-[#65676B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#65676B]" />
          )}
        </button>

        {showFullSchedule && (
          <div className="border-t border-[#E4E6EB] p-3 space-y-3">
            {/* 12 Months Grid */}
            <div>
              <div className="text-[11.5px] font-bold text-[#65676B] uppercase mb-2">
                {tx(language, '12-Month Tuition Ledger', '১২ মাসের বেতন হিসাব')}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {summary.monthlyLedger.map((m) => (
                  <div
                    key={m.monthIndex}
                    className={`rounded-lg border p-2 text-[12px] ${
                      m.period === 'current'
                        ? 'border-[#1877F2] bg-[#E7F3FF]/40'
                        : m.status === 'paid'
                          ? 'border-[#C8E6C9] bg-[#E8F5E9]/40'
                          : m.period === 'past'
                            ? 'border-[#FFCDD2] bg-[#FFF5F5]/60'
                            : 'border-[#E4E6EB] bg-[#F7F8FA]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-[#1C1E21]">
                        {tx(language, m.monthNameEn, m.monthNameBn)}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          m.status === 'paid'
                            ? 'bg-[#E8F5E9] text-[#2E7D32]'
                            : m.status === 'partial'
                              ? 'bg-[#FFF3E0] text-[#E65100]'
                              : m.period === 'upcoming'
                                ? 'bg-[#E4E6EB] text-[#65676B]'
                                : 'bg-[#FFEBEE] text-[#C62828]'
                        }`}
                      >
                        {m.status === 'paid'
                          ? tx(language, 'Paid', 'পরিশোধ')
                          : m.status === 'partial'
                            ? tx(language, 'Partial', 'আংশিক')
                            : m.period === 'upcoming'
                              ? tx(language, 'Upcoming', 'আসন্ন')
                              : tx(language, 'Due', 'বকেয়া')}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#65676B]">
                      <span>{formatTk(m.payable)}</span>
                      {m.due > 0 && (
                        <span className="font-bold text-[#C62828]">
                          {tx(language, 'Due', 'বাকি')} {formatTk(m.due)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Exams & Annual Fees Table */}
            <div>
              <div className="text-[11.5px] font-bold text-[#65676B] uppercase mb-2">
                {tx(language, 'Examinations, Session & Other Fees', 'পরীক্ষা, সেশন ও অন্যান্য ফি')}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[12px] border-collapse">
                  <thead>
                    <tr className="bg-[#F7F8FA] border-y border-[#E4E6EB] text-[#65676B]">
                      <th className="py-1.5 px-2 text-left font-semibold">
                        {tx(language, 'Fee Category', 'ফি-এর খাত')}
                      </th>
                      <th className="py-1.5 px-2 text-right font-semibold">
                        {tx(language, 'Payable', 'নির্ধারিত')}
                      </th>
                      <th className="py-1.5 px-2 text-right font-semibold">
                        {tx(language, 'Paid', 'পরিশোধ')}
                      </th>
                      <th className="py-1.5 px-2 text-right font-semibold">
                        {tx(language, 'Due', 'বকেয়া')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F5]">
                    {summary.examFeeRows.map((ex) => (
                      <tr key={ex.key}>
                        <td className="py-1.5 px-2 font-semibold text-[#1C1E21]">
                          {tx(language, `${ex.labelEn} Fee`, `${ex.labelBn} ফি`)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{formatTk(ex.payable)}</td>
                        <td className="py-1.5 px-2 text-right text-[#2E7D32] font-semibold">
                          {formatTk(ex.paid)}
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right font-bold ${
                            ex.due > 0 ? 'text-[#C62828]' : 'text-[#2E7D32]'
                          }`}
                        >
                          {formatTk(ex.due)}
                        </td>
                      </tr>
                    ))}
                    {summary.otherFeeRows.map((o) => (
                      <tr key={o.id}>
                        <td className="py-1.5 px-2 font-semibold text-[#1C1E21]">
                          {tx(language, o.labelEn, o.labelBn)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{formatTk(o.payable)}</td>
                        <td className="py-1.5 px-2 text-right text-[#2E7D32] font-semibold">
                          {formatTk(o.paid)}
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right font-bold ${
                            o.due > 0 ? 'text-[#C62828]' : 'text-[#2E7D32]'
                          }`}
                        >
                          {formatTk(o.due)}
                        </td>
                      </tr>
                    ))}
                    {summary.extraDueRows.map((ed) => (
                      <tr key={`extra-${ed.id}`} className="bg-[#FFF8F8]">
                        <td className="py-1.5 px-2 font-semibold text-[#B71C1C]">
                          {tx(language, `Extra Due: ${ed.note}`, `বকেয়া ফি: ${ed.note}`)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{formatTk(ed.amount)}</td>
                        <td className="py-1.5 px-2 text-right text-[#2E7D32] font-semibold">
                          {formatTk(ed.paid)}
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right font-bold ${
                            ed.due > 0 ? 'text-[#C62828]' : 'text-[#2E7D32]'
                          }`}
                        >
                          {formatTk(ed.due)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
