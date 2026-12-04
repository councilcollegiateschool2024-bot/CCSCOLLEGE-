import React, { useMemo, useState } from 'react';
import {
  Banknote,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  Lock,
  Pencil,
  Printer,
  Receipt,
  Save,
  ShieldAlert,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../ConfirmModal';
import { StudentFeeLedgerView } from '../StudentFeeLedgerView';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { useSchool } from '../../context/SchoolContext';
import { downloadDataUrl, renderFeeReceiptToPngDataUrl } from '../../lib/documentExport';
import { fmtDigits, localizeClassName, tx, type AppLang } from '../../lib/i18n';
import {
  calculateStudentFeeSummary,
  extractEducationYear,
  formatDateDMY,
  formatDateTimeDMY,
  formatDisplayMobile,
  getApplicableAdmissionFee,
  getApplicableMonthlyFee,
  getEducationYearOptions,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  isNewAdmissionForEducationYear,
  resolveClassFeeStructure,
} from '../../lib/utils';
import { CALENDAR_MONTHS, CLASS_LIST, type FeeReceiptRecord } from '../../types';

const FEE_TYPES = [
  'Monthly Fee',
  'Admission Fee',
  'Previous / Extra Due Fee',
  'First Terminal Exam Fee',
  'Second Terminal Exam Fee',
  'Pre-Annual Exam Fee',
  'Annual Exam Fee',
  'Session Fee',
  'Others Fee',
];

function localizeFeeType(feeType: string, lang: AppLang): string {
  if (lang === 'en') return feeType;
  const map: Record<string, string> = {
    'Monthly Fee': 'মাসিক বেতন',
    'Monthly Tuition Fee': 'মাসিক বেতন',
    'Admission Fee': 'ভর্তি ফি',
    'Previous / Extra Due Fee': 'পূর্ববর্তী / বকেয়া ফি',
    'First Terminal Exam Fee': 'প্রথম সাময়িক পরীক্ষার ফি',
    'Second Terminal Exam Fee': 'দ্বিতীয় সাময়িক পরীক্ষার ফি',
    'Pre-Annual Exam Fee': 'প্রাক-বার্ষিক / প্রাক-নির্বাচনী পরীক্ষার ফি',
    'Pre-Test Exam Fee': 'প্রাক-নির্বাচনী পরীক্ষার ফি',
    'Annual Exam Fee': 'বার্ষিক পরীক্ষার ফি',
    'Examination Fee': 'পরীক্ষার ফি',
    'Session Fee': 'সেশন ফি',
    'Session & Lab Fee': 'সেশন ও ল্যাব ফি',
    'Others Fee': 'অন্যান্য ফি',
    'Certificate Fee': 'সনদপত্র ফি',
  };
  return map[feeType] || feeType;
}

function localizePaymentMethod(method: FeeReceiptRecord['paymentMethod'] | string, lang: AppLang): string {
  if (lang === 'en') {
    return method === 'Bank' ? 'Bank Transfer' : method;
  }
  const map: Record<string, string> = {
    Cash: 'নগদ',
    bKash: 'বিকাশ',
    Nagad: 'নগদ (মোবাইল)',
    Bank: 'ব্যাংক ট্রান্সফার',
  };
  return map[method] || method;
}

export const FeesPage: React.FC = () => {
  const {
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    students,
    linkedStudents,
    linkedStudent,
    fees,
    collectFee,
    updateFee,
    deleteFee,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const activeEduYear = extractEducationYear(settings.academicSession);
  const currentMonthDef = CALENDAR_MONTHS[new Date().getMonth()] || CALENDAR_MONTHS[0];

  const [activeView, setActiveView] = useState<'ledger' | 'dues'>('ledger');
  const [selectedEduYear, setSelectedEduYear] = useState<string>(activeEduYear);
  const [studentId, setStudentId] = useState('');
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string>('');
  const [receiptPreviewState, setReceiptPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    filename: string;
    loading: boolean;
  }>({
    open: false,
    title: '',
    subtitle: '',
    imageDataUrl: null,
    filename: 'fee_receipt.png',
    loading: false,
  });
  const [feeType, setFeeType] = useState('Monthly Fee');
  const [month, setMonth] = useState(`${currentMonthDef.en} ${activeEduYear}`);
  const [amount, setAmount] = useState(settings.defaultMonthlyFee || 0);
  const [paymentMethod, setPaymentMethod] = useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<FeeReceiptRecord | null>(null);

  // Filters & inspected student account for school-wide ledger & due list (Headteacher & Admin)
  const [dueClassFilter, setDueClassFilter] = useState('all');
  const [dueStatusFilter, setDueStatusFilter] = useState<'all' | 'due' | 'paid'>('all');
  const [searchReceipt, setSearchReceipt] = useState('');
  const [inspectedStudentId, setInspectedStudentId] = useState<string>('');

  // Headteacher-only inline edit & delete state
  const [editingFee, setEditingFee] = useState<FeeReceiptRecord | null>(null);
  const [editFeeType, setEditFeeType] = useState('');
  const [editMonth, setEditMonth] = useState('');
  const [editAmount, setEditAmount] = useState(0);
  const [editPaymentMethod, setEditPaymentMethod] =
    useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [editNotes, setEditNotes] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [deletingFee, setDeletingFee] = useState<FeeReceiptRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Student self-service child selector (if guardian has multiple linked children)
  const [selectedOwnChildId, setSelectedOwnChildId] = useState('');

  // STRICT ROLE RULES
  const isHeadteacher = effectiveRole === 'headteacher';
  const canEditCustomFee = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const isStudent = effectiveRole === 'student';
  const isBlockedStaff = effectiveRole === 'teacher' || effectiveRole === 'staff';

  const yearOptions = useMemo(
    () => getEducationYearOptions(settings.academicSession, settings.feeStructure),
    [settings.academicSession, settings.feeStructure]
  );

  const fmtAmount = (val: number) => fmtDigits(Number(val || 0).toLocaleString(), language);

  // Helper to resolve default amount for a given student + feeType
  const resolveAutoFeeAmount = (targetStudentId: string, targetFeeType: string, yearStr: string): number => {
    const stu = students.find((s) => s.id === targetStudentId);
    if (!stu) {
      return targetFeeType === 'Monthly Fee' ? Number(settings.defaultMonthlyFee) || 0 : 0;
    }
    const clsFee = resolveClassFeeStructure(settings, yearStr, stu.className);
    if (targetFeeType === 'Monthly Fee' || targetFeeType === 'Monthly Tuition Fee') {
      return getApplicableMonthlyFee(stu, settings, yearStr).applicable;
    }
    if (targetFeeType === 'Admission Fee') {
      return isNewAdmissionForEducationYear(stu, yearStr)
        ? getApplicableAdmissionFee(stu, settings, yearStr).applicable
        : 0;
    }
    if (targetFeeType === 'Previous / Extra Due Fee') {
      return calculateStudentFeeSummary(stu, fees, settings, yearStr).extraDuesDue;
    }
    if (targetFeeType === 'First Terminal Exam Fee') return clsFee.examFees.first_terminal;
    if (targetFeeType === 'Second Terminal Exam Fee') return clsFee.examFees.second_terminal;
    if (targetFeeType === 'Pre-Annual Exam Fee') return clsFee.examFees.pre_test;
    if (targetFeeType === 'Annual Exam Fee') return clsFee.examFees.annual;
    if (targetFeeType === 'Session Fee') return clsFee.sessionFee;
    if (targetFeeType === 'Others Fee') return clsFee.othersFee;
    return Number(settings.defaultExamFee) || 0;
  };

  // Active linked child for student/guardian self-service
  const activeOwnStudent = useMemo(() => {
    if (!isStudent) return null;
    if (selectedOwnChildId) {
      const found = linkedStudents.find((s) => s.id === selectedOwnChildId);
      if (found) return found;
    }
    return linkedStudent;
  }, [isStudent, linkedStudent, linkedStudents, selectedOwnChildId]);

  const ownStudentReceipts = useMemo(() => {
    if (!activeOwnStudent) return [];
    return fees.filter((f) => f.studentId === activeOwnStudent.id);
  }, [activeOwnStudent, fees]);

  const ownFeeSummary = useMemo(() => {
    if (!activeOwnStudent) return null;
    return calculateStudentFeeSummary(activeOwnStudent, ownStudentReceipts, settings, selectedEduYear);
  }, [activeOwnStudent, ownStudentReceipts, selectedEduYear, settings]);

  // School-wide reports (Headteacher & Admin ONLY)
  const totalCollected = useMemo(
    () => fees.reduce((sum, f) => sum + (Number(f.amount) || 0), 0),
    [fees]
  );

  const studentDueRows = useMemo(() => {
    if (isStudent || isBlockedStaff) return [];
    return students
      .filter((s) => s.status !== 'alumni')
      .map((student) => ({
        student,
        summary: calculateStudentFeeSummary(student, fees, settings, selectedEduYear),
      }))
      .sort((a, b) => b.summary.totalDue - a.summary.totalDue);
  }, [fees, isBlockedStaff, isStudent, selectedEduYear, settings, students]);

  const totalSchoolDue = useMemo(
    () => studentDueRows.reduce((sum, row) => sum + row.summary.totalDue, 0),
    [studentDueRows]
  );

  const filteredDueRows = useMemo(() => {
    return studentDueRows.filter((row) => {
      if (dueClassFilter !== 'all' && row.student.className !== dueClassFilter) return false;
      if (dueStatusFilter === 'due' && row.summary.totalDue <= 0) return false;
      if (dueStatusFilter === 'paid' && row.summary.totalDue > 0) return false;
      return true;
    });
  }, [dueClassFilter, dueStatusFilter, studentDueRows]);

  const filteredSchoolReceipts = useMemo(() => {
    const q = searchReceipt.trim().toLowerCase();
    if (!q) return fees;
    return fees.filter((f) =>
      [f.studentName, f.receiptNo, f.className, f.feeType, f.month, f.paymentMethod]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [fees, searchReceipt]);

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHeadteacher) return;
    const stu = students.find((s) => s.id === studentId);
    if (!stu) return;
    setBusy(true);
    try {
      const receipt = await collectFee({
        studentId: stu.id,
        studentName: stu.fullName,
        className: stu.className,
        rollNumber: stu.rollNumber,
        feeType,
        month,
        session: selectedEduYear || settings.academicSession,
        amount: Number(amount),
        paymentMethod,
        notes,
      });
      setSelectedReceipt(receipt);
      setNotes('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to collect fee', 'ফি সংগ্রহ করা যায়নি')
      );
    } finally {
      setBusy(false);
    }
  };

  const openEditReceipt = (f: FeeReceiptRecord) => {
    if (!isHeadteacher) return;
    setEditingFee(f);
    setEditFeeType(f.feeType);
    setEditMonth(f.month || '');
    setEditAmount(Number(f.amount) || 0);
    setEditPaymentMethod(f.paymentMethod);
    setEditNotes(f.notes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHeadteacher || !editingFee) return;
    setEditBusy(true);
    try {
      await updateFee(editingFee.id, {
        feeType: editFeeType,
        month: editMonth,
        amount: Number(editAmount),
        paymentMethod: editPaymentMethod,
        notes: editNotes,
      });
      if (selectedReceipt?.id === editingFee.id) {
        setSelectedReceipt({
          ...selectedReceipt,
          feeType: editFeeType,
          month: editMonth,
          amount: Number(editAmount),
          paymentMethod: editPaymentMethod,
          notes: editNotes,
        });
      }
      setEditingFee(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to update fee entry', 'ফি এন্ট্রি হালনাগাদ করা যায়নি')
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!isHeadteacher || !deletingFee) return;
    setDeleteBusy(true);
    try {
      const deletedId = deletingFee.id;
      await deleteFee(deletedId);
      if (selectedReceipt?.id === deletedId) setSelectedReceipt(null);
      if (editingFee?.id === deletedId) setEditingFee(null);
      setDeletingFee(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to delete fee entry', 'ফি এন্ট্রি মুছে ফেলা যায়নি')
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const buildReceiptFilename = (receipt: FeeReceiptRecord) =>
    `CCS_Receipt_${receipt.receiptNo}_${receipt.studentName}.png`.replace(/[^a-zA-Z0-9._-]+/g, '_');

  const handleOpenReceiptPreviewModal = async (receipt: FeeReceiptRecord) => {
    const filename = buildReceiptFilename(receipt);
    setReceiptPreviewState({
      open: true,
      title: `${tx(language, 'Official Money Receipt', 'অফিসিয়াল মানি রসিদ')} — ${fmtDigits(
        receipt.receiptNo,
        language
      )}`,
      subtitle: `${receipt.studentName} · ${localizeFeeType(receipt.feeType, language)} · ৳${fmtAmount(
        Number(receipt.amount)
      )}`,
      imageDataUrl: null,
      filename,
      loading: true,
    });
    try {
      const dataUrl = await renderFeeReceiptToPngDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType: localizeFeeType(receipt.feeType, language),
        localizedPaymentMethod: localizePaymentMethod(receipt.paymentMethod, language),
      });
      setReceiptPreviewState((prev) => ({ ...prev, imageDataUrl: dataUrl, loading: false }));
    } catch {
      setReceiptPreviewState((prev) => ({ ...prev, loading: false }));
      pushToast(
        'error',
        tx(language, 'Could not render receipt preview', 'রসিদের প্রিভিউ তৈরি করা যায়নি')
      );
    }
  };

  const handleDownloadReceiptPng = async (receipt: FeeReceiptRecord) => {
    setDownloadingReceiptId(receipt.id);
    try {
      const dataUrl = await renderFeeReceiptToPngDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType: localizeFeeType(receipt.feeType, language),
        localizedPaymentMethod: localizePaymentMethod(receipt.paymentMethod, language),
      });
      if (dataUrl) {
        downloadDataUrl(dataUrl, buildReceiptFilename(receipt));
        pushToast(
          'success',
          tx(language, 'Fee receipt downloaded', 'ফি রসিদ ডাউনলোড হয়েছে')
        );
      }
    } finally {
      setDownloadingReceiptId('');
    }
  };

  // Official Printable Receipt Component (reused cleanly for Student, Admin, and Headteacher)
  const renderReceiptPreview = (receipt: FeeReceiptRecord) => {
    const meta = getOfficialPrintableMeta(settings);
    return (
      <div className="print-a4-sheet bg-white rounded-2xl border-2 border-[#0B3B8C] p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b-2 border-[#0B3B8C] pb-3">
          <div className="flex items-center gap-3">
            <span className="w-14 h-14 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
              <img
                src={schoolLogoUrl}
                alt={meta.primaryName}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-contain"
              />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-[#0B3B8C]">{meta.primaryName}</h3>
              <p className="text-[11px] text-[#65676B]">{meta.locationLine}</p>
              <p className="text-[11px] font-mono-num font-semibold text-[#050505]/80">
                {meta.codesLine}
              </p>
              <p className="text-xs font-semibold text-[#050505] mt-0.5">
                {tx(language, 'Official Money Receipt', 'অফিসিয়াল মানি রসিদ')}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-mono-num font-bold text-[#050505]">
              {fmtDigits(receipt.receiptNo, language)}
            </p>
            <div className="no-print mt-1 flex items-center justify-end gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => void handleOpenReceiptPreviewModal(receipt)}
                className="px-2.5 py-1 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5" />
                {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
              </button>
              <button
                type="button"
                disabled={downloadingReceiptId === receipt.id}
                onClick={() => void handleDownloadReceiptPng(receipt)}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                {tx(language, 'Download', 'ডাউনলোড')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-2.5 py-1 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" />
                {tx(language, 'Print', 'প্রিন্ট')}
              </button>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="p-1 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#65676B]"
                aria-label={tx(language, 'Close receipt preview', 'রসিদ প্রিভিউ বন্ধ করুন')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <span className="text-xs text-[#65676B]">
              {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
            </span>
            <p className="font-bold text-[#050505]">{receipt.studentName}</p>
          </div>
          <div>
            <span className="text-xs text-[#65676B]">
              {tx(language, 'Class & Roll', 'শ্রেণি ও রোল')}
            </span>
            <p className="font-bold text-[#050505]">
              {localizeClassName(receipt.className, language)} · {tx(language, 'Roll', 'রোল')}{' '}
              {receipt.rollNumber ? fmtDigits(receipt.rollNumber, language) : '—'}
            </p>
          </div>
          <div>
            <span className="text-xs text-[#65676B]">
              {tx(language, 'Fee Category', 'ফির ধরন')}
            </span>
            <p className="font-semibold text-[#050505]">
              {localizeFeeType(receipt.feeType, language)} (
              {fmtDigits(receipt.month || receipt.session || settings.academicSession, language)})
            </p>
          </div>
          <div>
            <span className="text-xs text-[#65676B]">
              {tx(language, 'Amount Paid', 'পরিশোধিত পরিমাণ')}
            </span>
            <p className="text-lg font-extrabold font-mono-num text-emerald-700">
              ৳{fmtAmount(Number(receipt.amount))} ({localizePaymentMethod(receipt.paymentMethod, language)})
            </p>
          </div>
          {receipt.notes && (
            <div className="col-span-2">
              <span className="text-xs text-[#65676B]">
                {tx(language, 'Remarks / Reference', 'মন্তব্য / রেফারেন্স')}
              </span>
              <p className="text-xs font-medium text-[#050505] mt-0.5">{receipt.notes}</p>
            </div>
          )}
        </div>

        <div className="pt-5 flex items-end justify-between text-xs border-t border-[#E4E6EB]">
          <p className="text-[#65676B]">
            {tx(language, 'Collected by:', 'সংগ্রহকারী:')}{' '}
            <strong className="text-[#050505]">{receipt.collectedByName}</strong>
          </p>
          <div className="text-center">
            <div className="w-40 border-b border-[#050505] h-10 flex items-end justify-center pb-1">
              {settings.headteacherSignature ? (
                <img
                  src={settings.headteacherSignature}
                  alt={tx(language, 'Headteacher Signature', 'প্রধান শিক্ষকের স্বাক্ষর')}
                  referrerPolicy="no-referrer"
                  className="max-h-9 object-contain"
                />
              ) : (
                <span className="italic text-[#0B3B8C]">
                  {getLocalizedHeadteacherName(settings)}
                </span>
              )}
            </div>
            <p className="mt-1 font-bold">
              {tx(language, 'Headteacher', 'প্রধান শিক্ষক')},{' '}
              {tx(language, 'CCS&C', 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ')}
            </p>
          </div>
        </div>
      </div>
    );
  };

  // ============================================================================
  // 1. STRICT BLOCK FOR TEACHER & STAFF ACCOUNTS
  // ============================================================================
  if (isBlockedStaff) {
    return (
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-[#E41E3F] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-[#050505]">
          {tx(language, 'Fee Management Unavailable', 'ফি ব্যবস্থাপনা প্রযোজ্য নয়')}
        </h2>
        <p className="text-sm text-[#65676B] max-w-md mx-auto">
          {tx(
            language,
            'School fee collection and financial ledgers are strictly restricted to the Headteacher (full access) and Admin (read-only). Teacher and Staff accounts cannot view or access school fee records.',
            'বিদ্যালয়ের ফি সংগ্রহ ও আর্থিক হিসাব কেবল প্রধান শিক্ষক (সম্পূর্ণ নিয়ন্ত্রণ) এবং অ্যাডমিনের (শুধু দেখার জন্য) জন্য সংরক্ষিত। শিক্ষক ও কর্মচারী অ্যাকাউন্ট থেকে ফি তথ্য দেখা যায় না।'
          )}
        </p>
      </div>
    );
  }

  // ============================================================================
  // 2. STUDENT / GUARDIAN PERSONAL SELF-SERVICE VIEW ("My Fees & Dues")
  // ============================================================================
  if (isStudent) {
    if (!activeOwnStudent || !ownFeeSummary) {
      return (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center mx-auto">
            <Banknote className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-[#050505]">
            {tx(language, 'No Linked Student Record Found', 'কোনো সংযুক্ত শিক্ষার্থীর তথ্য পাওয়া যায়নি')}
          </h2>
          <p className="text-xs text-[#65676B] max-w-md mx-auto">
            {tx(
              language,
              "Your mobile number is not yet linked to an enrolled student profile. Please contact the school office to link your mobile number to your child's student record.",
              'আপনার মোবাইল নম্বর এখনো কোনো ভর্তি শিক্ষার্থীর প্রোফাইলের সাথে যুক্ত নয়। অনুগ্রহ করে বিদ্যালয় অফিসে যোগাযোগ করুন।'
            )}
          </p>
        </div>
      );
    }

    const ownStudentDisplayName =
      language === 'bn'
        ? activeOwnStudent.fullNameBn || activeOwnStudent.fullName
        : activeOwnStudent.fullName;

    // Sort personal receipts newest-first for chronological Payment Transaction History
    const sortedOwnReceipts = [...ownStudentReceipts].sort((a, b) => {
      const toMs = (val: unknown): number => {
        if (!val) return 0;
        if (typeof val === 'string') {
          const t = Date.parse(val);
          return Number.isNaN(t) ? 0 : t;
        }
        if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
          return (val as { toDate: () => Date }).toDate().getTime();
        }
        return 0;
      };
      return toMs(b.createdAt) - toMs(a.createdAt);
    });

    return (
      <div className="space-y-4 pb-6">
        {/* Student Identity Banner */}
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#1877F2] uppercase tracking-wide">
              {tx(language, 'My Fee · Personal Fee & Payment History', 'আমার ফি · ব্যক্তিগত ফি ও পরিশোধের ইতিহাস')}
            </p>
            <h2 className="text-lg font-extrabold text-[#050505] mt-0.5">
              {ownStudentDisplayName}
            </h2>
            <p className="text-xs text-[#65676B] mt-0.5">
              {localizeClassName(activeOwnStudent.className, language)} ·{' '}
              {tx(language, 'Section', 'শাখা')} {activeOwnStudent.section || 'A'} ·{' '}
              {tx(language, 'Roll', 'রোল')}{' '}
              <span className="font-mono-num font-bold text-[#050505]">
                {fmtDigits(activeOwnStudent.rollNumber, language)}
              </span>{' '}
              · {tx(language, 'Session', 'শিক্ষাবর্ষ')}{' '}
              {fmtDigits(activeOwnStudent.session || settings.academicSession, language)}
            </p>
            <p className="text-xs text-[#65676B] mt-0.5">
              {tx(language, 'Guardian:', 'অভিভাবক:')} {activeOwnStudent.guardianName} ·{' '}
              <span className="font-mono-num">
                {fmtDigits(
                  formatDisplayMobile(
                    activeOwnStudent.normalizedPhone,
                    activeOwnStudent.phoneNumber
                  ),
                  language
                )}
              </span>
            </p>
          </div>

          {linkedStudents.length > 1 && (
            <select
              value={activeOwnStudent.id}
              onChange={(e) => {
                setSelectedOwnChildId(e.target.value);
                setSelectedReceipt(null);
              }}
              className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
            >
              {linkedStudents.map((child) => (
                <option key={child.id} value={child.id}>
                  {language === 'bn' ? child.fullNameBn || child.fullName : child.fullName} (
                  {localizeClassName(child.className, language)} · #
                  {fmtDigits(child.rollNumber, language)})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 6 Top Summary Cards + Expanded January-December Monthly Breakdown + Exams/Annual Breakdown */}
        <div className="no-print">
          <StudentFeeLedgerView
            student={activeOwnStudent}
            allFees={ownStudentReceipts}
            educationYear={selectedEduYear}
            onEducationYearChange={setSelectedEduYear}
            canEditCustomFee={false}
            canManageExtraDue={false}
            canCollectFee={false}
            defaultExpandSchedule={true}
            showSixSummaryCards={true}
          />
        </div>

        {/* Official Receipt Preview (Printable / Downloadable) */}
        {selectedReceipt && renderReceiptPreview(selectedReceipt)}

        {/* Complete Payment Transaction History (Date & Time, Purpose/Reason, Amount Paid, Discount Applied, Receipt No) */}
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Complete Payment Transaction History', 'সম্পূর্ণ পেমেন্ট লেনদেনের ইতিহাস')} (
                {fmtDigits(sortedOwnReceipts.length, language)})
              </h3>
              <p className="text-[11px] text-[#65676B] mt-0.5">
                {tx(
                  language,
                  'Every fee payment with exact date & time, purpose/reason, amount paid, discount applied, and official receipt.',
                  'প্রতিটি ফি পরিশোধের তারিখ ও সময়, কারণ/খাত, টাকার পরিমাণ, প্রযোজ্য ডিসকাউন্ট ও অফিসিয়াল রসিদ।'
                )}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold font-mono-num">
              {tx(language, 'Total Paid:', 'মোট পরিশোধ:')} ৳{fmtAmount(ownFeeSummary.totalPaid)}
            </span>
          </div>

          {sortedOwnReceipts.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              {tx(
                language,
                'No fee payments recorded for your account yet. Official payment history & receipts will appear here once fees are collected by the Headteacher.',
                'আপনার অ্যাকাউন্টে এখনো কোনো ফি পরিশোধের তথ্য নেই। প্রধান শিক্ষক ফি সংগ্রহ করলে পেমেন্টের ইতিহাস ও অফিসিয়াল রসিদ এখানে দেখা যাবে।'
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB]">
              {sortedOwnReceipts.map((f) => {
                const kindLower = (f.feeType || '').toLowerCase();
                const isMonthlyReceipt =
                  kindLower.includes('monthly') ||
                  kindLower.includes('tuition') ||
                  kindLower.includes('মাসিক');
                const inferredDiscount =
                  typeof f.discountApplied === 'number' && f.discountApplied > 0
                    ? f.discountApplied
                    : isMonthlyReceipt && ownFeeSummary.monthlyDiscountAmount > 0
                      ? ownFeeSummary.monthlyDiscountAmount
                      : 0;
                const discountLabel =
                  f.discountNote ||
                  (inferredDiscount > 0 ? ownFeeSummary.monthlyDiscountNote : '');
                const purposeText = f.month
                  ? `${localizeFeeType(f.feeType, language)} — ${fmtDigits(f.month, language)}`
                  : `${localizeFeeType(f.feeType, language)}${f.session ? ` (${fmtDigits(f.session, language)})` : ''}`;

                return (
                  <div
                    key={f.id}
                    className="px-4 py-3.5 hover:bg-[#FAFBFD] transition-colors space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0 space-y-1">
                        {/* Purpose / Reason (কী কারণে) */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-extrabold text-[#050505]">
                            {purposeText}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[11px] font-mono-num font-bold">
                            {fmtDigits(f.receiptNo, language)}
                          </span>
                        </div>

                        {/* Date & Time (কখন দিয়েছে) + Payment Method + Collector */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#65676B]">
                          <span className="inline-flex items-center gap-1 font-medium text-[#1C1E21]">
                            <Clock className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                            <span>{formatDateTimeDMY(f.createdAt, language)}</span>
                          </span>
                          <span>· {localizePaymentMethod(f.paymentMethod, language)}</span>
                          {f.collectedByName && (
                            <span>
                              · {tx(language, 'Collected by:', 'সংগ্রহকারী:')}{' '}
                              <strong className="text-[#1C1E21]">{f.collectedByName}</strong>
                            </span>
                          )}
                        </div>

                        {/* Optional Payment Notes */}
                        {f.notes && (
                          <p className="text-[11.5px] text-[#4B5563] bg-[#F7F8FA] rounded-lg px-2.5 py-1 inline-block">
                            {tx(language, 'Reason / Note:', 'কারণ / নোট:')} {f.notes}
                          </p>
                        )}
                      </div>

                      {/* Right Side: Amount Paid + Discount Applied */}
                      <div className="text-right shrink-0 space-y-1">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-[#65676B] block">
                            {tx(language, 'Amount Paid', 'পরিশোধিত টাকা')}
                          </span>
                          <span className="text-base font-extrabold font-mono-num text-emerald-700">
                            ৳{fmtAmount(Number(f.amount))}
                          </span>
                        </div>
                        {inferredDiscount > 0 && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F3E5F5] text-[#6A1B9A] text-[10.5px] font-bold font-mono-num">
                            <Tag className="w-3 h-3 shrink-0" />
                            <span>
                              {tx(language, 'Discount:', 'ডিসকাউন্ট:')} −৳{fmtAmount(inferredDiscount)}
                              {discountLabel ? ` (${discountLabel})` : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Receipt Actions */}
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#F0F2F5]">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReceipt(f);
                          void handleOpenReceiptPreviewModal(f);
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {tx(language, 'Preview Receipt', 'রসিদ দেখুন')}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingReceiptId === f.id}
                        onClick={() => void handleDownloadReceiptPng(f)}
                        className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-bold text-emerald-700 inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {tx(language, 'Download Receipt', 'ডাউনলোড')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <UniversalDocumentPreviewModal
          open={receiptPreviewState.open}
          title={receiptPreviewState.title}
          subtitle={receiptPreviewState.subtitle}
          imageDataUrl={receiptPreviewState.imageDataUrl}
          filename={receiptPreviewState.filename}
          loading={receiptPreviewState.loading}
          onPrint={() => {
            setReceiptPreviewState((prev) => ({ ...prev, open: false }));
            setTimeout(() => window.print(), 150);
          }}
          onClose={() => setReceiptPreviewState((prev) => ({ ...prev, open: false }))}
        />
      </div>
    );
  }

  // ============================================================================
  // 3. HEADTEACHER (FULL CONTROL) & ADMIN (STRICT READ-ONLY) SCHOOL-WIDE VIEW
  // ============================================================================
  const dueStudentsCount = studentDueRows.filter((r) => r.summary.totalDue > 0).length;

  return (
    <div className="space-y-4 pb-6">
      {/* Strict Read-Only Banner for Admin / Accountant */}
      {!isHeadteacher && (
        <div className="no-print bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-amber-900">
              {effectiveRole === 'admin'
                ? tx(
                    language,
                    'Admin Read-Only Fee Reports & Due Lists',
                    'অ্যাডমিন — শুধু দেখার জন্য ফি রিপোর্ট ও বকেয়া তালিকা'
                  )
                : tx(language, 'Read-Only Fee Ledger', 'শুধু দেখার জন্য ফি খাতা')}
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              {tx(
                language,
                'Fee collection, receipt issuance, editing, and deletion are exclusively restricted to the Headteacher. Admin can view all student accounts, previous dues, present month status, and set custom student monthly fees.',
                'ফি সংগ্রহ, নতুন রসিদ ইস্যু, সম্পাদনা ও মুছে ফেলার অনুমতি কেবল প্রধান শিক্ষকের জন্য সংরক্ষিত। অ্যাডমিন সকল শিক্ষার্থীর হিসাব, পূর্ববর্তী বকেয়া, চলতি মাসের অবস্থা দেখতে এবং বিশেষ মাসিক বেতন নির্ধারণ করতে পারবেন।'
              )}
            </p>
          </div>
        </div>
      )}

      {/* 3-Card School-Wide KPI Strip */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-semibold text-[#65676B]">
            {tx(language, 'Total Fees Collected', 'মোট সংগৃহীত ফি')}
          </p>
          <p className="text-2xl font-extrabold text-emerald-700 font-mono-num mt-1">
            ৳{fmtAmount(totalCollected)}
          </p>
        </div>
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-semibold text-[#65676B]">
            {tx(language, 'Total Remaining Dues', 'মোট অবশিষ্ট বকেয়া')}
          </p>
          <p className="text-2xl font-extrabold text-[#E41E3F] font-mono-num mt-1">
            ৳{fmtAmount(totalSchoolDue)}
          </p>
        </div>
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          <p className="text-xs font-semibold text-[#65676B]">
            {tx(language, 'Official Receipts Issued', 'ইস্যুকৃত অফিসিয়াল রসিদ')}
          </p>
          <p className="text-2xl font-extrabold text-[#050505] font-mono-num mt-1">
            {fmtDigits(fees.length, language)}
          </p>
        </div>
      </div>

      {/* View Switcher: Receipts & Collection vs Student Due List */}
      <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveView('ledger')}
          className={`flex-1 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            activeView === 'ledger'
              ? 'bg-[#1877F2] text-white'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'Receipts & Collection', 'রসিদ ও ফি সংগ্রহ')} (
          {fmtDigits(fees.length, language)})
        </button>
        <button
          type="button"
          onClick={() => setActiveView('dues')}
          className={`flex-1 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            activeView === 'dues'
              ? 'bg-[#1877F2] text-white'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'Student Due List', 'শিক্ষার্থী বকেয়া তালিকা')} (
          {fmtDigits(dueStudentsCount, language)} {tx(language, 'Due', 'বকেয়া')})
        </button>
      </div>

      {activeView === 'ledger' ? (
        <>
          {/* Headteacher-Only Fee Collection Form (NEVER rendered for Admin) */}
          {isHeadteacher && (
            <form
              onSubmit={handleCollect}
              className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-3.5"
            >
              <h3 className="text-base font-bold text-[#050505] flex items-center gap-2">
                <Banknote className="w-5 h-5 text-emerald-600" />
                {tx(
                  language,
                  'Collect Student Fee (Headteacher Exclusive)',
                  'শিক্ষার্থীর ফি সংগ্রহ (শুধু প্রধান শিক্ষক)'
                )}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  required
                  value={studentId}
                  onChange={(e) => {
                    const nextStuId = e.target.value;
                    setStudentId(nextStuId);
                    if (nextStuId) {
                      setAmount(resolveAutoFeeAmount(nextStuId, feeType, selectedEduYear));
                    }
                  }}
                  className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold sm:col-span-2"
                >
                  <option value="">
                    {tx(language, 'Select Student *', 'শিক্ষার্থী নির্বাচন করুন *')}
                  </option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {language === 'bn' ? s.fullNameBn || s.fullName : s.fullName} —{' '}
                      {localizeClassName(s.className, language)} ({tx(language, 'Roll', 'রোল')}{' '}
                      {fmtDigits(s.rollNumber, language)})
                      {isNewAdmissionForEducationYear(s, selectedEduYear)
                        ? ` · ${tx(language, 'New Admission', 'নতুন ভর্তি')}`
                        : ` · ${tx(language, 'Regular', 'নিয়মিত')}`}
                      {s.customMonthlyFee !== undefined && s.customMonthlyFee !== null
                        ? ` · ${tx(language, `Custom ৳${s.customMonthlyFee}`, `বিশেষ ৳${fmtDigits(s.customMonthlyFee, 'bn')}`)}`
                        : ''}
                    </option>
                  ))}
                </select>

                <select
                  value={feeType}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setFeeType(nextType);
                    setAmount(resolveAutoFeeAmount(studentId, nextType, selectedEduYear));
                  }}
                  className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  {FEE_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {localizeFeeType(ft, language)}
                    </option>
                  ))}
                </select>

                {feeType === 'Monthly Fee' ? (
                  <select
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                  >
                    {CALENDAR_MONTHS.map((m) => {
                      const val = `${m.en} ${selectedEduYear}`;
                      return (
                        <option key={m.index} value={val}>
                          {tx(
                            language,
                            `${m.en} ${selectedEduYear}`,
                            `${m.bn} ${fmtDigits(selectedEduYear, 'bn')}`
                          )}
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    placeholder={tx(
                      language,
                      `Period / Year (e.g., ${selectedEduYear})`,
                      `সময়কাল / শিক্ষাবর্ষ (যেমন: ${fmtDigits(selectedEduYear, 'bn')})`
                    )}
                    className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm"
                  />
                )}

                <input
                  type="number"
                  required
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  placeholder={tx(language, 'Amount (৳) *', 'টাকার পরিমাণ (৳) *')}
                  className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-mono-num font-bold"
                />

                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                  }
                  className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  <option value="Cash">{localizePaymentMethod('Cash', language)}</option>
                  <option value="bKash">{localizePaymentMethod('bKash', language)}</option>
                  <option value="Nagad">{localizePaymentMethod('Nagad', language)}</option>
                  <option value="Bank">{localizePaymentMethod('Bank', language)}</option>
                </select>

                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={tx(
                    language,
                    'Remarks / Transaction Ref (optional)',
                    'মন্তব্য / লেনদেন নম্বর (ঐচ্ছিক)'
                  )}
                  className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm sm:col-span-2"
                />
              </div>

              {(() => {
                const chosenStu = students.find((s) => s.id === studentId);
                if (
                  chosenStu &&
                  feeType === 'Admission Fee' &&
                  !isNewAdmissionForEducationYear(chosenStu, selectedEduYear)
                ) {
                  return (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                      {tx(
                        language,
                        `Note: Admission Fee applies strictly to New Admission students in ${selectedEduYear}. This student is marked as Regular / Promoted (Admission Fee = ৳0).`,
                        `সতর্কতা: ভর্তি ফি শুধুমাত্র ${fmtDigits(selectedEduYear, 'bn')} শিক্ষাবর্ষের নতুন ভর্তি শিক্ষার্থীদের জন্য প্রযোজ্য। এই শিক্ষার্থী নিয়মিত / উত্তীর্ণ (ভর্তি ফি = ৳০)।`
                      )}
                    </div>
                  );
                }
                return null;
              })()}

              <button
                type="submit"
                disabled={busy || !studentId}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Receipt className="w-4 h-4" />
                {busy
                  ? tx(language, 'Issuing Receipt...', 'রসিদ তৈরি হচ্ছে...')
                  : tx(language, 'Collect Fee & Issue Official Receipt', 'ফি সংগ্রহ ও অফিসিয়াল রসিদ ইস্যু করুন')}
              </button>
            </form>
          )}

          {/* Headteacher-Only Edit Receipt Panel (NEVER rendered for Admin) */}
          {isHeadteacher && editingFee && (
            <form
              onSubmit={handleSaveEdit}
              className="no-print bg-white rounded-2xl border-2 border-[#1877F2] shadow-sm p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Edit Fee Receipt', 'ফি রসিদ সম্পাদনা')}{' '}
                  {fmtDigits(editingFee.receiptNo, language)} — {editingFee.studentName}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingFee(null)}
                  className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] flex items-center justify-center text-[#65676B]"
                  aria-label={tx(language, 'Cancel edit', 'সম্পাদনা বাতিল করুন')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={editFeeType}
                  onChange={(e) => setEditFeeType(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  {FEE_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {localizeFeeType(ft, language)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={editMonth}
                  onChange={(e) => setEditMonth(e.target.value)}
                  placeholder={tx(language, 'Billing Month', 'মাসের নাম')}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                />
                <input
                  type="number"
                  required
                  min={1}
                  value={editAmount}
                  onChange={(e) => setEditAmount(Number(e.target.value))}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num font-bold"
                />
                <select
                  value={editPaymentMethod}
                  onChange={(e) =>
                    setEditPaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                  }
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
                >
                  <option value="Cash">{localizePaymentMethod('Cash', language)}</option>
                  <option value="bKash">{localizePaymentMethod('bKash', language)}</option>
                  <option value="Nagad">{localizePaymentMethod('Nagad', language)}</option>
                  <option value="Bank">{localizePaymentMethod('Bank', language)}</option>
                </select>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder={tx(language, 'Remarks / Transaction Ref', 'মন্তব্য / লেনদেন রেফারেন্স')}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm sm:col-span-2"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingFee(null)}
                  className="min-h-[38px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505]"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="min-h-[38px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {editBusy
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save Changes', 'পরিবর্তন সংরক্ষণ')}
                </button>
              </div>
            </form>
          )}

          {/* Printable Official Fee Receipt Preview */}
          {selectedReceipt && renderReceiptPreview(selectedReceipt)}

          {/* Payment Ledger */}
          <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="text-sm font-bold text-[#050505]">
                {tx(language, 'Fee Collection & Receipt History', 'ফি সংগ্রহ ও রসিদ ইতিহাস')} (
                {fmtDigits(filteredSchoolReceipts.length, language)})
              </h3>
              <input
                type="text"
                value={searchReceipt}
                onChange={(e) => setSearchReceipt(e.target.value)}
                placeholder={tx(
                  language,
                  'Search student, receipt no, class...',
                  'শিক্ষার্থী, রসিদ নম্বর বা শ্রেণি খুঁজুন...'
                )}
                className="h-9 px-3 rounded-xl bg-[#F0F2F5] text-xs font-medium text-[#050505] sm:w-64 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              />
            </div>
            {filteredSchoolReceipts.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#65676B]">
                {tx(language, 'No fee receipts recorded yet.', 'এখনো কোনো ফি রসিদ সংরক্ষিত নেই।')}
              </div>
            ) : (
              <div className="divide-y divide-[#E4E6EB]">
                {filteredSchoolReceipts.map((f) => (
                  <div
                    key={f.id}
                    className="px-4 py-3.5 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#050505]">
                        <button
                          type="button"
                          onClick={() =>
                            openEntityProfile({ kind: 'student', studentId: f.studentId })
                          }
                          className="hover:text-[#1877F2] hover:underline text-left cursor-pointer"
                        >
                          {f.studentName}
                        </button>{' '}
                        <span className="text-xs font-mono-num font-semibold text-[#1877F2]">
                          ({fmtDigits(f.receiptNo, language)})
                        </span>
                      </p>
                      <p className="text-xs text-[#65676B] mt-0.5">
                        {localizeClassName(f.className, language)} ·{' '}
                        {localizeFeeType(f.feeType, language)}
                        {f.month ? ` (${fmtDigits(f.month, language)})` : ''} ·{' '}
                        {localizePaymentMethod(f.paymentMethod, language)} ·{' '}
                        {formatDateDMY(f.createdAt, language)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-extrabold font-mono-num text-emerald-700 mr-1">
                        ৳{fmtAmount(Number(f.amount))}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReceipt(f);
                          void handleOpenReceiptPreviewModal(f);
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingReceiptId === f.id}
                        onClick={() => void handleDownloadReceiptPng(f)}
                        className="min-h-[36px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-bold text-emerald-700 inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {tx(language, 'Download', 'ডাউনলোড')}
                      </button>
                      {isHeadteacher && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditReceipt(f)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-semibold text-[#1877F2] inline-flex items-center gap-1"
                            aria-label={`${tx(language, 'Edit receipt', 'রসিদ সম্পাদনা')} ${f.receiptNo}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {tx(language, 'Edit', 'সম্পাদনা')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingFee(f)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-[#E41E3F] inline-flex items-center gap-1"
                            aria-label={`${tx(language, 'Delete receipt', 'রসিদ মুছুন')} ${f.receiptNo}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tx(language, 'Delete', 'মুছুন')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Student Accounts, Yearly Ledger & Due Report (Headteacher & Admin) */
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h3 className="text-sm font-bold text-[#050505]">
                {tx(
                  language,
                  'Student Accounts, Yearly Ledger & Dues',
                  'শিক্ষার্থী হিসাব, বার্ষিক লেজার ও বকেয়া তালিকা'
                )}{' '}
                ({fmtDigits(filteredDueRows.length, language)})
              </h3>
              <p className="text-[11px] text-[#65676B]">
                {tx(
                  language,
                  'Click any student to inspect Yearly Total, Previous Dues, Present Month status, or set a Custom Monthly Fee.',
                  'বার্ষিক মোট, পূর্ববর্তী বকেয়া, চলতি মাসের অবস্থা দেখতে বা বিশেষ মাসিক বেতন নির্ধারণ করতে যেকোনো শিক্ষার্থীতে ক্লিক করুন।'
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={selectedEduYear}
                onChange={(e) => setSelectedEduYear(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-[#E7F3FF] text-xs font-bold text-[#1877F2]"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {tx(language, `Year ${yr}`, `শিক্ষাবর্ষ ${fmtDigits(yr, 'bn')}`)}
                  </option>
                ))}
              </select>
              <select
                value={dueClassFilter}
                onChange={(e) => setDueClassFilter(e.target.value)}
                className="h-9 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
              >
                <option value="all">{tx(language, 'All Classes', 'সকল শ্রেণি')}</option>
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {localizeClassName(cls, language)}
                  </option>
                ))}
              </select>
              <select
                value={dueStatusFilter}
                onChange={(e) =>
                  setDueStatusFilter(e.target.value as 'all' | 'due' | 'paid')
                }
                className="h-9 px-2.5 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
              >
                <option value="all">{tx(language, 'All Students', 'সকল শিক্ষার্থী')}</option>
                <option value="due">{tx(language, 'With Dues', 'বকেয়া আছে')}</option>
                <option value="paid">{tx(language, 'Fully Paid', 'সম্পূর্ণ পরিশোধিত')}</option>
              </select>
            </div>
          </div>

          {filteredDueRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              {tx(
                language,
                'No student fee records match this filter.',
                'এই ফিল্টারে কোনো শিক্ষার্থীর ফি রেকর্ড পাওয়া যায়নি।'
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB]">
              {filteredDueRows.map(({ student, summary }) => {
                const isExpanded = inspectedStudentId === student.id;
                return (
                  <div key={student.id} className="bg-white">
                    <div className="px-4 py-3.5 flex items-center justify-between gap-3 flex-wrap hover:bg-[#F7F8FA] transition-colors">
                      <button
                        type="button"
                        onClick={() => setInspectedStudentId(isExpanded ? '' : student.id)}
                        className="text-left flex-1 min-w-[200px]"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-[#050505]">
                            {language === 'bn'
                              ? student.fullNameBn || student.fullName
                              : student.fullName}{' '}
                            <span className="text-xs font-mono-num text-[#65676B]">
                              ({localizeClassName(student.className, language)} ·{' '}
                              {tx(language, 'Roll', 'রোল')} {fmtDigits(student.rollNumber, language)})
                            </span>
                          </p>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              summary.isNewAdmission
                                ? 'bg-sky-50 text-sky-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {summary.isNewAdmission
                              ? tx(language, 'New Admission', 'নতুন ভর্তি')
                              : tx(language, 'Regular', 'নিয়মিত')}
                          </span>
                          {summary.hasCustomMonthlyFee && (
                            <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 text-[10px] font-bold">
                              {tx(
                                language,
                                `Custom ৳${summary.applicableMonthlyFee}/mo`,
                                `বিশেষ ৳${fmtDigits(summary.applicableMonthlyFee, 'bn')}/মাস`
                              )}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              summary.presentMonth.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : summary.presentMonth.status === 'partial'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-[#E41E3F]'
                            }`}
                          >
                            {tx(
                              language,
                              summary.presentMonth.monthNameEn,
                              summary.presentMonth.monthNameBn
                            )}
                            :{' '}
                            {summary.presentMonth.status === 'paid'
                              ? tx(language, 'Paid', 'পরিশোধ')
                              : summary.presentMonth.status === 'partial'
                                ? tx(language, 'Partial', 'আংশিক')
                                : tx(language, 'Unpaid', 'বাকি')}
                          </span>
                        </div>
                        <p className="text-xs text-[#65676B] mt-0.5">
                          {tx(language, 'Yearly Total:', 'বার্ষিক মোট:')} ৳
                          {fmtAmount(summary.yearlyTotal)} ·{' '}
                          {tx(language, 'Prev Due:', 'পূর্ববর্তী বকেয়া:')} ৳
                          {fmtAmount(summary.previousDuesTotal)} ·{' '}
                          <span className="font-mono-num">
                            {fmtDigits(
                              formatDisplayMobile(student.normalizedPhone, student.phoneNumber),
                              language
                            )}
                          </span>
                        </p>
                      </button>

                      <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="text-right font-mono-num text-xs">
                          <p className="text-emerald-700 font-semibold">
                            {tx(language, 'Paid:', 'পরিশোধিত:')} ৳{fmtAmount(summary.totalPaid)}
                          </p>
                          <p
                            className={
                              summary.remainingYearlyBalance > 0
                                ? 'text-[#E41E3F] font-bold'
                                : 'text-emerald-700 font-bold'
                            }
                          >
                            {tx(language, 'Balance:', 'অবশিষ্ট:')} ৳
                            {fmtAmount(summary.remainingYearlyBalance)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            openEntityProfile({ kind: 'student', studentId: student.id })
                          }
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#1877F2]" />
                          {tx(language, 'Profile', 'প্রোফাইল')}
                        </button>

                        <button
                          type="button"
                          onClick={() => setInspectedStudentId(isExpanded ? '' : student.id)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              {tx(language, 'Hide', 'লুকান')}
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              {tx(language, 'Account', 'হিসাব')}
                            </>
                          )}
                        </button>

                        {isHeadteacher && summary.totalDue > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setStudentId(student.id);
                              setFeeType('Monthly Fee');
                              setMonth(`${summary.presentMonth.monthNameEn} ${summary.educationYear}`);
                              setAmount(summary.presentMonth.due > 0 ? summary.presentMonth.due : summary.applicableMonthlyFee);
                              setActiveView('ledger');
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                          >
                            {tx(language, 'Collect', 'সংগ্রহ')}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2 bg-[#F7F8FA] border-t border-[#E4E6EB]">
                        <StudentFeeLedgerView
                          student={student}
                          allFees={fees}
                          educationYear={selectedEduYear}
                          onEducationYearChange={setSelectedEduYear}
                          canEditCustomFee={canEditCustomFee}
                          canManageExtraDue={
                            effectiveRole === 'headteacher' ||
                            effectiveRole === 'admin' ||
                            effectiveRole === 'accountant'
                          }
                          canCollectFee={isHeadteacher}
                          onQuickCollect={(prefill) => {
                            setStudentId(prefill.studentId);
                            setFeeType(prefill.feeType);
                            setMonth(prefill.month);
                            setAmount(prefill.amount);
                            if (prefill.notes) setNotes(prefill.notes);
                            setActiveView('ledger');
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Headteacher-Only Delete Confirmation Modal */}
      {isHeadteacher && (
        <ConfirmModal
          open={Boolean(deletingFee)}
          title={tx(language, 'Delete Fee Receipt', 'ফি রসিদ মুছে ফেলুন')}
          message={
            deletingFee
              ? tx(
                  language,
                  `Are you sure you want to permanently delete receipt ${deletingFee.receiptNo} (৳${Number(deletingFee.amount).toLocaleString()} for ${deletingFee.studentName})? This action cannot be undone.`,
                  `আপনি কি নিশ্চিতভাবে রসিদ ${fmtDigits(deletingFee.receiptNo, 'bn')} (${deletingFee.studentName}-এর ৳${fmtAmount(Number(deletingFee.amount))}) স্থায়ীভাবে মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা যাবে না।`
                )
              : ''
          }
          confirmLabel={tx(language, 'Delete Receipt', 'রসিদ মুছুন')}
          destructive
          busy={deleteBusy}
          onConfirm={handleConfirmDelete}
          onCancel={() => !deleteBusy && setDeletingFee(null)}
        />
      )}

      {/* Universal Official Receipt Preview & Download Modal */}
      <UniversalDocumentPreviewModal
        open={receiptPreviewState.open}
        title={receiptPreviewState.title}
        subtitle={receiptPreviewState.subtitle}
        imageDataUrl={receiptPreviewState.imageDataUrl}
        filename={receiptPreviewState.filename}
        loading={receiptPreviewState.loading}
        onPrint={() => {
          setReceiptPreviewState((prev) => ({ ...prev, open: false }));
          setTimeout(() => window.print(), 150);
        }}
        onClose={() => setReceiptPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
