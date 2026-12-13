import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  CreditCard,
  Edit3,
  GraduationCap,
  Hash,
  Layers,
  Percent,
  ShieldAlert,
  X,
} from 'lucide-react';
import { fmtDigits, localizeClassName, tx, type AppLang } from '../lib/i18n';
import {
  extractEducationYear,
  getEducationYearOptions,
  getStudentSessionYear,
} from '../lib/utils';
import type {
  AdmissionFeeStatus,
  AdmissionRecord,
  FeeReceiptRecord,
  StudentRecord,
} from '../types';
import { findExistingSiblingsByPhone } from '../lib/siblings';
import { SiblingBadge, SiblingsInSchoolCard } from './SiblingsInfoCard';

export interface AdmissionApprovalPayload {
  rollNumber: string;
  section: string;
  session: string;
  admissionFeeAmount?: number;
  admissionFeeDiscount?: number;
  discountNote?: string;
  admissionFeeStatus?: AdmissionFeeStatus;
  admissionFeePaidAmount?: number;
  paymentMethod?: FeeReceiptRecord['paymentMethod'];
  overrideReason?: string;
}

interface AdmissionApprovalModalProps {
  admission: AdmissionRecord;
  students: StudentRecord[];
  defaultSession: string;
  defaultAdmissionFee?: number;
  language: AppLang;
  busy?: boolean;
  onCancel: () => void;
  onFixFirst?: () => void;
  onConfirmApprove: (payload: AdmissionApprovalPayload) => Promise<void> | void;
}

const SECTION_PRESETS = ['A', 'B', 'C', 'D'];
const PAYMENT_METHODS: ReadonlyArray<{
  value: FeeReceiptRecord['paymentMethod'];
  labelEn: string;
  labelBn: string;
}> = [
  { value: 'Cash', labelEn: 'Cash', labelBn: 'নগদ (Cash)' },
  { value: 'bKash', labelEn: 'bKash', labelBn: 'বিকাশ (bKash)' },
  { value: 'Nagad', labelEn: 'Nagad', labelBn: 'নগদ (Nagad)' },
  { value: 'Bank', labelEn: 'Bank', labelBn: 'ব্যাংক (Bank)' },
];

function computeNextSuggestedRoll(
  students: StudentRecord[],
  className: string,
  section: string,
  session: string,
  fallbackSession: string
): string {
  const normSec = section.trim().toLowerCase() || 'a';
  const normSess = extractEducationYear(session || fallbackSession);
  const matching = students.filter(
    (s) =>
      s.status !== 'alumni' &&
      s.status !== 'left' &&
      s.className === className &&
      (s.section || 'A').trim().toLowerCase() === normSec &&
      getStudentSessionYear(s, fallbackSession) === normSess
  );
  let maxNum = 0;
  for (const stu of matching) {
    const raw = String(stu.rollNumber || '').trim();
    if (/^\d+$/.test(raw)) {
      const n = parseInt(raw, 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return maxNum > 0 ? String(maxNum + 1) : String(matching.length + 1);
}

export const AdmissionApprovalModal: React.FC<AdmissionApprovalModalProps> = ({
  admission,
  students,
  defaultSession,
  defaultAdmissionFee = 0,
  language,
  busy = false,
  onCancel,
  onFixFirst,
  onConfirmApprove,
}) => {
  const requestedAdmissionYear = extractEducationYear(
    admission.admissionYear || defaultSession || '2026'
  );
  const initialSession = requestedAdmissionYear;
  const initialSection = 'A';
  const sessionYearOptions = useMemo(
    () =>
      getEducationYearOptions(defaultSession, undefined, [
        admission.admissionYear,
        ...students.map((s) => s.session || s.admissionYear),
      ]),
    [admission.admissionYear, defaultSession, students]
  );
  const initialRoll = useMemo(
    () =>
      computeNextSuggestedRoll(
        students,
        admission.appliedClass,
        initialSection,
        initialSession,
        defaultSession
      ),
    // Compute once per modal open
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [admission.id]
  );

  const initialFeeNumeric =
    defaultAdmissionFee > 0
      ? Math.round(defaultAdmissionFee)
      : admission.admissionFeeAmount !== undefined &&
          Number.isFinite(Number(admission.admissionFeeAmount)) &&
          Number(admission.admissionFeeAmount) > 0
        ? Math.round(Number(admission.admissionFeeAmount))
        : 0;

  const [rollNumber, setRollNumber] = useState(initialRoll);
  const [section, setSection] = useState(initialSection);
  const [session, setSession] = useState(initialSession);
  const [admissionFeeAmount, setAdmissionFeeAmount] = useState(
    initialFeeNumeric > 0 ? String(initialFeeNumeric) : ''
  );
  const [admissionFeeDiscount, setAdmissionFeeDiscount] = useState('');
  const [discountNote, setDiscountNote] = useState('');
  const [admissionFeeStatus, setAdmissionFeeStatus] = useState<AdmissionFeeStatus>(
    initialFeeNumeric > 0 ? 'paid' : 'unpaid'
  );
  const [admissionFeePaidAmount, setAdmissionFeePaidAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [overrideReason, setOverrideReason] = useState('');
  const [error, setError] = useState('');

  const unresolvedMismatches = useMemo(
    () => (admission.verificationMismatches || []).filter((m) => !m.resolved),
    [admission.verificationMismatches]
  );
  const hasUnresolved =
    admission.verificationStatus === 'mismatch' || unresolvedMismatches.length > 0;

  const existingSiblings = useMemo(
    () =>
      findExistingSiblingsByPhone(
        {
          normalizedPhone: admission.normalizedPhone,
          phoneCode: admission.phoneCode,
          phoneNumber: admission.phoneNumber,
          fatherName: admission.fatherName,
          motherName: admission.motherName,
        },
        students
      ),
    [
      admission.fatherName,
      admission.motherName,
      admission.normalizedPhone,
      admission.phoneCode,
      admission.phoneNumber,
      students,
    ]
  );

  const duplicateStudent = useMemo(() => {
    const cleanRoll = rollNumber.trim().toLowerCase();
    const cleanSec = section.trim().toLowerCase() || 'a';
    const cleanSess = extractEducationYear(session || defaultSession);
    if (!cleanRoll) return null;
    return (
      students.find(
        (s) =>
          s.status !== 'alumni' &&
          s.status !== 'left' &&
          s.className === admission.appliedClass &&
          (s.section || 'A').trim().toLowerCase() === cleanSec &&
          getStudentSessionYear(s, defaultSession) === cleanSess &&
          String(s.rollNumber || '').trim().toLowerCase() === cleanRoll
      ) || null
    );
  }, [admission.appliedClass, defaultSession, rollNumber, section, session, students]);

  const classSectionCount = useMemo(() => {
    const cleanSec = section.trim().toLowerCase() || 'a';
    const cleanSess = extractEducationYear(session || defaultSession);
    return students.filter(
      (s) =>
        s.status !== 'alumni' &&
        s.status !== 'left' &&
        s.className === admission.appliedClass &&
        (s.section || 'A').trim().toLowerCase() === cleanSec &&
        getStudentSessionYear(s, defaultSession) === cleanSess
    ).length;
  }, [admission.appliedClass, defaultSession, section, session, students]);

  const numericGrossFee = Math.max(0, Math.round(Number(admissionFeeAmount || 0)) || 0);
  const rawDiscount = Math.max(0, Math.round(Number(admissionFeeDiscount || 0)) || 0);
  const numericDiscount = Math.min(numericGrossFee, rawDiscount);
  const netPayableFee = Math.max(0, numericGrossFee - numericDiscount);

  const numericPaidAmount =
    admissionFeeStatus === 'paid'
      ? netPayableFee
      : admissionFeeStatus === 'partial'
        ? Math.max(0, Math.min(netPayableFee, Math.round(Number(admissionFeePaidAmount || 0)) || 0))
        : 0;
  const dueBalance = Math.max(0, netPayableFee - numericPaidAmount);

  const handleSectionSelect = (nextSec: string) => {
    setSection(nextSec);
    setError('');
    const suggested = computeNextSuggestedRoll(
      students,
      admission.appliedClass,
      nextSec,
      session,
      defaultSession
    );
    setRollNumber(suggested);
  };

  const handleSessionChange = (nextSession: string) => {
    setSession(nextSession);
    setError('');
    const suggested = computeNextSuggestedRoll(
      students,
      admission.appliedClass,
      section,
      nextSession,
      defaultSession
    );
    setRollNumber(suggested);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoll = rollNumber.trim().slice(0, 30);
    const cleanSection = section.trim().slice(0, 20);
    const cleanSession = session.trim().slice(0, 32);

    if (!cleanRoll) {
      setError(
        tx(
          language,
          'Please enter a Roll Number for this student.',
          'অনুগ্রহ করে শিক্ষার্থীর রোল নম্বর লিখুন।'
        )
      );
      return;
    }
    if (!cleanSection) {
      setError(
        tx(
          language,
          'Please enter a Section (e.g., A or B).',
          'অনুগ্রহ করে শাখা/সেকশন লিখুন (যেমন: A বা B)।'
        )
      );
      return;
    }
    if (!cleanSession) {
      setError(
        tx(
          language,
          'Please enter the Academic Session (e.g., 2026).',
          'অনুগ্রহ করে শিক্ষাবর্ষ / সেশন লিখুন (যেমন: ২০২৬)।'
        )
      );
      return;
    }
    if (duplicateStudent) {
      setError(
        tx(
          language,
          `Roll ${cleanRoll} is already assigned to ${duplicateStudent.fullName} in Class ${admission.appliedClass} (Section ${cleanSection}, Session ${cleanSession}). Please choose another roll number.`,
          `রোল ${fmtDigits(cleanRoll, 'bn')} ইতিমধ্যে ${duplicateStudent.fullNameBn || duplicateStudent.fullName}-এর জন্য শ্রেণি ${localizeClassName(admission.appliedClass, 'bn')} (শাখা ${cleanSection}, সেশন ${fmtDigits(cleanSession, 'bn')})-এ বরাদ্দ আছে। অনুগ্রহ করে অন্য রোল নম্বর দিন।`
        )
      );
      return;
    }

    if (rawDiscount > numericGrossFee && numericGrossFee > 0) {
      setError(
        tx(
          language,
          'Discount / Waiver cannot exceed the Admission Fee Amount.',
          'ডিসকাউন্ট / ছাড়ের পরিমাণ ভর্তি ফি-এর চেয়ে বেশি হতে পারবে না।'
        )
      );
      return;
    }

    if (admissionFeeStatus === 'partial') {
      const enteredPartial = Math.round(Number(admissionFeePaidAmount || 0)) || 0;
      if (netPayableFee <= 0) {
        setError(
          tx(
            language,
            'Net Payable Admission Fee is ৳0. Switch status to Paid or Unpaid.',
            'নিট প্রদেয় ভর্তি ফি ৳০। অনুগ্রহ করে পরিশোধিত বা অপরিশোধিত নির্বাচন করুন।'
          )
        );
        return;
      }
      if (enteredPartial <= 0 || enteredPartial >= netPayableFee) {
        setError(
          tx(
            language,
            `For Partial payment, enter a received amount between ৳1 and ৳${netPayableFee - 1}.`,
            `আংশিক পরিশোধের ক্ষেত্রে ৳১ থেকে ৳${fmtDigits(netPayableFee - 1, 'bn')}-এর মধ্যে টাকার পরিমাণ লিখুন।`
          )
        );
        return;
      }
    }

    const cleanOverride = overrideReason.trim();
    if (hasUnresolved && cleanOverride.length < 3) {
      setError(
        tx(
          language,
          'Please enter a clear Override Reason (at least 3 characters) or fix the red-marked errors first.',
          'লাল চিহ্নিত ত্রুটিগুলো সমাধান না করে অনুমোদন করতে কমপক্ষে ৩ অক্ষরের কারণ লিখুন অথবা আগে ত্রুটি সমাধান করুন।'
        )
      );
      return;
    }

    const effectiveStatus: AdmissionFeeStatus =
      netPayableFee === 0 && numericGrossFee > 0 && numericDiscount >= numericGrossFee
        ? 'paid'
        : admissionFeeStatus;

    setError('');
    await onConfirmApprove({
      rollNumber: cleanRoll,
      section: cleanSection,
      session: cleanSession,
      admissionFeeAmount: numericGrossFee,
      admissionFeeDiscount: numericDiscount,
      ...(discountNote.trim() ? { discountNote: discountNote.trim().slice(0, 120) } : {}),
      admissionFeeStatus: effectiveStatus,
      admissionFeePaidAmount: numericPaidAmount,
      paymentMethod,
      ...(cleanOverride ? { overrideReason: cleanOverride } : {}),
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={() => !busy && onCancel()}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full max-w-xl max-h-[100dvh] sm:max-h-[92dvh] flex flex-col bg-white rounded-2xl shadow-2xl border my-auto ${
          hasUnresolved ? 'border-rose-300' : 'border-emerald-200'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0 rounded-t-2xl ${
            hasUnresolved ? 'bg-rose-600' : 'bg-emerald-600'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {hasUnresolved ? (
              <ShieldAlert className="w-6 h-6 shrink-0" />
            ) : (
              <GraduationCap className="w-6 h-6 shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-base font-extrabold leading-tight">
                {tx(language, 'Approve & Enroll Student', 'অনুমোদন ও শিক্ষার্থী ভর্তি')}
              </h3>
              <p className="text-xs text-white/90 mt-0.5 truncate">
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
            aria-label={tx(language, 'Close', 'বন্ধ করুন')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 p-4 sm:p-5 pb-[120px] overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain space-y-4"
        >
          {/* Student Summary Strip */}
          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-extrabold text-[#050505] text-sm">
                {admission.applicantName}
                {admission.applicantNameBn ? ` · ${admission.applicantNameBn}` : ''}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] font-bold text-[11px]">
                  {tx(language, 'Class', 'শ্রেণি')}:{' '}
                  {localizeClassName(admission.appliedClass, language)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-bold text-[11px] font-mono-num">
                  {tx(language, 'Education Year', 'শিক্ষাবর্ষ')}:{' '}
                  {fmtDigits(requestedAdmissionYear, language)}
                </span>
                <SiblingBadge count={existingSiblings.length} language={language} compact />
              </div>
            </div>
            <p className="text-[#65676B]">
              {tx(language, 'Guardian:', 'অভিভাবক:')} {admission.guardianName} ·{' '}
              <span className="font-mono-num">{admission.normalizedPhone}</span>
            </p>
          </div>

          {/* Linked Siblings Already Studying in School */}
          {existingSiblings.length > 0 && (
            <SiblingsInSchoolCard
              siblings={existingSiblings}
              language={language}
              compact
              titleOverride={tx(
                language,
                'Existing Siblings in School (বিদ্যালয়ে আপন ভাই-বোন)',
                'বিদ্যালয়ে অধ্যয়নরত আপন ভাই-বোন'
              )}
              noteText={tx(
                language,
                'Shared guardian mobile number detected. Approving will create a separate unique Student ID & separate student login with zero data mixing.',
                'একই অভিভাবকের মোবাইল নম্বর পাওয়া গেছে। অনুমোদন করলে নতুন আলাদা শিক্ষার্থী আইডি ও প্রোফাইল তৈরি হবে—কোনো তথ্য মিশ্রিত হবে না।'
              )}
            />
          )}

          {/* Unresolved Document Mismatch Safeguard */}
          {hasUnresolved && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-900 space-y-2.5">
              <div className="flex items-start gap-2 font-bold text-rose-800">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>
                  {tx(
                    language,
                    `This application has ${fmtDigits(unresolvedMismatches.length || 1, language)} unresolved document/typing mismatch(es). Fix them first or provide an Override Reason below.`,
                    `এই আবেদনে ${fmtDigits(unresolvedMismatches.length || 1, language)}টি অসমাধিত নথি/টাইপিং অমিল রয়েছে। আগে সমাধান করুন অথবা নিচে বিশেষ কারণ লিখুন।`
                  )}
                </span>
              </div>
              {unresolvedMismatches.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-[11px] text-rose-800 max-h-28 overflow-y-auto">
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
              {onFixFirst && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onFixFirst}
                  className="w-full py-2 px-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold hover:bg-amber-100 flex items-center justify-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {tx(
                    language,
                    'Fix Red-Marked Errors First (Recommended)',
                    'আগে লাল চিহ্নিত ত্রুটি সমাধান করুন (প্রস্তাবিত)'
                  )}
                </button>
              )}
            </div>
          )}

          {/* 1. Assigned Section, Roll Number & Academic Session */}
          <div className="space-y-3">
            <p className="text-xs font-extrabold text-[#050505]">
              {tx(
                language,
                '1. Assign Section & Roll Number',
                '১. শাখা, রোল নম্বর ও শিক্ষাবর্ষ নির্ধারণ করুন'
              )}
            </p>

            {/* Section + Session side-by-side */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#65676B] mb-1 inline-flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-[#1877F2]" />
                  {tx(language, 'Assigned Section *', 'নির্ধারিত শাখা / সেকশন *')}
                </label>
                <input
                  type="text"
                  required
                  value={section}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSection(next);
                    if (error) setError('');
                  }}
                  placeholder={tx(language, 'e.g. A, B', 'যেমন: A, B')}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:border-[#1877F2] focus:bg-white text-sm font-bold text-[#050505] focus:outline-none"
                />
                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                  {SECTION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleSectionSelect(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        section.trim().toUpperCase() === preset
                          ? 'bg-[#1877F2] text-white'
                          : 'bg-[#F0F2F5] text-[#65676B] hover:bg-[#E4E6EB]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#65676B] mb-1 inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#1877F2]" />
                  {tx(language, 'Education Year / Session *', 'শিক্ষাবর্ষ / সেশন *')}
                </label>
                <select
                  required
                  value={session}
                  onChange={(e) => handleSessionChange(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-transparent focus:border-[#1877F2] focus:bg-white text-sm font-bold font-mono-num text-[#050505] focus:outline-none"
                >
                  {sessionYearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {fmtDigits(yr, language)}
                    </option>
                  ))}
                </select>
                <p className="text-[10.5px] text-[#65676B] mt-1">
                  {tx(
                    language,
                    `Enrolls into Class ${admission.appliedClass} strictly for Session ${session}.`,
                    `শুধুমাত্র ${fmtDigits(session, 'bn')} শিক্ষাবর্ষের ${localizeClassName(admission.appliedClass, 'bn')} শ্রেণিতে ভর্তি হবে।`
                  )}
                </p>
              </div>
            </div>

            {/* Roll Number */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-bold text-[#65676B] inline-flex items-center gap-1">
                  <Hash className="w-3.5 h-3.5 text-[#1877F2]" />
                  {tx(language, 'Roll Number *', 'রোল নম্বর *')}
                </label>
                <span className="text-[11px] text-[#65676B] font-mono-num">
                  {tx(
                    language,
                    `${classSectionCount} student(s) in Sec ${section || 'A'}`,
                    `শাখা ${section || 'A'}-এ ${fmtDigits(classSectionCount, 'bn')} জন শিক্ষার্থী`
                  )}
                </span>
              </div>
              <input
                type="text"
                required
                value={rollNumber}
                onChange={(e) => {
                  setRollNumber(e.target.value);
                  if (error) setError('');
                }}
                placeholder={tx(language, 'e.g. 1, 2, 101', 'যেমন: ১, ২, ১০১')}
                className={`w-full h-11 px-3.5 rounded-xl text-sm font-bold font-mono-num focus:outline-none ${
                  duplicateStudent
                    ? 'border-2 border-rose-500 bg-rose-50 text-rose-900'
                    : 'bg-[#F0F2F5] border border-transparent focus:border-[#1877F2] focus:bg-white text-[#050505]'
                }`}
              />
              {duplicateStudent && (
                <p className="text-[11px] font-bold text-rose-600 mt-1">
                  {tx(
                    language,
                    `Already used by ${duplicateStudent.fullName} in Class ${admission.appliedClass} (${section || 'A'}).`,
                    `ইতিমধ্যে ${duplicateStudent.fullNameBn || duplicateStudent.fullName}-এর নামে বরাদ্দ আছে।`
                  )}
                </p>
              )}
            </div>
          </div>

          {/* 2. Admission Fee Collection Block */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs font-extrabold text-emerald-950 inline-flex items-center gap-1.5">
                <Banknote className="w-4 h-4 text-emerald-600" />
                {tx(language, '2. Admission Fee Collection', '২. ভর্তি ফি আদায় ও রসিদ')}
              </p>
              <span className="text-[11px] font-bold text-emerald-700">
                {tx(language, 'Generates Receipt & Fee Record', 'ফি রেকর্ড ও রসিদ তৈরি হবে')}
              </span>
            </div>

            {/* Admission Fee Amount + Optional Discount / Waiver */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {tx(language, 'Admission Fee Amount (৳)', 'ভর্তি ফি পরিমাণ (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={admissionFeeAmount}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAdmissionFeeAmount(val);
                    if (Number(val) > 0 && admissionFeeStatus === 'unpaid' && !admissionFeeAmount) {
                      setAdmissionFeeStatus('paid');
                    }
                    if (error) setError('');
                  }}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-emerald-200 focus:border-emerald-500 text-sm font-bold font-mono-num text-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 mb-1 inline-flex items-center gap-1">
                  <Percent className="w-3 h-3 text-emerald-600" />
                  {tx(language, 'Fee Discount / Waiver (৳) (Optional)', 'ফি ছাড় / মওকুফ (৳) (ঐচ্ছিক)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={numericGrossFee || 1000000}
                  value={admissionFeeDiscount}
                  onChange={(e) => {
                    setAdmissionFeeDiscount(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-emerald-200 focus:border-emerald-500 text-sm font-bold font-mono-num text-slate-900 focus:outline-none"
                />
              </div>
            </div>

            {/* Optional Discount Note when discount > 0 */}
            {numericDiscount > 0 && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {tx(language, 'Discount / Waiver Reason (Optional)', 'ছাড় / মওকুফের কারণ (ঐচ্ছিক)')}
                </label>
                <input
                  type="text"
                  value={discountNote}
                  onChange={(e) => setDiscountNote(e.target.value)}
                  placeholder={tx(
                    language,
                    'e.g. Sibling waiver, Merit scholarship, Headteacher grant',
                    'যেমন: ভাই-বোন ছাড়, মেধাবৃত্তি, প্রধান শিক্ষকের বিশেষ ছাড়'
                  )}
                  className="w-full h-9 px-3 rounded-xl bg-white border border-emerald-200 focus:border-emerald-500 text-xs font-semibold text-slate-900 focus:outline-none"
                />
              </div>
            )}

            {/* Net Payable Highlight Strip */}
            <div className="rounded-xl bg-white border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[11px] font-bold text-slate-500 block">
                  {tx(language, 'Net Payable Admission Fee', 'নিট প্রদেয় ভর্তি ফি')}
                </span>
                {numericDiscount > 0 && (
                  <span className="text-[10px] font-semibold text-emerald-700 font-mono-num">
                    ৳{fmtDigits(numericGrossFee, language)} − ৳{fmtDigits(numericDiscount, language)}{' '}
                    {tx(language, 'discount', 'ছাড়')}
                  </span>
                )}
              </div>
              <span className="text-lg font-black font-mono-num text-emerald-700">
                ৳{fmtDigits(netPayableFee, language)}
              </span>
            </div>

            {/* Payment Status + Received Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {tx(language, 'Payment Status', 'পরিশোধের অবস্থা')}
                </label>
                <select
                  value={admissionFeeStatus}
                  onChange={(e) => {
                    const next = e.target.value as AdmissionFeeStatus;
                    setAdmissionFeeStatus(next);
                    if (next !== 'partial') setAdmissionFeePaidAmount('');
                    if (error) setError('');
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-white border border-emerald-200 focus:border-emerald-500 text-sm font-bold text-slate-900 focus:outline-none"
                >
                  <option value="paid">{tx(language, 'Paid in Full', 'সম্পূর্ণ পরিশোধিত')}</option>
                  <option value="partial">{tx(language, 'Partial Paid', 'আংশিক পরিশোধিত')}</option>
                  <option value="unpaid">{tx(language, 'Unpaid (Due)', 'অপরিশোধিত (বকেয়া)')}</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {tx(language, 'Received Amount (৳)', 'গৃহীত টাকা (৳)')}
                  {admissionFeeStatus === 'partial' && (
                    <span className="text-rose-600 font-extrabold"> *</span>
                  )}
                </label>
                {admissionFeeStatus === 'partial' ? (
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, netPayableFee - 1)}
                    value={admissionFeePaidAmount}
                    onChange={(e) => {
                      setAdmissionFeePaidAmount(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder={tx(language, 'Enter received amount', 'জমাকৃত টাকার পরিমাণ লিখুন')}
                    className="w-full h-10 px-3 rounded-xl bg-white border-2 border-amber-400 focus:border-amber-500 text-sm font-bold font-mono-num text-slate-900 focus:outline-none"
                  />
                ) : (
                  <div className="w-full h-10 px-3 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-between text-sm font-extrabold font-mono-num text-slate-800">
                    <span>৳{fmtDigits(numericPaidAmount, language)}</span>
                    <span className="text-[10px] font-bold text-slate-500">
                      {admissionFeeStatus === 'paid'
                        ? tx(language, 'Full Net', 'সম্পূর্ণ')
                        : tx(language, 'Due Later', 'বকেয়া')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Payment Method Selector */}
            {admissionFeeStatus !== 'unpaid' && numericPaidAmount > 0 && (
              <div>
                <label className="text-[11px] font-bold text-slate-700 mb-1.5 inline-flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                  {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {PAYMENT_METHODS.map((m) => {
                    const selected = paymentMethod === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setPaymentMethod(m.value)}
                        className={`h-9 px-2.5 rounded-xl text-xs font-bold border transition-colors ${
                          selected
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-white text-slate-700 border-emerald-200 hover:bg-emerald-100/60'
                        }`}
                      >
                        {language === 'bn' ? m.labelBn : m.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Collection Breakdown Strip */}
            {(numericGrossFee > 0 || numericPaidAmount > 0) && (
              <div className="flex items-center justify-between text-[11px] font-bold pt-2 border-t border-emerald-200/80 flex-wrap gap-2">
                <span className="text-emerald-800">
                  {tx(language, 'Collecting Now:', 'এখন জমা:')}{' '}
                  <span className="font-mono-num">
                    ৳{fmtDigits(numericPaidAmount, language)}
                    {numericPaidAmount > 0 ? ` (${paymentMethod})` : ''}
                  </span>
                </span>
                <span className={dueBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                  {tx(language, 'Due Balance:', 'বকেয়া:')}{' '}
                  <span className="font-mono-num">৳{fmtDigits(dueBalance, language)}</span>
                </span>
              </div>
            )}
          </div>

          {/* Mandatory Override Reason if unresolved mismatches exist */}
          {hasUnresolved && (
            <div>
              <label className="block text-xs font-extrabold text-rose-800 mb-1">
                {tx(
                  language,
                  'Mandatory Override Reason (Required to approve without fixing) *',
                  'সমাধান না করে অনুমোদনের বাধ্যতামূলক কারণ *'
                )}
              </label>
              <textarea
                rows={2}
                required
                value={overrideReason}
                onChange={(e) => {
                  setOverrideReason(e.target.value);
                  if (error) setError('');
                }}
                placeholder={tx(
                  language,
                  'Example: Guardian verified spelling in person and will submit corrected copy...',
                  'উদাহরণ: অভিভাবক সরাসরি এসে তথ্য নিশ্চিত করেছেন...'
                )}
                className="w-full rounded-xl border-2 border-rose-200 focus:border-rose-500 focus:outline-none px-3 py-2 text-xs text-slate-900 bg-white"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2 border-t border-[#E4E6EB]">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-sm font-bold transition-colors"
            >
              {tx(language, 'Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              disabled={busy || Boolean(duplicateStudent)}
              className={`flex-1 min-h-[42px] px-4 rounded-xl text-white text-sm font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors ${
                hasUnresolved
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {busy
                ? tx(language, 'Processing...', 'ভর্তি সম্পন্ন হচ্ছে...')
                : hasUnresolved
                  ? tx(language, 'Collect & Approve (Override)', 'কারণসহ ফি গ্রহণ ও অনুমোদন')
                  : tx(language, 'Collect & Approve Admission', 'ফি গ্রহণ ও ভর্তি অনুমোদন করুন')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
