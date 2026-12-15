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
  Percent,
  PlusCircle,
  RotateCcw,
  Save,
  ShieldAlert,
  Tag,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { FeeReceiptRecord, MonthlyDiscountType, StudentRecord } from '../types';
import { useSchool } from '../context/SchoolContext';
import {
  calculateStudentFeeSummary,
  extractEducationYear,
  formatDateDMYDash,
  getEducationYearOptions,
} from '../lib/utils';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';
import { findSiblingsForStudent } from '../lib/siblings';
import { ADMIN_APPROVAL_ALERT_MESSAGES } from '../lib/adminApproval';
import { ConfirmModal } from './ConfirmModal';
import { SiblingBadge, SiblingsInSchoolCard } from './SiblingsInfoCard';

interface StudentFeeLedgerViewProps {
  student: StudentRecord;
  allFees: FeeReceiptRecord[];
  educationYear?: string;
  onEducationYearChange?: (year: string) => void;
  canEditCustomFee?: boolean;
  canManageExtraDue?: boolean;
  canCollectFee?: boolean;
  defaultExpandSchedule?: boolean;
  defaultExpandDiscountEditor?: boolean;
  showSixSummaryCards?: boolean;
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
  defaultExpandSchedule = false,
  defaultExpandDiscountEditor = false,
  showSixSummaryCards = false,
  onQuickCollect,
}) => {
  const {
    effectiveRole,
    settings,
    language,
    students,
    familySiblings,
    adminApprovalRequests,
    openEntityProfile,
    updateStudent,
    addStudentExtraDue,
    submitAdminApprovalRequest,
    pushToast,
  } = useSchool();
  const allowExtraDue =
    canManageExtraDue ?? (effectiveRole === 'headteacher' || effectiveRole === 'admin');
  const defaultYear = extractEducationYear(externalYear || student.session || settings.academicSession);
  const [selectedYear, setSelectedYear] = useState<string>(defaultYear);
  const [showFullSchedule, setShowFullSchedule] = useState(defaultExpandSchedule);

  // Previous / Custom Due Fee (৳) addition & Admin-approved deletion state
  const [extraDueAmount, setExtraDueAmount] = useState('');
  const [extraDueNote, setExtraDueNote] = useState('');
  const [savingExtraDue, setSavingExtraDue] = useState(false);
  const [pendingDeleteDueRow, setPendingDeleteDueRow] = useState<{
    id: string;
    amount: number;
    note: string;
    educationYear: string;
  } | null>(null);
  const [requestingDueDelete, setRequestingDueDelete] = useState(false);

  const pendingDueDeleteIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of adminApprovalRequests) {
      if (req.status !== 'PENDING' || req.type !== 'DELETE_STUDENT_DUE') continue;
      const dueId =
        req.payload && req.payload.kind === 'DELETE_STUDENT_DUE'
          ? req.payload.dueId
          : req.targetId;
      if (dueId) set.add(dueId);
    }
    return set;
  }, [adminApprovalRequests]);

  const yearOptions = useMemo(
    () => getEducationYearOptions(settings.academicSession, settings.feeStructure),
    [settings.academicSession, settings.feeStructure]
  );

  const summary = useMemo(
    () => calculateStudentFeeSummary(student, allFees, settings, selectedYear),
    [student, allFees, settings, selectedYear]
  );

  const studentSiblings = useMemo(
    () => findSiblingsForStudent(student, students, familySiblings),
    [student, students, familySiblings]
  );

  // Headteacher Monthly Fee Discount & Optional DAF Admission Discount editor state
  const [editingCustom, setEditingCustom] = useState(defaultExpandDiscountEditor);
  const [discountMode, setDiscountMode] = useState<'fixed' | 'percent'>(
    summary.monthlyDiscountType === 'percent' ? 'percent' : 'fixed'
  );
  const [discountValueInput, setDiscountValueInput] = useState<string>(
    summary.monthlyDiscountAmount > 0
      ? String(
          summary.monthlyDiscountType === 'percent'
            ? summary.monthlyDiscountValue
            : summary.monthlyDiscountAmount
        )
      : ''
  );
  const [discountNoteInput, setDiscountNoteInput] = useState<string>(
    summary.monthlyDiscountNote || ''
  );
  const [dafChecked, setDafChecked] = useState<boolean>(summary.hasCustomAdmissionFee);
  const [customAdmissionInput, setCustomAdmissionInput] = useState<string>(
    student.customAdmissionFee !== undefined && student.customAdmissionFee !== null
      ? String(student.customAdmissionFee)
      : ''
  );
  const [savingCustom, setSavingCustom] = useState(false);

  useEffect(() => {
    if (externalYear) {
      setSelectedYear(extractEducationYear(externalYear));
    }
  }, [externalYear]);

  useEffect(() => {
    setDiscountMode(summary.monthlyDiscountType === 'percent' ? 'percent' : 'fixed');
    setDiscountValueInput(
      summary.monthlyDiscountAmount > 0
        ? String(
            summary.monthlyDiscountType === 'percent'
              ? summary.monthlyDiscountValue
              : summary.monthlyDiscountAmount
          )
        : ''
    );
    setDiscountNoteInput(summary.monthlyDiscountNote || '');
    setDafChecked(summary.hasCustomAdmissionFee);
    setCustomAdmissionInput(
      student.customAdmissionFee !== undefined && student.customAdmissionFee !== null
        ? String(student.customAdmissionFee)
        : ''
    );
    setEditingCustom(defaultExpandDiscountEditor);
  }, [
    student.id,
    student.dafEnabled,
    student.customAdmissionFee,
    student.dmfEnabled,
    student.customMonthlyFee,
    student.monthlyDiscountType,
    student.monthlyDiscountValue,
    student.monthlyDiscountNote,
    summary.hasCustomAdmissionFee,
    summary.monthlyDiscountType,
    summary.monthlyDiscountValue,
    summary.monthlyDiscountAmount,
    summary.monthlyDiscountNote,
    selectedYear,
    defaultExpandDiscountEditor,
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

  // Live preview of Monthly Fee Discount as Headteacher edits
  const parsedDiscountInput = Number(discountValueInput);
  const validDiscountRaw =
    discountValueInput.trim() !== '' && Number.isFinite(parsedDiscountInput) && parsedDiscountInput > 0
      ? parsedDiscountInput
      : 0;
  const previewDiscountVal =
    discountMode === 'percent'
      ? Math.min(100, Math.max(0, Math.round(validDiscountRaw * 100) / 100))
      : Math.min(summary.classDefaultMonthlyFee, Math.max(0, Math.round(validDiscountRaw)));
  const previewDiscountAmount =
    discountMode === 'percent'
      ? Math.min(
          summary.classDefaultMonthlyFee,
          Math.round((summary.classDefaultMonthlyFee * previewDiscountVal) / 100)
        )
      : previewDiscountVal;
  const previewNetMonthly = Math.max(0, summary.classDefaultMonthlyFee - previewDiscountAmount);
  const previewAnnualTuition = previewNetMonthly * 12;
  const previewAnnualSavings = previewDiscountAmount * 12;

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
      const hasDiscount = previewDiscountVal > 0 && previewDiscountAmount > 0;
      const nextDiscountType: MonthlyDiscountType = hasDiscount ? discountMode : 'none';
      const nextDiscountValue = hasDiscount ? previewDiscountVal : null;
      const nextDiscountNote = hasDiscount ? discountNoteInput.trim().slice(0, 200) : '';

      await updateStudent(student.id, {
        dafEnabled: dafChecked && nextCustomAdmission !== null,
        customAdmissionFee: nextCustomAdmission,
        dmfEnabled: hasDiscount,
        customMonthlyFee: hasDiscount ? previewNetMonthly : null,
        monthlyDiscountType: nextDiscountType,
        monthlyDiscountValue: nextDiscountValue,
        monthlyDiscountNote: nextDiscountNote,
      });
      pushToast(
        'success',
        hasDiscount
          ? tx(
              language,
              `Monthly discount saved! Net fee: ${formatTk(previewNetMonthly)}/mo (12-mo tuition: ${formatTk(previewAnnualTuition)})`,
              `মাসিক ডিসকাউন্ট সংরক্ষিত! প্রযোজ্য বেতন: ${formatTk(previewNetMonthly)}/মাস (১২ মাসে: ${formatTk(previewAnnualTuition)})`
            )
          : tx(
              language,
              'Monthly fee reset to standard class rate.',
              'মাসিক বেতন শ্রেণির নির্ধারিত হারে ফিরিয়ে আনা হয়েছে।'
            )
      );
      if (!defaultExpandDiscountEditor) {
        setEditingCustom(false);
      }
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
        monthlyDiscountType: 'none',
        monthlyDiscountValue: null,
        monthlyDiscountNote: '',
      });
      setDiscountMode('fixed');
      setDiscountValueInput('');
      setDiscountNoteInput('');
      setDafChecked(false);
      setCustomAdmissionInput('');
      pushToast(
        'info',
        tx(language, 'Student fee discount cleared to class default.', 'শিক্ষার্থীর ফি ডিসকাউন্ট রিসেট করা হয়েছে।')
      );
      if (!defaultExpandDiscountEditor) {
        setEditingCustom(false);
      }
    } finally {
      setSavingCustom(false);
    }
  };

  const handleSaveExtraDue = async (e: React.FormEvent) => {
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
    const cleanNote = extraDueNote.trim().slice(0, 160);
    setSavingExtraDue(true);
    try {
      await addStudentExtraDue(student.id, {
        amount: numericAmt,
        note: cleanNote,
        educationYear: selectedYear,
      });
      setExtraDueAmount('');
      setExtraDueNote('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to save due fee.', 'বকেয়া ফি সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingExtraDue(false);
    }
  };

  const handleConfirmRequestDeleteExtraDue = async () => {
    if (!pendingDeleteDueRow || !allowExtraDue) return;
    setRequestingDueDelete(true);
    try {
      const details = `${student.fullName} (${student.className}, ${pendingDeleteDueRow.educationYear}) — ৳${Math.round(pendingDeleteDueRow.amount).toLocaleString()} (${pendingDeleteDueRow.note})`;
      await submitAdminApprovalRequest({
        actionType: 'DELETE_STUDENT_DUE',
        targetId: pendingDeleteDueRow.id,
        details,
        payload: {
          kind: 'DELETE_STUDENT_DUE',
          studentId: student.id,
          studentName: student.fullName,
          className: student.className,
          dueId: pendingDeleteDueRow.id,
          amount: Math.round(pendingDeleteDueRow.amount),
          note: pendingDeleteDueRow.note,
          educationYear: pendingDeleteDueRow.educationYear,
        },
      });
      setPendingDeleteDueRow(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to submit deletion request.', 'ডিলিট অনুরোধ পাঠানো যায়নি।')
      );
    } finally {
      setRequestingDueDelete(false);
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
            <SiblingBadge count={studentSiblings.length} language={language} compact />
            {summary.hasCustomAdmissionFee && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold font-mono-num">
                DAF: {formatTk(summary.admissionFeeApplied)}
              </span>
            )}
            {summary.monthlyDiscountAmount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-[#F3E5F5] text-[#6A1B9A] text-[11px] font-bold font-mono-num">
                {summary.monthlyDiscountType === 'percent'
                  ? tx(
                      language,
                      `${fmtDigits(summary.monthlyDiscountValue, language)}% Off (−${formatTk(summary.monthlyDiscountAmount)}/mo)`,
                      `${fmtDigits(summary.monthlyDiscountValue, language)}% ছাড় (−${formatTk(summary.monthlyDiscountAmount)}/মাস)`
                    )
                  : tx(
                      language,
                      `Discount: −${formatTk(summary.monthlyDiscountAmount)}/mo`,
                      `ডিসকাউন্ট: −${formatTk(summary.monthlyDiscountAmount)}/মাস`
                    )}
              </span>
            )}
            {summary.isFrozenByLeft && (
              <span className="px-2 py-0.5 rounded-md bg-rose-100 border border-rose-200 text-rose-800 text-[11px] font-bold">
                {tx(
                  language,
                  `Left School${summary.frozenLeftDate ? ` (${formatDateDMYDash(summary.frozenLeftDate, 'en')})` : ''} · Tuition Frozen`,
                  `স্কুল ত্যাগ${summary.frozenLeftDate ? ` (${formatDateDMYDash(summary.frozenLeftDate, 'bn')})` : ''} · বেতন স্থগিত`
                )}
              </span>
            )}
          </div>
          <p className="text-[11.5px] text-[#65676B] mt-0.5">
            {summary.isManualDueOnlyYear ? (
              <span className="font-semibold text-slate-600">
                {tx(
                  language,
                  `${summary.educationYear} Fee Mode: Manual Added Due Only (Automatic monthly tuition starts Jan 2027)`,
                  `${fmtDigits(summary.educationYear, 'bn')} ফি মোড: শুধুমাত্র যোগকৃত বকেয়া (স্বয়ংক্রিয় মাসিক বেতন জানু ২০২৭ থেকে)`
                )}
              </span>
            ) : summary.isMonthlyFeeConfigured ? (
              <>
                {tx(
                  language,
                  `Monthly Fee Rate: ${formatTk(summary.applicableMonthlyFee)} / month`,
                  `মাসিক বেতন হার: ${formatTk(summary.applicableMonthlyFee)} / মাস`
                )}
                {summary.monthlyDiscountAmount > 0 && (
                  <span className="ml-1.5 text-[#65676B]">
                    ({tx(language, 'Base:', 'মূল ফি:')} {formatTk(summary.classDefaultMonthlyFee)}
                    {summary.monthlyDiscountNote ? ` · ${summary.monthlyDiscountNote}` : ''})
                  </span>
                )}
              </>
            ) : (
              <span className="font-bold text-amber-700">
                {tx(
                  language,
                  'Monthly Fee Rate: Not Set (Pending Setup)',
                  'মাসিক বেতন হার: নির্ধারিত নয় (সেটআপ বাকি)'
                )}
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

      {studentSiblings.length > 0 && (
        <SiblingsInSchoolCard
          siblings={studentSiblings}
          language={language}
          compact
          noteText={tx(
            language,
            `Separate fee ledger strictly for ${student.fullName} (ID: ${student.id}). Receipts & monthly fees never mix with siblings.`,
            `${student.fullNameBn || student.fullName} (ID: ${student.id})-এর সম্পূর্ণ আলাদা ফি হিসাব। ভাই-বোনের ফি ও রসিদ কখনো মিশ্রিত হবে না।`
          )}
          onOpenSibling={
            effectiveRole !== 'student'
              ? (sib) => openEntityProfile({ kind: 'student', studentId: sib.id })
              : undefined
          }
        />
      )}

      {/* TOP SUMMARY CARD: 2026 Manual Added Due Only | 2027+ Cumulative Through December */}
      <div className="rounded-xl bg-gradient-to-br from-[#1877F2] via-[#1565C0] to-[#0D47A1] text-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-white/85 text-[11.5px] font-semibold uppercase tracking-wide">
              <Wallet className="w-3.5 h-3.5" />
              <span>
                {summary.isManualDueOnlyYear
                  ? tx(
                      language,
                      `${summary.educationYear} Total Payable (Added Dues)`,
                      `${fmtDigits(summary.educationYear, 'bn')} মোট প্রদেয় (যোগকৃত বকেয়া)`
                    )
                  : tx(
                      language,
                      `Total Payable (Up to December ${summary.educationYear})`,
                      `মোট প্রদেয় ফি (ডিসেম্বর ${fmtDigits(summary.educationYear, 'bn')} পর্যন্ত)`
                    )}
              </span>
            </div>
            <div className="text-[28px] font-extrabold leading-tight mt-1 font-mono-num">
              {formatTk(summary.accruedPayable)}
            </div>
            <div className="text-[11.5px] text-white/80 mt-1">
              {(() => {
                if (summary.isManualDueOnlyYear) {
                  return summary.extraDuesTotal > 0
                    ? tx(
                        language,
                        `Calculated strictly from ${summary.extraDueRows.length} manually added ${summary.educationYear} due entry(s). No automatic monthly tuition in ${summary.educationYear}.`,
                        `${fmtDigits(summary.educationYear, 'bn')} সালের ${fmtDigits(summary.extraDueRows.length, 'bn')}টি হাতে যোগ করা বকেয়া এন্ট্রি থেকে হিসাব করা হয়েছে। ${fmtDigits(summary.educationYear, 'bn')} সালে স্বয়ংক্রিয় মাসিক বেতন নেই।`
                      )
                    : tx(
                        language,
                        `Year ${summary.educationYear} tracks manually added due entries only. Automatic monthly tuition fees start from January 2027.`,
                        `${fmtDigits(summary.educationYear, 'bn')} সালে শুধুমাত্র হাতে যোগ করা বকেয়া হিসাব হয়। স্বয়ংক্রিয় মাসিক বেতন জানুয়ারি ২০২৭ থেকে শুরু হবে।`
                      );
                }
                if (summary.balanceStatus === 'not_set') {
                  return tx(
                    language,
                    'Monthly tuition fee rate is not configured yet for this student/class.',
                    'এই শিক্ষার্থী বা শ্রেণির মাসিক বেতন এখনো নির্ধারণ করা হয়নি।'
                  );
                }
                const examsTotal = summary.examFeeRows.reduce((acc, row) => acc + row.payable, 0);
                const sessionFeeVal =
                  summary.otherFeeRows.find((r) => r.id === 'session')?.payable ??
                  summary.classFeeStructure.sessionFee;
                const othersFeeVal =
                  summary.otherFeeRows.find((r) => r.id === 'others')?.payable ??
                  summary.classFeeStructure.othersFee;
                const billableM = summary.billableMonthsInYear;
                const carry2026Suffix =
                  summary.carriedForward2026Due > 0
                    ? tx(
                        language,
                        ` + 2026 Carried Due (${formatTk(summary.carriedForward2026Due)})`,
                        ` + ২০২৬ বকেয়া জের (${formatTk(summary.carriedForward2026Due)})`
                      )
                    : '';
                const extraDueSuffix =
                  summary.extraDuesTotal > 0
                    ? tx(
                        language,
                        ` + Added Due (${formatTk(summary.extraDuesTotal)})`,
                        ` + যোগকৃত বকেয়া (${formatTk(summary.extraDuesTotal)})`
                      )
                    : '';
                const frozenSuffix = summary.isFrozenByLeft
                  ? tx(
                      language,
                      ` · Frozen after month ${billableM}`,
                      ` · ${fmtDigits(billableM, 'bn')} মাস পর স্থগিত`
                    )
                  : '';
                if (summary.isNewAdmission) {
                  return (
                    tx(
                      language,
                      `Admission (${formatTk(summary.admissionFeeApplied)}) + ${billableM} × ${formatTk(summary.applicableMonthlyFee)} Monthly (Jan–Dec) + Exams (${formatTk(examsTotal)}) + Session (${formatTk(sessionFeeVal)}) + Others (${formatTk(othersFeeVal)})`,
                      `ভর্তি (${formatTk(summary.admissionFeeApplied)}) + ${fmtDigits(billableM, 'bn')} × ${formatTk(summary.applicableMonthlyFee)} মাসিক (জানু–ডিসে) + পরীক্ষা (${formatTk(examsTotal)}) + সেশন (${formatTk(sessionFeeVal)}) + অন্যান্য (${formatTk(othersFeeVal)})`
                    ) +
                    carry2026Suffix +
                    extraDueSuffix +
                    frozenSuffix
                  );
                }
                return (
                  tx(
                    language,
                    `${billableM} × ${formatTk(summary.applicableMonthlyFee)} Monthly (Jan–Dec) + Exams (${formatTk(examsTotal)}) + Session (${formatTk(sessionFeeVal)}) + Others (${formatTk(othersFeeVal)}) · Admission Fee: ৳0`,
                    `${fmtDigits(billableM, 'bn')} × ${formatTk(summary.applicableMonthlyFee)} মাসিক (জানু–ডিসে) + পরীক্ষা (${formatTk(examsTotal)}) + সেশন (${formatTk(sessionFeeVal)}) + অন্যান্য (${formatTk(othersFeeVal)}) · ভর্তি ফি: ৳০`
                  ) +
                  carry2026Suffix +
                  extraDueSuffix +
                  frozenSuffix
                );
              })()}
            </div>
          </div>

          <div
            className={`grid gap-2 w-full sm:w-auto ${
              !summary.isManualDueOnlyYear && summary.carriedForward2026Due > 0
                ? 'grid-cols-2 sm:grid-cols-4 sm:min-w-[440px]'
                : 'grid-cols-3 sm:min-w-[330px]'
            }`}
          >
            {!summary.isManualDueOnlyYear && summary.carriedForward2026Due > 0 && (
              <div className="rounded-lg bg-amber-400/25 border border-amber-200/50 backdrop-blur-sm px-2.5 py-2">
                <div className="text-[10.5px] font-semibold text-amber-100">
                  {tx(language, 'Previous Due (Due 2026)', 'পূর্ববর্তী বকেয়া (Due 2026)')}
                </div>
                <div className="text-[14px] font-extrabold text-[#FFE082] mt-0.5 font-mono-num">
                  Due 2026: {formatTk(summary.carriedForward2026Due)}
                </div>
              </div>
            )}
            <div className="rounded-lg bg-white/15 backdrop-blur-sm px-2.5 py-2">
              <div className="text-[10.5px] font-semibold text-white/80">
                {summary.isManualDueOnlyYear
                  ? tx(language, 'Fee Mode', 'ফি মোড')
                  : tx(
                      language,
                      `Yearly Total Fee (${summary.educationYear})`,
                      `বাৎসরিক মোট ফি (${fmtDigits(summary.educationYear, 'bn')})`
                    )}
              </div>
              <div className="text-[15px] font-extrabold text-white mt-0.5 font-mono-num">
                {summary.isManualDueOnlyYear
                  ? tx(language, 'Manual Due', 'শুধু বকেয়া')
                  : summary.isMonthlyFeeConfigured
                    ? formatTk(summary.currentYearFeeTotal)
                    : tx(language, 'Not Set', 'নির্ধারিত নয়')}
              </div>
            </div>
            <div className="rounded-lg bg-white/15 backdrop-blur-sm px-2.5 py-2">
              <div className="text-[10.5px] font-semibold text-white/80">
                {tx(language, 'Total Paid', 'মোট প্রদানকৃত')}
              </div>
              <div className="text-[15px] font-extrabold text-[#B9F6CA] mt-0.5 font-mono-num">
                {formatTk(summary.totalPaid)}
              </div>
            </div>
            <div className="rounded-lg bg-white/15 backdrop-blur-sm px-2.5 py-2">
              <div className="text-[10.5px] font-semibold text-white/80">
                {summary.balanceStatus === 'advance'
                  ? tx(language, 'Advance', 'অগ্রিম')
                  : summary.isManualDueOnlyYear
                    ? summary.accruedDueAmount > 0
                      ? tx(language, 'Due 2026', 'বকেয়া ২০২৬ (Due 2026)')
                      : tx(language, 'Due Balance', 'বকেয়া')
                    : tx(language, 'Net Remaining Due', 'মোট বকেয়া')}
              </div>
              <div className="text-[15px] font-extrabold text-[#FFE082] mt-0.5 font-mono-num">
                {summary.balanceStatus === 'not_set' || summary.balanceStatus === 'no_due_added'
                  ? '—'
                  : summary.balanceStatus === 'advance'
                    ? formatTk(summary.advanceAmount)
                    : summary.balanceStatus === 'paid'
                      ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                      : summary.isManualDueOnlyYear && summary.accruedDueAmount > 0
                        ? `Due 2026: ${formatTk(summary.accruedDueAmount)}`
                        : formatTk(summary.accruedDueAmount)}
              </div>
            </div>
          </div>
        </div>

        {/* Payment Progress Bar */}
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] text-white/85 mb-1">
            <span>
              {summary.isManualDueOnlyYear
                ? tx(language, '2026 Added Due Payment Progress', '২০২৬ যোগকৃত বকেয়া পরিশোধের অগ্রগতি')
                : tx(
                    language,
                    'Cumulative Payment Progress (Jan – Dec)',
                    'বার্ষিক পরিশোধের অগ্রগতি (জানু – ডিসে)'
                  )}
            </span>
            <span className="font-bold">
              {summary.balanceStatus === 'no_due_added'
                ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                : summary.balanceStatus === 'not_set'
                  ? tx(language, 'Pending Setup', 'সেটআপ বাকি')
                  : `${fmtDigits(paidPercent, language)}%`}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-white/20 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                summary.balanceStatus === 'no_due_added'
                  ? 'bg-slate-300/60'
                  : summary.balanceStatus === 'not_set'
                    ? 'bg-amber-300/60'
                    : 'bg-[#69F0AE]'
              }`}
              style={{
                width: `${
                  summary.balanceStatus === 'not_set' || summary.balanceStatus === 'no_due_added'
                    ? 0
                    : paidPercent
                }%`,
              }}
            />
          </div>
        </div>

        {/* Current Balance Status Banner */}
        <div
          className={`mt-3 rounded-lg px-3 py-2 border flex flex-wrap items-center justify-between gap-2 ${
            summary.balanceStatus === 'due'
              ? 'bg-rose-500/25 border-rose-300/50'
              : summary.balanceStatus === 'advance'
                ? 'bg-sky-400/25 border-sky-200/50'
                : summary.balanceStatus === 'no_due_added'
                  ? 'bg-slate-900/25 border-white/25'
                  : summary.balanceStatus === 'not_set'
                    ? 'bg-amber-400/20 border-amber-200/60'
                    : 'bg-emerald-500/25 border-emerald-300/50'
          }`}
        >
          <div className="text-[11.5px] text-white/95">
            <span className="font-bold">
              {summary.isManualDueOnlyYear
                ? tx(
                    language,
                    `${summary.educationYear} Balance Status (Manual Due Only):`,
                    `${fmtDigits(summary.educationYear, 'bn')} হিসাব অবস্থা (শুধু যোগকৃত বকেয়া):`
                  )
                : tx(
                    language,
                    `Current Balance Status (Jan – Dec · ${fmtDigits(summary.elapsedMonths, language)} mo):`,
                    `বর্তমান হিসাব অবস্থা (জানু – ডিসে · ${fmtDigits(summary.elapsedMonths, 'bn')} মাস):`
                  )}
            </span>{' '}
            {summary.balanceStatus !== 'not_set' && summary.balanceStatus !== 'no_due_added' && (
              <span className="font-extrabold font-mono-num">
                {formatTk(summary.accruedPayable)}
              </span>
            )}
            {summary.balanceStatus === 'advance' && (
              <span className="ml-1.5 text-[10.5px] text-sky-100">
                ({tx(language, 'Advance credit balance', 'অগ্রিম জমা রয়েছে')})
              </span>
            )}
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-md text-[11.5px] font-extrabold ${
              summary.balanceStatus === 'due'
                ? 'bg-rose-600 text-white'
                : summary.balanceStatus === 'advance'
                  ? 'bg-sky-500 text-white'
                  : summary.balanceStatus === 'no_due_added'
                    ? 'bg-slate-200 text-slate-800'
                    : summary.balanceStatus === 'not_set'
                      ? 'bg-amber-100 text-amber-950'
                      : 'bg-emerald-500 text-white'
            }`}
          >
            {summary.balanceStatus === 'due'
              ? summary.educationYear === '2026'
                ? `Due 2026: ${formatTk(summary.accruedDueAmount)}`
                : `${tx(language, 'Net Due', 'মোট বকেয়া')}: ${formatTk(summary.accruedDueAmount)}`
              : summary.balanceStatus === 'advance'
                ? `${tx(language, 'Advance', 'অগ্রিম')}: ${formatTk(summary.advanceAmount)}`
                : summary.balanceStatus === 'no_due_added'
                  ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                  : summary.balanceStatus === 'not_set'
                    ? tx(language, 'Fee Not Added / Pending Setup', 'ফি নির্ধারিত নয় / সেটআপ বাকি')
                    : tx(language, 'Paid / Clear', 'পরিশোধিত (ক্লিয়ার)')}
          </span>
        </div>
      </div>

      {/* 6-CARD FEE BREAKDOWN SUMMARY (Base Monthly, Discount, Net Monthly, Annual Total, Paid, Remaining Due) */}
      {showSixSummaryCards && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div className="bg-white rounded-xl border border-[#E4E6EB] p-3">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#65676B]">
              {tx(language, 'Base Monthly Fee', 'মূল মাসিক ফি')}
            </p>
            <p className="text-[18px] font-extrabold font-mono-num text-[#1C1E21] mt-1">
              {formatTk(summary.classDefaultMonthlyFee)}
            </p>
            <p className="text-[10.5px] text-[#65676B] mt-0.5">
              {tx(language, 'Standard class rate', 'শ্রেণির নির্ধারিত হার')}
            </p>
          </div>

          <div className="bg-[#FAF5FF] rounded-xl border border-[#E9D5FF] p-3">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#6A1B9A]">
              {tx(language, 'Monthly Discount', 'মাসিক ডিসকাউন্ট')}
            </p>
            <p className="text-[18px] font-extrabold font-mono-num text-[#6A1B9A] mt-1">
              {summary.monthlyDiscountAmount > 0 ? `−${formatTk(summary.monthlyDiscountAmount)}` : formatTk(0)}
            </p>
            <p className="text-[10.5px] text-[#7E22CE] mt-0.5 truncate">
              {summary.monthlyDiscountAmount > 0
                ? summary.monthlyDiscountNote ||
                  (summary.monthlyDiscountType === 'percent'
                    ? tx(
                        language,
                        `${fmtDigits(summary.monthlyDiscountValue, language)}% approved · ${formatTk(summary.annualDiscountTotal)}/yr`,
                        `${fmtDigits(summary.monthlyDiscountValue, language)}% অনুমোদিত · ${formatTk(summary.annualDiscountTotal)}/বছর`
                      )
                    : tx(
                        language,
                        `Saves ${formatTk(summary.annualDiscountTotal)}/year`,
                        `বার্ষিক সাশ্রয় ${formatTk(summary.annualDiscountTotal)}`
                      ))
                : tx(language, 'No discount applied', 'কোনো ডিসকাউন্ট নেই')}
            </p>
          </div>

          <div
            className={`rounded-xl border p-3 ${
              summary.isManualDueOnlyYear
                ? 'bg-slate-50 border-slate-200'
                : summary.isMonthlyFeeConfigured
                  ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                  : 'bg-amber-50 border-amber-200'
            }`}
          >
            <p
              className={`text-[10.5px] font-bold uppercase tracking-wide ${
                summary.isManualDueOnlyYear
                  ? 'text-slate-600'
                  : summary.isMonthlyFeeConfigured
                    ? 'text-[#1D4ED8]'
                    : 'text-amber-800'
              }`}
            >
              {tx(language, 'Net Monthly Fee', 'নিট মাসিক ফি')}
            </p>
            <p
              className={`text-[18px] font-extrabold font-mono-num mt-1 ${
                summary.isManualDueOnlyYear
                  ? 'text-slate-700'
                  : summary.isMonthlyFeeConfigured
                    ? 'text-[#1877F2]'
                    : 'text-amber-800'
              }`}
            >
              {summary.isManualDueOnlyYear
                ? tx(language, 'N/A (2026)', 'প্রযোজ্য নয়')
                : summary.isMonthlyFeeConfigured
                  ? formatTk(summary.applicableMonthlyFee)
                  : tx(language, 'Not Set', 'নির্ধারিত নয়')}
            </p>
            <p
              className={`text-[10.5px] mt-0.5 font-mono-num ${
                summary.isManualDueOnlyYear
                  ? 'text-slate-500'
                  : summary.isMonthlyFeeConfigured
                    ? 'text-[#1D4ED8]'
                    : 'text-amber-700'
              }`}
            >
              {summary.isManualDueOnlyYear
                ? tx(language, 'Manual due only (starts 2027)', 'শুধু বকেয়া (শুরু ২০২৭)')
                : summary.isMonthlyFeeConfigured
                  ? tx(
                      language,
                      `${summary.billableMonthsInYear} mo (Jan–Dec) = ${formatTk(summary.applicableMonthlyFee * summary.billableMonthsInYear)}`,
                      `${fmtDigits(summary.billableMonthsInYear, 'bn')} মাস (জানু–ডিসে) = ${formatTk(summary.applicableMonthlyFee * summary.billableMonthsInYear)}`
                    )
                  : tx(language, 'Pending fee setup', 'ফি সেটআপ বাকি')}
            </p>
          </div>

          <div className="bg-white rounded-xl border border-[#E4E6EB] p-3">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#65676B]">
              {summary.isManualDueOnlyYear
                ? tx(language, 'Total Added Dues', 'মোট যোগকৃত বকেয়া')
                : tx(
                    language,
                    `Yearly Total Fee (${summary.educationYear})`,
                    `বাৎসরিক মোট ফি (${fmtDigits(summary.educationYear, 'bn')})`
                  )}
            </p>
            <p className="text-[18px] font-extrabold font-mono-num text-[#1C1E21] mt-1">
              {formatTk(
                summary.isManualDueOnlyYear ? summary.yearlyTotal : summary.currentYearFeeTotal
              )}
            </p>
            <p className="text-[10.5px] text-[#65676B] mt-0.5">
              {summary.carriedForward2026Due > 0
                ? tx(
                    language,
                    `+ Due 2026: ${formatTk(summary.carriedForward2026Due)} (Total ${formatTk(summary.yearlyTotal)})`,
                    `+ Due 2026: ${formatTk(summary.carriedForward2026Due)} (মোট ${formatTk(summary.yearlyTotal)})`
                  )
                : tx(
                    language,
                    `Session ${summary.educationYear}`,
                    `শিক্ষাবর্ষ ${fmtDigits(summary.educationYear, 'bn')}`
                  )}
            </p>
          </div>

          <div className="bg-[#ECFDF5] rounded-xl border border-[#A7F3D0] p-3">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#047857]">
              {tx(language, 'Total Paid', 'মোট প্রদানকৃত')}
            </p>
            <p className="text-[18px] font-extrabold font-mono-num text-[#059669] mt-1">
              {formatTk(summary.totalPaid)}
            </p>
            <p className="text-[10.5px] text-[#047857] mt-0.5">
              {tx(
                language,
                `${summary.receiptCount} payment(s)`,
                `${fmtDigits(summary.receiptCount, 'bn')}টি পেমেন্ট`
              )}
            </p>
          </div>

          <div
            className={`rounded-xl border p-3 ${
              summary.balanceStatus === 'no_due_added'
                ? 'bg-slate-50 border-slate-200'
                : summary.balanceStatus === 'not_set'
                  ? 'bg-amber-50 border-amber-200'
                  : summary.remainingYearlyBalance > 0
                    ? 'bg-[#FFF5F5] border-[#FECACA]'
                    : 'bg-[#ECFDF5] border-[#A7F3D0]'
            }`}
          >
            <p
              className={`text-[10.5px] font-bold uppercase tracking-wide ${
                summary.balanceStatus === 'no_due_added'
                  ? 'text-slate-600'
                  : summary.balanceStatus === 'not_set'
                    ? 'text-amber-800'
                    : summary.remainingYearlyBalance > 0
                      ? 'text-[#B91C1C]'
                      : 'text-[#047857]'
              }`}
            >
              {summary.isManualDueOnlyYear && summary.remainingYearlyBalance > 0
                ? tx(language, 'Due 2026', 'বকেয়া ২০২৬ (Due 2026)')
                : tx(language, 'Net Remaining Due', 'মোট বকেয়া')}
            </p>
            <p
              className={`text-[18px] font-extrabold font-mono-num mt-1 ${
                summary.balanceStatus === 'no_due_added'
                  ? 'text-slate-600'
                  : summary.balanceStatus === 'not_set'
                    ? 'text-amber-800'
                    : summary.remainingYearlyBalance > 0
                      ? 'text-[#DC2626]'
                      : 'text-[#059669]'
              }`}
            >
              {summary.balanceStatus === 'no_due_added'
                ? '—'
                : summary.balanceStatus === 'not_set'
                  ? tx(language, 'Not Set', 'নির্ধারিত নয়')
                  : summary.remainingYearlyBalance === 0
                    ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                    : summary.isManualDueOnlyYear
                      ? `Due 2026: ${formatTk(summary.remainingYearlyBalance)}`
                      : formatTk(summary.remainingYearlyBalance)}
            </p>
            <p className="text-[10.5px] text-[#65676B] mt-0.5">
              {summary.balanceStatus === 'no_due_added'
                ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                : summary.balanceStatus === 'not_set'
                  ? tx(language, 'Fee Not Added / Pending Setup', 'ফি নির্ধারিত নয় / সেটআপ বাকি')
                  : summary.remainingYearlyBalance > 0
                    ? summary.isManualDueOnlyYear
                      ? tx(language, 'Unpaid 2026 added due', '২০২৬ অপরিশোধিত বকেয়া')
                      : summary.carriedForward2026Due > 0
                        ? tx(language, '(Due 2026 + Yearly Fee) − Paid', '(বকেয়া ২০২৬ + বার্ষিক ফি) − প্রদান')
                        : tx(language, 'Due through December', 'ডিসেম্বর পর্যন্ত বাকি')
                    : tx(language, 'Paid / Clear!', 'পরিশোধিত (ক্লিয়ার)!')}
            </p>
          </div>
        </div>
      )}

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
              summary.balanceStatus === 'no_due_added' ? (
                <div className="h-full min-h-[108px] flex flex-col items-center justify-center text-center py-3">
                  <Clock className="w-7 h-7 text-slate-400 mb-1.5" />
                  <div className="text-[13px] font-bold text-slate-700">
                    {tx(language, 'No Due Added', 'কোনো বকেয়া যোগ করা হয়নি')}
                  </div>
                  <p className="text-[11.5px] text-[#65676B] mt-0.5">
                    {tx(
                      language,
                      `No manual due fees have been added for ${summary.educationYear}.`,
                      `${fmtDigits(summary.educationYear, 'bn')} শিক্ষাবর্ষের জন্য কোনো বকেয়া ফি যোগ করা হয়নি।`
                    )}
                  </p>
                </div>
              ) : summary.balanceStatus === 'not_set' ? (
                <div className="h-full min-h-[108px] flex flex-col items-center justify-center text-center py-3">
                  <AlertCircle className="w-7 h-7 text-amber-600 mb-1.5" />
                  <div className="text-[13px] font-bold text-amber-800">
                    {tx(language, 'Fee Not Added / Pending Setup', 'ফি নির্ধারিত নয় / সেটআপ বাকি')}
                  </div>
                  <p className="text-[11.5px] text-[#65676B] mt-0.5">
                    {tx(
                      language,
                      'No monthly tuition fee rate has been configured yet for this student.',
                      'এই শিক্ষার্থীর মাসিক বেতন এখনো নির্ধারণ করা হয়নি।'
                    )}
                  </p>
                </div>
              ) : (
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
              )
            ) : (
              <div className="space-y-1.5 sm:max-h-[280px] sm:overflow-y-auto touch-pan-y overscroll-y-auto pr-0.5">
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
                summary.isManualDueOnlyYear
                  ? 'bg-slate-200 text-slate-700'
                  : summary.presentMonth.status === 'paid'
                    ? 'bg-[#E8F5E9] text-[#2E7D32]'
                    : summary.presentMonth.status === 'partial'
                      ? 'bg-[#FFF3E0] text-[#E65100]'
                      : summary.presentMonth.status === 'not_set'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-[#FFEBEE] text-[#C62828]'
              }`}
            >
              {summary.isManualDueOnlyYear
                ? tx(language, 'Manual Due Only', 'শুধু যোগকৃত বকেয়া')
                : summary.presentMonth.status === 'paid'
                  ? tx(language, 'Paid', 'পরিশোধিত')
                  : summary.presentMonth.status === 'partial'
                    ? tx(language, 'Partial', 'আংশিক পরিশোধিত')
                    : summary.presentMonth.status === 'not_set'
                      ? tx(language, 'Fee Not Added', 'ফি নির্ধারিত নয়')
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
                    {summary.isManualDueOnlyYear
                      ? '—'
                      : summary.presentMonth.status === 'not_set'
                        ? tx(language, 'Not Set', 'নির্ধারিত নয়')
                        : formatTk(summary.presentMonth.payable)}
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
                {summary.isManualDueOnlyYear
                  ? tx(
                      language,
                      `Automatic monthly tuition is disabled for ${summary.educationYear}. Monthly fees start from January 2027.`,
                      `${fmtDigits(summary.educationYear, 'bn')} সালে স্বয়ংক্রিয় মাসিক বেতন বন্ধ আছে। জানুয়ারি ২০২৭ থেকে মাসিক বেতন শুরু হবে।`
                    )
                  : !summary.isMonthlyFeeConfigured
                    ? tx(
                        language,
                        'Monthly fee rate is not set yet (Pending Setup)',
                        'মাসিক বেতনের হার এখনো নির্ধারণ করা হয়নি (সেটআপ বাকি)'
                      )
                    : summary.hasCustomMonthlyFee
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

      {/* STUDENT PREVIOUS / CUSTOM DUE FEE (৳) SECTION */}
      {(allowExtraDue || summary.extraDueRows.length > 0) && (
        <div className="bg-white rounded-xl border border-[#FFCDD2] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#FFF5F5] text-[#C62828] flex items-center justify-center shrink-0">
                <PlusCircle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-[13.5px] font-bold text-[#1C1E21]">
                  {allowExtraDue
                    ? tx(language, 'Add Previous / Custom Due Fee (৳)', 'পূর্ববর্তী / কাস্টম বকেয়া ফি যোগ করুন (৳)')
                    : tx(language, 'Previous / Custom Due Fees (৳)', 'পূর্ববর্তী / কাস্টম বকেয়া ফি (৳)')}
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
                        'Add previous session dues or custom unpaid fees — included immediately in Total Payable & Due Balance.',
                        'পূর্ববর্তী সেশনের বকেয়া বা কাস্টম বকেয়া ফি যোগ করুন — মোট প্রদেয় ও বকেয়া হিসাবে তাৎক্ষণিকভাবে যুক্ত হবে।'
                      )}
                </p>
              </div>
            </div>
            {allowExtraDue && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                <ShieldAlert className="w-3 h-3" />
                {tx(language, 'Delete requires Admin Approval', 'ডিলিটে অ্যাডমিন অনুমোদন আবশ্যক')}
              </span>
            )}
          </div>

          {allowExtraDue && (
            <form
              onSubmit={handleSaveExtraDue}
              className="rounded-xl bg-[#FFF8F8] border border-[#FFCDD2] p-3 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Due Amount (৳)', 'বকেয়া পরিমাণ (৳)')}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000000}
                    step="1"
                    inputMode="numeric"
                    placeholder=""
                    value={extraDueAmount}
                    onChange={(e) => setExtraDueAmount(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13px] font-bold font-mono-num text-[#1C1E21]"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Reason / Note (Optional)', 'কারণ / বিবরণ (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    placeholder=""
                    value={extraDueNote}
                    onChange={(e) => setExtraDueNote(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13px] text-[#1C1E21]"
                  />
                </div>
                <div className="sm:col-span-3 flex items-end">
                  <button
                    type="submit"
                    disabled={savingExtraDue || !(Number(extraDueAmount) > 0)}
                    className="w-full h-9 px-3 rounded-lg bg-[#E41E3F] hover:bg-[#C81936] disabled:opacity-60 text-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    {savingExtraDue
                      ? tx(language, 'Adding...', 'যোগ হচ্ছে...')
                      : tx(language, 'Add Due Fee', 'বকেয়া ফি যোগ করুন')}
                  </button>
                </div>
              </div>
            </form>
          )}

          {summary.extraDueRows.length > 0 && (
            <div className="space-y-1.5">
              {summary.extraDueRows.map((row) => {
                const isPendingDelete = pendingDueDeleteIds.has(row.id);
                return (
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
                        {isPendingDelete && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                            <Clock className="w-2.5 h-2.5" />
                            {tx(language, 'Pending Admin Approval', 'অ্যাডমিন অনুমোদনের অপেক্ষায়')}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-[#65676B] mt-0.5">
                        {tx(language, 'Date:', 'তারিখ:')}{' '}
                        {row.addedAt ? formatDateDMYDash(row.addedAt, language) : '—'} ·{' '}
                        {tx(language, 'Amount:', 'পরিমাণ:')} {formatTk(row.amount)} ·{' '}
                        {tx(language, 'Paid:', 'পরিশোধ:')} {formatTk(row.paid)}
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
                          disabled={isPendingDelete}
                          onClick={() =>
                            setPendingDeleteDueRow({
                              id: row.id,
                              amount: row.amount,
                              note: row.note,
                              educationYear: row.educationYear || selectedYear,
                            })
                          }
                          title={tx(
                            language,
                            'Request Delete (Admin Approval Required)',
                            'ডিলিট অনুরোধ পাঠান (অ্যাডমিন অনুমোদন আবশ্যক)'
                          )}
                          className="p-1.5 rounded-md bg-rose-50 hover:bg-rose-100 text-[#E41E3F] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <ConfirmModal
            open={Boolean(pendingDeleteDueRow)}
            destructive={true}
            busy={requestingDueDelete}
            title={
              language === 'bn'
                ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.titleBn
                : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.titleEn
            }
            message={
              pendingDeleteDueRow
                ? `${language === 'bn' ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.bn : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.en}\n\n${student.fullName} (${student.className}) · ৳${Math.round(pendingDeleteDueRow.amount).toLocaleString()} — ${pendingDeleteDueRow.note}`
                : ''
            }
            confirmLabel={
              language === 'bn'
                ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.confirmBn
                : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.confirmEn
            }
            onConfirm={handleConfirmRequestDeleteExtraDue}
            onCancel={() => {
              if (!requestingDueDelete) setPendingDeleteDueRow(null);
            }}
          />
        </div>
      )}

      {/* HEADTEACHER / ADMIN ONLY: Monthly Fee Discount (মাসিক ফি ডিসকাউন্ট) & DAF Control */}
      {canEditCustomFee && (
        <div className="bg-white rounded-xl border-2 border-[#D8B4FE] p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#F3E5F5] text-[#6A1B9A] flex items-center justify-center shrink-0">
                <Tag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-[14px] font-extrabold text-[#1C1E21] flex items-center gap-1.5 flex-wrap">
                  <span>
                    {tx(
                      language,
                      'Monthly Fee Discount (মাসিক ফি ডিসকাউন্ট)',
                      'মাসিক ফি ডিসকাউন্ট (Monthly Fee Discount)'
                    )}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#F3E5F5] text-[#6A1B9A] text-[10px] font-bold">
                    {tx(language, 'Headteacher Control', 'প্রধান শিক্ষক নিয়ন্ত্রণ')}
                  </span>
                </h4>
                <p className="text-[11.5px] text-[#65676B] mt-0.5">
                  {summary.monthlyDiscountAmount > 0
                    ? tx(
                        language,
                        `Active Discount: ${summary.monthlyDiscountType === 'percent' ? `${summary.monthlyDiscountValue}% (` : ''}−${formatTk(summary.monthlyDiscountAmount)}/mo${summary.monthlyDiscountType === 'percent' ? ')' : ''} · Net: ${formatTk(summary.applicableMonthlyFee)}/mo · 12-Mo Tuition: ${formatTk(12 * summary.applicableMonthlyFee)}${summary.monthlyDiscountNote ? ` · "${summary.monthlyDiscountNote}"` : ''}`,
                        `সক্রিয় ডিসকাউন্ট: ${summary.monthlyDiscountType === 'percent' ? `${fmtDigits(summary.monthlyDiscountValue, 'bn')}% (` : ''}−${formatTk(summary.monthlyDiscountAmount)}/মাস${summary.monthlyDiscountType === 'percent' ? ')' : ''} · নিট বেতন: ${formatTk(summary.applicableMonthlyFee)}/মাস · ১২ মাসে: ${formatTk(12 * summary.applicableMonthlyFee)}${summary.monthlyDiscountNote ? ` · "${summary.monthlyDiscountNote}"` : ''}`
                      )
                    : tx(
                        language,
                        `Standard Class Monthly Fee: ${formatTk(summary.classDefaultMonthlyFee)}/mo (No monthly discount applied yet).`,
                        `শ্রেণির নির্ধারিত মাসিক বেতন: ${formatTk(summary.classDefaultMonthlyFee)}/মাস (এখনো কোনো ডিসকাউন্ট দেওয়া হয়নি)।`
                      )}
                </p>
              </div>
            </div>
            {!editingCustom && (
              <button
                type="button"
                onClick={() => setEditingCustom(true)}
                className="px-3 py-1.5 rounded-lg bg-[#6A1B9A] hover:bg-[#4A148C] text-white font-semibold text-[12px] inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {tx(language, 'Set Monthly Discount', 'মাসিক ডিসকাউন্ট সেট করুন')}
              </button>
            )}
          </div>

          {editingCustom && (
            <form
              onSubmit={handleSaveCustomFee}
              className="mt-3 pt-3 border-t border-[#F0F2F5] space-y-3"
            >
              {/* Discount Mode Toggle: Fixed Taka vs Percentage */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-[11.5px] font-bold text-[#1C1E21]">
                    {tx(language, 'Discount Type', 'ডিসকাউন্টের ধরন')}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F0F2F5]">
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountMode('fixed');
                        setDiscountValueInput(
                          previewDiscountAmount > 0 ? String(previewDiscountAmount) : ''
                        );
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-[12px] font-bold transition-colors flex items-center justify-center gap-1 ${
                        discountMode === 'fixed'
                          ? 'bg-[#6A1B9A] text-white shadow-xs'
                          : 'text-[#65676B] hover:text-[#1C1E21]'
                      }`}
                    >
                      <span>৳</span>
                      <span>{tx(language, 'Fixed (৳/mo)', 'নির্দিষ্ট (৳/মাস)')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountMode('percent');
                        if (summary.classDefaultMonthlyFee > 0 && previewDiscountAmount > 0) {
                          const pct = Math.min(
                            100,
                            Math.round((previewDiscountAmount / summary.classDefaultMonthlyFee) * 100)
                          );
                          setDiscountValueInput(String(pct));
                        } else {
                          setDiscountValueInput('');
                        }
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-[12px] font-bold transition-colors flex items-center justify-center gap-1 ${
                        discountMode === 'percent'
                          ? 'bg-[#6A1B9A] text-white shadow-xs'
                          : 'text-[#65676B] hover:text-[#1C1E21]'
                      }`}
                    >
                      <Percent className="w-3.5 h-3.5" />
                      <span>{tx(language, 'Percent (%)', 'শতাংশ (%)')}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11.5px] font-bold text-[#1C1E21]">
                    {discountMode === 'percent'
                      ? tx(language, 'Monthly Discount (%)', 'মাসিক ডিসকাউন্ট (%)')
                      : tx(language, 'Monthly Discount Amount (৳)', 'মাসিক ডিসকাউন্টের পরিমাণ (৳)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={discountMode === 'percent' ? 100 : summary.classDefaultMonthlyFee || 1000000}
                    step={discountMode === 'percent' ? '0.5' : '1'}
                    value={discountValueInput}
                    onChange={(e) => setDiscountValueInput(e.target.value)}
                    placeholder=""
                    className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#CED0D4] focus:border-[#6A1B9A] focus:bg-white outline-none text-[14px] font-bold font-mono-num text-[#1C1E21]"
                  />
                </div>
              </div>

              {/* Optional Discount Reason / Note */}
              <div className="space-y-1">
                <label className="block text-[11.5px] font-bold text-[#1C1E21]">
                  {tx(
                    language,
                    'Discount Reason / Note (Optional)',
                    'ডিসকাউন্টের কারণ / নোট (ঐচ্ছিক)'
                  )}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={discountNoteInput}
                  onChange={(e) => setDiscountNoteInput(e.target.value)}
                  placeholder=""
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#CED0D4] focus:border-[#6A1B9A] focus:bg-white outline-none text-[13px] text-[#1C1E21]"
                />
              </div>

              {/* Live Calculation Preview Banner */}
              <div className="rounded-xl bg-[#FAF5FF] border border-[#E9D5FF] p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div>
                  <p className="text-[10px] font-bold text-[#65676B] uppercase">
                    {tx(language, 'Base / Mo', 'মূল / মাস')}
                  </p>
                  <p className="text-[13.5px] font-extrabold font-mono-num text-[#1C1E21]">
                    {formatTk(summary.classDefaultMonthlyFee)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-[#6A1B9A] uppercase">
                    {tx(language, 'Discount / Mo', 'ছাড় / মাস')}
                  </p>
                  <p className="text-[13.5px] font-extrabold font-mono-num text-[#6A1B9A]">
                    −{formatTk(previewDiscountAmount)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-[#1D4ED8] uppercase">
                    {tx(language, 'Net Monthly', 'নিট মাসিক')}
                  </p>
                  <p className="text-[13.5px] font-extrabold font-mono-num text-[#1877F2]">
                    {formatTk(previewNetMonthly)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-[#047857] uppercase">
                    {tx(language, '12-Mo Tuition', '১২ মাসের ফি')}
                  </p>
                  <p className="text-[13.5px] font-extrabold font-mono-num text-[#059669]">
                    {formatTk(previewAnnualTuition)}
                  </p>
                  {previewAnnualSavings > 0 && (
                    <p className="text-[9.5px] font-bold text-[#6A1B9A]">
                      {tx(
                        language,
                        `Saves ${formatTk(previewAnnualSavings)}/yr`,
                        `বার্ষিক ছাড় ${formatTk(previewAnnualSavings)}`
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* Optional Admission Fee Discount (DAF) toggle for New Admissions */}
              {summary.isNewAdmission && (
                <div className="rounded-xl border border-[#E4E6EB] bg-[#F7F8FA] p-2.5 space-y-2">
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
                      DAF — {tx(language, 'Custom Discounted Admission Fee', 'ছাড়কৃত ভর্তি ফি')}
                    </span>
                  </label>
                  {dafChecked && (
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={customAdmissionInput}
                      onChange={(e) => setCustomAdmissionInput(e.target.value)}
                      placeholder=""
                      className="w-full h-9 px-3 rounded-lg bg-white border border-[#CED0D4] text-[13.5px] font-bold font-mono-num text-[#1C1E21]"
                    />
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingCustom}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#6A1B9A] hover:bg-[#4A148C] text-white font-bold text-[12.5px] inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingCustom
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save Discount', 'ডিসকাউন্ট সংরক্ষণ করুন')}
                </button>
                {(summary.monthlyDiscountAmount > 0 || summary.hasCustomMonthlyFee || summary.hasCustomAdmissionFee) && (
                  <button
                    type="button"
                    disabled={savingCustom}
                    onClick={handleResetToClassDefault}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#1C1E21] font-semibold text-[12px] inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {tx(language, 'Reset to Default', 'ডিফল্ট ফিরিয়ে আনুন')}
                  </button>
                )}
                {!defaultExpandDiscountEditor && (
                  <button
                    type="button"
                    onClick={() => setEditingCustom(false)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl text-[#65676B] hover:bg-[#F0F2F5] font-semibold text-[12px]"
                  >
                    {tx(language, 'Cancel', 'বাতিল')}
                  </button>
                )}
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
                      summary.isManualDueOnlyYear && m.status === 'not_set'
                        ? 'border-slate-200 bg-slate-50'
                        : m.status === 'not_set'
                          ? 'border-amber-200 bg-amber-50/50'
                          : m.period === 'current'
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
                          summary.isManualDueOnlyYear && m.status === 'not_set'
                            ? 'bg-slate-200 text-slate-600'
                            : m.status === 'not_set'
                              ? 'bg-amber-100 text-amber-900'
                              : m.status === 'paid'
                                ? 'bg-[#E8F5E9] text-[#2E7D32]'
                                : m.status === 'partial'
                                  ? 'bg-[#FFF3E0] text-[#E65100]'
                                  : m.period === 'upcoming'
                                    ? 'bg-[#E4E6EB] text-[#65676B]'
                                    : 'bg-[#FFEBEE] text-[#C62828]'
                        }`}
                      >
                        {summary.isManualDueOnlyYear && m.status === 'not_set'
                          ? tx(language, 'N/A', 'প্রযোজ্য নয়')
                          : m.status === 'not_set'
                            ? tx(language, 'Not Set', 'নির্ধারিত নয়')
                            : m.status === 'paid'
                              ? tx(language, 'Paid', 'পরিশোধ')
                              : m.status === 'partial'
                                ? tx(language, 'Partial', 'আংশিক')
                                : m.period === 'upcoming'
                                  ? tx(language, 'Upcoming', 'আসন্ন')
                                  : tx(language, 'Due', 'বকেয়া')}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#65676B]">
                      <span>
                        {summary.isManualDueOnlyYear && m.status === 'not_set'
                          ? tx(language, 'Manual Due Only', 'শুধু যোগকৃত বকেয়া')
                          : m.status === 'not_set'
                            ? tx(language, 'Fee Not Added', 'ফি নির্ধারিত নয়')
                            : formatTk(m.payable)}
                      </span>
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
