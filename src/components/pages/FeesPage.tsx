import React, { useMemo, useRef, useState } from 'react';
import {
  Banknote,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Receipt,
  Save,
  Search,
  Share2,
  ShieldAlert,
  Tag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../ConfirmModal';
import { StudentFeeLedgerView } from '../StudentFeeLedgerView';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { useSchool } from '../../context/SchoolContext';
import {
  downloadDataUrl,
  renderFeeReceiptToPdfDataUrl,
  renderFeeReceiptToPngDataUrl,
} from '../../lib/documentExport';
import { downloadPDF, shareUniversalFile } from '../../lib/universalDownload';
import { buildFeeReceiptPrintUrl } from '../../lib/printDocRoute';
import {
  ADMIN_APPROVAL_ALERT_MESSAGES,
  getAdminApprovalAlertMessage,
  type AdminApprovalFeePayload,
} from '../../lib/adminApproval';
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

type FeeCategoryId = 'admission' | 'monthly' | 'exam' | 'session' | 'others';

type ExamFeeSubType =
  | 'First Terminal Exam Fee'
  | 'Second Terminal Exam Fee'
  | 'Annual Exam Fee'
  | 'Pre-Annual Exam Fee';

const EXAM_FEE_OPTIONS: Array<{
  feeType: ExamFeeSubType;
  labelEn: string;
  labelBn: string;
  key: 'first_terminal' | 'second_terminal' | 'annual' | 'pre_test';
}> = [
  {
    feeType: 'First Terminal Exam Fee',
    labelEn: 'First Term Exam',
    labelBn: 'প্রথম সাময়িক পরীক্ষা',
    key: 'first_terminal',
  },
  {
    feeType: 'Second Terminal Exam Fee',
    labelEn: 'Second Term Exam',
    labelBn: 'দ্বিতীয় সাময়িক পরীক্ষা',
    key: 'second_terminal',
  },
  {
    feeType: 'Annual Exam Fee',
    labelEn: 'Annual Exam',
    labelBn: 'বার্ষিক পরীক্ষা',
    key: 'annual',
  },
  {
    feeType: 'Pre-Annual Exam Fee',
    labelEn: 'Pre-Annual / Pre-Test',
    labelBn: 'প্রাক-বার্ষিক / প্রাক-নির্বাচনী',
    key: 'pre_test',
  },
];

const OTHERS_REASON_PRESETS: Array<{ en: string; bn: string }> = [
  { en: 'ID Card Fee', bn: 'আইডি কার্ড ফি' },
  { en: 'Guide / Syllabus', bn: 'গাইড / সিলেবাস' },
  { en: 'Study Tour', bn: 'শিক্ষা সফর' },
  { en: 'Sports & Cultural', bn: 'ক্রীড়া ও সাংস্কৃতিক' },
  { en: 'Previous / Extra Due', bn: 'পূর্ববর্তী / বকেয়া ফি' },
];

const FEE_TYPES = [
  'Admission Fee',
  'Monthly Fee',
  'First Terminal Exam Fee',
  'Second Terminal Exam Fee',
  'Annual Exam Fee',
  'Pre-Annual Exam Fee',
  'Session Fee',
  'Others Fee',
  'Previous / Extra Due Fee',
];

function classifyFeeToCategory(feeType: string): FeeCategoryId {
  const lower = String(feeType || '').toLowerCase();
  if (lower.includes('admission') || lower.includes('ভর্তি')) return 'admission';
  if (lower.includes('monthly') || lower.includes('tuition') || lower.includes('মাসিক')) {
    return 'monthly';
  }
  if (
    lower.includes('exam') ||
    lower.includes('terminal') ||
    lower.includes('annual') ||
    lower.includes('pre-test') ||
    lower.includes('পরীক্ষা')
  ) {
    return 'exam';
  }
  if (lower.includes('session') || lower.includes('সেশন')) return 'session';
  return 'others';
}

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

function localizePaymentMethod(
  method: FeeReceiptRecord['paymentMethod'] | string,
  lang: AppLang
): string {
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
    adminApprovalRequests,
    updateFee,
    deleteFee,
    submitAdminApprovalRequest,
    approveAdminApprovalRequest,
    rejectAdminApprovalRequest,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const activeEduYear = extractEducationYear(settings.academicSession);
  const currentMonthDef = CALENDAR_MONTHS[new Date().getMonth()] || CALENDAR_MONTHS[0];
  const collectionCardRef = useRef<HTMLDivElement | null>(null);

  const [activeView, setActiveView] = useState<'ledger' | 'dues'>('ledger');
  const [selectedEduYear, setSelectedEduYear] = useState<string>(activeEduYear);

  // 5-Category Collection Fee Dashboard state
  const [selectedCategory, setSelectedCategory] = useState<FeeCategoryId>('monthly');
  const [selectedExamFeeType, setSelectedExamFeeType] = useState<ExamFeeSubType>(
    'First Terminal Exam Fee'
  );
  const [collectionClassFilter, setCollectionClassFilter] = useState<string>('all');
  const [studentSearchQuery, setStudentSearchQuery] = useState<string>('');
  const [studentId, setStudentId] = useState<string>('');
  const [month, setMonth] = useState<string>(`${currentMonthDef.en} ${activeEduYear}`);
  const [amount, setAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [othersReason, setOthersReason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [pendingFeeApproval, setPendingFeeApproval] = useState<{
    payload: AdminApprovalFeePayload;
    summary: string;
  } | null>(null);
  const [approvalActionId, setApprovalActionId] = useState<string | null>(null);

  const pendingFeeRequests = useMemo(
    () =>
      adminApprovalRequests.filter(
        (r) => r.type === 'FEE_COLLECTION' && r.status === 'PENDING'
      ),
    [adminApprovalRequests]
  );

  // Receipt download/preview state
  const [selectedReceipt, setSelectedReceipt] = useState<FeeReceiptRecord | null>(null);
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string>('');
  const [sharingReceiptId, setSharingReceiptId] = useState<string>('');
  const [receiptPreviewState, setReceiptPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    filename: string;
    loading: boolean;
    externalPrintUrl?: string;
  }>({
    open: false,
    title: '',
    subtitle: '',
    imageDataUrl: null,
    filename: 'fee_receipt.png',
    loading: false,
    externalPrintUrl: undefined,
  });

  // Filters & inspected student account for school-wide ledger & due list
  const [dueClassFilter, setDueClassFilter] = useState('all');
  const [dueStatusFilter, setDueStatusFilter] = useState<'all' | 'due' | 'paid'>('all');
  const [ledgerCategoryFilter, setLedgerCategoryFilter] = useState<'all' | FeeCategoryId>('all');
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

  // Student self-service child selector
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

  // Active feeType string derived from the selected 5-category card
  const activeFeeType: string = useMemo(() => {
    switch (selectedCategory) {
      case 'admission':
        return 'Admission Fee';
      case 'monthly':
        return 'Monthly Fee';
      case 'exam':
        return selectedExamFeeType;
      case 'session':
        return 'Session Fee';
      case 'others':
        return 'Others Fee';
    }
  }, [selectedCategory, selectedExamFeeType]);

  const activeStudents = useMemo(
    () => students.filter((s) => s.status !== 'alumni'),
    [students]
  );

  const filteredCollectionStudents = useMemo(() => {
    const q = studentSearchQuery.trim().toLowerCase();
    return activeStudents
      .filter((s) => {
        if (collectionClassFilter !== 'all' && s.className !== collectionClassFilter) {
          return false;
        }
        if (!q) return true;
        return [s.fullName, s.fullNameBn, s.rollNumber, s.className, s.guardianName, s.phoneNumber]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const classOrder = CLASS_LIST as readonly string[];
        const clsDiff = classOrder.indexOf(a.className) - classOrder.indexOf(b.className);
        if (clsDiff !== 0) return clsDiff;
        return (Number.parseInt(a.rollNumber, 10) || 0) - (Number.parseInt(b.rollNumber, 10) || 0);
      });
  }, [activeStudents, collectionClassFilter, studentSearchQuery]);

  const chosenStudent = useMemo(
    () => students.find((s) => s.id === studentId) || null,
    [studentId, students]
  );

  const chosenStudentSummary = useMemo(() => {
    if (!chosenStudent) return null;
    return calculateStudentFeeSummary(chosenStudent, fees, settings, selectedEduYear);
  }, [chosenStudent, fees, selectedEduYear, settings]);

  // Compute live Payable Amount, Applied Discount, and Remaining Due for the chosen student + selected category
  const activeCategoryCalculation = useMemo(() => {
    if (!chosenStudent || !chosenStudentSummary) {
      return {
        payable: 0,
        paid: 0,
        discount: 0,
        discountNote: '',
        remainingDue: 0,
        isNewAdmission: false,
      };
    }

    const admRow = chosenStudentSummary.otherFeeRows.find((r) => r.id === 'admission');
    const sessionRow = chosenStudentSummary.otherFeeRows.find((r) => r.id === 'session');
    const othersRow = chosenStudentSummary.otherFeeRows.find((r) => r.id === 'others');

    if (selectedCategory === 'admission') {
      const admInfo = getApplicableAdmissionFee(chosenStudent, settings, selectedEduYear);
      const isNew = chosenStudentSummary.isNewAdmission;
      const discount = isNew ? Math.max(0, admInfo.classDefault - admInfo.applicable) : 0;
      return {
        payable: admRow?.payable ?? chosenStudentSummary.admissionFeeApplied,
        paid: admRow?.paid ?? 0,
        discount,
        discountNote:
          discount > 0 ? tx(language, 'Admission Discount (DAF)', 'ভর্তি ফি ডিসকাউন্ট') : '',
        remainingDue: admRow?.due ?? (isNew ? chosenStudentSummary.admissionFeeApplied : 0),
        isNewAdmission: isNew,
      };
    }

    if (selectedCategory === 'monthly') {
      const monthlyInfo = getApplicableMonthlyFee(chosenStudent, settings, selectedEduYear);
      const monthLower = month.toLowerCase();
      const matchedMonthRow =
        chosenStudentSummary.monthlyLedger.find(
          (r) =>
            monthLower.includes(r.monthNameEn.toLowerCase()) ||
            monthLower.includes(r.monthNameBn)
        ) || chosenStudentSummary.presentMonth;

      return {
        payable: matchedMonthRow.payable,
        paid: matchedMonthRow.paid,
        discount: monthlyInfo.discountAmount,
        discountNote:
          monthlyInfo.discountNote ||
          (monthlyInfo.discountAmount > 0
            ? monthlyInfo.discountType === 'percent'
              ? `${fmtDigits(monthlyInfo.discountValue, language)}% ${tx(language, 'Monthly Discount', 'মাসিক ডিসকাউন্ট')}`
              : `৳${fmtAmount(monthlyInfo.discountAmount)}/${tx(language, 'mo', 'মাস')}`
            : ''),
        remainingDue: matchedMonthRow.due,
        isNewAdmission: chosenStudentSummary.isNewAdmission,
      };
    }

    if (selectedCategory === 'exam') {
      const examOpt =
        EXAM_FEE_OPTIONS.find((opt) => opt.feeType === selectedExamFeeType) || EXAM_FEE_OPTIONS[0];
      const matchedExamRow = chosenStudentSummary.examFeeRows.find((r) => r.key === examOpt.key);
      return {
        payable: matchedExamRow?.payable || 0,
        paid: matchedExamRow?.paid || 0,
        discount: 0,
        discountNote: '',
        remainingDue: matchedExamRow?.due || 0,
        isNewAdmission: chosenStudentSummary.isNewAdmission,
      };
    }

    if (selectedCategory === 'session') {
      const fallbackSession = chosenStudentSummary.classFeeStructure.sessionFee;
      return {
        payable: sessionRow?.payable ?? fallbackSession,
        paid: sessionRow?.paid ?? 0,
        discount: 0,
        discountNote: '',
        remainingDue: sessionRow?.due ?? fallbackSession,
        isNewAdmission: chosenStudentSummary.isNewAdmission,
      };
    }

    // Others Fee
    const fallbackOthers = chosenStudentSummary.classFeeStructure.othersFee;
    return {
      payable: (othersRow?.payable ?? fallbackOthers) + chosenStudentSummary.extraDuesTotal,
      paid: (othersRow?.paid ?? 0) + chosenStudentSummary.extraDuesPaid,
      discount: 0,
      discountNote: '',
      remainingDue: (othersRow?.due ?? fallbackOthers) + chosenStudentSummary.extraDuesDue,
      isNewAdmission: chosenStudentSummary.isNewAdmission,
    };
  }, [
    chosenStudent,
    chosenStudentSummary,
    language,
    month,
    selectedCategory,
    selectedEduYear,
    selectedExamFeeType,
    settings,
  ]);

  // Helper to resolve suggested collection amount when student, category, month, or exam changes
  const resolveSuggestedAmount = (
    targetStudentId: string,
    category: FeeCategoryId,
    targetExam: ExamFeeSubType,
    targetMonth: string,
    yearStr: string
  ): number => {
    const stu = students.find((s) => s.id === targetStudentId);
    if (!stu) {
      if (collectionClassFilter !== 'all') {
        const clsFee = resolveClassFeeStructure(settings, yearStr, collectionClassFilter);
        if (category === 'admission') return clsFee.admissionFee;
        if (category === 'monthly') return clsFee.monthlyFee;
        if (category === 'exam') {
          const opt = EXAM_FEE_OPTIONS.find((o) => o.feeType === targetExam) || EXAM_FEE_OPTIONS[0];
          return clsFee.examFees[opt.key] || 0;
        }
        if (category === 'session') return clsFee.sessionFee;
        return clsFee.othersFee;
      }
      return 0;
    }
    const summary = calculateStudentFeeSummary(stu, fees, settings, yearStr);
    const clsFee = resolveClassFeeStructure(settings, yearStr, stu.className);
    const admRow = summary.otherFeeRows.find((r) => r.id === 'admission');
    const sessionRow = summary.otherFeeRows.find((r) => r.id === 'session');
    const othersRow = summary.otherFeeRows.find((r) => r.id === 'others');

    if (category === 'admission') {
      if (!summary.isNewAdmission) return 0;
      const due = admRow?.due ?? summary.admissionFeeApplied;
      return due > 0 ? due : summary.admissionFeeApplied;
    }
    if (category === 'monthly') {
      const mLow = targetMonth.toLowerCase();
      const row =
        summary.monthlyLedger.find(
          (r) => mLow.includes(r.monthNameEn.toLowerCase()) || mLow.includes(r.monthNameBn)
        ) || summary.presentMonth;
      return row.due > 0 ? row.due : summary.applicableMonthlyFee;
    }
    if (category === 'exam') {
      const opt = EXAM_FEE_OPTIONS.find((o) => o.feeType === targetExam) || EXAM_FEE_OPTIONS[0];
      const row = summary.examFeeRows.find((r) => r.key === opt.key);
      if (row) return row.due > 0 ? row.due : row.payable;
      return clsFee.examFees[opt.key] || 0;
    }
    if (category === 'session') {
      const due = sessionRow?.due ?? clsFee.sessionFee;
      return due > 0 ? due : clsFee.sessionFee;
    }
    // Others Fee
    const combinedOthersDue = (othersRow?.due ?? clsFee.othersFee) + summary.extraDuesDue;
    return combinedOthersDue > 0 ? combinedOthersDue : clsFee.othersFee;
  };

  const handleSelectCategory = (cat: FeeCategoryId) => {
    setSelectedCategory(cat);
    if (cat === 'monthly') {
      const defaultMonth = `${currentMonthDef.en} ${selectedEduYear}`;
      setMonth(defaultMonth);
      setAmount(
        resolveSuggestedAmount(studentId, cat, selectedExamFeeType, defaultMonth, selectedEduYear)
      );
    } else if (cat === 'exam') {
      const opt =
        EXAM_FEE_OPTIONS.find((o) => o.feeType === selectedExamFeeType) || EXAM_FEE_OPTIONS[0];
      setMonth(`${opt.labelEn} ${selectedEduYear}`);
      setAmount(
        resolveSuggestedAmount(studentId, cat, selectedExamFeeType, month, selectedEduYear)
      );
    } else {
      setMonth(selectedEduYear);
      setAmount(
        resolveSuggestedAmount(studentId, cat, selectedExamFeeType, selectedEduYear, selectedEduYear)
      );
    }
    setTimeout(() => {
      collectionCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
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

  // Per-category totals & receipt counts for the 5-Category Facebook-style Dashboard
  const categoryStats = useMemo(() => {
    const stats: Record<FeeCategoryId, { total: number; count: number }> = {
      admission: { total: 0, count: 0 },
      monthly: { total: 0, count: 0 },
      exam: { total: 0, count: 0 },
      session: { total: 0, count: 0 },
      others: { total: 0, count: 0 },
    };
    for (const f of fees) {
      const fYear = extractEducationYear(f.session || f.month || selectedEduYear);
      if (selectedEduYear && fYear && fYear !== selectedEduYear) continue;
      const cat = classifyFeeToCategory(f.feeType);
      stats[cat].total += Number(f.amount) || 0;
      stats[cat].count += 1;
    }
    return stats;
  }, [fees, selectedEduYear]);

  const studentDueRows = useMemo(() => {
    if (isStudent || isBlockedStaff) return [];
    return activeStudents
      .map((student) => ({
        student,
        summary: calculateStudentFeeSummary(student, fees, settings, selectedEduYear),
      }))
      .sort((a, b) => b.summary.totalDue - a.summary.totalDue);
  }, [activeStudents, fees, isBlockedStaff, isStudent, selectedEduYear, settings]);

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
    return fees.filter((f) => {
      if (
        ledgerCategoryFilter !== 'all' &&
        classifyFeeToCategory(f.feeType) !== ledgerCategoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return [f.studentName, f.receiptNo, f.className, f.feeType, f.month, f.paymentMethod, f.notes]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [fees, ledgerCategoryFilter, searchReceipt]);

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHeadteacher) return;
    const stu = students.find((s) => s.id === studentId);
    if (!stu) {
      pushToast('error', tx(language, 'Please select a student first.', 'অনুগ্রহ করে শিক্ষার্থী নির্বাচন করুন।'));
      return;
    }
    const cleanAmount = Math.round(Number(amount) || 0);
    if (cleanAmount <= 0) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid fee amount greater than ৳0.', 'অনুগ্রহ করে ০ টাকার বেশি বৈধ পরিমাণ লিখুন।')
      );
      return;
    }
    if (selectedCategory === 'others' && !othersReason.trim() && !notes.trim()) {
      pushToast(
        'error',
        tx(
          language,
          'Please enter a Reason / Note for Others Fee (e.g. ID Card, Guide, Tour).',
          'অনুগ্রহ করে অন্যান্য ফির কারণ / নোট লিখুন (যেমন: আইডি কার্ড, গাইড, সফর)।'
        )
      );
      return;
    }

    const composedNotes =
      selectedCategory === 'others'
        ? [othersReason.trim(), notes.trim()].filter(Boolean).join(' — ')
        : notes.trim();

    const resolvedMonthLabel =
      selectedCategory === 'monthly'
        ? month
        : selectedCategory === 'exam'
          ? `${
              (EXAM_FEE_OPTIONS.find((o) => o.feeType === selectedExamFeeType) ||
                EXAM_FEE_OPTIONS[0]).labelEn
            } ${selectedEduYear}`
          : selectedEduYear;

    const payload: AdminApprovalFeePayload = {
      kind: 'FEE_COLLECTION',
      studentId: stu.id,
      studentName: stu.fullName,
      className: stu.className,
      rollNumber: stu.rollNumber,
      feeType: activeFeeType,
      month: resolvedMonthLabel,
      session: selectedEduYear || settings.academicSession,
      amount: cleanAmount,
      discountApplied: activeCategoryCalculation.discount,
      discountNote: activeCategoryCalculation.discountNote,
      paymentMethod,
      notes: composedNotes,
    };

    const summary =
      language === 'bn'
        ? `${stu.fullNameBn || stu.fullName} (${localizeClassName(stu.className, 'bn')}, রোল ${fmtDigits(stu.rollNumber, 'bn')}) · ${localizeFeeType(activeFeeType, 'bn')} (${resolvedMonthLabel}) · ৳${fmtDigits(cleanAmount.toLocaleString(), 'bn')} (${localizePaymentMethod(paymentMethod, 'bn')})`
        : `${stu.fullName} (${stu.className}, Roll ${stu.rollNumber}) · ${activeFeeType} (${resolvedMonthLabel}) · ৳${cleanAmount.toLocaleString()} (${paymentMethod})`;

    setPendingFeeApproval({ payload, summary });
  };

  const handleConfirmFeeApproval = async () => {
    if (!pendingFeeApproval) return;
    setBusy(true);
    try {
      await submitAdminApprovalRequest({
        actionType: 'FEE_COLLECTION',
        targetId: pendingFeeApproval.payload.studentId,
        details: pendingFeeApproval.summary,
        payload: pendingFeeApproval.payload,
      });
      setPendingFeeApproval(null);
      setNotes('');
      if (selectedCategory === 'others') setOthersReason('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to send fee approval request', 'ফি অনুমোদনের অনুরোধ পাঠানো যায়নি')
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

  const buildReceiptBaseName = (receipt: FeeReceiptRecord) =>
    `CCS_Receipt_${receipt.receiptNo}_${receipt.studentName}`.replace(/[^a-zA-Z0-9._-]+/g, '_');

  const handleOpenReceiptPreviewModal = async (receipt: FeeReceiptRecord) => {
    const filename = `${buildReceiptBaseName(receipt)}.png`;
    const localizedFeeType = localizeFeeType(receipt.feeType, language);
    const localizedPaymentMethod = localizePaymentMethod(receipt.paymentMethod, language);
    const externalPrintUrl = buildFeeReceiptPrintUrl({
      receipt,
      settings,
      language,
      localizedFeeType,
      localizedPaymentMethod,
    });
    setReceiptPreviewState({
      open: true,
      title: `${tx(language, 'Official Money Receipt', 'অফিসিয়াল মানি রসিদ')} — ${fmtDigits(
        receipt.receiptNo,
        language
      )}`,
      subtitle: `${receipt.studentName} · ${localizedFeeType} · ৳${fmtAmount(
        Number(receipt.amount)
      )}`,
      imageDataUrl: null,
      filename,
      externalPrintUrl,
      loading: true,
    });
    try {
      const dataUrl = await renderFeeReceiptToPngDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType,
        localizedPaymentMethod,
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

  const handleDownloadReceiptPdf = async (receipt: FeeReceiptRecord) => {
    setDownloadingReceiptId(receipt.id);
    try {
      const localizedFeeType = localizeFeeType(receipt.feeType, language);
      const localizedPaymentMethod = localizePaymentMethod(receipt.paymentMethod, language);
      const pngDataUrl = await renderFeeReceiptToPngDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType,
        localizedPaymentMethod,
      });
      if (!pngDataUrl) {
        throw new Error('Could not render receipt image for PDF export.');
      }
      const pdfName = `${buildReceiptBaseName(receipt)}.pdf`;
      const externalPrintUrl = buildFeeReceiptPrintUrl({
        receipt,
        settings,
        language,
        localizedFeeType,
        localizedPaymentMethod,
      });
      const outcome = await downloadPDF(
        { imageDataUrl: pngDataUrl, orientation: 'portrait', marginMm: 6 },
        pdfName,
        { dialogTitle: 'Open or Save Fee Receipt PDF', externalPrintUrl }
      );
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(language, 'Fee Receipt PDF ready to open or save!', 'ফি রসিদ PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!')
            : tx(language, 'Fee Money Receipt PDF downloaded!', 'ফি মানি রসিদ PDF ডাউনলোড হয়েছে!')
        );
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
      pushToast('error', `Download error: ${msg}`);
    } finally {
      setDownloadingReceiptId('');
    }
  };

  const handleShareReceiptPdf = async (receipt: FeeReceiptRecord) => {
    setSharingReceiptId(receipt.id);
    try {
      const { pdfDataUrl } = await renderFeeReceiptToPdfDataUrl({
        receipt,
        settings,
        schoolLogoUrl,
        language,
        localizedFeeType: localizeFeeType(receipt.feeType, language),
        localizedPaymentMethod: localizePaymentMethod(receipt.paymentMethod, language),
      });
      const pdfName = `${buildReceiptBaseName(receipt)}.pdf`;
      const res = await shareUniversalFile({
        dataUrl: pdfDataUrl,
        filename: pdfName,
        mimeType: 'application/pdf',
      });
      if (res === 'downloaded') {
        pushToast(
          'success',
          tx(language, 'Fee Money Receipt PDF saved!', 'ফি মানি রসিদ PDF সংরক্ষিত হয়েছে!')
        );
      }
    } catch {
      pushToast(
        'error',
        tx(language, 'Could not share receipt PDF', 'রসিদ PDF শেয়ার করা যায়নি')
      );
    } finally {
      setSharingReceiptId('');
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
        await downloadDataUrl(dataUrl, `${buildReceiptBaseName(receipt)}.png`);
        pushToast(
          'success',
          tx(language, 'Fee receipt image (PNG) downloaded!', 'ফি রসিদ ছবি (PNG) ডাউনলোড হয়েছে!')
        );
      }
    } finally {
      setDownloadingReceiptId('');
    }
  };

  // Official Money Receipt Preview Card (Direct Base64 PDF + Share/Save + PNG)
  const renderReceiptPreview = (receipt: FeeReceiptRecord) => {
    const meta = getOfficialPrintableMeta(settings);
    const isBusyDownload = downloadingReceiptId === receipt.id;
    const isBusyShare = sharingReceiptId === receipt.id;
    return (
      <div className="print-a4-sheet bg-white rounded-2xl border-2 border-[#0B3B8C] p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-[#0B3B8C] pb-3">
          <div className="flex items-center gap-3">
            <span className="w-14 h-14 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
              <img
                src={schoolLogoUrl}
                alt={meta.primaryName}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-contain"
              />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-[#0B3B8C] leading-snug">
                {meta.primaryName}
              </h3>
              <p className="text-[11px] text-[#65676B]">{meta.locationLine}</p>
              <p className="text-[11px] font-mono-num font-semibold text-[#050505]/80">
                {meta.codesLine}
              </p>
              <p className="text-xs font-bold text-[#050505] mt-0.5">
                {tx(language, 'Official Money Receipt', 'অফিসিয়াল মানি রসিদ')} ·{' '}
                <span className="font-mono-num text-[#1877F2]">
                  {fmtDigits(receipt.receiptNo, language)}
                </span>
              </p>
            </div>
          </div>

          <div className="no-print flex items-center gap-1.5 flex-wrap sm:justify-end">
            <button
              type="button"
              disabled={isBusyDownload}
              onClick={() => void handleDownloadReceiptPdf(receipt)}
              className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {isBusyDownload ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {tx(language, 'Download PDF', 'PDF ডাউনলোড')}
            </button>
            <button
              type="button"
              disabled={isBusyShare}
              onClick={() => void handleShareReceiptPdf(receipt)}
              className="min-h-[38px] px-3 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {isBusyShare ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              {tx(language, 'Share / Save', 'শেয়ার / সেভ')}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadReceiptPng(receipt)}
              className="min-h-[38px] px-3 rounded-xl bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              {tx(language, 'Save PNG', 'PNG সেভ')}
            </button>
            <button
              type="button"
              onClick={() => setSelectedReceipt(null)}
              className="w-9 h-9 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#65676B] inline-flex items-center justify-center shrink-0"
              aria-label={tx(language, 'Close receipt preview', 'রসিদ প্রিভিউ বন্ধ করুন')}
            >
              <X className="w-4 h-4" />
            </button>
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
              ৳{fmtAmount(Number(receipt.amount))} (
              {localizePaymentMethod(receipt.paymentMethod, language)})
            </p>
          </div>
          {typeof receipt.discountApplied === 'number' && receipt.discountApplied > 0 && (
            <div>
              <span className="text-xs text-[#65676B]">
                {tx(language, 'Applied Discount', 'প্রযোজ্য ডিসকাউন্ট')}
              </span>
              <p className="text-xs font-bold font-mono-num text-purple-700 mt-0.5">
                −৳{fmtAmount(receipt.discountApplied)}
                {receipt.discountNote ? ` (${receipt.discountNote})` : ''}
              </p>
            </div>
          )}
          <div>
            <span className="text-xs text-[#65676B]">
              {tx(language, 'Date & Time', 'তারিখ ও সময়')}
            </span>
            <p className="text-xs font-semibold text-[#050505] mt-0.5">
              {formatDateTimeDMY(receipt.createdAt, language)}
            </p>
          </div>
          {receipt.notes && (
            <div className="col-span-2">
              <span className="text-xs text-[#65676B]">
                {tx(language, 'Reason / Remarks', 'কারণ / মন্তব্য')}
              </span>
              <p className="text-xs font-medium text-[#050505] mt-0.5">{receipt.notes}</p>
            </div>
          )}
        </div>

        <div className="pt-4 flex items-end justify-between text-xs border-t border-[#E4E6EB]">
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
  // 2. STUDENT / GUARDIAN PERSONAL SELF-SERVICE VIEW ("My Fee")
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

    const sortedOwnReceipts = [...ownStudentReceipts].sort((a, b) => {
      const toMs = (val: unknown): number => {
        if (!val) return 0;
        if (typeof val === 'string') {
          const t = Date.parse(val);
          return Number.isNaN(t) ? 0 : t;
        }
        if (
          typeof val === 'object' &&
          val !== null &&
          'toDate' in val &&
          typeof (val as { toDate: () => Date }).toDate === 'function'
        ) {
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
              {tx(
                language,
                'My Fee · Personal Fee & Payment History',
                'আমার ফি · ব্যক্তিগত ফি ও পরিশোধের ইতিহাস'
              )}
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
              className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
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

        {/* 6 Top Summary Cards + Expanded Jan–Dec Breakdown + Exams/Annual Breakdown */}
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

        {/* Official Receipt Preview */}
        {selectedReceipt && renderReceiptPreview(selectedReceipt)}

        {/* Complete Payment Transaction History */}
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Complete Payment Transaction History', 'সম্পূর্ণ পেমেন্ট লেনদেনের ইতিহাস')}{' '}
                ({fmtDigits(sortedOwnReceipts.length, language)})
              </h3>
              <p className="text-[11px] text-[#65676B] mt-0.5">
                {tx(
                  language,
                  'Every fee payment with exact date & time, category, reason, discount applied, and downloadable PDF receipt.',
                  'প্রতিটি ফি পরিশোধের তারিখ ও সময়, খাত, কারণ, প্রযোজ্য ডিসকাউন্ট ও ডাউনলোডযোগ্য PDF রসিদ।'
                )}
              </p>
            </div>
            <span className="text-xs font-extrabold font-mono-num text-emerald-700">
              {tx(language, 'Total Paid:', 'মোট পরিশোধ:')} ৳{fmtAmount(ownFeeSummary.totalPaid)}
            </span>
          </div>

          {sortedOwnReceipts.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              {tx(
                language,
                'No fee payments recorded for your account yet. Official payment history & receipts will appear here once fees are collected.',
                'আপনার অ্যাকাউন্টে এখনো কোনো ফি পরিশোধের তথ্য নেই। ফি সংগ্রহ করা হলে পেমেন্টের ইতিহাস ও অফিসিয়াল রসিদ এখানে দেখা যাবে।'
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
                  : `${localizeFeeType(f.feeType, language)}${
                      f.session ? ` (${fmtDigits(f.session, language)})` : ''
                    }`;

                return (
                  <div
                    key={f.id}
                    className="px-4 py-3.5 hover:bg-[#FAFBFD] transition-colors space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-extrabold text-[#050505]">
                            {purposeText}
                          </span>
                          <span className="text-xs font-mono-num font-bold text-[#1877F2]">
                            #{fmtDigits(f.receiptNo, language)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[#65676B]">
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

                        {f.notes && (
                          <p className="text-[11.5px] text-[#4B5563]">
                            {tx(language, 'Reason / Note:', 'কারণ / নোট:')} {f.notes}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0 space-y-0.5">
                        <span className="text-[10px] font-bold uppercase text-[#65676B] block">
                          {tx(language, 'Amount Paid', 'পরিশোধিত টাকা')}
                        </span>
                        <span className="text-base font-extrabold font-mono-num text-emerald-700 block">
                          ৳{fmtAmount(Number(f.amount))}
                        </span>
                        {inferredDiscount > 0 && (
                          <p className="inline-flex items-center gap-1 text-[11px] font-bold font-mono-num text-purple-700">
                            <Tag className="w-3 h-3 shrink-0" />
                            <span>
                              {tx(language, 'Discount:', 'ডিসকাউন্ট:')} −৳{fmtAmount(inferredDiscount)}
                              {discountLabel ? ` (${discountLabel})` : ''}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Receipt Actions (Base64 PDF + Share + Preview) */}
                    <div className="flex items-center justify-end gap-2 flex-wrap pt-1.5 border-t border-[#F0F2F5]">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReceipt(f);
                          void handleOpenReceiptPreviewModal(f);
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {tx(language, 'Preview', 'প্রিভিউ')}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingReceiptId === f.id}
                        onClick={() => void handleDownloadReceiptPdf(f)}
                        className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-bold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {downloadingReceiptId === f.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {tx(language, 'Download PDF', 'PDF ডাউনলোড')}
                      </button>
                      <button
                        type="button"
                        disabled={sharingReceiptId === f.id}
                        onClick={() => void handleShareReceiptPdf(f)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-50 text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#1877F2]" />
                        {tx(language, 'Share', 'শেয়ার')}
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
          externalPrintUrl={receiptPreviewState.externalPrintUrl}
          onClose={() => setReceiptPreviewState((prev) => ({ ...prev, open: false }))}
        />
      </div>
    );
  }

  // ============================================================================
  // 3. HEADTEACHER (FULL CONTROL) & ADMIN (AUTHORIZED VIEW) — 5-CATEGORY COLLECTION FEE DASHBOARD
  // ============================================================================
  const dueStudentsCount = studentDueRows.filter((r) => r.summary.totalDue > 0).length;

  const feeCategoryCards: Array<{
    id: FeeCategoryId;
    titleEn: string;
    titleBn: string;
    subtitleEn: string;
    subtitleBn: string;
    icon: React.ReactNode;
    iconBg: string;
    activeBorder: string;
    activeTint: string;
  }> = [
    {
      id: 'admission',
      titleEn: 'Admission Fee',
      titleBn: 'ভর্তি ফি',
      subtitleEn: 'New enrollment & DAF discount',
      subtitleBn: 'নতুন ভর্তি ও ভর্তি ডিসকাউন্ট',
      icon: <UserPlus className="w-5 h-5" />,
      iconBg: 'bg-sky-50 text-[#1877F2]',
      activeBorder: 'border-[#1877F2] ring-2 ring-[#1877F2]/20',
      activeTint: 'bg-[#F0F7FF]',
    },
    {
      id: 'monthly',
      titleEn: 'Monthly Fee',
      titleBn: 'মাসিক বেতন',
      subtitleEn: 'Jan–Dec · Auto monthly discount',
      subtitleBn: 'জানুয়ারি–ডিসেম্বর · অটো ডিসকাউন্ট',
      icon: <CalendarDays className="w-5 h-5" />,
      iconBg: 'bg-emerald-50 text-emerald-700',
      activeBorder: 'border-emerald-600 ring-2 ring-emerald-500/20',
      activeTint: 'bg-emerald-50/40',
    },
    {
      id: 'exam',
      titleEn: 'Exam Fee',
      titleBn: 'পরীক্ষার ফি',
      subtitleEn: '1st Term · 2nd Term · Annual',
      subtitleBn: '১ম সাময়িক · ২য় সাময়িক · বার্ষিক',
      icon: <FileSpreadsheet className="w-5 h-5" />,
      iconBg: 'bg-indigo-50 text-indigo-700',
      activeBorder: 'border-indigo-600 ring-2 ring-indigo-500/20',
      activeTint: 'bg-indigo-50/40',
    },
    {
      id: 'session',
      titleEn: 'Session Fee',
      titleBn: 'সেশন ফি',
      subtitleEn: 'Annual session & development',
      subtitleBn: 'বার্ষিক সেশন ও উন্নয়ন ফি',
      icon: <BookOpen className="w-5 h-5" />,
      iconBg: 'bg-amber-50 text-amber-700',
      activeBorder: 'border-amber-600 ring-2 ring-amber-500/20',
      activeTint: 'bg-amber-50/40',
    },
    {
      id: 'others',
      titleEn: 'Others Fee',
      titleBn: 'অন্যান্য ফি',
      subtitleEn: 'ID Card, Guide, Tour, Custom',
      subtitleBn: 'আইডি কার্ড, গাইড, সফর, অন্যান্য',
      icon: <Layers className="w-5 h-5" />,
      iconBg: 'bg-violet-50 text-violet-700',
      activeBorder: 'border-violet-600 ring-2 ring-violet-500/20',
      activeTint: 'bg-violet-50/40',
    },
  ];

  const activeCategoryMeta =
    feeCategoryCards.find((c) => c.id === selectedCategory) || feeCategoryCards[1];

  return (
    <div className="space-y-4 pb-6">
      {/* Read-Only / Oversight Banner for Admin & Accountant */}
      {!isHeadteacher && (
        <div className="no-print bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-amber-900">
              {tx(
                language,
                'Headteacher Approval Required for Fee Collection',
                'ফি সংগ্রহের জন্য প্রধান শিক্ষকের অনুমোদন প্রয়োজন'
              )}
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              {tx(
                language,
                'You can inspect all 5 fee categories, calculate student dues & discounts, and download official receipts. Recording, editing, or deleting fee payments is reserved exclusively for the Headteacher.',
                'আপনি ৫টি ফি খাত দেখতে, শিক্ষার্থীর বকেয়া ও ডিসকাউন্ট হিসাব করতে এবং অফিসিয়াল রসিদ ডাউনলোড করতে পারবেন। নতুন ফি এন্ট্রি, সম্পাদনা ও মুছে ফেলা কেবল প্রধান শিক্ষকের জন্য সংরক্ষিত।'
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

      {/* View Switcher: Collection Fee Dashboard vs Student Due List */}
      <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveView('ledger')}
          className={`flex-1 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
            activeView === 'ledger'
              ? 'bg-[#1877F2] text-white'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'Collection Fee', 'ফি সংগ্রহ')} ({fmtDigits(fees.length, language)})
        </button>
        <button
          type="button"
          onClick={() => setActiveView('dues')}
          className={`flex-1 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
            activeView === 'dues'
              ? 'bg-[#1877F2] text-white'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'Student Due List', 'শিক্ষার্থী বকেয়া তালিকা')} (
          {fmtDigits(dueStudentsCount, language)})
        </button>
      </div>

      {activeView === 'ledger' ? (
        <>
          {/* =================================================================
              FACEBOOK-STYLE 2-COLUMN "COLLECTION FEE" 5-CATEGORY DASHBOARD
             ================================================================= */}
          <section className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h2 className="text-base font-extrabold text-[#050505] flex items-center gap-2">
                  <Banknote className="w-5 h-5 text-emerald-600" />
                  {tx(language, 'Collection Fee Categories', 'ফি সংগ্রহের খাতসমূহ')}
                </h2>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'Select a fee category below to collect fees, check applied discounts, and issue a PDF money receipt.',
                    'নিচের যেকোনো একটি খাত নির্বাচন করে ফি সংগ্রহ করুন, প্রযোজ্য ডিসকাউন্ট দেখুন এবং PDF মানি রসিদ তৈরি করুন।'
                  )}
                </p>
              </div>
              <select
                value={selectedEduYear}
                onChange={(e) => {
                  const yr = e.target.value;
                  setSelectedEduYear(yr);
                  if (selectedCategory === 'monthly') {
                    const nextMonth = `${currentMonthDef.en} ${yr}`;
                    setMonth(nextMonth);
                    if (studentId) {
                      setAmount(
                        resolveSuggestedAmount(
                          studentId,
                          selectedCategory,
                          selectedExamFeeType,
                          nextMonth,
                          yr
                        )
                      );
                    }
                  } else if (studentId) {
                    setAmount(
                      resolveSuggestedAmount(
                        studentId,
                        selectedCategory,
                        selectedExamFeeType,
                        yr,
                        yr
                      )
                    );
                  }
                }}
                aria-label={tx(language, 'Academic Session Year', 'শিক্ষাবর্ষ')}
                className="h-10 px-3 rounded-xl bg-[#E7F3FF] text-xs font-bold text-[#1877F2]"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {tx(language, `Session ${yr}`, `শিক্ষাবর্ষ ${fmtDigits(yr, 'bn')}`)}
                  </option>
                ))}
              </select>
            </div>

            {/* Clean Facebook-style 2-Column Grid for the exact 5 Fee Categories */}
            <div className="grid grid-cols-2 gap-3">
              {feeCategoryCards.map((card, idx) => {
                const isSelected = selectedCategory === card.id;
                const stat = categoryStats[card.id];
                const isLastFullSpan = idx === 4;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleSelectCategory(card.id)}
                    className={`text-left rounded-2xl border p-3.5 sm:p-4 transition-all min-h-[104px] flex flex-col justify-between gap-2.5 ${
                      isLastFullSpan ? 'col-span-2 sm:col-span-1' : ''
                    } ${
                      isSelected
                        ? `${card.activeBorder} ${card.activeTint} shadow-sm`
                        : 'border-[#E4E6EB] bg-white hover:bg-[#F7F8FA]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${card.iconBg}`}
                      >
                        {card.icon}
                      </span>
                      {isSelected && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-extrabold text-[#050505] leading-tight">
                        {tx(language, card.titleEn, card.titleBn)}
                      </p>
                      <p className="text-[11px] text-[#65676B] mt-0.5 leading-snug">
                        {tx(language, card.subtitleEn, card.subtitleBn)}
                      </p>
                      <p className="text-xs font-bold font-mono-num text-[#050505] mt-2 pt-2 border-t border-[#E4E6EB]/80">
                        ৳{fmtAmount(stat.total)}{' '}
                        <span className="font-normal text-[#65676B]">
                          · {fmtDigits(stat.count, language)}{' '}
                          {tx(language, 'receipts', 'রসিদ')}
                        </span>
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* =================================================================
              DEDICATED COLLECTION CARD FOR THE SELECTED FEE CATEGORY
             ================================================================= */}
          <div
            ref={collectionCardRef}
            className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-[#E4E6EB] p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E6EB]">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${activeCategoryMeta.iconBg}`}
                >
                  {activeCategoryMeta.icon}
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-[#050505]">
                    {tx(
                      language,
                      `Collect ${activeCategoryMeta.titleEn}`,
                      `${activeCategoryMeta.titleBn} সংগ্রহ`
                    )}
                  </h3>
                  <p className="text-xs text-[#65676B]">
                    {tx(language, activeCategoryMeta.subtitleEn, activeCategoryMeta.subtitleBn)} ·{' '}
                    {tx(language, `Session ${selectedEduYear}`, `শিক্ষাবর্ষ ${fmtDigits(selectedEduYear, 'bn')}`)}
                  </p>
                </div>
              </div>
              {chosenStudent && (
                <button
                  type="button"
                  onClick={() =>
                    openEntityProfile({ kind: 'student', studentId: chosenStudent.id })
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5 text-[#1877F2]" />
                  {tx(language, 'Student Profile', 'প্রোফাইল দেখুন')}
                </button>
              )}
            </div>

            <form onSubmit={handleCollect} className="space-y-4">
              {/* Step 1: Filter & Select Student by Class, Name, or Roll */}
              <div className="space-y-2.5">
                <label className="text-xs font-bold text-[#65676B] uppercase tracking-wide block">
                  {tx(language, '1. Find & Select Student', '১. শিক্ষার্থী খুঁজুন ও নির্বাচন করুন')}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={collectionClassFilter}
                    onChange={(e) => setCollectionClassFilter(e.target.value)}
                    className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
                  >
                    <option value="all">{tx(language, 'All Classes', 'সকল শ্রেণি')}</option>
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {localizeClassName(cls, language)}
                      </option>
                    ))}
                  </select>

                  <div className="relative sm:col-span-2">
                    <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={studentSearchQuery}
                      onChange={(e) => setStudentSearchQuery(e.target.value)}
                      placeholder={tx(
                        language,
                        'Search by student name, roll, or mobile...',
                        'শিক্ষার্থীর নাম, রোল বা মোবাইল নম্বর দিয়ে খুঁজুন...'
                      )}
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                  </div>
                </div>

                <select
                  required
                  value={studentId}
                  onChange={(e) => {
                    const nextStuId = e.target.value;
                    setStudentId(nextStuId);
                    if (nextStuId) {
                      setAmount(
                        resolveSuggestedAmount(
                          nextStuId,
                          selectedCategory,
                          selectedExamFeeType,
                          month,
                          selectedEduYear
                        )
                      );
                    }
                  }}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505]"
                >
                  <option value="">
                    {tx(
                      language,
                      `Select Student (${filteredCollectionStudents.length} available) *`,
                      `শিক্ষার্থী নির্বাচন করুন (${fmtDigits(filteredCollectionStudents.length, 'bn')} জন) *`
                    )}
                  </option>
                  {filteredCollectionStudents.map((s) => {
                    const discountInfo = getApplicableMonthlyFee(s, settings, selectedEduYear);
                    return (
                      <option key={s.id} value={s.id}>
                        {language === 'bn' ? s.fullNameBn || s.fullName : s.fullName} —{' '}
                        {localizeClassName(s.className, language)} ({tx(language, 'Roll', 'রোল')}{' '}
                        {fmtDigits(s.rollNumber, language)})
                        {discountInfo.discountAmount > 0
                          ? ` · ${tx(language, `Discount -৳${discountInfo.discountAmount}/mo`, `ডিসকাউন্ট -৳${fmtDigits(discountInfo.discountAmount, 'bn')}/মাস`)}`
                          : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Step 2: Category-Specific Selector (Month for Monthly, Exam for Exam, Reason for Others) */}
              {selectedCategory === 'monthly' && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#65676B] uppercase tracking-wide block">
                    {tx(language, '2. Select Month (Jan – Dec)', '২. মাস নির্বাচন করুন (জানুয়ারি – ডিসেম্বর)')}
                  </label>
                  <select
                    value={month}
                    onChange={(e) => {
                      const nextMonth = e.target.value;
                      setMonth(nextMonth);
                      if (studentId) {
                        setAmount(
                          resolveSuggestedAmount(
                            studentId,
                            'monthly',
                            selectedExamFeeType,
                            nextMonth,
                            selectedEduYear
                          )
                        );
                      }
                    }}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
                  >
                    {CALENDAR_MONTHS.map((m) => {
                      const val = `${m.en} ${selectedEduYear}`;
                      const row = chosenStudentSummary?.monthlyLedger.find(
                        (r) => r.monthIndex === m.index
                      );
                      const statusText = row
                        ? row.status === 'paid'
                          ? tx(language, ' — Paid', ' — পরিশোধিত')
                          : row.status === 'partial'
                            ? tx(language, ` — Due ৳${row.due}`, ` — বাকি ৳${fmtDigits(row.due, 'bn')}`)
                            : tx(language, ` — Unpaid ৳${row.due}`, ` — বকেয়া ৳${fmtDigits(row.due, 'bn')}`)
                        : '';
                      return (
                        <option key={m.index} value={val}>
                          {tx(
                            language,
                            `${m.en} ${selectedEduYear}${statusText}`,
                            `${m.bn} ${fmtDigits(selectedEduYear, 'bn')}${statusText}`
                          )}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {selectedCategory === 'exam' && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#65676B] uppercase tracking-wide block">
                    {tx(language, '2. Select Examination', '২. পরীক্ষা নির্বাচন করুন')}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {EXAM_FEE_OPTIONS.map((opt) => {
                      const active = selectedExamFeeType === opt.feeType;
                      const examRow = chosenStudentSummary?.examFeeRows.find(
                        (r) => r.key === opt.key
                      );
                      return (
                        <button
                          key={opt.feeType}
                          type="button"
                          onClick={() => {
                            setSelectedExamFeeType(opt.feeType);
                            setMonth(`${opt.labelEn} ${selectedEduYear}`);
                            if (studentId) {
                              setAmount(
                                resolveSuggestedAmount(
                                  studentId,
                                  'exam',
                                  opt.feeType,
                                  `${opt.labelEn} ${selectedEduYear}`,
                                  selectedEduYear
                                )
                              );
                            }
                          }}
                          className={`min-h-[46px] px-3 py-2 rounded-xl border text-left transition-colors ${
                            active
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                              : 'border-[#E4E6EB] bg-[#F7F8FA] text-[#050505] hover:bg-[#F0F2F5]'
                          }`}
                        >
                          <p className="text-xs font-bold leading-tight">
                            {tx(language, opt.labelEn, opt.labelBn)}
                          </p>
                          {examRow && (
                            <p className="text-[11px] font-mono-num text-[#65676B] mt-0.5">
                              {examRow.due > 0
                                ? `${tx(language, 'Due', 'বাকি')} ৳${fmtAmount(examRow.due)}`
                                : tx(language, 'Paid', 'পরিশোধিত')}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedCategory === 'others' && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#65676B] uppercase tracking-wide block">
                    {tx(
                      language,
                      '2. Custom Reason / Fee Description *',
                      '২. অন্যান্য ফির কারণ / বিবরণ *'
                    )}
                  </label>
                  <input
                    type="text"
                    required={selectedCategory === 'others'}
                    value={othersReason}
                    onChange={(e) => setOthersReason(e.target.value)}
                    placeholder={tx(
                      language,
                      'e.g., ID Card, Guide Book, Study Tour, Syllabus, Fine...',
                      'যেমন: আইডি কার্ড, গাইড বই, শিক্ষা সফর, সিলেবাস...'
                    )}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-medium text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {OTHERS_REASON_PRESETS.map((preset) => (
                      <button
                        key={preset.en}
                        type="button"
                        onClick={() => setOthersReason(tx(language, preset.en, preset.bn))}
                        className="min-h-[32px] px-2.5 rounded-lg bg-[#F0F2F5] hover:bg-[#E7F3FF] hover:text-[#1877F2] text-xs font-semibold text-[#4B5563] transition-colors"
                      >
                        {tx(language, preset.en, preset.bn)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Live Student Fee Breakdown Strip: Payable Amount · Applied Discount · Remaining Due */}
              {chosenStudent && chosenStudentSummary && (
                <div className="rounded-2xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-2.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="bg-white rounded-xl p-3 border border-[#E4E6EB]">
                      <p className="text-[11px] font-semibold text-[#65676B]">
                        {tx(language, 'Payable Amount', 'প্রদেয় পরিমাণ')}
                      </p>
                      <p className="text-base sm:text-lg font-extrabold font-mono-num text-[#050505] mt-0.5">
                        ৳{fmtAmount(activeCategoryCalculation.payable)}
                      </p>
                    </div>
                    <div className="bg-white rounded-xl p-3 border border-[#E4E6EB]">
                      <p className="text-[11px] font-semibold text-[#65676B]">
                        {tx(language, 'Applied Discount', 'প্রযোজ্য ডিসকাউন্ট')}
                      </p>
                      <p className="text-base sm:text-lg font-extrabold font-mono-num text-purple-700 mt-0.5">
                        {activeCategoryCalculation.discount > 0
                          ? `−৳${fmtAmount(activeCategoryCalculation.discount)}`
                          : `৳${fmtDigits(0, language)}`}
                      </p>
                      {activeCategoryCalculation.discountNote && (
                        <p className="text-[10px] font-semibold text-purple-700 truncate mt-0.5">
                          {activeCategoryCalculation.discountNote}
                        </p>
                      )}
                    </div>
                    <div className="bg-white rounded-xl p-3 border border-[#E4E6EB]">
                      <p className="text-[11px] font-semibold text-[#65676B]">
                        {tx(language, 'Remaining Due', 'অবশিষ্ট বকেয়া')}
                      </p>
                      <p
                        className={`text-base sm:text-lg font-extrabold font-mono-num mt-0.5 ${
                          activeCategoryCalculation.remainingDue > 0
                            ? 'text-[#E41E3F]'
                            : 'text-emerald-700'
                        }`}
                      >
                        ৳{fmtAmount(activeCategoryCalculation.remainingDue)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#65676B] px-1">
                    <span>
                      {tx(language, 'Already Paid for this item:', 'এই খাতে পরিশোধিত:')}{' '}
                      <strong className="font-mono-num text-emerald-700">
                        ৳{fmtAmount(activeCategoryCalculation.paid)}
                      </strong>
                    </span>
                    <span>
                      {tx(language, 'Total Annual Due:', 'মোট বার্ষিক বকেয়া:')}{' '}
                      <strong className="font-mono-num text-[#E41E3F]">
                        ৳{fmtAmount(chosenStudentSummary.totalDue)}
                      </strong>
                    </span>
                  </div>

                  {selectedCategory === 'admission' && !activeCategoryCalculation.isNewAdmission && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900">
                      {tx(
                        language,
                        `Note: Admission Fee normally applies to New Admission students in ${selectedEduYear}. This student is Regular / Promoted (Default Payable = ৳0), but you may still enter a custom amount if needed.`,
                        `নোট: ভর্তি ফি সাধারণত ${fmtDigits(selectedEduYear, 'bn')} শিক্ষাবর্ষের নতুন ভর্তি শিক্ষার্থীদের জন্য প্রযোজ্য। এই শিক্ষার্থী নিয়মিত / উত্তীর্ণ (ডিফল্ট ৳০), তবে প্রয়োজনে নির্দিষ্ট পরিমাণ লিখতে পারেন।`
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Collected Amount, Payment Method, Remarks & Save Button */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-[#65676B] block mb-1">
                    {tx(language, 'Collected Amount (৳) *', 'সংগৃহীত টাকার পরিমাণ (৳) *')}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    placeholder={tx(language, 'Enter amount in Taka', 'টাকার পরিমাণ লিখুন')}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-base font-mono-num font-extrabold text-[#050505]"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-[#65676B] block mb-1">
                    {tx(language, 'Payment Method', 'পরিশোধের মাধ্যম')}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                    }
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505]"
                  >
                    <option value="Cash">{localizePaymentMethod('Cash', language)}</option>
                    <option value="bKash">{localizePaymentMethod('bKash', language)}</option>
                    <option value="Nagad">{localizePaymentMethod('Nagad', language)}</option>
                    <option value="Bank">{localizePaymentMethod('Bank', language)}</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-[#65676B] block mb-1">
                    {tx(language, 'Remarks / Transaction Ref (optional)', 'মন্তব্য / লেনদেন নম্বর (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={tx(
                      language,
                      'Receipt note, bKash TrxID, or voucher reference...',
                      'রসিদ নোট, বিকাশ TrxID বা ভাউচার নম্বর...'
                    )}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505]"
                  />
                </div>
              </div>

              {isHeadteacher ? (
                <button
                  type="submit"
                  disabled={busy || !studentId}
                  className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Receipt className="w-4 h-4" />
                  )}
                  {busy
                    ? tx(language, 'Saving & Issuing Receipt...', 'সংরক্ষণ ও রসিদ তৈরি হচ্ছে...')
                    : tx(language, 'Save & Collect Fee', 'সংরক্ষণ ও ফি সংগ্রহ করুন')}
                </button>
              ) : (
                <div className="rounded-xl bg-[#F0F2F5] px-4 py-3 text-xs font-semibold text-[#65676B] flex items-center justify-center gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {tx(
                      language,
                      'Sign in as Headteacher to finalize & save fee collection.',
                      'ফি সংগ্রহ চূড়ান্ত ও সংরক্ষণ করতে প্রধান শিক্ষক হিসেবে লগইন করুন।'
                    )}
                  </span>
                </div>
              )}
            </form>
          </div>

          {/* Headteacher-Only Edit Receipt Panel */}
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
                  className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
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
                  placeholder={tx(language, 'Billing Month / Period', 'মাস / সময়কাল')}
                  className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm"
                />
                <input
                  type="number"
                  required
                  min={1}
                  value={editAmount}
                  onChange={(e) => setEditAmount(Number(e.target.value))}
                  className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num font-bold"
                />
                <select
                  value={editPaymentMethod}
                  onChange={(e) =>
                    setEditPaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                  }
                  className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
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
                  placeholder={tx(language, 'Reason / Remarks / TrxID', 'কারণ / মন্তব্য / রেফারেন্স')}
                  className="h-11 px-3 rounded-xl bg-[#F0F2F5] text-sm sm:col-span-2"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingFee(null)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505]"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {editBusy
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save Changes', 'পরিবর্তন সংরক্ষণ')}
                </button>
              </div>
            </form>
          )}

          {/* Official Money Receipt Preview Card */}
          {selectedReceipt && renderReceiptPreview(selectedReceipt)}

          {/* Pending Approval Fee Transactions */}
          {pendingFeeRequests.length > 0 && (
            <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-amber-200 overflow-hidden">
              <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <h3 className="text-sm font-extrabold text-[#050505] truncate">
                    {tx(
                      language,
                      `Pending Approval Fee Transactions (${pendingFeeRequests.length})`,
                      `অ্যাডমিন অনুমোদনের অপেক্ষায় ফি লেনদেন (${fmtDigits(pendingFeeRequests.length, 'bn')})`
                    )}
                  </h3>
                </div>
                <span className="text-[11px] font-bold text-amber-800 whitespace-nowrap shrink-0">
                  {tx(language, 'Pending Approval', 'অনুমোদনের অপেক্ষায়')}
                </span>
              </div>
              <div className="divide-y divide-[#E4E6EB]">
                {pendingFeeRequests.map((req) => {
                  const feePayload =
                    req.payload && req.payload.kind === 'FEE_COLLECTION' ? req.payload : null;
                  const isActionBusy = approvalActionId === req.id;
                  const canApproveHere =
                    effectiveRole === 'admin' || effectiveRole === 'headteacher';
                  return (
                    <div
                      key={req.id}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#050505]">
                            {feePayload ? feePayload.studentName : req.details}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold whitespace-nowrap">
                            {tx(language, 'Pending Approval', 'অনুমোদনের অপেক্ষায়')}
                          </span>
                          {feePayload && (
                            <span className="text-sm font-extrabold text-[#1877F2] font-mono-num tabular-nums">
                              ৳{fmtDigits(Number(feePayload.amount).toLocaleString(), language)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#65676B] leading-relaxed">{req.details}</p>
                        <p className="text-[11px] text-[#65676B]">
                          {tx(language, 'Submitted by', 'প্রেরক')}: {req.requestedBy} ·{' '}
                          <span className="font-mono-num">{formatDateTimeDMY(req.createdAt)}</span>
                        </p>
                      </div>
                      {canApproveHere && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isActionBusy}
                            onClick={async () => {
                              setApprovalActionId(req.id);
                              try {
                                await rejectAdminApprovalRequest(req.id);
                              } finally {
                                setApprovalActionId(null);
                              }
                            }}
                            className="min-h-[38px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            {tx(language, 'Reject', 'বাতিল')}
                          </button>
                          <button
                            type="button"
                            disabled={isActionBusy}
                            onClick={async () => {
                              setApprovalActionId(req.id);
                              try {
                                const res = await approveAdminApprovalRequest(req.id);
                                if (res && res.receipt) {
                                  setSelectedReceipt(res.receipt);
                                }
                              } finally {
                                setApprovalActionId(null);
                              }
                            }}
                            className="min-h-[38px] px-3.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isActionBusy
                              ? tx(language, 'Approving...', 'অনুমোদন হচ্ছে...')
                              : tx(language, 'Approve', 'অনুমোদন করুন')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Payment Ledger */}
          <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <h3 className="text-sm font-extrabold text-[#050505]">
                  {tx(language, 'Fee Collection & Receipt History', 'ফি সংগ্রহ ও রসিদ ইতিহাস')} (
                  {fmtDigits(filteredSchoolReceipts.length, language)})
                </h3>
                <input
                  type="text"
                  value={searchReceipt}
                  onChange={(e) => setSearchReceipt(e.target.value)}
                  placeholder={tx(
                    language,
                    'Search student, receipt no, reason...',
                    'শিক্ষার্থী, রসিদ নম্বর বা কারণ খুঁজুন...'
                  )}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs font-medium text-[#050505] sm:w-64 focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>

              {/* Category filter tabs for receipt ledger */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: 'all', en: 'All', bn: 'সকল' },
                    { id: 'admission', en: 'Admission', bn: 'ভর্তি' },
                    { id: 'monthly', en: 'Monthly', bn: 'মাসিক' },
                    { id: 'exam', en: 'Exam', bn: 'পরীক্ষা' },
                    { id: 'session', en: 'Session', bn: 'সেশন' },
                    { id: 'others', en: 'Others', bn: 'অন্যান্য' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLedgerCategoryFilter(tab.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                      ledgerCategoryFilter === tab.id
                        ? 'bg-[#1877F2] text-white'
                        : 'bg-[#F0F2F5] text-[#65676B] hover:bg-[#E4E6EB]'
                    }`}
                  >
                    {tx(language, tab.en, tab.bn)}
                  </button>
                ))}
              </div>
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
                    <div className="min-w-0">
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
                      {f.notes && (
                        <p className="text-[11px] text-[#4B5563] mt-0.5">
                          {tx(language, 'Note:', 'নোট:')} {f.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-extrabold font-mono-num text-emerald-700 mr-1">
                        ৳{fmtAmount(Number(f.amount))}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReceipt(f);
                          void handleOpenReceiptPreviewModal(f);
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-xs font-bold text-[#1877F2] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {tx(language, 'Preview', 'প্রিভিউ')}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingReceiptId === f.id}
                        onClick={() => void handleDownloadReceiptPdf(f)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-bold text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        {downloadingReceiptId === f.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {tx(language, 'PDF', 'PDF')}
                      </button>
                      <button
                        type="button"
                        disabled={sharingReceiptId === f.id}
                        onClick={() => void handleShareReceiptPdf(f)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-50 text-xs font-bold text-[#050505] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        aria-label={tx(language, 'Share receipt PDF', 'রসিদ PDF শেয়ার করুন')}
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#1877F2]" />
                      </button>
                      {isHeadteacher && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditReceipt(f)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-xs font-semibold text-[#1877F2] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                            aria-label={`${tx(language, 'Edit receipt', 'রসিদ সম্পাদনা')} ${f.receiptNo}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {tx(language, 'Edit', 'সম্পাদনা')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingFee(f)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-[#E41E3F] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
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
                  'Tap any student to inspect Yearly Total, Previous Dues, Monthly Discount, or jump directly to fee collection.',
                  'বার্ষিক মোট, পূর্ববর্তী বকেয়া, মাসিক ডিসকাউন্ট দেখতে বা সরাসরি ফি সংগ্রহ করতে যেকোনো শিক্ষার্থীতে ক্লিক করুন।'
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
                        <p className="text-sm font-bold text-[#050505]">
                          {language === 'bn'
                            ? student.fullNameBn || student.fullName
                            : student.fullName}{' '}
                          <span className="text-xs font-mono-num text-[#65676B]">
                            ({localizeClassName(student.className, language)} ·{' '}
                            {tx(language, 'Roll', 'রোল')} {fmtDigits(student.rollNumber, language)})
                          </span>
                        </p>
                        <p className="text-xs text-[#65676B] mt-0.5">
                          {summary.isNewAdmission
                            ? tx(language, 'New Admission', 'নতুন ভর্তি')
                            : tx(language, 'Regular', 'নিয়মিত')}
                          {' · '}
                          <span
                            className={
                              summary.presentMonth.status === 'paid'
                                ? 'text-emerald-700 font-semibold'
                                : summary.presentMonth.status === 'partial'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-[#E41E3F] font-semibold'
                            }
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
                          {summary.monthlyDiscountAmount > 0 && (
                            <span className="text-purple-700 font-semibold">
                              {' · '}
                              {tx(
                                language,
                                `Discount -৳${summary.monthlyDiscountAmount}/mo`,
                                `ডিসকাউন্ট -৳${fmtDigits(summary.monthlyDiscountAmount, 'bn')}/মাস`
                              )}
                            </span>
                          )}
                        </p>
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

                      <div className="flex items-center gap-2 flex-wrap">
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
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#1877F2]" />
                          {tx(language, 'Profile', 'প্রোফাইল')}
                        </button>

                        <button
                          type="button"
                          onClick={() => setInspectedStudentId(isExpanded ? '' : student.id)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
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
                              setSelectedCategory('monthly');
                              setStudentId(student.id);
                              setMonth(
                                `${summary.presentMonth.monthNameEn} ${summary.educationYear}`
                              );
                              setAmount(
                                summary.presentMonth.due > 0
                                  ? summary.presentMonth.due
                                  : summary.applicableMonthlyFee
                              );
                              setActiveView('ledger');
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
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
                            const cat = classifyFeeToCategory(prefill.feeType);
                            setSelectedCategory(cat);
                            if (cat === 'exam') {
                              const matchedOpt = EXAM_FEE_OPTIONS.find(
                                (o) => o.feeType === prefill.feeType
                              );
                              if (matchedOpt) setSelectedExamFeeType(matchedOpt.feeType);
                            }
                            setStudentId(prefill.studentId);
                            setMonth(prefill.month);
                            setAmount(prefill.amount);
                            if (cat === 'others' && prefill.notes) {
                              setOthersReason(prefill.notes);
                            } else if (prefill.notes) {
                              setNotes(prefill.notes);
                            }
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

      {/* Custom Admin Approval Confirmation Modal for Fee Collection */}
      <ConfirmModal
        open={Boolean(pendingFeeApproval)}
        title={tx(
          language,
          ADMIN_APPROVAL_ALERT_MESSAGES.FEE_COLLECTION.titleEn,
          ADMIN_APPROVAL_ALERT_MESSAGES.FEE_COLLECTION.titleBn
        )}
        message={
          pendingFeeApproval
            ? `${getAdminApprovalAlertMessage('FEE_COLLECTION', language)}\n\n${pendingFeeApproval.summary}`
            : ''
        }
        confirmLabel={tx(
          language,
          ADMIN_APPROVAL_ALERT_MESSAGES.FEE_COLLECTION.confirmEn,
          ADMIN_APPROVAL_ALERT_MESSAGES.FEE_COLLECTION.confirmBn
        )}
        destructive={false}
        busy={busy}
        onConfirm={handleConfirmFeeApproval}
        onCancel={() => !busy && setPendingFeeApproval(null)}
      />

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

      {/* Universal Official Receipt Preview & Base64 PDF/PNG Download Modal */}
      <UniversalDocumentPreviewModal
        open={receiptPreviewState.open}
        title={receiptPreviewState.title}
        subtitle={receiptPreviewState.subtitle}
        imageDataUrl={receiptPreviewState.imageDataUrl}
        filename={receiptPreviewState.filename}
        loading={receiptPreviewState.loading}
        externalPrintUrl={receiptPreviewState.externalPrintUrl}
        onClose={() => setReceiptPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
