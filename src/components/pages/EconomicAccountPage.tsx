import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Timestamp } from 'firebase/firestore';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Building2,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Lock,
  Pencil,
  Phone,
  PlusCircle,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import {
  calculateStudentFeeSummary,
  extractEducationYear,
  formatDateDMY,
  formatDisplayMobile,
  getEducationYearOptions,
  getLocalizedHeadteacherName,
  getTodayISO,
  isStudentEnrolledInYear,
  matchesPhoneSearchQuery,
  normalizeLocalDateISO,
  toLocalDateISO,
} from '../../lib/utils';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import { renderEconomicMoneyReceiptToPngDataUrl } from '../../lib/documentExport';
import {
  copyTextToClipboard,
  downloadDualCopyMoneyReceiptPdf,
  formatMoneyReceiptCopyText,
} from '../../lib/moneyReceiptExport';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { ConfirmModal } from '../ConfirmModal';
import { ADMIN_APPROVAL_ALERT_MESSAGES } from '../../lib/adminApproval';
import {
  calculateTeacherAccountSummary,
  formatYYYYMM,
  getCurrentYYYYMM,
  type TeacherAccountSalarySummary,
} from '../../lib/salaryUtils';
import {
  buildSalaryVoucherNo,
  downloadDualCopySalaryVoucherPdf,
  formatSalaryVoucherCopyText,
  type TeacherSalaryVoucherData,
} from '../../lib/salaryVoucherExport';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  CLASS_LIST,
  type EconomicMoneyReceiptData,
  type EconomicReceiptItem,
  type FeeReceiptRecord,
  type ReceiptPaymentHistoryEntry,
  type SchoolExpenseCategory,
  type SchoolExpenseRecord,
  type StaffMember,
  type StudentRecord,
} from '../../types';

function extractRecordDateISO(raw?: Timestamp | string | null): string {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.includes('T')) {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) {
        return toLocalDateISO(parsed);
      }
    }
    const direct = normalizeLocalDateISO(trimmed);
    if (direct) return direct;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return toLocalDateISO(parsed);
    }
    return '';
  }
  if (typeof raw === 'object' && typeof (raw as { toDate?: () => Date }).toDate === 'function') {
    try {
      const d = (raw as { toDate: () => Date }).toDate();
      if (d && !Number.isNaN(d.getTime())) return toLocalDateISO(d);
    } catch {
      return '';
    }
  }
  if (
    typeof raw === 'object' &&
    'seconds' in raw &&
    typeof (raw as { seconds?: number }).seconds === 'number'
  ) {
    const d = new Date((raw as { seconds: number }).seconds * 1000);
    if (!Number.isNaN(d.getTime())) return toLocalDateISO(d);
  }
  return '';
}

const CALENDAR_MONTH_OPTIONS: Array<{ index: number; en: string; bn: string }> = [
  { index: 1, en: 'January', bn: 'জানুয়ারি' },
  { index: 2, en: 'February', bn: 'ফেব্রুয়ারি' },
  { index: 3, en: 'March', bn: 'মার্চ' },
  { index: 4, en: 'April', bn: 'এপ্রিল' },
  { index: 5, en: 'May', bn: 'মে' },
  { index: 6, en: 'June', bn: 'জুন' },
  { index: 7, en: 'July', bn: 'জুলাই' },
  { index: 8, en: 'August', bn: 'আগস্ট' },
  { index: 9, en: 'September', bn: 'সেপ্টেম্বর' },
  { index: 10, en: 'October', bn: 'অক্টোবর' },
  { index: 11, en: 'November', bn: 'নভেম্বর' },
  { index: 12, en: 'December', bn: 'ডিসেম্বর' },
];

type EconomicCategory = '' | 'student_fee' | 'teacher_salary' | 'school_expenses' | 'left_due_archive';

function getFeeTypeOptions(eduYear: string): Array<{ value: string; labelEn: string; labelBn: string }> {
  const cleanYear = eduYear || '2026';
  return [
    {
      value: `Due Payment (${cleanYear})`,
      labelEn: `Due Payment (${cleanYear})`,
      labelBn: `বকেয়া পরিশোধ (${fmtDigits(cleanYear, 'bn')}) — Due Payment (${cleanYear})`,
    },
    { value: 'Monthly Tuition Fee', labelEn: 'Monthly Tuition Fee', labelBn: 'মাসিক টিউশন ফি (Monthly Tuition Fee)' },
    { value: 'Exam Fee', labelEn: 'Exam Fee', labelBn: 'পরীক্ষার ফি (Exam Fee)' },
    { value: 'Session Fee', labelEn: 'Session Fee', labelBn: 'সেশন ফি (Session Fee)' },
    { value: 'Admission Fee', labelEn: 'Admission Fee', labelBn: 'ভর্তি ফি (Admission Fee)' },
    { value: 'Other Fee', labelEn: 'Other Fee', labelBn: 'অন্যান্য ফি (Other Fee)' },
  ];
}

const SALARY_PAYMENT_TYPE_OPTIONS: Array<{ value: string; labelEn: string; labelBn: string }> = [
  { value: 'Due Salary Payment', labelEn: 'Due Salary Payment', labelBn: 'বকেয়া বেতন পরিশোধ (Due Salary Payment)' },
  { value: 'Monthly Salary', labelEn: 'Monthly Salary', labelBn: 'মাসিক বেতন (Monthly Salary)' },
  { value: 'Advance Salary', labelEn: 'Advance Salary', labelBn: 'অগ্রিম বেতন (Advance Salary)' },
  { value: 'Bonus / Other', labelEn: 'Bonus / Other', labelBn: 'বোনাস / অন্যান্য (Bonus / Other)' },
];

const PAYMENT_METHODS: Array<FeeReceiptRecord['paymentMethod']> = [
  'Cash',
  'bKash',
  'Nagad',
  'Bank',
];

const EXPENSE_TYPE_OPTIONS: Array<{
  value: SchoolExpenseCategory;
  labelEn: string;
  labelBn: string;
}> = [
  { value: 'teacher_salary', labelEn: 'Teacher Salary', labelBn: 'শিক্ষক বেতন (Teacher Salary)' },
  { value: 'voucher', labelEn: 'Voucher', labelBn: 'ভাউচার (Voucher)' },
  { value: 'school_rent', labelEn: 'School Rent', labelBn: 'স্কুল ভাড়া (School Rent)' },
];

function getCurrentMonthISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getCurrentMonthLabel(year: string): string {
  const now = new Date();
  const m = CALENDAR_MONTH_OPTIONS[now.getMonth()] || CALENDAR_MONTH_OPTIONS[0];
  return `${m.en} ${year}`;
}

export const EconomicAccountPage: React.FC = () => {
  const {
    language,
    settings,
    schoolLogoUrl,
    students,
    staff,
    fees,
    teacherSalaries,
    schoolExpenses,
    adminApprovalRequests,
    effectiveRole,
    currentProfile,
    collectFee,
    updateFee,
    submitAdminApprovalRequest,
    addSchoolExpense,
    recordTeacherSalary,
    markStaffResigned,
    reactivateResignedStaff,
    updateStudent,
    addStudentExtraDue,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const isStrictAdmin = effectiveRole === 'admin';
  const canCollectStudentFee = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canRequestDelete = effectiveRole === 'headteacher';
  const canManageLeftArchive = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canManageTeacherSalary = effectiveRole === 'headteacher';
  const defaultEduYear = extractEducationYear(settings.academicSession);

  // Automatic calendar-month (YYYY-MM) tracker so Teacher & Student Due/Paid/Advance roll over automatically
  const [calendarMonthKey, setCalendarMonthKey] = useState<string>(() => getCurrentYYYYMM());

  useEffect(() => {
    const syncMonthKey = () => {
      const next = getCurrentYYYYMM();
      setCalendarMonthKey((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncMonthKey, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncMonthKey();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Main category selector ("" = Economic Account Home -> opens dedicated full-screen category page)
  const [selectedCategory, setSelectedCategory] = useState<EconomicCategory>('');

  // --- Student Fee state ---
  const [selectedClass, setSelectedClass] = useState<string>('All');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const debouncedStudentSearch = useDebouncedValue(studentSearch, 250);
  const [visibleStudentsCount, setVisibleStudentsCount] = useState<number>(25);
  const [visibleStudentReceiptsCount, setVisibleStudentReceiptsCount] = useState<number>(20);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedEduYear, setSelectedEduYear] = useState<string>(defaultEduYear);
  const [feeTypeSelect, setFeeTypeSelect] = useState<string>(() =>
    Number(defaultEduYear) <= 2026 ? `Due Payment (${defaultEduYear})` : 'Monthly Tuition Fee'
  );
  const [feeMonthLabel, setFeeMonthLabel] = useState<string>(() =>
    Number(defaultEduYear) <= 2026
      ? `${defaultEduYear} Due`
      : getCurrentMonthLabel(defaultEduYear)
  );
  const [payableAmountInput, setPayableAmountInput] = useState<string>('');
  const [discountAmountInput, setDiscountAmountInput] = useState<string>('');
  const [collectedAmountInput, setCollectedAmountInput] = useState<string>('');
  const [feePaymentMethod, setFeePaymentMethod] =
    useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [feeNote, setFeeNote] = useState<string>('');
  const [savingFee, setSavingFee] = useState<boolean>(false);
  const [pendingCollectFeeConfirm, setPendingCollectFeeConfirm] = useState<{
    student: StudentRecord;
    feeType: string;
    month: string;
    session: string;
    payableAmount: number;
    discountApplied: number;
    collectedAmount: number;
    paymentMethod: FeeReceiptRecord['paymentMethod'];
    notes: string;
  } | null>(null);

  // Add Previous / Custom Due Fee (৳) — Headteacher only, deletion requires Admin Approval
  const [customDueAmount, setCustomDueAmount] = useState<string>('');
  const [customDueNote, setCustomDueNote] = useState<string>('');
  const [savingCustomDue, setSavingCustomDue] = useState<boolean>(false);
  const [pendingDueDeleteConfirm, setPendingDueDeleteConfirm] = useState<{
    studentId: string;
    studentName: string;
    className: string;
    dueId: string;
    amount: number;
    note: string;
    educationYear: string;
    addedAt?: string;
  } | null>(null);
  const [requestingDueDelete, setRequestingDueDelete] = useState<boolean>(false);

  // Money Receipt (Received Copy) modal, inline issued card, clipboard & dual-copy PDF download state
  const [activeReceipt, setActiveReceipt] = useState<EconomicMoneyReceiptData | null>(null);
  const [latestIssuedReceipt, setLatestIssuedReceipt] = useState<EconomicMoneyReceiptData | null>(
    null
  );
  const [receiptPngUrl, setReceiptPngUrl] = useState<string | null>(null);
  const [generatingReceiptImg, setGeneratingReceiptImg] = useState<boolean>(false);
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
  const [copiedReceiptKey, setCopiedReceiptKey] = useState<string | null>(null);
  const [universalPreviewOpen, setUniversalPreviewOpen] = useState<boolean>(false);
  const userEditedFeeFormRef = useRef<boolean>(false);
  const latestReceiptCardRef = useRef<HTMLElement | null>(null);

  // Money Receipt History Search + Edit / Delete Approval Flow
  const [receiptHistorySearch, setReceiptHistorySearch] = useState<string>('');
  const debouncedReceiptHistorySearch = useDebouncedValue(receiptHistorySearch, 250);
  const [visibleReceiptsCount, setVisibleReceiptsCount] = useState<number>(25);
  const [editingReceipt, setEditingReceipt] = useState<FeeReceiptRecord | null>(null);
  const [editFeeType, setEditFeeType] = useState<string>('Monthly Fee');
  const [editAmount, setEditAmount] = useState<string>('');
  const [editMonth, setEditMonth] = useState<string>('');
  const [editPaymentMethod, setEditPaymentMethod] =
    useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [editNotes, setEditNotes] = useState<string>('');
  const [pendingReceiptConfirm, setPendingReceiptConfirm] = useState<
    | {
        mode: 'edit';
        receipt: FeeReceiptRecord;
        patch: {
          feeType: string;
          month: string;
          amount: number;
          paymentMethod: FeeReceiptRecord['paymentMethod'];
          notes: string;
        };
      }
    | {
        mode: 'delete';
        receipt: FeeReceiptRecord;
      }
    | null
  >(null);
  const [processingReceiptAction, setProcessingReceiptAction] = useState<boolean>(false);

  // --- School Expenses state ---
  const [expenseType, setExpenseType] = useState<'' | SchoolExpenseCategory>('');
  const [expenseStaffId, setExpenseStaffId] = useState<string>('');
  const [expensePeriodMonth, setExpensePeriodMonth] = useState<string>(getCurrentMonthISO);
  const [expenseTitle, setExpenseTitle] = useState<string>('');
  const [expenseAmount, setExpenseAmount] = useState<string>('');
  const [expenseDate, setExpenseDate] = useState<string>(getTodayISO);
  const [expenseMethod, setExpenseMethod] =
    useState<SchoolExpenseRecord['paymentMethod']>('Cash');
  const [expenseNotes, setExpenseNotes] = useState<string>('');
  const [savingExpense, setSavingExpense] = useState<boolean>(false);
  const [expenseFilter, setExpenseFilter] = useState<'all' | SchoolExpenseCategory>('all');
  const [expenseSearch, setExpenseSearch] = useState<string>('');
  const debouncedExpenseSearch = useDebouncedValue(expenseSearch, 250);
  const [visibleExpensesCount, setVisibleExpensesCount] = useState<number>(25);
  const [pendingExpenseDeleteConfirm, setPendingExpenseDeleteConfirm] = useState<{
    id: string;
    title: string;
    category: SchoolExpenseCategory;
    amount: number;
    expenseDate: string;
  } | null>(null);
  const [requestingExpenseDelete, setRequestingExpenseDelete] = useState<boolean>(false);

  // --- Teacher Individual Salary Dashboard, Year Rules, Due & Receipt state ---
  const [salaryReturnTo, setSalaryReturnTo] = useState<'home' | 'school_expenses'>('home');
  const [selectedSalaryEduYear, setSelectedSalaryEduYear] = useState<string>(defaultEduYear);
  const [teacherSalarySearch, setTeacherSalarySearch] = useState<string>('');
  const debouncedTeacherSalarySearch = useDebouncedValue(teacherSalarySearch, 250);
  const [visibleTeacherPaymentsCount, setVisibleTeacherPaymentsCount] = useState<number>(20);
  const [selectedSalaryStaffId, setSelectedSalaryStaffId] = useState<string>('');
  const [resignFormOpen, setResignFormOpen] = useState<boolean>(false);
  const [resignDateInput, setResignDateInput] = useState<string>(() => getTodayISO());
  const [resignReasonInput, setResignReasonInput] = useState<string>('');
  const [savingResignation, setSavingResignation] = useState<boolean>(false);
  const [confirmReactivateTeacher, setConfirmReactivateTeacher] = useState<StaffMember | null>(null);
  const [reactivatingTeacherBusy, setReactivatingTeacherBusy] = useState<boolean>(false);

  // Add Previous / Custom Due Salary (৳) — Headteacher only
  const [customTeacherDueAmount, setCustomTeacherDueAmount] = useState<string>('');
  const [customTeacherDueNote, setCustomTeacherDueNote] = useState<string>('');
  const [savingTeacherCustomDue, setSavingTeacherCustomDue] = useState<boolean>(false);

  // Clean Teacher Salary Payment Form + Receipt state
  const [salaryPaymentType, setSalaryPaymentType] = useState<string>(() =>
    Number(defaultEduYear) <= 2026 ? 'Due Salary Payment' : 'Monthly Salary'
  );
  const [salaryMonthLabel, setSalaryMonthLabel] = useState<string>(() =>
    Number(defaultEduYear) <= 2026
      ? `${defaultEduYear} Due`
      : getCurrentMonthLabel(defaultEduYear)
  );
  const [salaryPayableInput, setSalaryPayableInput] = useState<string>('');
  const [salaryPaidInput, setSalaryPaidInput] = useState<string>('');
  const [salaryPayDate, setSalaryPayDate] = useState<string>(getTodayISO);
  const [salaryPayMethod, setSalaryPayMethod] =
    useState<SchoolExpenseRecord['paymentMethod']>('Cash');
  const [salaryPayNote, setSalaryPayNote] = useState<string>('');
  const [savingSalaryPayment, setSavingSalaryPayment] = useState<boolean>(false);
  const [pendingSalaryPayConfirm, setPendingSalaryPayConfirm] = useState<{
    teacher: StaffMember;
    paymentType: string;
    month: string;
    session: string;
    payableAmount: number;
    paidAmount: number;
    paymentDate: string;
    paymentMethod: SchoolExpenseRecord['paymentMethod'];
    notes: string;
  } | null>(null);
  const [latestSalaryVoucher, setLatestSalaryVoucher] =
    useState<TeacherSalaryVoucherData | null>(null);
  const [copiedVoucherKey, setCopiedVoucherKey] = useState<string | null>(null);
  const [downloadingVoucherId, setDownloadingVoucherId] = useState<string | null>(null);
  const userEditedSalaryFormRef = useRef<boolean>(false);
  const latestSalaryVoucherCardRef = useRef<HTMLElement | null>(null);

  // --- Left / Due Archive state ---
  const [leftArchiveSearch, setLeftArchiveSearch] = useState<string>('');
  const debouncedLeftArchiveSearch = useDebouncedValue(leftArchiveSearch, 250);
  const [visibleLeftArchiveCount, setVisibleLeftArchiveCount] = useState<number>(24);
  const [leftArchiveFilter, setLeftArchiveFilter] = useState<'unpaid' | 'all'>('unpaid');
  const [collectingLeftStudentId, setCollectingLeftStudentId] = useState<string | null>(null);
  const [leftDuePayAmount, setLeftDuePayAmount] = useState<string>('');
  const [leftDuePayMethod, setLeftDuePayMethod] =
    useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [leftDuePayNote, setLeftDuePayNote] = useState<string>('');
  const [savingLeftDuePay, setSavingLeftDuePay] = useState<boolean>(false);
  const [confirmReactivateStudent, setConfirmReactivateStudent] = useState<StudentRecord | null>(
    null
  );
  const [reactivatingLeftBusy, setReactivatingLeftBusy] = useState<boolean>(false);

  // =========================================================================
  // Top Net Balance Dashboard Calculations (Real-time)
  // =========================================================================
  const totalFeeCollected = useMemo(
    () => fees.reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0),
    [fees]
  );

  // Avoid double counting if a schoolExpense already links to a teacherSalary transaction
  const linkedSalaryIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const exp of schoolExpenses) {
      if (exp.linkedSalaryId) set.add(exp.linkedSalaryId);
    }
    return set;
  }, [schoolExpenses]);

  const unlinkedSalaryPayouts = useMemo(
    () =>
      teacherSalaries.filter(
        (sal) =>
          (sal.type === 'salary_payment' ||
            sal.type === 'advance' ||
            sal.type === 'due_payment') &&
          Math.max(0, Number(sal.amount) || 0) > 0 &&
          !linkedSalaryIdSet.has(sal.id)
      ),
    [linkedSalaryIdSet, teacherSalaries]
  );

  const totalDirectExpenses = useMemo(
    () => schoolExpenses.reduce((sum, e) => sum + Math.max(0, Number(e.amount) || 0), 0),
    [schoolExpenses]
  );

  const totalUnlinkedSalaryExpenses = useMemo(
    () => unlinkedSalaryPayouts.reduce((sum, s) => sum + Math.max(0, Number(s.amount) || 0), 0),
    [unlinkedSalaryPayouts]
  );

  const totalSchoolExpenses = totalDirectExpenses + totalUnlinkedSalaryExpenses;
  const totalNetBalance = totalFeeCollected - totalSchoolExpenses;

  const expenseBreakdown = useMemo(() => {
    let teacherSalary = totalUnlinkedSalaryExpenses;
    let voucher = 0;
    let schoolRent = 0;
    for (const exp of schoolExpenses) {
      const amt = Math.max(0, Number(exp.amount) || 0);
      if (exp.category === 'teacher_salary') teacherSalary += amt;
      else if (exp.category === 'school_rent') schoolRent += amt;
      else voucher += amt;
    }
    return { teacherSalary, voucher, schoolRent };
  }, [schoolExpenses, totalUnlinkedSalaryExpenses]);

  // =========================================================================
  // Student Fee Selection & Calculation
  // =========================================================================
  const educationYearOptions = useMemo(() => {
    const merged = getEducationYearOptions(defaultEduYear, settings.feeStructure, [
      String(new Date().getFullYear()),
      ...students.map((s) => s.session || s.admissionYear),
      ...fees.map((f) => f.session),
    ]);
    return merged.sort((a, b) => Number(b) - Number(a));
  }, [defaultEduYear, fees, settings.feeStructure, students]);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status !== 'alumni' && s.status !== 'left')
        .sort((a, b) => {
          const cIdxA = CLASS_LIST.indexOf(a.className as (typeof CLASS_LIST)[number]);
          const cIdxB = CLASS_LIST.indexOf(b.className as (typeof CLASS_LIST)[number]);
          if (cIdxA !== cIdxB) return (cIdxA === -1 ? 99 : cIdxA) - (cIdxB === -1 ? 99 : cIdxB);
          return (Number(a.rollNumber) || 9999) - (Number(b.rollNumber) || 9999);
        }),
    [students]
  );

  // =========================================================================
  // Left School / Due Archive Students & Unpaid Due Totals
  // =========================================================================
  const leftArchiveRows = useMemo(() => {
    void calendarMonthKey;
    return students
      .filter(
        (s) => s.status === 'left' && !String(s.leftReason || '').trim().startsWith('[DELETED]')
      )
      .map((s) => {
        const eduYear = extractEducationYear(s.session || settings.academicSession);
        const summary = calculateStudentFeeSummary(s, fees, settings, eduYear);
        const unpaidDue = Math.max(0, Math.round(summary.accruedDueAmount));
        const due2026 = Math.max(0, Math.round(summary.due2026));
        const phoneDisplay = formatDisplayMobile(s.normalizedPhone, s.phoneNumber);
        return {
          student: s,
          eduYear,
          summary,
          unpaidDue,
          due2026,
          phoneDisplay,
        };
      })
      .sort((a, b) => {
        if ((b.unpaidDue > 0 ? 1 : 0) !== (a.unpaidDue > 0 ? 1 : 0)) {
          return (b.unpaidDue > 0 ? 1 : 0) - (a.unpaidDue > 0 ? 1 : 0);
        }
        if (b.unpaidDue !== a.unpaidDue) return b.unpaidDue - a.unpaidDue;
        return String(b.student.leftDate || '').localeCompare(String(a.student.leftDate || ''));
      });
  }, [calendarMonthKey, fees, settings, students]);

  const leftArchiveStats = useMemo(() => {
    let withUnpaidDue = 0;
    let totalUnpaidDue = 0;
    let totalDue2026 = 0;
    for (const row of leftArchiveRows) {
      if (row.unpaidDue > 0) {
        withUnpaidDue += 1;
        totalUnpaidDue += row.unpaidDue;
      }
      if (row.due2026 > 0) {
        totalDue2026 += row.due2026;
      }
    }
    return {
      totalLeft: leftArchiveRows.length,
      withUnpaidDue,
      totalUnpaidDue,
      totalDue2026,
    };
  }, [leftArchiveRows]);

  const filteredLeftArchiveRows = useMemo(() => {
    const q = debouncedLeftArchiveSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return leftArchiveRows.filter((row) => {
      if (!q && leftArchiveFilter === 'unpaid' && row.unpaidDue <= 0) return false;
      if (q && leftArchiveFilter === 'unpaid' && row.unpaidDue <= 0) {
        return false;
      }
      if (!q) return true;
      const s = row.student;
      const textMatch = [
        s.fullName,
        s.fullNameBn,
        s.fatherName,
        s.fatherNameBn,
        s.guardianName,
        s.className,
        s.rollNumber,
        s.session,
        s.leftDate,
        row.phoneDisplay,
        s.phoneNumber,
        s.normalizedPhone,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
      if (textMatch) return true;
      if (qDigits.length >= 3) {
        const phoneDigits = [
          row.phoneDisplay,
          s.phoneNumber,
          s.normalizedPhone,
          s.guardianPhoneNumber,
          s.guardianNormalizedPhone,
        ]
          .map((p) => String(p || '').replace(/\D/g, ''))
          .join(' ');
        if (phoneDigits.includes(qDigits)) return true;
      }
      return false;
    });
  }, [debouncedLeftArchiveSearch, leftArchiveFilter, leftArchiveRows]);

  useEffect(() => {
    setVisibleLeftArchiveCount(24);
  }, [debouncedLeftArchiveSearch, leftArchiveFilter]);

  const handleOpenLeftDueCollectForm = (stu: StudentRecord, suggestedDue: number) => {
    if (collectingLeftStudentId === stu.id) {
      setCollectingLeftStudentId(null);
      return;
    }
    setCollectingLeftStudentId(stu.id);
    setLeftDuePayAmount(suggestedDue > 0 ? String(Math.round(suggestedDue)) : '');
    setLeftDuePayMethod('Cash');
    setLeftDuePayNote(
      tx(language, 'Old Due Recovery (Left School)', 'বকেয়া পরিশোধ (স্কুল ত্যাগ)')
    );
  };

  const handleCollectLeftStudentDue = async (
    e: React.FormEvent,
    row: (typeof leftArchiveRows)[number]
  ) => {
    e.preventDefault();
    if (!canCollectStudentFee) {
      pushToast(
        'error',
        tx(
          language,
          'Only Admin or Headteacher is authorized to collect student fees.',
          'শুধুমাত্র অ্যাডমিন বা প্রধান শিক্ষক শিক্ষার্থীর ফি আদায় করতে পারবেন।'
        )
      );
      return;
    }
    const cleanAmt = Math.round(Number(leftDuePayAmount) || 0);
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0 || cleanAmt > 1000000) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid payment amount.', 'অনুগ্রহ করে সঠিক টাকার পরিমাণ লিখুন।')
      );
      return;
    }

    const stu = row.student;
    const previousDue = row.unpaidDue;
    setSavingLeftDuePay(true);
    try {
      const created = await collectFee({
        studentId: stu.id,
        studentName: stu.fullName,
        className: stu.className,
        rollNumber: stu.rollNumber || '',
        feeType: 'Previous / Extra Due Fee',
        month: stu.leftDate ? stu.leftDate.slice(0, 7) : row.eduYear,
        session: row.eduYear,
        amount: cleanAmt,
        paymentMethod: leftDuePayMethod,
        notes: leftDuePayNote.trim() || 'Old Due Recovery (Left School)',
      });

      const mergedFees = [created, ...fees.filter((f) => f.id !== created.id)];
      const updatedSummary = calculateStudentFeeSummary(stu, mergedFees, settings, row.eduYear);
      const todayISO = getTodayISO();
      const historyData = buildStudentPaymentHistoryForReceipt(
        stu.id,
        row.eduYear,
        mergedFees,
        created.id,
        todayISO,
        cleanAmt,
        updatedSummary
      );

      const receiptPayload: EconomicMoneyReceiptData = {
        receiptNo: created.receiptNo,
        receiptId: created.id,
        date: todayISO,
        studentId: stu.id,
        studentName: stu.fullName,
        studentNameBn: stu.fullNameBn,
        className: stu.className,
        rollNumber: stu.rollNumber || '',
        session: row.eduYear,
        paymentMethod: leftDuePayMethod,
        items: [
          {
            label: 'Old Due Recovery (Left School)',
            amount: cleanAmt,
            month: stu.leftDate ? formatDateDMY(stu.leftDate, 'en') : row.eduYear,
          },
        ],
        totalPaid: cleanAmt,
        cumulativeTotalPaid: historyData.cumulativeTotalPaid,
        totalPayable: historyData.totalPayable,
        currentYearTotalFee: historyData.currentYearTotalFee,
        carriedForward2026Due: historyData.carriedForward2026Due,
        paymentHistory: historyData.paymentHistory,
        previousDue,
        remainingDue: historyData.remainingDue,
        accruedPayable: updatedSummary.accruedPayable,
        accruedDueAmount: historyData.remainingDue,
        advanceAmount: updatedSummary.advanceAmount,
        balanceStatus: updatedSummary.balanceStatus,
        elapsedMonths: updatedSummary.elapsedMonths,
        notes: leftDuePayNote.trim() || 'Old Due Recovery (Left School)',
        collectedByName:
          created.collectedByName || currentProfile?.fullName || 'Headteacher Office',
      };

      setCollectingLeftStudentId(null);
      setLeftDuePayAmount('');
      setLeftDuePayNote('');
      await openReceiptModalWithImage(receiptPayload);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not collect old due payment.', 'বকেয়া ফি আদায় সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingLeftDuePay(false);
    }
  };

  const handleConfirmReactivateLeftStudent = async () => {
    if (!confirmReactivateStudent || !canManageLeftArchive || reactivatingLeftBusy) return;
    setReactivatingLeftBusy(true);
    try {
      await updateStudent(confirmReactivateStudent.id, {
        status: 'active',
        leftDate: '',
        leftReason: '',
      });
      pushToast(
        'success',
        tx(
          language,
          `${confirmReactivateStudent.fullName} has been re-activated and restored to active class rosters.`,
          `${confirmReactivateStudent.fullNameBn || confirmReactivateStudent.fullName}-কে পুনরায় সক্রিয় (Active) তালিকায় ফিরিয়ে আনা হয়েছে।`
        )
      );
      setConfirmReactivateStudent(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not re-activate student.', 'শিক্ষার্থীকে পুনরায় সক্রিয় করা যায়নি।')
      );
    } finally {
      setReactivatingLeftBusy(false);
    }
  };

  // Real-time Student Fee Collection Summary (Daily, Monthly, Selected Education Year)
  const studentFeeCollectionStats = useMemo(() => {
    void calendarMonthKey;
    const todayISO = getTodayISO();
    const monthISO = calendarMonthKey || todayISO.slice(0, 7);
    let daily = 0;
    let dailyCount = 0;
    let monthly = 0;
    let monthlyCount = 0;
    let yearly = 0;
    let yearlyCount = 0;

    for (const f of fees) {
      const amt = Math.max(0, Number(f.amount) || 0);
      if (amt <= 0) continue;
      const recDate = extractRecordDateISO(f.createdAt);
      if (recDate === todayISO) {
        daily += amt;
        dailyCount += 1;
      }
      if (recDate && recDate.slice(0, 7) === monthISO) {
        monthly += amt;
        monthlyCount += 1;
      }
      const recYear = f.session
        ? extractEducationYear(f.session)
        : recDate
          ? recDate.slice(0, 4)
          : defaultEduYear;
      if (recYear === selectedEduYear) {
        yearly += amt;
        yearlyCount += 1;
      }
    }

    return {
      daily,
      dailyCount,
      monthly,
      monthlyCount,
      yearly,
      yearlyCount,
      todayISO,
      monthISO,
    };
  }, [calendarMonthKey, defaultEduYear, fees, selectedEduYear]);

  // Cached per-student fee summary for the selected Education Year (shared by Class-Wise Due & Student List)
  const studentSummaryMap = useMemo(() => {
    void calendarMonthKey;
    const map = new Map<string, ReturnType<typeof calculateStudentFeeSummary>>();
    for (const stu of activeStudents) {
      if (!isStudentEnrolledInYear(stu, selectedEduYear, settings.academicSession)) continue;
      map.set(stu.id, calculateStudentFeeSummary(stu, fees, settings, selectedEduYear));
    }
    return map;
  }, [activeStudents, calendarMonthKey, fees, selectedEduYear, settings]);

  // Class-Wise Due Summary across every class (Play -> Five) + Overall School 4-Part Breakdown
  const classWiseDueSummary = useMemo(() => {
    let totalCarried2026Due = 0;
    let totalYearlyFee = 0;
    let totalPaidAll = 0;
    const rows = CLASS_LIST.map((cls) => {
      const classStudents = activeStudents.filter(
        (s) =>
          s.className === cls &&
          isStudentEnrolledInYear(s, selectedEduYear, settings.academicSession)
      );
      let totalDue = 0;
      let dueStudentCount = 0;
      for (const stu of classStudents) {
        const sum = studentSummaryMap.get(stu.id);
        if (sum) {
          totalCarried2026Due += Math.max(0, Math.round(sum.carriedForward2026Due));
          totalYearlyFee += Math.max(0, Math.round(sum.currentYearFeeTotal));
          totalPaidAll += Math.max(0, Math.round(sum.totalPaid));
        }
        const dueAmt = sum ? Math.max(0, Math.round(sum.accruedDueAmount)) : 0;
        if (dueAmt > 0) {
          totalDue += dueAmt;
          dueStudentCount += 1;
        }
      }
      return {
        className: cls,
        studentCount: classStudents.length,
        dueStudentCount,
        totalDue,
      };
    });
    const totalOverallDue = rows.reduce((sum, r) => sum + r.totalDue, 0);
    const totalStudentsWithDue = rows.reduce((sum, r) => sum + r.dueStudentCount, 0);
    const totalEnrolledStudents = rows.reduce((sum, r) => sum + r.studentCount, 0);
    return {
      rows,
      totalOverallDue,
      totalStudentsWithDue,
      totalEnrolledStudents,
      totalCarried2026Due,
      totalYearlyFee,
      totalPaidAll,
    };
  }, [activeStudents, selectedEduYear, settings.academicSession, studentSummaryMap]);

  const filteredStudents = useMemo(() => {
    const q = debouncedStudentSearch.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (!isStudentEnrolledInYear(s, selectedEduYear, settings.academicSession)) return false;
      if (selectedClass !== 'All' && s.className !== selectedClass) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        (s.fullNameBn || '').toLowerCase().includes(q) ||
        String(s.rollNumber || '').toLowerCase().includes(q) ||
        String(s.phoneNumber || '').toLowerCase().includes(q) ||
        matchesPhoneSearchQuery(
          debouncedStudentSearch,
          s.normalizedPhone,
          s.phoneNumber,
          s.guardianNormalizedPhone,
          s.guardianPhoneNumber
        )
      );
    });
  }, [activeStudents, debouncedStudentSearch, selectedClass, selectedEduYear, settings.academicSession]);

  useEffect(() => {
    setVisibleStudentsCount(25);
  }, [debouncedStudentSearch, selectedClass, selectedEduYear]);

  const selectedStudent: StudentRecord | null = useMemo(
    () => activeStudents.find((s) => s.id === selectedStudentId) || null,
    [activeStudents, selectedStudentId]
  );

  const selectedStudentSummary = useMemo(() => {
    if (!selectedStudent) return null;
    void calendarMonthKey;
    return (
      studentSummaryMap.get(selectedStudent.id) ||
      calculateStudentFeeSummary(selectedStudent, fees, settings, selectedEduYear)
    );
  }, [calendarMonthKey, fees, selectedEduYear, selectedStudent, settings, studentSummaryMap]);

  const studentRecentReceipts = useMemo(() => {
    if (!selectedStudent) return [];
    return fees
      .filter((f) => f.studentId === selectedStudent.id)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [fees, selectedStudent]);

  useEffect(() => {
    setVisibleStudentReceiptsCount(20);
  }, [selectedStudentId]);

  const handleBackToEconomicHome = () => {
    setSelectedCategory('');
    setSelectedStudentId('');
    setLatestIssuedReceipt(null);
    setSelectedSalaryStaffId('');
    setLatestSalaryVoucher(null);
    setExpenseType('');
    setSalaryReturnTo('home');
    userEditedSalaryFormRef.current = false;
    setResignFormOpen(false);
    setCollectingLeftStudentId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackFromTeacherSalaryDashboard = () => {
    setSelectedSalaryStaffId('');
    setLatestSalaryVoucher(null);
    userEditedSalaryFormRef.current = false;
    setResignFormOpen(false);
    setExpenseType('');
    if (salaryReturnTo === 'school_expenses') {
      setSelectedCategory('school_expenses');
      setSalaryReturnTo('home');
    } else {
      setSelectedCategory('');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenStudentFeePage = (studentId: string) => {
    userEditedFeeFormRef.current = false;
    setSelectedStudentId(studentId);
    setLatestIssuedReceipt(null);
    const defaultType =
      Number(selectedEduYear) <= 2026
        ? `Due Payment (${selectedEduYear})`
        : 'Monthly Tuition Fee';
    setFeeTypeSelect(defaultType);
    setFeeMonthLabel(
      Number(selectedEduYear) <= 2026
        ? `${selectedEduYear} Due`
        : getCurrentMonthLabel(selectedEduYear)
    );
    const stuObj = activeStudents.find((s) => s.id === studentId);
    const summaryForStu =
      studentSummaryMap.get(studentId) ||
      (stuObj ? calculateStudentFeeSummary(stuObj, fees, settings, selectedEduYear) : null);
    const remainingDueAmt = summaryForStu ? Math.max(0, Math.round(summaryForStu.accruedDueAmount)) : 0;
    setPayableAmountInput(remainingDueAmt > 0 ? String(remainingDueAmt) : '');
    setDiscountAmountInput('');
    setCollectedAmountInput(remainingDueAmt > 0 ? String(remainingDueAmt) : '');
    setFeePaymentMethod('Cash');
    setFeeNote('');
    setCustomDueAmount('');
    setCustomDueNote('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Auto-prefill Payable Amount & Collected Amount whenever a student account opens or their due balance updates (unless user manually edited)
  useEffect(() => {
    if (selectedCategory !== 'student_fee' || !selectedStudent || !selectedStudentSummary) return;
    if (userEditedFeeFormRef.current) return;
    const activeDue = Math.max(0, Math.round(selectedStudentSummary.accruedDueAmount));
    const currentDiscount = Math.max(0, Math.round(Number(discountAmountInput) || 0));
    if (activeDue > 0) {
      setPayableAmountInput(String(activeDue));
      setCollectedAmountInput(String(Math.max(0, activeDue - currentDiscount)));
    } else {
      setPayableAmountInput('');
      setCollectedAmountInput('');
    }
  }, [
    selectedCategory,
    selectedStudent?.id,
    selectedEduYear,
    selectedStudentSummary?.accruedDueAmount,
  ]);

  const handleBackToStudentFeeDashboard = () => {
    userEditedFeeFormRef.current = false;
    setSelectedStudentId('');
    setLatestIssuedReceipt(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Track pending Admin Approval requests for Money Receipt edits/deletions
  const pendingReceiptApprovals = useMemo(() => {
    const map = new Map<string, 'EDIT_FEE_RECEIPT' | 'DELETE_FEE_RECEIPT'>();
    for (const req of adminApprovalRequests) {
      if (req.status !== 'PENDING') continue;
      if (req.type === 'EDIT_FEE_RECEIPT' || req.type === 'DELETE_FEE_RECEIPT') {
        const feeId =
          req.payload &&
          (req.payload.kind === 'EDIT_FEE_RECEIPT' || req.payload.kind === 'DELETE_FEE_RECEIPT')
            ? req.payload.feeId
            : req.targetId;
        if (feeId && !map.has(feeId)) {
          map.set(feeId, req.type);
        }
      }
    }
    return map;
  }, [adminApprovalRequests]);

  // Track pending Admin Approval requests for School Expense deletions
  const pendingExpenseDeleteIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of adminApprovalRequests) {
      if (req.status !== 'PENDING' || req.type !== 'DELETE_SCHOOL_EXPENSE') continue;
      const expId =
        req.payload && req.payload.kind === 'DELETE_SCHOOL_EXPENSE'
          ? req.payload.expenseId
          : req.targetId;
      if (expId) set.add(expId);
    }
    return set;
  }, [adminApprovalRequests]);

  // Track pending Admin Approval requests for Student Due Fee deletions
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

  const handleAddStudentCustomDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !canCollectStudentFee) return;
    const cleanAmt = Math.round(Number(customDueAmount) || 0);
    if (cleanAmt <= 0) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid due amount greater than 0.', 'অনুগ্রহ করে ০-এর বেশি সঠিক বকেয়া পরিমাণ লিখুন।')
      );
      return;
    }
    setSavingCustomDue(true);
    try {
      await addStudentExtraDue(selectedStudent.id, {
        amount: cleanAmt,
        note: customDueNote.trim().slice(0, 160),
        educationYear: selectedEduYear,
      });
      const projectedDue = Math.max(
        0,
        Math.round((selectedStudentSummary?.accruedDueAmount || 0) + cleanAmt)
      );
      userEditedFeeFormRef.current = false;
      if (projectedDue > 0) {
        setPayableAmountInput(String(projectedDue));
        setDiscountAmountInput('');
        setCollectedAmountInput(String(projectedDue));
      }
      setCustomDueAmount('');
      setCustomDueNote('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not add due fee.', 'বকেয়া ফি যোগ করা যায়নি।')
      );
    } finally {
      setSavingCustomDue(false);
    }
  };

  const handleConfirmDueDeleteRequest = async () => {
    if (!pendingDueDeleteConfirm) return;
    setRequestingDueDelete(true);
    try {
      const target = pendingDueDeleteConfirm;
      const details = `${target.studentName} (${target.className}, ${target.educationYear}) — ৳${Math.round(target.amount).toLocaleString()} (${target.note})`;
      await submitAdminApprovalRequest({
        actionType: 'DELETE_STUDENT_DUE',
        targetId: target.dueId,
        details,
        payload: {
          kind: 'DELETE_STUDENT_DUE',
          studentId: target.studentId,
          studentName: target.studentName,
          className: target.className,
          dueId: target.dueId,
          amount: Math.round(target.amount),
          note: target.note,
          educationYear: target.educationYear,
        },
      });
      setPendingDueDeleteConfirm(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not submit deletion request.', 'ডিলিট অনুরোধ পাঠানো যায়নি।')
      );
    } finally {
      setRequestingDueDelete(false);
    }
  };

  // All Money Receipts / Fee Transaction History (searchable)
  const filteredAllReceipts = useMemo(() => {
    const q = debouncedReceiptHistorySearch.trim().toLowerCase();
    return [...fees]
      .filter((f) => {
        if (selectedClass !== 'All' && f.className !== selectedClass) return false;
        if (!q) return true;
        return (
          (f.studentName || '').toLowerCase().includes(q) ||
          (f.receiptNo || '').toLowerCase().includes(q) ||
          (f.feeType || '').toLowerCase().includes(q) ||
          (f.className || '').toLowerCase().includes(q) ||
          (f.month || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [debouncedReceiptHistorySearch, fees, selectedClass]);

  useEffect(() => {
    setVisibleReceiptsCount(25);
  }, [debouncedReceiptHistorySearch, selectedClass]);

  const openEditReceiptModal = (receipt: FeeReceiptRecord) => {
    setEditingReceipt(receipt);
    setEditFeeType(receipt.feeType || 'Monthly Fee');
    setEditAmount(String(Math.round(Number(receipt.amount) || 0)));
    setEditMonth(receipt.month || receipt.session || selectedEduYear);
    setEditPaymentMethod(receipt.paymentMethod || 'Cash');
    setEditNotes(receipt.notes || '');
  };

  const handleSubmitEditReceiptForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReceipt) return;
    const cleanAmount = Math.round(Number(editAmount) || 0);
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 1000000) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid receipt amount.', 'অনুগ্রহ করে সঠিক টাকার পরিমাণ লিখুন।')
      );
      return;
    }
    setPendingReceiptConfirm({
      mode: 'edit',
      receipt: editingReceipt,
      patch: {
        feeType: editFeeType.trim() || editingReceipt.feeType,
        month: editMonth.trim() || editingReceipt.month || selectedEduYear,
        amount: cleanAmount,
        paymentMethod: editPaymentMethod,
        notes: editNotes.trim(),
      },
    });
  };

  const handleConfirmReceiptAction = async () => {
    if (!pendingReceiptConfirm) return;
    setProcessingReceiptAction(true);
    try {
      if (pendingReceiptConfirm.mode === 'edit') {
        const { receipt, patch } = pendingReceiptConfirm;
        if (isStrictAdmin) {
          await updateFee(receipt.id, patch);
          setEditingReceipt(null);
          setPendingReceiptConfirm(null);
        } else {
          const details = `${receipt.receiptNo} — ${receipt.studentName} (${receipt.className}): ${receipt.feeType} ৳${Math.round(Number(receipt.amount) || 0)} → ${patch.feeType} ৳${patch.amount} (${patch.paymentMethod})`;
          await submitAdminApprovalRequest({
            actionType: 'EDIT_FEE_RECEIPT',
            targetId: receipt.id,
            details,
            payload: {
              kind: 'EDIT_FEE_RECEIPT',
              feeId: receipt.id,
              receiptNo: receipt.receiptNo,
              studentId: receipt.studentId,
              studentName: receipt.studentName,
              className: receipt.className,
              previousAmount: Math.round(Number(receipt.amount) || 0),
              previousFeeType: receipt.feeType,
              patch,
            },
          });
          setEditingReceipt(null);
          setPendingReceiptConfirm(null);
        }
      } else {
        if (!canRequestDelete) {
          throw new Error(
            tx(
              language,
              'Only Headteacher can request Money Receipt deletion. Admin approves or rejects requests in Notifications.',
              'শুধুমাত্র প্রধান শিক্ষক মানি রসিদ ডিলিট করার অনুরোধ পাঠাতে পারবেন। অ্যাডমিন নোটিফিকেশন থেকে অনুমোদন বা বাতিল করবেন।'
            )
          );
        }
        const { receipt } = pendingReceiptConfirm;
        const details = `${receipt.receiptNo} — ${receipt.studentName} (${receipt.className}): ${receipt.feeType} ৳${Math.round(Number(receipt.amount) || 0)}`;
        await submitAdminApprovalRequest({
          actionType: 'DELETE_FEE_RECEIPT',
          targetId: receipt.id,
          details,
          payload: {
            kind: 'DELETE_FEE_RECEIPT',
            feeId: receipt.id,
            receiptNo: receipt.receiptNo,
            studentId: receipt.studentId,
            studentName: receipt.studentName,
            className: receipt.className,
            feeType: receipt.feeType,
            amount: Math.round(Number(receipt.amount) || 0),
          },
        });
        setPendingReceiptConfirm(null);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not process receipt action.', 'রসিদের কাজটি সম্পন্ন করা যায়নি।')
      );
    } finally {
      setProcessingReceiptAction(false);
    }
  };

  const parseFeeVal = (raw: string): number => {
    const n = Math.round(Number(raw) || 0);
    return Number.isFinite(n) && n > 0 ? Math.min(1000000, n) : 0;
  };

  const parsedPayableAmount = parseFeeVal(payableAmountInput);
  const parsedDiscountAmount = parseFeeVal(discountAmountInput);
  const parsedCollectedAmount = parseFeeVal(collectedAmountInput);
  const effectiveSummaryPayable =
    parsedPayableAmount > 0
      ? parsedPayableAmount
      : parsedCollectedAmount + parsedDiscountAmount;

  const handlePayableAmountChange = (val: string) => {
    userEditedFeeFormRef.current = true;
    setPayableAmountInput(val);
    if (!val.trim()) {
      setCollectedAmountInput('');
      return;
    }
    const p = parseFeeVal(val);
    const d = parseFeeVal(discountAmountInput);
    setCollectedAmountInput(String(Math.max(0, p - d)));
  };

  const handleDiscountAmountChange = (val: string) => {
    userEditedFeeFormRef.current = true;
    setDiscountAmountInput(val);
    if (payableAmountInput.trim()) {
      const p = parseFeeVal(payableAmountInput);
      const d = parseFeeVal(val);
      setCollectedAmountInput(String(Math.max(0, p - d)));
    }
  };

  const handleCollectedAmountChange = (val: string) => {
    userEditedFeeFormRef.current = true;
    setCollectedAmountInput(val);
  };

  const openReceiptModalWithImage = async (receiptData: EconomicMoneyReceiptData) => {
    setActiveReceipt(receiptData);
    setReceiptPngUrl(null);
    setGeneratingReceiptImg(true);
    try {
      const png = await renderEconomicMoneyReceiptToPngDataUrl({
        receipt: receiptData,
        settings,
        schoolLogoUrl,
        language,
      });
      setReceiptPngUrl(png || null);
    } catch {
      setReceiptPngUrl(null);
    } finally {
      setGeneratingReceiptImg(false);
    }
  };

  const handleRequestFeeCollectionConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCollectStudentFee) {
      pushToast(
        'error',
        tx(
          language,
          'Only Admin or Headteacher is authorized to collect student fees.',
          'শুধুমাত্র অ্যাডমিন বা প্রধান শিক্ষক শিক্ষার্থীর ফি আদায় করতে পারবেন।'
        )
      );
      return;
    }
    if (!selectedStudent || !selectedStudentSummary) {
      pushToast(
        'error',
        tx(language, 'Please select a student first.', 'অনুগ্রহ করে প্রথমে একজন শিক্ষার্থী নির্বাচন করুন।')
      );
      return;
    }
    const collectedAmt = parsedCollectedAmount;
    if (collectedAmt <= 0) {
      pushToast(
        'error',
        tx(
          language,
          'Please enter a valid Paid / Collected Amount greater than 0.',
          'অনুগ্রহ করে ০-এর বেশি সঠিক আদায়কৃত টাকার পরিমাণ লিখুন।'
        )
      );
      return;
    }

    const payableAmt =
      parsedPayableAmount > 0 ? parsedPayableAmount : collectedAmt + parsedDiscountAmount;

    setPendingCollectFeeConfirm({
      student: selectedStudent,
      feeType: feeTypeSelect || `Due Payment (${selectedEduYear})`,
      month: feeMonthLabel || `${selectedEduYear} Due`,
      session: selectedEduYear,
      payableAmount: payableAmt,
      discountApplied: parsedDiscountAmount,
      collectedAmount: collectedAmt,
      paymentMethod: feePaymentMethod,
      notes: feeNote.trim(),
    });
  };

  const buildStudentPaymentHistoryForReceipt = (
    studentId: string,
    sessionYear: string,
    allFees: FeeReceiptRecord[],
    currentReceiptId: string,
    currentReceiptDate: string,
    currentReceiptAmount: number,
    summary: ReturnType<typeof calculateStudentFeeSummary> | null
  ) => {
    const cleanYear = extractEducationYear(sessionYear);
    const yearFees = allFees
      .filter((f) => {
        if (f.studentId !== studentId) return false;
        const amt = Math.max(0, Number(f.amount) || 0);
        const waiver = Math.max(0, Number(f.discountApplied) || 0);
        if (amt <= 0 && waiver <= 0) return false;
        const fYear = f.session
          ? extractEducationYear(f.session)
          : extractEducationYear(extractRecordDateISO(f.createdAt) || cleanYear);
        return fYear === cleanYear;
      })
      .sort((a, b) => {
        const dA = extractRecordDateISO(a.createdAt) || '';
        const dB = extractRecordDateISO(b.createdAt) || '';
        if (dA !== dB) return dA.localeCompare(dB);
        const cA = typeof a.createdAt === 'string' ? a.createdAt : '';
        const cB = typeof b.createdAt === 'string' ? b.createdAt : '';
        if (cA !== cB) return cA.localeCompare(cB);
        return String(a.receiptNo || a.id).localeCompare(String(b.receiptNo || b.id));
      });

    const matchIdx = yearFees.findIndex((f) => f.id === currentReceiptId);
    const upToCurrent = matchIdx >= 0 ? yearFees.slice(0, matchIdx + 1) : yearFees;

    const paymentHistory: ReceiptPaymentHistoryEntry[] = upToCurrent.map((f) => ({
      receiptNo: f.receiptNo,
      date:
        typeof f.createdAt === 'string'
          ? f.createdAt
          : extractRecordDateISO(f.createdAt) || currentReceiptDate,
      amount: Math.max(0, Math.round(Number(f.amount) || 0)),
      paymentMethod: f.paymentMethod,
      label: f.feeType,
      isCurrent: f.id === currentReceiptId,
    }));

    if (matchIdx < 0) {
      paymentHistory.push({
        date: currentReceiptDate,
        amount: Math.max(0, Math.round(currentReceiptAmount)),
        isCurrent: true,
      });
    }

    const cumulativePaidUpToCurrent = upToCurrent.reduce(
      (sum, f) => sum + Math.max(0, Math.round(Number(f.amount) || 0)),
      matchIdx < 0 ? Math.max(0, Math.round(currentReceiptAmount)) : 0
    );
    const cumulativeWaiverUpToCurrent = upToCurrent.reduce(
      (sum, f) => sum + Math.max(0, Math.round(Number(f.discountApplied) || 0)),
      0
    );
    const totalPayable = summary
      ? Math.max(0, Math.round(summary.yearlyTotal))
      : cumulativePaidUpToCurrent;
    const carriedForward2026Due = summary
      ? Math.max(0, Math.round(summary.carriedForward2026Due))
      : 0;
    const currentYearTotalFee = summary
      ? Math.max(0, Math.round(summary.currentYearFeeTotal))
      : Math.max(0, totalPayable - carriedForward2026Due);

    const isLatestReceipt = matchIdx < 0 || matchIdx === yearFees.length - 1;
    const remainingDue =
      isLatestReceipt && summary
        ? Math.max(0, Math.round(summary.accruedDueAmount))
        : Math.max(0, Math.round(totalPayable - (cumulativePaidUpToCurrent + cumulativeWaiverUpToCurrent)));

    return {
      paymentHistory,
      cumulativeTotalPaid: cumulativePaidUpToCurrent,
      totalPayable,
      carriedForward2026Due,
      currentYearTotalFee,
      remainingDue,
    };
  };

  const handleConfirmSaveFeeCollection = async () => {
    if (!pendingCollectFeeConfirm || !canCollectStudentFee || savingFee) return;
    const req = pendingCollectFeeConfirm;
    setSavingFee(true);
    try {
      const preSummary = calculateStudentFeeSummary(req.student, fees, settings, req.session);
      const previousDue = Math.max(0, Math.round(preSummary.accruedDueAmount));

      const created = await collectFee({
        studentId: req.student.id,
        studentName: req.student.fullName,
        className: req.student.className,
        rollNumber: req.student.rollNumber || '',
        feeType: req.feeType,
        month: req.month,
        session: req.session,
        amount: req.collectedAmount,
        ...(req.discountApplied > 0
          ? {
              discountApplied: req.discountApplied,
              discountNote: `Discount / Waiver ৳${req.discountApplied}`,
            }
          : {}),
        paymentMethod: req.paymentMethod,
        notes: req.notes,
      });

      const mergedFeesForReceipt = [created, ...fees.filter((f) => f.id !== created.id)];
      const updatedSummary = calculateStudentFeeSummary(
        req.student,
        mergedFeesForReceipt,
        settings,
        req.session
      );
      const todayISO = getTodayISO();
      const historyData = buildStudentPaymentHistoryForReceipt(
        req.student.id,
        req.session,
        mergedFeesForReceipt,
        created.id,
        todayISO,
        req.collectedAmount,
        updatedSummary
      );

      const receiptPayload: EconomicMoneyReceiptData = {
        receiptNo: created.receiptNo,
        receiptId: created.id,
        date: todayISO,
        studentId: req.student.id,
        studentName: req.student.fullName,
        studentNameBn: req.student.fullNameBn,
        className: req.student.className,
        rollNumber: req.student.rollNumber || '',
        session: req.session,
        paymentMethod: req.paymentMethod,
        items: [
          {
            label: req.feeType,
            amount: req.collectedAmount,
            month: req.month,
          },
        ],
        totalPaid: req.collectedAmount,
        payableAmount: req.payableAmount,
        discountApplied: req.discountApplied,
        cumulativeTotalPaid: historyData.cumulativeTotalPaid,
        totalPayable: historyData.totalPayable,
        currentYearTotalFee: historyData.currentYearTotalFee,
        carriedForward2026Due: historyData.carriedForward2026Due,
        paymentHistory: historyData.paymentHistory,
        previousDue,
        remainingDue: historyData.remainingDue,
        accruedPayable: updatedSummary.accruedPayable,
        accruedDueAmount: historyData.remainingDue,
        advanceAmount: updatedSummary.advanceAmount,
        balanceStatus: updatedSummary.balanceStatus,
        elapsedMonths: updatedSummary.elapsedMonths,
        notes: req.notes,
        collectedByName:
          created.collectedByName ||
          currentProfile?.fullName ||
          (isStrictAdmin ? 'Admin' : 'Md. Sohel Rana'),
      };

      const nextRemainingDue = Math.max(0, Math.round(updatedSummary.accruedDueAmount));
      userEditedFeeFormRef.current = false;
      setPendingCollectFeeConfirm(null);
      setLatestIssuedReceipt(receiptPayload);
      setPayableAmountInput(nextRemainingDue > 0 ? String(nextRemainingDue) : '');
      setDiscountAmountInput('');
      setCollectedAmountInput(nextRemainingDue > 0 ? String(nextRemainingDue) : '');
      setFeeNote('');

      window.requestAnimationFrame(() => {
        latestReceiptCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save student fee.', 'শিক্ষার্থীর ফি সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingFee(false);
    }
  };

  const buildReceiptPayloadFromRecord = (r: FeeReceiptRecord): EconomicMoneyReceiptData => {
    const matchedStudent =
      students.find((s) => s.id === r.studentId) ||
      (selectedStudent && selectedStudent.id === r.studentId ? selectedStudent : null);
    const receiptSessionYear = extractEducationYear(r.session || selectedEduYear);
    const summary = matchedStudent
      ? calculateStudentFeeSummary(matchedStudent, fees, settings, receiptSessionYear)
      : null;

    const currentAmt = Math.round(Number(r.amount) || 0);
    const discountApplied = Math.max(0, Math.round(Number(r.discountApplied) || 0));
    const receiptDateStr =
      typeof r.createdAt === 'string'
        ? r.createdAt
        : extractRecordDateISO(r.createdAt) || getTodayISO();

    const historyData = buildStudentPaymentHistoryForReceipt(
      r.studentId,
      receiptSessionYear,
      fees,
      r.id,
      receiptDateStr,
      currentAmt,
      summary
    );

    return {
      receiptNo: r.receiptNo,
      receiptId: r.id,
      date: receiptDateStr,
      studentId: r.studentId,
      studentName: r.studentName || matchedStudent?.fullName || '',
      studentNameBn: matchedStudent?.fullNameBn,
      className: r.className || matchedStudent?.className || '',
      rollNumber: r.rollNumber || matchedStudent?.rollNumber || '',
      session: r.session || selectedEduYear,
      paymentMethod: r.paymentMethod,
      items: [
        {
          label: r.feeType,
          amount: currentAmt,
          month: r.month || r.session || selectedEduYear,
        },
      ],
      totalPaid: currentAmt,
      payableAmount: currentAmt + discountApplied,
      discountApplied,
      cumulativeTotalPaid: historyData.cumulativeTotalPaid,
      totalPayable: historyData.totalPayable,
      currentYearTotalFee: historyData.currentYearTotalFee,
      carriedForward2026Due: historyData.carriedForward2026Due,
      paymentHistory: historyData.paymentHistory,
      previousDue: historyData.remainingDue + currentAmt,
      remainingDue: historyData.remainingDue,
      ...(summary
        ? {
            accruedPayable: summary.accruedPayable,
            accruedDueAmount: historyData.remainingDue,
            advanceAmount: summary.advanceAmount,
            balanceStatus: summary.balanceStatus,
            elapsedMonths: summary.elapsedMonths,
          }
        : {}),
      notes: r.notes || '',
      collectedByName: r.collectedByName || 'Md. Sohel Rana',
    };
  };

  const handleOpenPastReceipt = async (r: FeeReceiptRecord) => {
    const payload = buildReceiptPayloadFromRecord(r);
    await openReceiptModalWithImage(payload);
  };

  const handleCopyReceiptData = async (receiptData: EconomicMoneyReceiptData, key: string) => {
    const text = formatMoneyReceiptCopyText(receiptData, settings);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedReceiptKey(key);
      window.setTimeout(() => {
        setCopiedReceiptKey((prev) => (prev === key ? null : prev));
      }, 2000);
      pushToast('success', tx(language, 'Receipt Copied!', 'রসিদ কপি হয়েছে!'));
    } else {
      pushToast(
        'error',
        tx(language, 'Could not copy receipt text.', 'রসিদের তথ্য কপি করা যায়নি।')
      );
    }
  };

  const handleCopyReceiptRecord = async (r: FeeReceiptRecord) => {
    const payload = buildReceiptPayloadFromRecord(r);
    await handleCopyReceiptData(payload, r.id);
  };

  const handleDownloadDualCopyPdf = async (
    receiptData: EconomicMoneyReceiptData,
    trackingId: string
  ) => {
    if (downloadingReceiptId) return;
    setDownloadingReceiptId(trackingId);
    try {
      await downloadDualCopyMoneyReceiptPdf({
        receipt: receiptData,
        settings,
        schoolLogoUrl,
        language,
      });
      pushToast(
        'success',
        tx(
          language,
          'Money Receipt PDF downloaded (Office Copy & Student Copy)!',
          'মানি রসিদ PDF ডাউনলোড হয়েছে (অফিস কপি ও শিক্ষার্থী কপি)!'
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not generate Money Receipt PDF.', 'মানি রসিদ PDF তৈরি করা যায়নি।')
      );
    } finally {
      setDownloadingReceiptId(null);
    }
  };

  const handleDownloadReceiptPdf = async () => {
    if (!activeReceipt) return;
    await handleDownloadDualCopyPdf(activeReceipt, activeReceipt.receiptId || activeReceipt.receiptNo);
  };

  const handleDownloadReceiptRecordPdf = async (r: FeeReceiptRecord) => {
    const payload = buildReceiptPayloadFromRecord(r);
    await handleDownloadDualCopyPdf(payload, r.id);
  };

  // =========================================================================
  // School Expenses Handlers & List
  // =========================================================================
  // Include both active teachers AND resigned teachers (for Final Salary Settlement & ledger history)
  const salaryStaffList = useMemo(
    () =>
      staff
        .filter((s) => s.status !== 'inactive' || Boolean(s.resignationDate))
        .slice()
        .sort((a, b) => {
          const aResigned = Boolean(a.resignationDate) || a.status === 'inactive';
          const bResigned = Boolean(b.resignationDate) || b.status === 'inactive';
          if (aResigned !== bResigned) return aResigned ? 1 : -1;
          return a.fullName.localeCompare(b.fullName);
        }),
    [staff]
  );

  const activeHeadteacherCount = useMemo(
    () => staff.filter((s) => s.roleType === 'headteacher' && s.status !== 'inactive').length,
    [staff]
  );

  // Year-Based Teacher Salary Summary (2026 Manual Due Only; 2027+ Monthly Through Dec, Frozen at Resignation)
  const teacherAccountSummaryMap = useMemo(() => {
    void calendarMonthKey;
    const map = new Map<string, TeacherAccountSalarySummary>();
    const now = new Date();
    for (const member of salaryStaffList) {
      map.set(
        member.id,
        calculateTeacherAccountSummary(
          member,
          schoolExpenses,
          teacherSalaries,
          selectedSalaryEduYear,
          now
        )
      );
    }
    return map;
  }, [salaryStaffList, calendarMonthKey, schoolExpenses, selectedSalaryEduYear, teacherSalaries]);

  const filteredSalaryStaff = useMemo(() => {
    const q = debouncedTeacherSalarySearch.trim().toLowerCase();
    if (!q) return salaryStaffList;
    return salaryStaffList.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        (m.fullNameBn || '').toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q) ||
        (m.resignationDate || '').toLowerCase().includes(q)
    );
  }, [debouncedTeacherSalarySearch, salaryStaffList]);

  useEffect(() => {
    setVisibleTeacherPaymentsCount(20);
  }, [selectedSalaryStaffId]);

  // Real-time Teacher Salary Payout Summary (Daily, Monthly, Yearly for Selected Education Year)
  const teacherSalaryDashboardStats = useMemo(() => {
    void calendarMonthKey;
    const todayISO = getTodayISO();
    const fallbackMonthISO = calendarMonthKey || todayISO.slice(0, 7);
    const targetYear = selectedSalaryEduYear || fallbackMonthISO.slice(0, 4);
    const selectedMonthISO = `${targetYear}-${fallbackMonthISO.slice(5, 7)}`;

    const selectedMonthNum = Number(selectedMonthISO.slice(5, 7)) || 1;
    const selectedMonthEn =
      CALENDAR_MONTH_OPTIONS.find((m) => m.index === selectedMonthNum)?.en.toLowerCase() || '';

    let daily = 0;
    let dailyCount = 0;
    let selectedMonthPaid = 0;
    let selectedMonthCount = 0;
    let yearly = 0;
    let yearlyCount = 0;

    const addSalaryEntry = (rawDate: string, rawPeriod: string | undefined, amount: number) => {
      if (amount <= 0) return;
      const d = normalizeLocalDateISO(rawDate);
      const periodLower = String(rawPeriod || '').toLowerCase();
      if (d && d === todayISO) {
        daily += amount;
        dailyCount += 1;
      }
      const matchesSelectedMonth =
        (d && d.slice(0, 7) === selectedMonthISO) ||
        periodLower.includes(selectedMonthISO) ||
        (selectedMonthEn &&
          periodLower.includes(selectedMonthEn) &&
          periodLower.includes(targetYear));
      if (matchesSelectedMonth) {
        selectedMonthPaid += amount;
        selectedMonthCount += 1;
      }
      const periodYear = String(rawPeriod || '').match(/\b(20\d{2})\b/)?.[1];
      const dateYear = d ? d.slice(0, 4) : '';
      if ((periodYear || dateYear) === targetYear) {
        yearly += amount;
        yearlyCount += 1;
      }
    };

    for (const exp of schoolExpenses) {
      if (exp.category !== 'teacher_salary') continue;
      const d = exp.expenseDate || extractRecordDateISO(exp.createdAt);
      addSalaryEntry(d, exp.periodMonth, Math.max(0, Number(exp.amount) || 0));
    }
    for (const sal of unlinkedSalaryPayouts) {
      const d = sal.paymentDate || extractRecordDateISO(sal.createdAt);
      addSalaryEntry(
        d,
        sal.salaryMonth !== 'previous' ? sal.salaryMonth : undefined,
        Math.max(0, Number(sal.amount) || 0)
      );
    }

    const activeTeachers = salaryStaffList.filter(
      (m) => !m.resignationDate && m.status !== 'inactive'
    );
    const totalTeachersMonthlySalary = activeTeachers.reduce(
      (sum, m) => sum + Math.max(0, Math.round(Number(m.monthlySalary) || 0)),
      0
    );

    return {
      daily,
      dailyCount,
      monthly: selectedMonthPaid,
      monthlyCount: selectedMonthCount,
      yearly,
      yearlyCount,
      totalTeachersMonthlySalary,
      activeTeachersCount: activeTeachers.length,
      todayISO,
      monthISO: selectedMonthISO,
      yearStr: targetYear,
    };
  }, [
    calendarMonthKey,
    salaryStaffList,
    schoolExpenses,
    selectedSalaryEduYear,
    unlinkedSalaryPayouts,
  ]);

  // Real-time Expense & Salary Payout Summary (Daily, Monthly, Yearly)
  const schoolExpenseSummaryStats = useMemo(() => {
    void calendarMonthKey;
    const todayISO = getTodayISO();
    const monthISO = calendarMonthKey || todayISO.slice(0, 7);
    const yearStr = monthISO.slice(0, 4);

    let daily = 0;
    let dailyCount = 0;
    let monthly = 0;
    let monthlyCount = 0;
    let yearly = 0;
    let yearlyCount = 0;

    const addEntry = (rawDate: string, amount: number) => {
      if (amount <= 0) return;
      const d = normalizeLocalDateISO(rawDate);
      if (!d) return;
      if (d === todayISO) {
        daily += amount;
        dailyCount += 1;
      }
      if (d.slice(0, 7) === monthISO) {
        monthly += amount;
        monthlyCount += 1;
      }
      if (d.slice(0, 4) === yearStr) {
        yearly += amount;
        yearlyCount += 1;
      }
    };

    for (const exp of schoolExpenses) {
      const d = exp.expenseDate || extractRecordDateISO(exp.createdAt);
      addEntry(d, Math.max(0, Number(exp.amount) || 0));
    }
    for (const sal of unlinkedSalaryPayouts) {
      const d = sal.paymentDate || extractRecordDateISO(sal.createdAt);
      addEntry(d, Math.max(0, Number(sal.amount) || 0));
    }

    return {
      daily,
      dailyCount,
      monthly,
      monthlyCount,
      yearly,
      yearlyCount,
      todayISO,
      monthISO,
      yearStr,
    };
  }, [calendarMonthKey, schoolExpenses, unlinkedSalaryPayouts]);

  // Teacher-Wise Due Summary across all active Teachers + 4-Part Breakdown Totals
  const teacherWiseDueSummary = useMemo(() => {
    const activeRows = salaryStaffList
      .filter((m) => !m.resignationDate && m.status !== 'inactive')
      .map((member) => {
        const summary = teacherAccountSummaryMap.get(member.id);
        return {
          member,
          summary,
          dueAmount: summary ? Math.max(0, Math.round(summary.dueAmount)) : 0,
          advanceAmount: summary ? Math.max(0, Math.round(summary.advanceAmount)) : 0,
          carriedForward2026Due: summary
            ? Math.max(0, Math.round(summary.carriedForward2026Due))
            : 0,
          currentYearSalaryTotal: summary
            ? Math.max(0, Math.round(summary.currentYearSalaryTotal))
            : 0,
          totalPaid: summary ? Math.max(0, Math.round(summary.totalPaid)) : 0,
          status: summary?.status || 'no_due_added',
        };
      });
    const totalPendingDue = activeRows.reduce((sum, r) => sum + r.dueAmount, 0);
    const totalCarried2026Due = activeRows.reduce((sum, r) => sum + r.carriedForward2026Due, 0);
    const totalYearlySalary = activeRows.reduce((sum, r) => sum + r.currentYearSalaryTotal, 0);
    const totalPaidAll = activeRows.reduce((sum, r) => sum + r.totalPaid, 0);
    const teachersWithDue = activeRows.filter((r) => r.dueAmount > 0).length;
    return {
      rows: activeRows,
      totalPendingDue,
      totalCarried2026Due,
      totalYearlySalary,
      totalPaidAll,
      teachersWithDue,
    };
  }, [salaryStaffList, teacherAccountSummaryMap]);

  const selectedSalaryTeacher: StaffMember | null = useMemo(
    () => salaryStaffList.find((m) => m.id === selectedSalaryStaffId) || null,
    [salaryStaffList, selectedSalaryStaffId]
  );

  const selectedTeacherAccountSummary: TeacherAccountSalarySummary | null = useMemo(() => {
    if (!selectedSalaryTeacher) return null;
    return teacherAccountSummaryMap.get(selectedSalaryTeacher.id) || null;
  }, [selectedSalaryTeacher, teacherAccountSummaryMap]);

  // Itemized Salary Payment History for the currently opened Teacher Salary Account Page
  const selectedTeacherPayments = useMemo(() => {
    if (!selectedSalaryTeacher) return [];
    const targetName = selectedSalaryTeacher.fullName.trim().toLowerCase();
    const direct = schoolExpenses
      .filter(
        (e) =>
          e.category === 'teacher_salary' &&
          (e.staffId === selectedSalaryTeacher.id ||
            (!e.staffId && (e.recipientName || '').trim().toLowerCase() === targetName))
      )
      .map((e) => ({
        id: e.id,
        category: e.category,
        title: e.title,
        periodMonth: e.periodMonth || '',
        expenseDate: e.expenseDate || extractRecordDateISO(e.createdAt),
        amount: Math.max(0, Number(e.amount) || 0),
        paymentMethod: (e.paymentMethod || 'Cash') as SchoolExpenseRecord['paymentMethod'],
        notes: e.notes || '',
        recordedByName: e.recordedByName || 'Md. Sohel Rana',
        source: 'economic' as const,
      }));

    const legacy = unlinkedSalaryPayouts
      .filter((s) => s.staffId === selectedSalaryTeacher.id)
      .map((s) => ({
        id: `sal-${s.id}`,
        category: 'teacher_salary' as const,
        title:
          s.type === 'due_payment'
            ? `Due Salary Payment - ${s.staffName}`
            : s.type === 'advance'
              ? `Advance Salary - ${s.staffName}`
              : `Monthly Salary - ${s.staffName}`,
        periodMonth: s.salaryMonth === 'previous' ? '2026 Due' : s.salaryMonth || '',
        expenseDate: s.paymentDate || extractRecordDateISO(s.createdAt),
        amount: Math.max(0, Number(s.amount) || 0),
        paymentMethod: (s.paymentMethod || 'Cash') as SchoolExpenseRecord['paymentMethod'],
        notes: s.notes || '',
        recordedByName: s.recordedByName || 'Md. Sohel Rana',
        source: 'salary_ledger' as const,
      }));

    return [...direct, ...legacy].sort((a, b) =>
      String(b.expenseDate || '').localeCompare(String(a.expenseDate || ''))
    );
  }, [schoolExpenses, selectedSalaryTeacher, unlinkedSalaryPayouts]);

  const parsedSalaryPayable = parseFeeVal(salaryPayableInput);
  const parsedSalaryPaid = parseFeeVal(salaryPaidInput);
  const effectiveSalarySummaryPayable =
    parsedSalaryPayable > 0 ? parsedSalaryPayable : parsedSalaryPaid;

  const handleSalaryPayableChange = (val: string) => {
    userEditedSalaryFormRef.current = true;
    setSalaryPayableInput(val);
    if (!val.trim()) {
      setSalaryPaidInput('');
      return;
    }
    setSalaryPaidInput(String(parseFeeVal(val)));
  };

  const handleSalaryPaidChange = (val: string) => {
    userEditedSalaryFormRef.current = true;
    setSalaryPaidInput(val);
  };

  const handleOpenTeacherSalaryPage = (member: StaffMember) => {
    userEditedSalaryFormRef.current = false;
    setSelectedCategory('teacher_salary');
    setSelectedSalaryStaffId(member.id);
    setLatestSalaryVoucher(null);
    setResignFormOpen(false);
    setResignDateInput(getTodayISO());
    setResignReasonInput('');
    setCustomTeacherDueAmount('');
    setCustomTeacherDueNote('');
    const defaultType =
      Number(selectedSalaryEduYear) <= 2026 ? 'Due Salary Payment' : 'Monthly Salary';
    setSalaryPaymentType(defaultType);
    setSalaryMonthLabel(
      Number(selectedSalaryEduYear) <= 2026
        ? `${selectedSalaryEduYear} Due`
        : getCurrentMonthLabel(selectedSalaryEduYear)
    );
    const summaryForTeacher =
      teacherAccountSummaryMap.get(member.id) ||
      calculateTeacherAccountSummary(
        member,
        schoolExpenses,
        teacherSalaries,
        selectedSalaryEduYear,
        new Date()
      );
    const dueAmt = Math.max(0, Math.round(summaryForTeacher.dueAmount));
    const monthlyAmt = Math.max(0, Math.round(Number(member.monthlySalary) || 0));
    const prefillAmt = dueAmt > 0 ? dueAmt : monthlyAmt;
    setSalaryPayableInput(prefillAmt > 0 ? String(prefillAmt) : '');
    setSalaryPaidInput(prefillAmt > 0 ? String(prefillAmt) : '');
    setSalaryPayDate(getTodayISO());
    setSalaryPayMethod('Cash');
    setSalaryPayNote('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Auto-prefill Salary Payable & Paid Amount whenever a teacher account opens or due balance updates (unless manually edited)
  useEffect(() => {
    if (
      selectedCategory !== 'teacher_salary' ||
      !selectedSalaryTeacher ||
      !selectedTeacherAccountSummary
    ) {
      return;
    }
    if (userEditedSalaryFormRef.current) return;
    const activeDue = Math.max(0, Math.round(selectedTeacherAccountSummary.dueAmount));
    const monthlyAmt = Math.max(0, Math.round(Number(selectedSalaryTeacher.monthlySalary) || 0));
    const prefillAmt = activeDue > 0 ? activeDue : monthlyAmt;
    if (prefillAmt > 0) {
      setSalaryPayableInput(String(prefillAmt));
      setSalaryPaidInput(String(prefillAmt));
    } else {
      setSalaryPayableInput('');
      setSalaryPaidInput('');
    }
  }, [
    selectedCategory,
    selectedSalaryTeacher?.id,
    selectedSalaryTeacher?.monthlySalary,
    selectedSalaryEduYear,
    selectedTeacherAccountSummary?.dueAmount,
  ]);

  const handleBackToTeacherSalaryDashboard = () => {
    userEditedSalaryFormRef.current = false;
    setSelectedSalaryStaffId('');
    setLatestSalaryVoucher(null);
    setResignFormOpen(false);
    setSalaryPayableInput('');
    setSalaryPaidInput('');
    setSalaryPayDate(getTodayISO());
    setSalaryPayNote('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddTeacherCustomDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSalaryTeacher || !canManageTeacherSalary) return;
    const cleanAmt = Math.round(Number(customTeacherDueAmount) || 0);
    if (cleanAmt <= 0) {
      pushToast(
        'error',
        tx(
          language,
          'Please enter a valid due salary amount greater than 0.',
          'অনুগ্রহ করে ০-এর বেশি সঠিক বকেয়া বেতনের পরিমাণ লিখুন।'
        )
      );
      return;
    }
    setSavingTeacherCustomDue(true);
    try {
      await recordTeacherSalary({
        staffId: selectedSalaryTeacher.id,
        type: 'due_entry',
        salaryMonth: `${selectedSalaryEduYear}-01`,
        amount: cleanAmt,
        paymentMethod: 'Cash',
        paymentDate: getTodayISO(),
        notes: customTeacherDueNote.trim().slice(0, 200),
      });
      const projectedDue = Math.max(
        0,
        Math.round((selectedTeacherAccountSummary?.dueAmount || 0) + cleanAmt)
      );
      userEditedSalaryFormRef.current = false;
      if (projectedDue > 0) {
        setSalaryPayableInput(String(projectedDue));
        setSalaryPaidInput(String(projectedDue));
      }
      setCustomTeacherDueAmount('');
      setCustomTeacherDueNote('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not add due salary.', 'বকেয়া বেতন যোগ করা যায়নি।')
      );
    } finally {
      setSavingTeacherCustomDue(false);
    }
  };

  const handleRequestSalaryPaymentConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageTeacherSalary) {
      pushToast(
        'error',
        tx(
          language,
          'Only the Headteacher is authorized to record teacher salary payments.',
          'শুধুমাত্র প্রধান শিক্ষক শিক্ষকদের বেতন প্রদান সংরক্ষণ করতে পারবেন।'
        )
      );
      return;
    }
    if (!selectedSalaryTeacher || !selectedTeacherAccountSummary) return;
    const paidAmt = parsedSalaryPaid;
    if (paidAmt <= 0) {
      pushToast(
        'error',
        tx(
          language,
          'Please enter a valid Paid Amount greater than 0.',
          'অনুগ্রহ করে ০-এর বেশি সঠিক পরিশোধিত পরিমাণ লিখুন।'
        )
      );
      return;
    }
    const payableAmt = parsedSalaryPayable > 0 ? parsedSalaryPayable : paidAmt;
    setPendingSalaryPayConfirm({
      teacher: selectedSalaryTeacher,
      paymentType: salaryPaymentType || 'Due Salary Payment',
      month: salaryMonthLabel || `${selectedSalaryEduYear} Due`,
      session: selectedSalaryEduYear,
      payableAmount: payableAmt,
      paidAmount: paidAmt,
      paymentDate: salaryPayDate || getTodayISO(),
      paymentMethod: salaryPayMethod,
      notes: salaryPayNote.trim(),
    });
  };

  const buildTeacherPaymentHistoryForVoucher = (
    teacher: StaffMember,
    sessionYear: string,
    allExpenses: SchoolExpenseRecord[],
    currentVoucherId: string,
    currentDate: string,
    currentAmount: number,
    summary: TeacherAccountSalarySummary
  ) => {
    const cleanYear = extractEducationYear(sessionYear);
    const targetName = teacher.fullName.trim().toLowerCase();

    const directEntries = allExpenses
      .filter((e) => {
        if (e.category !== 'teacher_salary') return false;
        const amt = Math.max(0, Number(e.amount) || 0);
        if (amt <= 0) return false;
        const matchesTeacher =
          e.staffId === teacher.id ||
          (!e.staffId && (e.recipientName || '').trim().toLowerCase() === targetName);
        if (!matchesTeacher) return false;
        const pYear =
          String(e.periodMonth || '').match(/\b(20\d{2})\b/)?.[1] ||
          String(e.expenseDate || extractRecordDateISO(e.createdAt) || '').match(/\b(20\d{2})\b/)?.[1] ||
          cleanYear;
        return pYear === cleanYear;
      })
      .map((e) => ({
        id: e.id,
        date: e.expenseDate || extractRecordDateISO(e.createdAt) || currentDate,
        amount: Math.max(0, Math.round(Number(e.amount) || 0)),
        paymentMethod: e.paymentMethod || 'Cash',
        label: e.title || 'Salary Payment',
      }));

    const unlinkedEntries = unlinkedSalaryPayouts
      .filter((s) => {
        const amt = Math.max(0, Number(s.amount) || 0);
        if (amt <= 0) return false;
        const matchesTeacher =
          s.staffId === teacher.id ||
          (!s.staffId && (s.staffName || '').trim().toLowerCase() === targetName);
        if (!matchesTeacher) return false;
        const sYear =
          String(s.salaryMonth || '').match(/\b(20\d{2})\b/)?.[1] ||
          String(s.paymentDate || '').match(/\b(20\d{2})\b/)?.[1] ||
          cleanYear;
        return sYear === cleanYear;
      })
      .map((s) => ({
        id: s.id,
        date: s.paymentDate || currentDate,
        amount: Math.max(0, Math.round(Number(s.amount) || 0)),
        paymentMethod: s.paymentMethod || 'Cash',
        label: 'Salary Payment',
      }));

    const combined = [...directEntries, ...unlinkedEntries].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return String(a.id).localeCompare(String(b.id));
    });

    const matchIdx = combined.findIndex((item) => item.id === currentVoucherId);
    const upToCurrent = matchIdx >= 0 ? combined.slice(0, matchIdx + 1) : combined;

    const paymentHistory: ReceiptPaymentHistoryEntry[] = upToCurrent.map((item) => ({
      date: item.date,
      amount: item.amount,
      paymentMethod: item.paymentMethod,
      label: item.label,
      isCurrent: item.id === currentVoucherId,
    }));

    if (matchIdx < 0) {
      paymentHistory.push({
        date: currentDate,
        amount: Math.max(0, Math.round(currentAmount)),
        isCurrent: true,
      });
    }

    const cumulativePaidUpToCurrent = upToCurrent.reduce(
      (sum, item) => sum + item.amount,
      matchIdx < 0 ? Math.max(0, Math.round(currentAmount)) : 0
    );
    const totalPayable = Math.max(0, Math.round(summary.totalPayable));
    const carriedForward2026Due = Math.max(0, Math.round(summary.carriedForward2026Due));
    const currentYearTotalSalary = Math.max(0, Math.round(summary.currentYearSalaryTotal));
    const isLatest = matchIdx < 0 || matchIdx === combined.length - 1;
    const remainingDue = isLatest
      ? Math.max(0, Math.round(summary.dueAmount))
      : Math.max(0, Math.round(totalPayable - cumulativePaidUpToCurrent));

    return {
      paymentHistory,
      cumulativeTotalPaid: cumulativePaidUpToCurrent,
      totalPayable,
      carriedForward2026Due,
      currentYearTotalSalary,
      remainingDue,
    };
  };

  const handleConfirmSaveSalaryPayment = async () => {
    if (!pendingSalaryPayConfirm || !canManageTeacherSalary || savingSalaryPayment) return;
    const req = pendingSalaryPayConfirm;
    setSavingSalaryPayment(true);
    try {
      const paymentDateISO = req.paymentDate || getTodayISO();
      const created = await addSchoolExpense({
        category: 'teacher_salary',
        title: `${req.paymentType} - ${req.teacher.fullName}`,
        recipientName: req.teacher.fullName,
        staffId: req.teacher.id,
        periodMonth: req.month,
        expenseDate: paymentDateISO,
        amount: req.paidAmount,
        paymentMethod: req.paymentMethod,
        notes: req.notes,
      });

      const mergedExpenses = [created, ...schoolExpenses.filter((e) => e.id !== created.id)];
      const updatedSummary = calculateTeacherAccountSummary(
        req.teacher,
        mergedExpenses,
        teacherSalaries,
        req.session,
        new Date()
      );
      const salaryCountInYear =
        mergedExpenses.filter(
          (e) =>
            e.category === 'teacher_salary' &&
            (String(e.periodMonth || '').includes(req.session) ||
              String(e.expenseDate || '').startsWith(req.session))
        ).length || 1;
      const voucherNo = buildSalaryVoucherNo(req.session, salaryCountInYear);
      const historyData = buildTeacherPaymentHistoryForVoucher(
        req.teacher,
        req.session,
        mergedExpenses,
        created.id,
        paymentDateISO,
        req.paidAmount,
        updatedSummary
      );

      const voucherPayload: TeacherSalaryVoucherData = {
        voucherNo,
        voucherId: created.id,
        date: paymentDateISO,
        staffId: req.teacher.id,
        staffName: req.teacher.fullName,
        staffNameBn: req.teacher.fullNameBn,
        designation: req.teacher.designation || 'Teacher',
        session: req.session,
        paymentType: req.paymentType,
        month: req.month,
        payableAmount: req.payableAmount,
        paidAmount: req.paidAmount,
        totalPayable: historyData.totalPayable,
        currentYearTotalSalary: historyData.currentYearTotalSalary,
        carriedForward2026Due: historyData.carriedForward2026Due,
        cumulativeTotalPaid: historyData.cumulativeTotalPaid,
        remainingDue: historyData.remainingDue,
        advanceAmount: updatedSummary.advanceAmount,
        paymentMethod: req.paymentMethod,
        notes: req.notes,
        paidByName: created.recordedByName || currentProfile?.fullName || 'Md. Sohel Rana',
        paymentHistory: historyData.paymentHistory,
      };

      const nextRemainingDue = Math.max(0, Math.round(updatedSummary.dueAmount));
      userEditedSalaryFormRef.current = false;
      setPendingSalaryPayConfirm(null);
      setLatestSalaryVoucher(voucherPayload);
      setSalaryPayableInput(nextRemainingDue > 0 ? String(nextRemainingDue) : '');
      setSalaryPaidInput(nextRemainingDue > 0 ? String(nextRemainingDue) : '');
      setSalaryPayDate(getTodayISO());
      setSalaryPayNote('');

      window.requestAnimationFrame(() => {
        latestSalaryVoucherCardRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save teacher salary payment.', 'শিক্ষকের বেতন প্রদান সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingSalaryPayment(false);
    }
  };

  const buildVoucherFromPaymentRow = (
    row: (typeof selectedTeacherPayments)[number],
    indexFromBottom: number
  ): TeacherSalaryVoucherData | null => {
    if (!selectedSalaryTeacher) return null;
    const rowYear =
      String(row.periodMonth || '').match(/\b(20\d{2})\b/)?.[1] ||
      String(row.expenseDate || '').match(/\b(20\d{2})\b/)?.[1] ||
      selectedSalaryEduYear;
    const summaryForRowYear =
      rowYear === selectedSalaryEduYear && selectedTeacherAccountSummary
        ? selectedTeacherAccountSummary
        : calculateTeacherAccountSummary(
            selectedSalaryTeacher,
            schoolExpenses,
            teacherSalaries,
            rowYear,
            new Date()
          );
    const cleanedType = row.title.includes(' - ')
      ? row.title.split(' - ')[0].trim()
      : row.title || 'Salary Payment';
    const rowDate = row.expenseDate || getTodayISO();
    const historyData = buildTeacherPaymentHistoryForVoucher(
      selectedSalaryTeacher,
      rowYear,
      schoolExpenses,
      row.id,
      rowDate,
      Math.round(row.amount),
      summaryForRowYear
    );
    return {
      voucherNo: buildSalaryVoucherNo(rowYear, indexFromBottom > 0 ? indexFromBottom : row.id),
      voucherId: row.id,
      date: rowDate,
      staffId: selectedSalaryTeacher.id,
      staffName: selectedSalaryTeacher.fullName,
      staffNameBn: selectedSalaryTeacher.fullNameBn,
      designation: selectedSalaryTeacher.designation || 'Teacher',
      session: rowYear,
      paymentType: cleanedType,
      month: row.periodMonth || `${rowYear} Due`,
      payableAmount: Math.round(row.amount),
      paidAmount: Math.round(row.amount),
      totalPayable: historyData.totalPayable,
      currentYearTotalSalary: historyData.currentYearTotalSalary,
      carriedForward2026Due: historyData.carriedForward2026Due,
      cumulativeTotalPaid: historyData.cumulativeTotalPaid,
      remainingDue: historyData.remainingDue,
      advanceAmount: summaryForRowYear.advanceAmount,
      paymentMethod: row.paymentMethod,
      notes: row.notes,
      paidByName: row.recordedByName || 'Md. Sohel Rana',
      paymentHistory: historyData.paymentHistory,
    };
  };

  const handleCopySalaryVoucher = async (voucher: TeacherSalaryVoucherData, key: string) => {
    const text = formatSalaryVoucherCopyText(voucher, settings);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedVoucherKey(key);
      window.setTimeout(() => {
        setCopiedVoucherKey((prev) => (prev === key ? null : prev));
      }, 2000);
      pushToast('success', tx(language, 'Copied!', 'কপি হয়েছে!'));
    } else {
      pushToast(
        'error',
        tx(language, 'Could not copy salary receipt text.', 'বেতন রসিদের তথ্য কপি করা যায়নি।')
      );
    }
  };

  const handleDownloadSalaryVoucherPdf = async (
    voucher: TeacherSalaryVoucherData,
    trackingId: string
  ) => {
    if (downloadingVoucherId) return;
    setDownloadingVoucherId(trackingId);
    try {
      await downloadDualCopySalaryVoucherPdf({
        voucher,
        settings,
        schoolLogoUrl,
        language,
      });
      pushToast(
        'success',
        tx(
          language,
          'Salary Payment Receipt PDF downloaded (Office Copy & Teacher Copy)!',
          'বেতন রসিদ PDF ডাউনলোড হয়েছে (অফিস কপি ও শিক্ষক কপি)!'
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not generate Salary Receipt PDF.', 'বেতন রসিদ PDF তৈরি করা যায়নি।')
      );
    } finally {
      setDownloadingVoucherId(null);
    }
  };

  const handleConfirmTeacherResignation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSalaryTeacher || !canManageTeacherSalary) return;
    if (!resignDateInput) {
      pushToast(
        'error',
        tx(language, 'Please select a Resignation Date.', 'অনুগ্রহ করে পদত্যাগের তারিখ নির্বাচন করুন।')
      );
      return;
    }
    setSavingResignation(true);
    try {
      await markStaffResigned(selectedSalaryTeacher.id, resignDateInput, resignReasonInput);
      setResignFormOpen(false);
      setResignReasonInput('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save resignation date.', 'পদত্যাগের তারিখ সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingResignation(false);
    }
  };

  const handleConfirmReactivateTeacher = async () => {
    if (!confirmReactivateTeacher || !canManageTeacherSalary) return;
    setReactivatingTeacherBusy(true);
    try {
      await reactivateResignedStaff(confirmReactivateTeacher.id);
      setConfirmReactivateTeacher(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not restore teacher to active status.', 'শিক্ষককে পুনরায় সক্রিয় করা যায়নি।')
      );
    } finally {
      setReactivatingTeacherBusy(false);
    }
  };

  const handleSelectExpenseStaff = (id: string) => {
    setExpenseStaffId(id);
    const found = salaryStaffList.find((s) => s.id === id);
    if (found) {
      setExpenseTitle(
        found.resignationDate
          ? `Final Salary Settlement - ${found.fullName}`
          : `Teacher Salary - ${found.fullName}`
      );
      const summary = teacherAccountSummaryMap.get(found.id);
      if (!expenseAmount) {
        if (summary && summary.dueAmount > 0) {
          setExpenseAmount(String(Math.round(summary.dueAmount)));
        } else if (!found.resignationDate && found.monthlySalary && found.monthlySalary > 0) {
          setExpenseAmount(String(Math.round(found.monthlySalary)));
        }
      }
    }
  };

  const handleSaveSchoolExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const isTeacherDetailMode = Boolean(selectedSalaryTeacher);
    if (!isTeacherDetailMode && !expenseType) {
      pushToast(
        'error',
        tx(language, 'Please select an Expense Type first.', 'অনুগ্রহ করে প্রথমে খরচের ধরন নির্বাচন করুন।')
      );
      return;
    }
    const activeCategory: SchoolExpenseCategory = isTeacherDetailMode
      ? 'teacher_salary'
      : (expenseType as SchoolExpenseCategory);

    if (activeCategory === 'teacher_salary' && !canManageTeacherSalary) {
      pushToast(
        'error',
        tx(
          language,
          'Only the Headteacher can record Teacher Salary payments.',
          'শুধুমাত্র প্রধান শিক্ষক শিক্ষকদের বেতন প্রদান সংরক্ষণ করতে পারবেন।'
        )
      );
      return;
    }
    const cleanAmt = Math.round(Number(expenseAmount) || 0);
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
      pushToast('error', tx(language, 'Please enter a valid expense amount.', 'সঠিক খরচের পরিমাণ লিখুন।'));
      return;
    }

    const selectedTeacher =
      activeCategory === 'teacher_salary'
        ? selectedSalaryTeacher || salaryStaffList.find((s) => s.id === expenseStaffId)
        : undefined;

    const computedTitle =
      expenseTitle.trim() ||
      (activeCategory === 'teacher_salary'
        ? selectedTeacher
          ? selectedTeacher.resignationDate
            ? `Final Salary Settlement - ${selectedTeacher.fullName}`
            : `Teacher Salary - ${selectedTeacher.fullName}`
          : 'Teacher Salary'
        : activeCategory === 'school_rent'
          ? 'School Rent'
          : 'Voucher Expense');

    setSavingExpense(true);
    try {
      await addSchoolExpense({
        category: activeCategory,
        title: computedTitle,
        recipientName: selectedTeacher?.fullName || '',
        staffId: selectedTeacher?.id || '',
        periodMonth: activeCategory === 'teacher_salary' ? expensePeriodMonth : '',
        expenseDate: expenseDate || getTodayISO(),
        amount: cleanAmt,
        paymentMethod: expenseMethod,
        notes: expenseNotes.trim(),
      });

      setExpenseAmount('');
      setExpenseNotes('');
      if (isTeacherDetailMode && selectedTeacher) {
        setExpenseStaffId(selectedTeacher.id);
        setExpenseTitle(
          selectedTeacher.resignationDate
            ? `Final Salary Settlement - ${selectedTeacher.fullName}`
            : `Teacher Salary - ${selectedTeacher.fullName}`
        );
      } else {
        setExpenseTitle('');
        if (activeCategory === 'teacher_salary') {
          setExpenseStaffId('');
        }
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to save expense.', 'খরচ সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingExpense(false);
    }
  };

  const handleConfirmExpenseDeleteRequest = async () => {
    if (!pendingExpenseDeleteConfirm) return;
    if (!canRequestDelete) {
      pushToast(
        'error',
        tx(
          language,
          'Only Headteacher can request deleting school expenses. Admin reviews and approves requests in Notifications.',
          'শুধুমাত্র প্রধান শিক্ষক স্কুল খরচ ডিলিটের অনুরোধ পাঠাতে পারবেন। অ্যাডমিন নোটিফিকেশন থেকে অনুমোদন করবেন।'
        )
      );
      setPendingExpenseDeleteConfirm(null);
      return;
    }
    setRequestingExpenseDelete(true);
    try {
      const target = pendingExpenseDeleteConfirm;
      const details = `${target.title} (${formatDateDMY(target.expenseDate, language)}) — ৳${Math.round(Number(target.amount) || 0).toLocaleString()}`;
      await submitAdminApprovalRequest({
        actionType: 'DELETE_SCHOOL_EXPENSE',
        targetId: target.id,
        details,
        payload: {
          kind: 'DELETE_SCHOOL_EXPENSE',
          expenseId: target.id,
          title: target.title,
          category: target.category,
          amount: Math.round(Number(target.amount) || 0),
          expenseDate: target.expenseDate,
        },
      });
      setPendingExpenseDeleteConfirm(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not send expense deletion request.', 'খরচ ডিলিটের অনুরোধ পাঠানো যায়নি।')
      );
    } finally {
      setRequestingExpenseDelete(false);
    }
  };

  // Unified display list for School Expenses (direct Economic Account entries + unlinked Teacher Salary entries)
  type UnifiedExpenseRow = {
    id: string;
    category: SchoolExpenseCategory;
    title: string;
    recipientName?: string;
    periodMonth?: string;
    expenseDate: string;
    amount: number;
    paymentMethod: string;
    notes?: string;
    recordedByName: string;
    source: 'economic' | 'salary_ledger';
  };

  const unifiedExpenseRows = useMemo<UnifiedExpenseRow[]>(() => {
    const directRows: UnifiedExpenseRow[] = schoolExpenses.map((e) => ({
      id: e.id,
      category: e.category,
      title: e.title,
      recipientName: e.recipientName,
      periodMonth: e.periodMonth,
      expenseDate: e.expenseDate || (typeof e.createdAt === 'string' ? e.createdAt.slice(0, 10) : ''),
      amount: Math.max(0, Number(e.amount) || 0),
      paymentMethod: e.paymentMethod || 'Cash',
      notes: e.notes,
      recordedByName: e.recordedByName || 'Admin',
      source: 'economic',
    }));

    const salaryRows: UnifiedExpenseRow[] = unlinkedSalaryPayouts.map((sal) => ({
      id: `sal-${sal.id}`,
      category: 'teacher_salary',
      title: `Teacher Salary - ${sal.staffName}`,
      recipientName: sal.staffName,
      periodMonth: sal.salaryMonth,
      expenseDate: sal.paymentDate || (typeof sal.createdAt === 'string' ? sal.createdAt.slice(0, 10) : ''),
      amount: Math.max(0, Number(sal.amount) || 0),
      paymentMethod: sal.paymentMethod || 'Cash',
      notes: sal.notes,
      recordedByName: sal.recordedByName || 'Admin',
      source: 'salary_ledger',
    }));

    const combined = [...directRows, ...salaryRows].sort((a, b) =>
      String(b.expenseDate || '').localeCompare(String(a.expenseDate || ''))
    );

    const q = debouncedExpenseSearch.trim().toLowerCase();
    return combined.filter((row) => {
      if (expenseFilter !== 'all' && row.category !== expenseFilter) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        (row.recipientName || '').toLowerCase().includes(q) ||
        (row.notes || '').toLowerCase().includes(q) ||
        row.expenseDate.toLowerCase().includes(q)
      );
    });
  }, [debouncedExpenseSearch, expenseFilter, schoolExpenses, unlinkedSalaryPayouts]);

  useEffect(() => {
    setVisibleExpensesCount(25);
  }, [debouncedExpenseSearch, expenseFilter]);

  const categoryBadgeMeta = (cat: SchoolExpenseCategory) => {
    if (cat === 'teacher_salary') {
      return {
        label: tx(language, 'Teacher Salary', 'শিক্ষক বেতন'),
        cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
    }
    if (cat === 'school_rent') {
      return {
        label: tx(language, 'School Rent', 'স্কুল ভাড়া'),
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    return {
      label: tx(language, 'Voucher', 'ভাউচার'),
      cls: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  };

  const rawHtName = (getLocalizedHeadteacherName(settings) || '').trim();
  const htDisplayName =
    !rawHtName || rawHtName.toLowerCase() === 'md sohel rana' || rawHtName.toLowerCase() === 'md. sohel rana'
      ? 'Md. Sohel Rana'
      : rawHtName;

  if (effectiveRole !== 'headteacher' && effectiveRole !== 'admin') {
    return (
      <div className="max-w-lg mx-auto my-8 bg-white rounded-2xl border border-rose-200 shadow-sm p-6 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-extrabold text-[#050505]">
          {tx(language, 'Access Restricted — Economic Account', 'প্রবেশাধিকার সংরক্ষিত — অর্থনৈতিক হিসাব')}
        </h2>
        <p className="text-xs text-[#65676B] leading-relaxed">
          {tx(
            language,
            'Economic Account, student fee ledgers, money receipts, teacher salaries, and school expenses are strictly restricted to Admin and Headteacher accounts.',
            'অর্থনৈতিক হিসাব, শিক্ষার্থীদের ফি লেজার, মানি রসিদ, শিক্ষকদের বেতন এবং স্কুলের ব্যয়ের তথ্য শুধুমাত্র অ্যাডমিন এবং প্রধান শিক্ষকের জন্য সংরক্ষিত।'
          )}
        </p>
      </div>
    );
  }

  const isEconomicHome = selectedCategory === '';
  const isStudentFeeDetailOpen =
    selectedCategory === 'student_fee' && Boolean(selectedStudent && selectedStudentSummary);
  const isTeacherSalaryDetailOpen =
    selectedCategory === 'teacher_salary' &&
    Boolean(selectedSalaryTeacher && selectedTeacherAccountSummary);

  return (
    <div className="space-y-4 pb-28">
      {/* =====================================================================
          1. ECONOMIC ACCOUNT HOME (ONLY Net Balance + Select Category Dropdown)
         ===================================================================== */}
      {isEconomicHome && (
        <>
          <section className="no-print rounded-2xl bg-gradient-to-br from-[#0B3B8C] via-[#0F47A6] to-[#082C6A] text-white p-4 sm:p-5 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  <Calculator className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <h1 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight">
                    {tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব (Economic Account)')}
                  </h1>
                  <p className="text-xs text-blue-100/90">
                    {tx(
                      language,
                      'Real-time Student Fee Income, School Expenses & Net Balance',
                      'শিক্ষার্থীর ফি আয়, স্কুল খরচ ও নিট হিসাবের তাৎক্ষণিক ড্যাশবোর্ড'
                    )}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-blue-100 tabular-nums">
                {tx(language, 'Session', 'সেশন')}: {fmtDigits(settings.academicSession, language)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Total Student Fee Collected */}
              <div className="rounded-xl bg-white/10 border border-white/15 p-3.5">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-emerald-200">
                    {tx(language, 'Total Student Fee Collected', 'মোট শিক্ষার্থী ফি আদায়')}
                  </span>
                  <TrendingUp className="w-4 h-4 text-emerald-300 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold tracking-tight text-white tabular-nums">
                  ৳{fmtDigits(Math.round(totalFeeCollected).toLocaleString(), language)}
                </p>
                <p className="text-[11px] text-blue-100/80 mt-0.5 tabular-nums">
                  {fmtDigits(fees.length, language)}{' '}
                  {tx(language, 'fee receipts recorded', 'টি ফি রসিদ সংরক্ষিত')}
                </p>
              </div>

              {/* Total School Expenses */}
              <div className="rounded-xl bg-white/10 border border-white/15 p-3.5">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-rose-200">
                    {tx(language, 'Total School Expenses', 'মোট স্কুল খরচ')}
                  </span>
                  <TrendingDown className="w-4 h-4 text-rose-300 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold tracking-tight text-white tabular-nums">
                  ৳{fmtDigits(Math.round(totalSchoolExpenses).toLocaleString(), language)}
                </p>
                <p className="text-[11px] text-blue-100/80 mt-0.5 tabular-nums">
                  {tx(language, 'Salary', 'বেতন')}: ৳
                  {fmtDigits(Math.round(expenseBreakdown.teacherSalary).toLocaleString(), language)} ·{' '}
                  {tx(language, 'Voucher', 'ভাউচার')}: ৳
                  {fmtDigits(Math.round(expenseBreakdown.voucher).toLocaleString(), language)} ·{' '}
                  {tx(language, 'Rent', 'ভাড়া')}: ৳
                  {fmtDigits(Math.round(expenseBreakdown.schoolRent).toLocaleString(), language)}
                </p>
              </div>

              {/* Total Net Balance / নিট হিসাব */}
              <div
                className={`rounded-xl border p-3.5 ${
                  totalNetBalance >= 0
                    ? 'bg-emerald-500/20 border-emerald-300/40'
                    : 'bg-rose-500/25 border-rose-300/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold text-amber-200">
                    {tx(language, 'Total Net Balance / নিট হিসাব', 'মোট নিট হিসাব (Net Balance)')}
                  </span>
                  <Wallet className="w-4 h-4 text-amber-300 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold tracking-tight text-white tabular-nums">
                  {totalNetBalance < 0 ? '−' : ''}৳
                  {fmtDigits(Math.abs(Math.round(totalNetBalance)).toLocaleString(), language)}
                </p>
                <p className="text-[11px] text-white/85 mt-0.5">
                  {tx(language, 'Total Fee Collected − Total Expenses', 'মোট ফি আদায় − মোট স্কুল খরচ')}
                </p>
              </div>
            </div>
          </section>

          {/* 2. MAIN CATEGORY DROPDOWN ("Select Category") */}
          <section className="no-print bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0B3B8C] flex items-center justify-center shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <label
                    htmlFor="economic-category-select"
                    className="block text-sm font-bold text-slate-900"
                  >
                    {tx(language, 'Select Category', 'ক্যাটাগরি নির্বাচন করুন')}
                  </label>
                  <p className="text-xs text-slate-500">
                    {tx(
                      language,
                      'Choose Student Fee, Teacher Salary, School Expenses, or Left / Due Archive to open its dedicated page.',
                      'বিস্তারিত পেজ খুলতে শিক্ষার্থী ফি, শিক্ষক বেতন, স্কুল খরচ অথবা স্কুল ত্যাগ বকেয়া আর্কাইভ নির্বাচন করুন।'
                    )}
                  </p>
                </div>
              </div>

              <select
                id="economic-category-select"
                value={selectedCategory}
                onChange={(e) => {
                  const next = e.target.value as EconomicCategory;
                  setSelectedCategory(next);
                  setSelectedStudentId('');
                  setSelectedSalaryStaffId('');
                  setLatestSalaryVoucher(null);
                  setExpenseType('');
                  setSalaryReturnTo('home');
                  userEditedSalaryFormRef.current = false;
                  setResignFormOpen(false);
                  setCollectingLeftStudentId(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="w-full sm:w-80 px-3.5 py-2.5 rounded-xl border-2 border-[#0B3B8C]/30 bg-blue-50/40 text-sm font-bold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
              >
                <option value="">
                  {tx(language, '-- Select Category --', '-- ক্যাটাগরি নির্বাচন করুন --')}
                </option>
                <option value="student_fee">
                  {tx(language, 'Student Fee', 'Student Fee (শিক্ষার্থী ফি)')}
                </option>
                <option value="teacher_salary">
                  {tx(language, 'Teacher Salary', 'Teacher Salary (শিক্ষক বেতন)')}
                </option>
                <option value="school_expenses">
                  {tx(language, 'School Expenses', 'School Expenses (স্কুল খরচ)')}
                </option>
                <option value="left_due_archive">
                  {tx(
                    language,
                    `Left / Due Archive (${leftArchiveStats.withUnpaidDue} unpaid / ${leftArchiveStats.totalLeft} left)`,
                    `Left / Due Archive (${fmtDigits(leftArchiveStats.withUnpaidDue, 'bn')} বকেয়া / ${fmtDigits(leftArchiveStats.totalLeft, 'bn')} জন)`
                  )}
                </option>
              </select>
            </div>
          </section>
        </>
      )}

      {/* =====================================================================
          3A. STUDENT FEE DEDICATED FULL-SCREEN PAGE (← Back to Economic Account)
         ===================================================================== */}
      {selectedCategory === 'student_fee' && !isStudentFeeDetailOpen && (
        <div className="no-print space-y-4">
          {/* Sticky Top Header */}
          <header className="sticky top-0 z-20 bg-white border border-[#DCE3EE] rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBackToEconomicHome}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                {tx(language, 'Back', 'পিছনে')}
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                  {tx(language, 'Student Fee', 'শিক্ষার্থী ফি (Student Fee)')}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব')}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              <select
                aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                value={selectedEduYear}
                onChange={(e) => {
                  const yr = e.target.value;
                  setSelectedEduYear(yr);
                  setFeeTypeSelect(
                    Number(yr) <= 2026 ? 'Added Due Payment' : 'Monthly Tuition Fee'
                  );
                  setFeeMonthLabel(
                    Number(yr) <= 2026 ? `${yr} Due` : getCurrentMonthLabel(yr)
                  );
                }}
                className="px-2.5 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs sm:text-sm font-bold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
              >
                {educationYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {fmtDigits(yr, language)}
                  </option>
                ))}
              </select>
            </div>
          </header>

          {/* A. Collection Summary Cards (Top) */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Daily Collection */}
            <div className="bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">
                  {tx(language, 'Daily Collection', 'দৈনিক আদায় (Daily Collection)')}
                </span>
                <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                  {formatDateDMY(studentFeeCollectionStats.todayISO, language)}
                </span>
              </div>
              <p className="text-2xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">
                ৳{fmtDigits(Math.round(studentFeeCollectionStats.daily).toLocaleString(), language)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {fmtDigits(studentFeeCollectionStats.dailyCount, language)}{' '}
                {tx(language, 'receipt(s) collected today', 'টি রসিদ আজ আদায় হয়েছে')}
              </p>
            </div>

            {/* Monthly Collection */}
            <div className="bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">
                  {tx(language, 'Monthly Collection', 'মাসিক আদায় (Monthly Collection)')}
                </span>
                <span className="text-[11px] font-semibold text-[#0B3B8C] tabular-nums">
                  {formatYYYYMM(studentFeeCollectionStats.monthISO, language)}
                </span>
              </div>
              <p className="text-2xl font-extrabold text-[#0B3B8C] mt-1.5 tabular-nums">
                ৳{fmtDigits(Math.round(studentFeeCollectionStats.monthly).toLocaleString(), language)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {fmtDigits(studentFeeCollectionStats.monthlyCount, language)}{' '}
                {tx(language, 'receipt(s) this month', 'টি রসিদ চলতি মাসে আদায় হয়েছে')}
              </p>
            </div>

            {/* Yearly Collection */}
            <div className="bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600">
                  {tx(language, 'Yearly Collection', 'বাৎসরিক আদায় (Yearly Collection)')}
                </span>
                <span className="text-[11px] font-semibold text-slate-700 tabular-nums">
                  {tx(language, 'Year', 'শিক্ষাবর্ষ')} {fmtDigits(selectedEduYear, language)}
                </span>
              </div>
              <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                ৳{fmtDigits(Math.round(studentFeeCollectionStats.yearly).toLocaleString(), language)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                {fmtDigits(studentFeeCollectionStats.yearlyCount, language)}{' '}
                {tx(
                  language,
                  `receipt(s) in Education Year ${selectedEduYear}`,
                  `টি রসিদ ${fmtDigits(selectedEduYear, 'bn')} শিক্ষাবর্ষে আদায় হয়েছে`
                )}
              </p>
            </div>
          </section>

          {/* January 2027+ Automatic Carry-Forward 4-Part Financial Breakdown */}
          {Number(selectedEduYear) >= 2027 && (
            <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wide text-[#0B3B8C]">
                  {tx(
                    language,
                    `${selectedEduYear} Student Fee Financial Breakdown`,
                    `${fmtDigits(selectedEduYear, 'bn')} শিক্ষাবর্ষের শিক্ষার্থী ফি সারসংক্ষেপ`
                  )}
                </h2>
                {classWiseDueSummary.totalCarried2026Due > 0 && (
                  <span className="text-xs font-extrabold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-lg tabular-nums">
                    Due 2026: ৳{fmtDigits(classWiseDueSummary.totalCarried2026Due.toLocaleString(), language)}
                  </span>
                )}
              </div>
              <div
                className={`grid gap-2.5 ${
                  classWiseDueSummary.totalCarried2026Due > 0
                    ? 'grid-cols-2 lg:grid-cols-4'
                    : 'grid-cols-1 sm:grid-cols-3'
                }`}
              >
                {classWiseDueSummary.totalCarried2026Due > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                    <p className="text-[11px] font-bold text-amber-900">
                      {tx(language, 'Previous Due (Due 2026)', 'পূর্ববর্তী বকেয়া (Due 2026)')}
                    </p>
                    <p className="text-lg sm:text-xl font-extrabold text-amber-900 mt-0.5 tabular-nums">
                      Due 2026: ৳{fmtDigits(classWiseDueSummary.totalCarried2026Due.toLocaleString(), language)}
                    </p>
                    <p className="text-[10.5px] text-amber-800/80 mt-0.5">
                      {tx(language, 'Carried forward from 2026', '২০২৬ থেকে জের আনা হয়েছে')}
                    </p>
                  </div>
                )}
                <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3">
                  <p className="text-[11px] font-bold text-[#0B3B8C]">
                    {tx(
                      language,
                      `Yearly Total Fee (${selectedEduYear})`,
                      `বাৎসরিক মোট ফি (${fmtDigits(selectedEduYear, 'bn')})`
                    )}
                  </p>
                  <p className="text-lg sm:text-xl font-extrabold text-[#0B3B8C] mt-0.5 tabular-nums">
                    ৳{fmtDigits(classWiseDueSummary.totalYearlyFee.toLocaleString(), language)}
                  </p>
                  <p className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
                    {fmtDigits(classWiseDueSummary.totalEnrolledStudents, language)}{' '}
                    {tx(language, 'enrolled student(s)', 'জন শিক্ষার্থী')}
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                  <p className="text-[11px] font-bold text-emerald-800">
                    {tx(language, 'Total Paid (মোট প্রদানকৃত)', 'মোট প্রদানকৃত')}
                  </p>
                  <p className="text-lg sm:text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                    ৳{fmtDigits(classWiseDueSummary.totalPaidAll.toLocaleString(), language)}
                  </p>
                  <p className="text-[10.5px] text-emerald-700/80 mt-0.5">
                    {tx(language, 'Paid to date', 'এ পর্যন্ত মোট জমা')}
                  </p>
                </div>
                <div
                  className={`rounded-xl border p-3 ${
                    classWiseDueSummary.totalOverallDue > 0
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <p
                    className={`text-[11px] font-bold ${
                      classWiseDueSummary.totalOverallDue > 0 ? 'text-rose-800' : 'text-emerald-800'
                    }`}
                  >
                    {tx(language, 'Net Remaining Due (মোট বকেয়া)', 'মোট বকেয়া')}
                  </p>
                  <p
                    className={`text-lg sm:text-xl font-extrabold mt-0.5 tabular-nums ${
                      classWiseDueSummary.totalOverallDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {classWiseDueSummary.totalOverallDue > 0
                      ? `৳${fmtDigits(classWiseDueSummary.totalOverallDue.toLocaleString(), language)}`
                      : tx(language, 'Paid / Clear (৳0)', 'পরিশোধিত (৳০)')}
                  </p>
                  <p className="text-[10.5px] text-slate-600 mt-0.5">
                    {classWiseDueSummary.totalCarried2026Due > 0
                      ? tx(language, '(Due 2026 + Yearly Fee) − Paid', '(বকেয়া ২০২৬ + বার্ষিক ফি) − প্রদান')
                      : tx(language, 'Yearly Fee − Total Paid', 'বাৎসরিক ফি − মোট প্রদানকৃত')}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* B. Class-Wise Due Summary Card (Right Below Collection Cards) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] shadow-xs overflow-x-hidden overflow-y-visible">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {tx(
                    language,
                    `Class-Wise Pending Due Summary (${selectedEduYear})`,
                    `শ্রেণিভিত্তিক বকেয়া সারসংক্ষেপ (${fmtDigits(selectedEduYear, 'bn')})`
                  )}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {Number(selectedEduYear) <= 2026
                    ? tx(
                        language,
                        '2026 displays pending balances from manually added due entries. Tap any class to filter students.',
                        '২০২৬ সালে হাতে যোগ করা বকেয়া এন্ট্রির হিসাব প্রদর্শিত হচ্ছে। শিক্ষার্থী ফিল্টার করতে যেকোনো শ্রেণিতে ক্লিক করুন।'
                      )
                    : tx(
                        language,
                        `Cumulative pending dues through December ${selectedEduYear}. Tap any class to filter students.`,
                        `${fmtDigits(selectedEduYear, 'bn')} সালের ডিসেম্বর পর্যন্ত শ্রেণিভিত্তিক বকেয়া। ফিল্টার করতে যেকোনো শ্রেণিতে ক্লিক করুন।`
                      )}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-[11px] font-semibold text-slate-500">
                  {selectedEduYear === '2026' && classWiseDueSummary.totalOverallDue > 0
                    ? tx(language, 'Total School Due 2026', 'স্কুলের মোট বকেয়া ২০২৬')
                    : tx(language, 'Total School Pending Due', 'স্কুলের মোট বকেয়া')}
                </p>
                <p
                  className={`text-lg sm:text-xl font-extrabold tabular-nums ${
                    classWiseDueSummary.totalOverallDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {selectedEduYear === '2026' && classWiseDueSummary.totalOverallDue > 0
                    ? `Due 2026: ৳${fmtDigits(classWiseDueSummary.totalOverallDue.toLocaleString(), language)}`
                    : `৳${fmtDigits(classWiseDueSummary.totalOverallDue.toLocaleString(), language)}`}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                    <th className="py-2.5 px-4 text-left">{tx(language, 'Class', 'শ্রেণি')}</th>
                    <th className="py-2.5 px-4 text-right tabular-nums">
                      {tx(language, 'Students', 'শিক্ষার্থী')}
                    </th>
                    <th className="py-2.5 px-4 text-right tabular-nums">
                      {tx(language, 'With Due', 'বকেয়াসহ')}
                    </th>
                    <th className="py-2.5 px-4 text-right tabular-nums">
                      {tx(language, 'Pending Due (৳)', 'মোট বকেয়া (৳)')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classWiseDueSummary.rows.map((row) => {
                    const isClassActive = selectedClass === row.className;
                    return (
                      <tr
                        key={row.className}
                        onClick={() =>
                          setSelectedClass((prev) => (prev === row.className ? 'All' : row.className))
                        }
                        className={`cursor-pointer transition-colors ${
                          isClassActive ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-bold text-slate-900">
                          <span className="inline-flex items-center gap-2">
                            <span>{localizeClassName(row.className, language)}</span>
                            {isClassActive && (
                              <span className="text-[11px] font-semibold text-[#0B3B8C]">
                                · {tx(language, 'Filtered', 'ফিল্টারকৃত')}
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-600 tabular-nums">
                          {fmtDigits(row.studentCount, language)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-600 tabular-nums">
                          {fmtDigits(row.dueStudentCount, language)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-extrabold tabular-nums ${
                            row.totalDue > 0 ? 'text-rose-700' : 'text-slate-500'
                          }`}
                        >
                          ৳{fmtDigits(row.totalDue.toLocaleString(), language)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-extrabold text-slate-900">
                    <td className="py-3 px-4">
                      {tx(language, 'Total Overall School Due', 'সর্বমোট স্কুল বকেয়া')}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      {fmtDigits(classWiseDueSummary.totalEnrolledStudents, language)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      {fmtDigits(classWiseDueSummary.totalStudentsWithDue, language)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right text-base tabular-nums ${
                        classWiseDueSummary.totalOverallDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      ৳{fmtDigits(classWiseDueSummary.totalOverallDue.toLocaleString(), language)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* C. Filter & Student List (Below Class-Wise Due Summary) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              {/* Education Year */}
              <div className="sm:col-span-3">
                <label
                  htmlFor="sf-edu-year-select"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  {tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                </label>
                <select
                  id="sf-edu-year-select"
                  value={selectedEduYear}
                  onChange={(e) => {
                    const yr = e.target.value;
                    setSelectedEduYear(yr);
                    setFeeMonthLabel(getCurrentMonthLabel(yr));
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                >
                  {educationYearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {fmtDigits(yr, language)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Class Dropdown */}
              <div className="sm:col-span-3">
                <label
                  htmlFor="sf-class-select"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  {tx(language, 'Class', 'শ্রেণি')}
                </label>
                <select
                  id="sf-class-select"
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                >
                  <option value="All">{tx(language, 'All Classes', 'সকল শ্রেণি')}</option>
                  {CLASS_LIST.map((cls) => (
                    <option key={cls} value={cls}>
                      {localizeClassName(cls, language)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Search Student Name */}
              <div className="sm:col-span-6">
                <label
                  htmlFor="sf-student-search"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  {tx(language, 'Search Student Name', 'শিক্ষার্থীর নাম খুঁজুন')}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="sf-student-search"
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder=""
                    className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
                  {studentSearch && (
                    <button
                      type="button"
                      onClick={() => setStudentSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Clear search"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Matching Students List */}
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  {tx(language, 'Students', 'শিক্ষার্থী তালিকা')} ·{' '}
                  {selectedClass === 'All'
                    ? tx(language, 'All Classes', 'সকল শ্রেণি')
                    : localizeClassName(selectedClass, language)}{' '}
                  · {fmtDigits(selectedEduYear, language)} ({fmtDigits(filteredStudents.length, language)})
                </span>
                {selectedClass !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setSelectedClass('All')}
                    className="text-xs font-bold text-[#0B3B8C] hover:underline"
                  >
                    {tx(language, 'Show All Classes', 'সকল শ্রেণি দেখুন')}
                  </button>
                )}
              </div>

              {filteredStudents.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  {tx(
                    language,
                    `No students found for Education Year ${selectedEduYear} in this filter.`,
                    `${fmtDigits(selectedEduYear, 'bn')} শিক্ষাবর্ষে এই ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।`
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                  {filteredStudents.slice(0, visibleStudentsCount).map((stu) => {
                    const quickSummary =
                      studentSummaryMap.get(stu.id) ||
                      calculateStudentFeeSummary(stu, fees, settings, selectedEduYear);
                    return (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => handleOpenStudentFeePage(stu.id)}
                        className="w-full text-left px-3.5 sm:px-4 py-3 bg-white hover:bg-blue-50/40 transition-colors flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {stu.fullName}
                            {stu.fullNameBn ? (
                              <span className="font-medium text-slate-500 ml-1.5 text-xs">
                                ({stu.fullNameBn})
                              </span>
                            ) : null}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {localizeClassName(stu.className, language)} ·{' '}
                            {tx(language, 'Roll', 'রোল')}{' '}
                            {stu.rollNumber ? fmtDigits(stu.rollNumber, language) : '—'}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            {Number(selectedEduYear) >= 2027 &&
                              quickSummary.carriedForward2026Due > 0 && (
                                <span className="block text-[10.5px] font-extrabold text-amber-800 tabular-nums whitespace-nowrap">
                                  Due 2026: ৳
                                  {fmtDigits(
                                    Math.round(quickSummary.carriedForward2026Due).toLocaleString(),
                                    language
                                  )}
                                </span>
                              )}
                            <span
                              className={`text-xs font-extrabold tabular-nums whitespace-nowrap ${
                                quickSummary.balanceStatus === 'due'
                                  ? 'text-rose-700'
                                  : quickSummary.balanceStatus === 'advance'
                                    ? 'text-blue-700'
                                    : quickSummary.balanceStatus === 'no_due_added'
                                      ? 'text-slate-500'
                                      : quickSummary.balanceStatus === 'not_set'
                                        ? 'text-amber-800'
                                        : 'text-emerald-700'
                              }`}
                            >
                              {quickSummary.balanceStatus === 'due'
                                ? selectedEduYear === '2026'
                                  ? `Due 2026: ৳${fmtDigits(
                                      Math.round(quickSummary.accruedDueAmount).toLocaleString(),
                                      language
                                    )}`
                                  : `${tx(language, 'Due', 'বাকি')}: ৳${fmtDigits(
                                      Math.round(quickSummary.accruedDueAmount).toLocaleString(),
                                      language
                                    )}`
                                : quickSummary.balanceStatus === 'advance'
                                  ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                                      Math.round(quickSummary.advanceAmount).toLocaleString(),
                                      language
                                    )}`
                                  : quickSummary.balanceStatus === 'no_due_added'
                                    ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                                    : quickSummary.balanceStatus === 'not_set'
                                      ? tx(language, 'Fee Not Added', 'ফি নির্ধারিত নয়')
                                      : tx(language, 'Paid / Clear', 'পরিশোধিত (ক্লিয়ার)')}
                            </span>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </div>
                      </button>
                    );
                  })}
                  {filteredStudents.length > visibleStudentsCount && (
                    <div className="p-3 bg-slate-50 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setVisibleStudentsCount((prev) => prev + 25)}
                        className="min-h-[38px] px-5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-[#0B3B8C]"
                      >
                        {tx(
                          language,
                          `Load More (${filteredStudents.length - visibleStudentsCount} remaining)`,
                          `আরও দেখুন (${fmtDigits(filteredStudents.length - visibleStudentsCount, language)} জন বাকি)`
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* All Money Receipts / Fee Transaction History */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {tx(language, 'Money Receipt / Fee History', 'মানি রসিদ ও ফি লেনদেনের ইতিহাস')} (
                  {fmtDigits(filteredAllReceipts.length, language)})
                </h3>
                <p className="text-xs text-slate-500">
                  {isStrictAdmin
                    ? tx(
                        language,
                        'View and print saved Money Receipts. Review & approve Headteacher deletion requests from Notifications.',
                        'সংরক্ষিত মানি রসিদ দেখুন ও প্রিন্ট করুন। প্রধান শিক্ষকের ডিলিট অনুরোধ নোটিফিকেশন থেকে অনুমোদন করুন।'
                      )
                    : tx(
                        language,
                        'Request editing or deleting any saved Money Receipt — Admin Approval is required before deletion.',
                        'সংরক্ষিত মানি রসিদ এডিট বা ডিলিট অনুরোধ পাঠান — ডিলিট কার্যকর হতে অ্যাডমিনের অনুমোদন আবশ্যক।'
                      )}
                </p>
              </div>
              <div className="w-full sm:w-64">
                <label
                  htmlFor="sf-receipt-history-search"
                  className="block text-[11px] font-bold text-slate-600 mb-1"
                >
                  {tx(language, 'Search Receipts', 'রসিদ খুঁজুন')}
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="sf-receipt-history-search"
                    type="text"
                    value={receiptHistorySearch}
                    onChange={(e) => setReceiptHistorySearch(e.target.value)}
                    placeholder=""
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
                </div>
              </div>
            </div>

            {filteredAllReceipts.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                {tx(language, 'No fee receipts recorded yet.', 'এখনো কোনো মানি রসিদ সংরক্ষণ করা হয়নি।')}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {filteredAllReceipts.slice(0, visibleReceiptsCount).map((r) => {
                  const pendingReqType = pendingReceiptApprovals.get(r.id);
                  return (
                    <div
                      key={r.id}
                      className="p-3 sm:px-4 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-extrabold text-[#0B3B8C] tabular-nums">
                            {r.receiptNo}
                          </span>
                          <span className="text-slate-300">·</span>
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {r.studentName}
                          </p>
                          <span className="text-[11px] font-semibold text-slate-500">
                            ({localizeClassName(r.className, language)})
                          </span>
                          {pendingReqType && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800">
                              · <Clock className="w-3 h-3" />
                              {pendingReqType === 'DELETE_FEE_RECEIPT'
                                ? tx(language, 'Delete Pending Admin', 'ডিলিট অনুমোদন অপেক্ষমাণ')
                                : tx(language, 'Edit Pending Admin', 'এডিট অনুমোদন অপেক্ষমাণ')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600">
                          <span className="font-semibold text-slate-800">{r.feeType}</span>
                          {r.month ? ` · ${r.month}` : ''} · {formatDateDMY(r.createdAt, language)}{' '}
                          · {r.paymentMethod}
                          {r.collectedByName
                            ? ` · ${tx(language, 'Collected By', 'সংগ্রহকারী')}: ${r.collectedByName}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 shrink-0">
                        <span className="text-sm font-extrabold text-emerald-700 mr-1.5 tabular-nums">
                          ৳{fmtDigits(Math.round(Number(r.amount) || 0).toLocaleString(), language)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyReceiptRecord(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] whitespace-nowrap"
                        >
                          {copiedReceiptKey === r.id ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedReceiptKey === r.id
                            ? tx(language, 'Receipt Copied!', 'কপি হয়েছে!')
                            : tx(language, 'Copy Receipt', 'কপি')}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingReceiptId === r.id}
                          onClick={() => void handleDownloadReceiptRecordPdf(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 font-bold text-[11px] whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          {downloadingReceiptId === r.id
                            ? tx(language, 'PDF...', 'তৈরি হচ্ছে...')
                            : tx(language, 'Download PDF', 'ডাউনলোড PDF')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOpenPastReceipt(r)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] font-bold text-[11px] whitespace-nowrap"
                        >
                          {tx(language, 'View', 'দেখুন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditReceiptModal(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px] whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          {tx(language, 'Edit', 'এডিট')}
                        </button>
                        {canRequestDelete && pendingReqType !== 'DELETE_FEE_RECEIPT' && (
                          <button
                            type="button"
                            onClick={() => setPendingReceiptConfirm({ mode: 'delete', receipt: r })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3" />
                            {tx(language, 'Delete', 'ডিলিট')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {filteredAllReceipts.length > visibleReceiptsCount && (
                  <div className="p-3 bg-slate-50 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleReceiptsCount((prev) => prev + 25)}
                      className="min-h-[38px] px-5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-[#0B3B8C]"
                    >
                      {tx(
                        language,
                        `Load More (${filteredAllReceipts.length - visibleReceiptsCount} remaining)`,
                        `আরও দেখুন (${fmtDigits(filteredAllReceipts.length - visibleReceiptsCount, language)} টি বাকি)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          3B. DEDICATED FULL-SCREEN STUDENT FEE ACCOUNT PAGE (← Back to Student Fee)
         ===================================================================== */}
      {isStudentFeeDetailOpen && selectedStudent && selectedStudentSummary && (
        <div className="no-print space-y-4 pb-28">
          {/* Sticky Top Header */}
          <header className="sticky top-0 z-20 bg-white border border-[#DCE3EE] rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBackToStudentFeeDashboard}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                {tx(language, 'Back to Student Fee', 'ফিরে যান')}
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                  {selectedStudent.fullName}
                </h2>
                <p className="text-[11px] text-slate-500 truncate tabular-nums">
                  {localizeClassName(selectedStudent.className, language)} ·{' '}
                  {tx(language, 'Roll', 'রোল')}{' '}
                  {selectedStudent.rollNumber ? fmtDigits(selectedStudent.rollNumber, language) : '—'}
                </p>
              </div>
            </div>

            <div className="shrink-0">
              <select
                aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                value={selectedEduYear}
                onChange={(e) => {
                  const yr = e.target.value;
                  userEditedFeeFormRef.current = false;
                  setSelectedEduYear(yr);
                  setFeeTypeSelect(
                    Number(yr) <= 2026 ? `Due Payment (${yr})` : 'Monthly Tuition Fee'
                  );
                  setFeeMonthLabel(
                    Number(yr) <= 2026 ? `${yr} Due` : getCurrentMonthLabel(yr)
                  );
                  if (selectedStudent) {
                    const yrSummary = calculateStudentFeeSummary(selectedStudent, fees, settings, yr);
                    const yrDue = Math.max(0, Math.round(yrSummary.accruedDueAmount));
                    setPayableAmountInput(yrDue > 0 ? String(yrDue) : '');
                    setDiscountAmountInput('');
                    setCollectedAmountInput(yrDue > 0 ? String(yrDue) : '');
                  }
                }}
                className="px-2.5 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs sm:text-sm font-bold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
              >
                {educationYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {fmtDigits(yr, language)}
                  </option>
                ))}
              </select>
            </div>
          </header>

          {/* Student Fee Summary & Balance Card */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-[#0B3B8C] text-white font-extrabold text-base flex items-center justify-center shrink-0 overflow-hidden">
                  {selectedStudent.avatarUrl ? (
                    <img
                      src={selectedStudent.avatarUrl}
                      alt={selectedStudent.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    selectedStudent.fullName.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight truncate">
                    {selectedStudent.fullName}
                    {selectedStudent.fullNameBn ? (
                      <span className="text-sm font-semibold text-slate-500 ml-1.5">
                        ({selectedStudent.fullNameBn})
                      </span>
                    ) : null}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    {localizeClassName(selectedStudent.className, language)} ·{' '}
                    {tx(language, 'Roll', 'রোল')}:{' '}
                    {selectedStudent.rollNumber
                      ? fmtDigits(selectedStudent.rollNumber, language)
                      : '—'}{' '}
                    · {tx(language, 'Year', 'শিক্ষাবর্ষ')}: {fmtDigits(selectedEduYear, language)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  openEntityProfile({ kind: 'student', studentId: selectedStudent.id })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                {tx(language, 'View Profile', 'প্রোফাইল দেখুন')}
              </button>
            </div>

            {/* 4-Card Summary (2026 Manual Due Only | 2027+ 4-Part Carry-Forward Breakdown) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {!selectedStudentSummary.isManualDueOnlyYear &&
              selectedStudentSummary.carriedForward2026Due > 0 ? (
                <div className="rounded-xl border bg-amber-50 border-amber-300 p-3 text-center">
                  <p className="text-[11px] font-bold text-amber-900">
                    {tx(language, 'Previous Due (Due 2026)', 'পূর্ববর্তী বকেয়া (Due 2026)')}
                  </p>
                  <p className="text-base sm:text-lg font-extrabold text-amber-900 mt-0.5 tabular-nums">
                    Due 2026: ৳
                    {fmtDigits(
                      Math.round(selectedStudentSummary.carriedForward2026Due).toLocaleString(),
                      language
                    )}
                  </p>
                  <p className="text-[10px] text-amber-800/90 mt-0.5">
                    {tx(language, 'Carried forward from 2026', '২০২৬ থেকে জের আনা হয়েছে')}
                  </p>
                </div>
              ) : (
                <div
                  className={`rounded-xl border p-3 text-center ${
                    selectedStudentSummary.isManualDueOnlyYear
                      ? 'bg-slate-50 border-slate-200'
                      : selectedStudentSummary.isMonthlyFeeConfigured
                        ? 'bg-blue-50/70 border-blue-200'
                        : 'bg-amber-50/80 border-amber-200'
                  }`}
                >
                  <p className="text-[11px] font-semibold text-slate-600">
                    {selectedStudentSummary.isManualDueOnlyYear
                      ? tx(language, `${selectedEduYear} Fee Mode`, `${fmtDigits(selectedEduYear, 'bn')} ফি মোড`)
                      : tx(language, 'Monthly Fee Rate', 'মাসিক বেতন হার')}
                  </p>
                  {selectedStudentSummary.isManualDueOnlyYear ? (
                    <p className="text-sm sm:text-base font-extrabold text-slate-800 mt-1">
                      {tx(language, 'Manual Due Only', 'শুধু যোগকৃত বকেয়া')}
                    </p>
                  ) : selectedStudentSummary.isMonthlyFeeConfigured ? (
                    <p className="text-base sm:text-lg font-extrabold text-[#0B3B8C] mt-0.5 tabular-nums">
                      ৳{fmtDigits(Math.round(selectedStudentSummary.applicableMonthlyFee).toLocaleString(), language)}
                      <span className="text-[11px] font-semibold text-slate-500">
                        /{tx(language, 'mo', 'মাস')}
                      </span>
                    </p>
                  ) : (
                    <p className="text-sm sm:text-base font-extrabold text-amber-800 mt-1">
                      {tx(language, 'Not Set', 'নির্ধারিত নয়')}
                    </p>
                  )}
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {selectedStudentSummary.isManualDueOnlyYear
                      ? tx(language, 'Auto monthly starts Jan 2027', 'স্বয়ংক্রিয় মাসিক শুরু জানু ২০২৭')
                      : selectedStudentSummary.isMonthlyFeeConfigured
                        ? tx(
                            language,
                            `${fmtDigits(selectedStudentSummary.billableMonthsInYear, language)} mo (Jan – Dec)`,
                            `${fmtDigits(selectedStudentSummary.billableMonthsInYear, 'bn')} মাস (জানু – ডিসে)`
                          )
                        : tx(language, 'Pending fee setup', 'ফি সেটআপ বাকি')}
                  </p>
                </div>
              )}

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                <p className="text-[11px] font-semibold text-slate-600">
                  {selectedStudentSummary.isManualDueOnlyYear
                    ? tx(language, 'Total Payable (Added Dues)', 'মোট প্রদেয় (যোগকৃত বকেয়া)')
                    : tx(
                        language,
                        `Yearly Total Fee (${selectedEduYear})`,
                        `বাৎসরিক মোট ফি (${fmtDigits(selectedEduYear, 'bn')})`
                      )}
                </p>
                <p className="text-base sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                  ৳
                  {fmtDigits(
                    Math.round(
                      selectedStudentSummary.isManualDueOnlyYear
                        ? selectedStudentSummary.accruedPayable
                        : selectedStudentSummary.currentYearFeeTotal
                    ).toLocaleString(),
                    language
                  )}
                </p>
                {selectedStudentSummary.isManualDueOnlyYear ? (
                  <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {tx(
                      language,
                      `${fmtDigits(selectedStudentSummary.extraDueRows.length, language)} added due entry(s)`,
                      `${fmtDigits(selectedStudentSummary.extraDueRows.length, 'bn')}টি বকেয়া এন্ট্রি`
                    )}
                  </p>
                ) : selectedStudentSummary.carriedForward2026Due > 0 ? (
                  <p className="text-[10px] text-slate-600 font-semibold mt-0.5 tabular-nums">
                    {tx(language, 'Total incl. 2026:', '২০২৬ সহ মোট:')} ৳
                    {fmtDigits(Math.round(selectedStudentSummary.yearlyTotal).toLocaleString(), language)}
                  </p>
                ) : selectedStudentSummary.extraDuesTotal > 0 ? (
                  <p className="text-[10px] text-amber-700 font-semibold mt-0.5 tabular-nums">
                    {tx(language, 'Incl. Added Due', 'যোগকৃত বকেয়াসহ')} ৳
                    {fmtDigits(Math.round(selectedStudentSummary.extraDuesTotal).toLocaleString(), language)}
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {selectedStudentSummary.isMonthlyFeeConfigured
                      ? `৳${fmtDigits(Math.round(selectedStudentSummary.applicableMonthlyFee).toLocaleString(), language)}/${tx(language, 'mo', 'মাস')} · ${fmtDigits(selectedStudentSummary.billableMonthsInYear, language)} ${tx(language, 'mo', 'মাস')}`
                      : tx(
                          language,
                          `Jan – Dec ${selectedEduYear}`,
                          `জানু – ডিসে ${fmtDigits(selectedEduYear, 'bn')}`
                        )}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-center">
                <p className="text-[11px] font-semibold text-emerald-700">
                  {tx(language, 'Total Paid (মোট প্রদানকৃত)', 'মোট প্রদানকৃত')}
                </p>
                <p className="text-base sm:text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                  ৳{fmtDigits(Math.round(selectedStudentSummary.totalPaid).toLocaleString(), language)}
                </p>
                <p className="text-[10px] text-emerald-700/80 mt-0.5 tabular-nums">
                  {tx(
                    language,
                    `${fmtDigits(selectedStudentSummary.receiptCount, language)} receipt(s)`,
                    `${fmtDigits(selectedStudentSummary.receiptCount, 'bn')}টি রসিদ`
                  )}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3 text-center ${
                  selectedStudentSummary.balanceStatus === 'due'
                    ? 'bg-rose-50 border-rose-200'
                    : selectedStudentSummary.balanceStatus === 'advance'
                      ? 'bg-blue-50 border-blue-200'
                      : selectedStudentSummary.balanceStatus === 'no_due_added'
                        ? 'bg-slate-50 border-slate-200'
                        : selectedStudentSummary.balanceStatus === 'not_set'
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <p
                  className={`text-[11px] font-semibold ${
                    selectedStudentSummary.balanceStatus === 'due'
                      ? 'text-rose-700'
                      : selectedStudentSummary.balanceStatus === 'advance'
                        ? 'text-blue-700'
                        : selectedStudentSummary.balanceStatus === 'no_due_added'
                          ? 'text-slate-600'
                          : selectedStudentSummary.balanceStatus === 'not_set'
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                  }`}
                >
                  {selectedStudentSummary.balanceStatus === 'advance'
                    ? tx(language, 'Advance Credit', 'অগ্রিম জমা')
                    : selectedStudentSummary.isManualDueOnlyYear &&
                        selectedStudentSummary.accruedDueAmount > 0
                      ? tx(language, 'Due 2026', 'বকেয়া ২০২৬ (Due 2026)')
                      : tx(language, 'Net Remaining Due (মোট বকেয়া)', 'মোট বকেয়া')}
                </p>
                <p
                  className={`text-base sm:text-xl font-extrabold mt-0.5 tabular-nums ${
                    selectedStudentSummary.balanceStatus === 'due'
                      ? 'text-rose-700'
                      : selectedStudentSummary.balanceStatus === 'advance'
                        ? 'text-blue-700'
                        : selectedStudentSummary.balanceStatus === 'no_due_added'
                          ? 'text-slate-600'
                          : selectedStudentSummary.balanceStatus === 'not_set'
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                  }`}
                >
                  {selectedStudentSummary.balanceStatus === 'not_set' ||
                  selectedStudentSummary.balanceStatus === 'no_due_added'
                    ? '—'
                    : selectedStudentSummary.balanceStatus === 'advance'
                      ? `৳${fmtDigits(Math.round(selectedStudentSummary.advanceAmount).toLocaleString(), language)}`
                      : selectedStudentSummary.balanceStatus === 'paid'
                        ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                        : selectedStudentSummary.isManualDueOnlyYear &&
                            selectedStudentSummary.accruedDueAmount > 0
                          ? `Due 2026: ৳${fmtDigits(Math.round(selectedStudentSummary.accruedDueAmount).toLocaleString(), language)}`
                          : `৳${fmtDigits(Math.round(selectedStudentSummary.accruedDueAmount).toLocaleString(), language)}`}
                </p>
                <p className="text-[10px] font-semibold mt-0.5 text-slate-600">
                  {selectedStudentSummary.balanceStatus === 'no_due_added'
                    ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                    : selectedStudentSummary.balanceStatus === 'not_set'
                      ? tx(language, 'Fee Not Added', 'ফি নির্ধারিত নয়')
                      : selectedStudentSummary.balanceStatus === 'paid'
                        ? tx(language, 'Paid / Clear (৳0)', 'পরিশোধিত (৳০)')
                        : selectedStudentSummary.balanceStatus === 'advance'
                          ? tx(language, 'Overpaid / Advance', 'অগ্রিম ব্যালেন্স')
                          : selectedStudentSummary.carriedForward2026Due > 0
                            ? tx(language, '(Due 2026 + Yearly Fee) − Paid', '(বকেয়া ২০২৬ + বার্ষিক ফি) − প্রদান')
                            : tx(language, 'Unpaid balance', 'বকেয়া রয়েছে')}
                </p>
              </div>
            </div>

            {/* Balance Status Banner */}
            <div
              className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                selectedStudentSummary.balanceStatus === 'due'
                  ? 'bg-rose-50/75 border-rose-200'
                  : selectedStudentSummary.balanceStatus === 'advance'
                    ? 'bg-blue-50/80 border-blue-200'
                    : selectedStudentSummary.balanceStatus === 'no_due_added'
                      ? 'bg-slate-50 border-slate-200'
                      : selectedStudentSummary.balanceStatus === 'not_set'
                        ? 'bg-amber-50/85 border-amber-200'
                        : 'bg-emerald-50/80 border-emerald-200'
              }`}
            >
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold text-slate-700">
                    {selectedStudentSummary.isManualDueOnlyYear
                      ? tx(
                          language,
                          `${selectedEduYear} Account Status (Manual Added Due Only)`,
                          `${fmtDigits(selectedEduYear, 'bn')} হিসাব অবস্থা (শুধু যোগকৃত বকেয়া)`
                        )
                      : tx(
                          language,
                          `Current Balance Status (Up to December · ${fmtDigits(selectedStudentSummary.elapsedMonths, language)} mo)`,
                          `বর্তমান হিসাব অবস্থা (ডিসেম্বর পর্যন্ত · ${fmtDigits(selectedStudentSummary.elapsedMonths, 'bn')} মাস)`
                        )}
                  </span>
                  <span
                    className={`text-xs font-extrabold tabular-nums ${
                      selectedStudentSummary.balanceStatus === 'due'
                        ? 'text-rose-700'
                        : selectedStudentSummary.balanceStatus === 'advance'
                          ? 'text-blue-700'
                          : selectedStudentSummary.balanceStatus === 'no_due_added'
                            ? 'text-slate-600'
                            : selectedStudentSummary.balanceStatus === 'not_set'
                              ? 'text-amber-800'
                              : 'text-emerald-700'
                    }`}
                  >
                    ·{' '}
                    {selectedStudentSummary.balanceStatus === 'due'
                      ? selectedEduYear === '2026'
                        ? `Due 2026: ৳${fmtDigits(
                            Math.round(selectedStudentSummary.accruedDueAmount).toLocaleString(),
                            language
                          )}`
                        : `${tx(language, 'Net Due', 'মোট বকেয়া')}: ৳${fmtDigits(
                            Math.round(selectedStudentSummary.accruedDueAmount).toLocaleString(),
                            language
                          )}`
                      : selectedStudentSummary.balanceStatus === 'advance'
                        ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                            Math.round(selectedStudentSummary.advanceAmount).toLocaleString(),
                            language
                          )}`
                        : selectedStudentSummary.balanceStatus === 'no_due_added'
                          ? tx(language, 'No Due Added', 'কোনো বকেয়া যোগ করা হয়নি')
                          : selectedStudentSummary.balanceStatus === 'not_set'
                            ? tx(language, 'Fee Not Added / Pending Setup', 'ফি নির্ধারিত নয় / সেটআপ বাকি')
                            : tx(language, 'Paid / Clear', 'পরিশোধিত (ক্লিয়ার)')}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  {selectedStudentSummary.balanceStatus === 'no_due_added'
                    ? tx(
                        language,
                        'Year 2026 uses manually added due fees only (no automatic monthly tuition). Use "Add Previous / Custom Due Fee (৳)" below to add a 2026 due entry.',
                        '২০২৬ শিক্ষাবর্ষে শুধুমাত্র হাতে যোগ করা বকেয়া ফি প্রযোজ্য (কোনো স্বয়ংক্রিয় মাসিক বেতন নেই)। ২০২৬ সালের বকেয়া যোগ করতে নিচের "বকেয়া ফি যোগ করুন" অপশন ব্যবহার করুন।'
                      )
                    : selectedStudentSummary.balanceStatus === 'not_set'
                      ? tx(
                          language,
                          'Monthly tuition fee has not been configured yet for this student or class. Set a class or custom monthly fee rate to begin tracking dues through December.',
                          'এই শিক্ষার্থী বা শ্রেণির মাসিক বেতন এখনো নির্ধারণ করা হয়নি। ডিসেম্বর পর্যন্ত বকেয়া হিসাব শুরু করতে মাসিক ফি নির্ধারণ করুন।'
                        )
                      : selectedStudentSummary.isManualDueOnlyYear
                        ? tx(
                            language,
                            'Calculated strictly from manually added 2026 due entries (automatic monthly tuition starts from January 2027).',
                            '২০২৬ সালের হাতে যোগ করা বকেয়া এন্ট্রি থেকে হিসাব করা হয়েছে (স্বয়ংক্রিয় মাসিক বেতন জানুয়ারি ২০২৭ থেকে শুরু হবে)।'
                          )
                        : selectedStudentSummary.carriedForward2026Due > 0
                          ? tx(
                              language,
                              `Includes Jan–Dec monthly tuition, applicable fees & ৳${selectedStudentSummary.carriedForward2026Due.toLocaleString()} carried forward from 2026.`,
                              `জানুয়ারি–ডিসেম্বর মাসিক বেতন, প্রযোজ্য ফি এবং ২০২৬ সালের বকেয়া জের ৳${fmtDigits(selectedStudentSummary.carriedForward2026Due.toLocaleString(), 'bn')} সহ হিসাব করা হয়েছে।`
                            )
                          : tx(
                              language,
                              'Calculated cumulatively across all billable months through December plus applicable exams, admission & other fees.',
                              'জানুয়ারি থেকে ডিসেম্বর পর্যন্ত সকল প্রযোজ্য মাসের বেতন ও অন্যান্য ফি মিলিয়ে স্বয়ংক্রিয়ভাবে হিসাব করা হয়েছে।'
                            )}
                </p>
              </div>
            </div>
          </section>

          {/* Add Previous / Custom Due Fee (৳) — Admin & Headteacher */}
          {(canCollectStudentFee || selectedStudentSummary.extraDueRows.length > 0) && (
            <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {tx(
                      language,
                      'Add Previous / Custom Due Fee (৳)',
                      'পূর্ববর্তী / কাস্টম বকেয়া ফি যোগ করুন (৳)'
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {selectedStudentSummary.extraDuesTotal > 0
                      ? tx(
                          language,
                          `Added (${selectedEduYear}): ৳${selectedStudentSummary.extraDuesTotal.toLocaleString()} · Paid: ৳${selectedStudentSummary.extraDuesPaid.toLocaleString()} · Remaining Due: ৳${selectedStudentSummary.extraDuesDue.toLocaleString()}`,
                          `যোগকৃত (${fmtDigits(selectedEduYear, 'bn')}): ৳${fmtDigits(selectedStudentSummary.extraDuesTotal.toLocaleString(), 'bn')} · পরিশোধ: ৳${fmtDigits(selectedStudentSummary.extraDuesPaid.toLocaleString(), 'bn')} · অবশিষ্ট বকেয়া: ৳${fmtDigits(selectedStudentSummary.extraDuesDue.toLocaleString(), 'bn')}`
                        )
                      : tx(
                          language,
                          `Saved under ${selectedStudent.fullName} for Education Year ${selectedEduYear} and added to Total Payable & Due Balance immediately.`,
                          `${selectedStudent.fullNameBn || selectedStudent.fullName}-এর ${fmtDigits(selectedEduYear, 'bn')} শিক্ষাবর্ষের হিসাবে স্থায়ীভাবে যুক্ত হবে এবং মোট প্রদেয় ও বকেয়ায় তাৎক্ষণিক যোগ হবে।`
                        )}
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {isStrictAdmin
                    ? tx(language, 'Admin & Headteacher Access', 'অ্যাডমিন ও প্রধান শিক্ষক অনুমতি')
                    : tx(language, 'Delete requires Admin Approval', 'ডিলিটে অ্যাডমিন অনুমোদন আবশ্যক')}
                </span>
              </div>

              {canCollectStudentFee && (
                <form
                  onSubmit={handleAddStudentCustomDue}
                  className="rounded-xl bg-rose-50/50 border border-rose-200/80 p-3.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <label
                        htmlFor="eco-custom-due-amount"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Due Amount (৳)', 'বকেয়া পরিমাণ (৳)')}
                      </label>
                      <input
                        id="eco-custom-due-amount"
                        type="number"
                        required
                        min={1}
                        max={1000000}
                        step="1"
                        inputMode="numeric"
                        placeholder=""
                        value={customDueAmount}
                        onChange={(e) => setCustomDueAmount(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums text-slate-900 focus:outline-none focus:border-rose-500"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label
                        htmlFor="eco-custom-due-note"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Reason / Note (Optional)', 'কারণ / বিবরণ (ঐচ্ছিক)')}
                      </label>
                      <input
                        id="eco-custom-due-note"
                        type="text"
                        maxLength={160}
                        placeholder=""
                        value={customDueNote}
                        onChange={(e) => setCustomDueNote(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-rose-500"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={savingCustomDue || !(Number(customDueAmount) > 0)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors whitespace-nowrap"
                      >
                        <PlusCircle className="w-4 h-4" />
                        {savingCustomDue
                          ? tx(language, 'Adding...', 'যোগ হচ্ছে...')
                          : tx(language, 'Add Due Fee', 'বকেয়া ফি যোগ করুন')}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Itemized Log of Added Due Entries */}
              {selectedStudentSummary.extraDueRows.length > 0 && (
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>
                      {tx(
                        language,
                        `Added Due Fee Log (${selectedEduYear})`,
                        `যোগকৃত বকেয়া ফি তালিকা (${fmtDigits(selectedEduYear, 'bn')})`
                      )}
                    </span>
                    <span className="tabular-nums">
                      {fmtDigits(selectedStudentSummary.extraDueRows.length, language)}{' '}
                      {tx(language, 'entry(s)', 'টি এন্ট্রি')}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {selectedStudentSummary.extraDueRows.map((row) => {
                      const isPendingDelete = pendingDueDeleteIds.has(row.id);
                      return (
                        <div
                          key={row.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900">{row.note}</span>
                              <span className="text-slate-300">·</span>
                              <span
                                className={`font-bold ${
                                  row.status === 'paid'
                                    ? 'text-emerald-700'
                                    : row.status === 'partial'
                                      ? 'text-amber-700'
                                      : 'text-rose-700'
                                }`}
                              >
                                {row.status === 'paid'
                                  ? tx(language, 'Paid', 'পরিশোধিত')
                                  : row.status === 'partial'
                                    ? tx(language, 'Partial', 'আংশিক')
                                    : tx(language, 'Due', 'বকেয়া')}
                              </span>
                              {isPendingDelete && (
                                <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                                  · <Clock className="w-3 h-3" />
                                  {tx(language, 'Pending Admin Approval', 'অ্যাডমিন অনুমোদনের অপেক্ষায়')}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {tx(language, 'Date:', 'তারিখ:')}{' '}
                              <span className="font-semibold text-slate-700">
                                {row.addedAt ? formatDateDMY(row.addedAt, language) : '—'}
                              </span>
                              {row.addedByName ? ` · ${row.addedByName}` : ''}
                              {row.paid > 0
                                ? ` · ${tx(language, 'Paid:', 'পরিশোধ:')} ৳${fmtDigits(row.paid.toLocaleString(), language)}`
                                : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right tabular-nums">
                              <p className="text-sm font-extrabold text-rose-700">
                                ৳{fmtDigits(row.amount.toLocaleString(), language)}
                              </p>
                              {row.due !== row.amount && (
                                <p className="text-[10px] font-semibold text-slate-500">
                                  {tx(language, 'Due:', 'বাকি:')}{' '}
                                  ৳{fmtDigits(row.due.toLocaleString(), language)}
                                </p>
                              )}
                            </div>
                            {canRequestDelete && (
                              <button
                                type="button"
                                disabled={isPendingDelete}
                                onClick={() =>
                                  setPendingDueDeleteConfirm({
                                    studentId: selectedStudent.id,
                                    studentName: selectedStudent.fullName,
                                    className: selectedStudent.className,
                                    dueId: row.id,
                                    amount: row.amount,
                                    note: row.note,
                                    educationYear: row.educationYear || selectedEduYear,
                                    addedAt: row.addedAt,
                                  })
                                }
                                title={tx(
                                  language,
                                  'Request Delete (Admin Approval Required)',
                                  'ডিলিট অনুরোধ পাঠান (অ্যাডমিন অনুমোদন আবশ্যক)'
                                )}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Collect Fee / Generate Money Receipt Form — Admin & Headteacher */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {tx(language, 'Fee Collection & Money Receipt', 'ফি আদায় ও মানি রসিদ তৈরি')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tx(
                    language,
                    'Collect fee payment and issue an official Money Receipt (Office Copy & Student Copy).',
                    'ফি আদায় সংরক্ষণ করুন এবং অফিস কপি ও শিক্ষার্থী কপিসহ মানি রসিদ তৈরি করুন।'
                  )}
                </p>
              </div>
              {canCollectStudentFee && selectedStudentSummary.accruedDueAmount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    userEditedFeeFormRef.current = false;
                    const dueVal = String(Math.round(selectedStudentSummary.accruedDueAmount));
                    setPayableAmountInput(dueVal);
                    setDiscountAmountInput('');
                    setCollectedAmountInput(dueVal);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] border border-blue-200 text-xs font-extrabold tabular-nums whitespace-nowrap"
                >
                  {tx(language, 'Fill Current Due', 'চলতি বকেয়া বসান')} (৳
                  {fmtDigits(
                    Math.round(selectedStudentSummary.accruedDueAmount).toLocaleString(),
                    language
                  )}
                  )
                </button>
              )}
            </div>

            {canCollectStudentFee ? (
              <form onSubmit={handleRequestFeeCollectionConfirm} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Fee Type / Purpose */}
                  <div>
                    <label
                      htmlFor="eco-fee-type-select"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Fee Type / Purpose', 'ফির ধরন / উদ্দেশ্য')} *
                    </label>
                    <select
                      id="eco-fee-type-select"
                      value={feeTypeSelect}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        setFeeTypeSelect(nextType);
                        if (nextType.toLowerCase().includes('due payment')) {
                          setFeeMonthLabel(`${selectedEduYear} Due`);
                        } else if (nextType === 'Monthly Tuition Fee') {
                          setFeeMonthLabel(getCurrentMonthLabel(selectedEduYear));
                        } else {
                          setFeeMonthLabel(`Session ${selectedEduYear}`);
                        }
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      {getFeeTypeOptions(selectedEduYear).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {language === 'bn' ? opt.labelBn : opt.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Month / Session */}
                  <div>
                    <label
                      htmlFor="eco-fee-month-select"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Month / Session', 'মাস / সেশন')} *
                    </label>
                    <select
                      id="eco-fee-month-select"
                      value={feeMonthLabel}
                      onChange={(e) => setFeeMonthLabel(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      <option value={`${selectedEduYear} Due`}>
                        {language === 'bn'
                          ? `${fmtDigits(selectedEduYear, 'bn')} বকেয়া (${selectedEduYear} Due)`
                          : `${selectedEduYear} Due`}
                      </option>
                      <option value={`Session ${selectedEduYear}`}>
                        {language === 'bn'
                          ? `সেশন ${fmtDigits(selectedEduYear, 'bn')}`
                          : `Session ${selectedEduYear}`}
                      </option>
                      {CALENDAR_MONTH_OPTIONS.map((m) => {
                        const val = `${m.en} ${selectedEduYear}`;
                        return (
                          <option key={m.index} value={val}>
                            {language === 'bn'
                              ? `${m.bn} ${fmtDigits(selectedEduYear, 'bn')}`
                              : val}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Payable Amount (৳) */}
                  <div>
                    <label
                      htmlFor="eco-payable-amount"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Payable Amount (৳)', 'প্রদেয় পরিমাণ (৳)')}
                    </label>
                    <input
                      id="eco-payable-amount"
                      type="number"
                      min={0}
                      max={1000000}
                      step="1"
                      inputMode="numeric"
                      value={payableAmountInput}
                      onChange={(e) => handlePayableAmountChange(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>

                  {/* Discount / Waiver (৳) (Optional) */}
                  <div>
                    <label
                      htmlFor="eco-discount-amount"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Discount / Waiver (৳) (Optional)', 'ছাড় / মওকুফ (৳) (ঐচ্ছিক)')}
                    </label>
                    <input
                      id="eco-discount-amount"
                      type="number"
                      min={0}
                      max={1000000}
                      step="1"
                      inputMode="numeric"
                      value={discountAmountInput}
                      onChange={(e) => handleDiscountAmountChange(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>

                  {/* Collected / Paid Amount (৳) */}
                  <div>
                    <label
                      htmlFor="eco-collected-amount"
                      className="block text-xs font-bold text-emerald-800 mb-1"
                    >
                      {tx(language, 'Collected / Paid Amount (৳)', 'আদায়কৃত / পরিশোধিত পরিমাণ (৳)')} *
                    </label>
                    <input
                      id="eco-collected-amount"
                      type="number"
                      required
                      min={1}
                      max={1000000}
                      step="1"
                      inputMode="numeric"
                      value={collectedAmountInput}
                      onChange={(e) => handleCollectedAmountChange(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-emerald-400 bg-emerald-50/30 text-sm font-extrabold tabular-nums text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Payment Method */}
                  <div>
                    <label
                      htmlFor="eco-payment-method"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                    </label>
                    <select
                      id="eco-payment-method"
                      value={feePaymentMethod}
                      onChange={(e) =>
                        setFeePaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                      }
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Note / Remarks */}
                  <div>
                    <label
                      htmlFor="eco-fee-note"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Note / Remarks (Optional)', 'মন্তব্য / নোট (ঐচ্ছিক)')}
                    </label>
                    <input
                      id="eco-fee-note"
                      type="text"
                      maxLength={200}
                      value={feeNote}
                      onChange={(e) => setFeeNote(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>
                </div>

                {/* Live Summary Row + Full-Width Stacked Primary Submit Button */}
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 sm:p-3.5 grid grid-cols-3 gap-2 sm:gap-4 items-center">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">
                        {tx(language, 'Total Payable', 'মোট প্রদেয়')}
                      </p>
                      <p className="text-sm sm:text-base font-extrabold text-slate-900 tabular-nums mt-0.5">
                        ৳{fmtDigits(effectiveSummaryPayable.toLocaleString(), language)}
                      </p>
                    </div>
                    <div className="border-l border-slate-200 pl-2.5 sm:pl-4">
                      <p className="text-[11px] font-semibold text-amber-700">
                        {tx(language, 'Discount', 'ছাড়')}
                      </p>
                      <p className="text-sm sm:text-base font-extrabold text-amber-800 tabular-nums mt-0.5">
                        ৳{fmtDigits(parsedDiscountAmount.toLocaleString(), language)}
                      </p>
                    </div>
                    <div className="border-l border-emerald-200 pl-2.5 sm:pl-4">
                      <p className="text-[11px] font-bold text-emerald-700">
                        {tx(language, 'Net Collected', 'নিট আদায়')}
                      </p>
                      <p className="text-base sm:text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
                        ৳{fmtDigits(parsedCollectedAmount.toLocaleString(), language)}
                      </p>
                    </div>
                  </div>

                  {selectedStudentSummary.accruedDueAmount > 0 && parsedCollectedAmount > 0 && (
                    <div className="flex items-center justify-between text-xs px-1 text-slate-600 tabular-nums">
                      <span>
                        {tx(language, 'Net Collected:', 'নিট আদায়:')}{' '}
                        <strong className="text-emerald-700">
                          ৳{fmtDigits(parsedCollectedAmount.toLocaleString(), language)}
                        </strong>
                      </span>
                      <span>
                        {tx(language, 'Est. Remaining Due:', 'সম্ভাব্য অবশিষ্ট বাকি:')}{' '}
                        <strong className="text-slate-900">
                          ৳
                          {fmtDigits(
                            Math.max(
                              0,
                              selectedStudentSummary.accruedDueAmount -
                                (parsedCollectedAmount + parsedDiscountAmount)
                            ).toLocaleString(),
                            language
                          )}
                        </strong>
                      </span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingFee || parsedCollectedAmount <= 0}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold text-sm sm:text-base shadow-sm transition-colors"
                  >
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    {savingFee
                      ? tx(language, 'Saving Payment...', 'সংরক্ষণ হচ্ছে...')
                      : tx(language, 'Collect Fee & Generate Receipt', 'ফি আদায় ও মানি রসিদ তৈরি করুন')}
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-extrabold text-amber-950">
                    {tx(
                      language,
                      'Fee Collection Restricted to Admin & Headteacher',
                      'ফি আদায় শুধুমাত্র অ্যাডমিন ও প্রধান শিক্ষকের জন্য সংরক্ষিত'
                    )}
                  </p>
                  <p className="text-xs text-amber-900/90">
                    {tx(
                      language,
                      'Only Admin and Headteacher accounts can record student fee collections and issue official Money Receipts.',
                      'শুধুমাত্র অ্যাডমিন ও প্রধান শিক্ষক শিক্ষার্থীর ফি আদায় ও মানি রসিদ তৈরি করতে পারবেন।'
                    )}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Prominent Newly Issued Money Receipt Card (Right Below Form) */}
          {latestIssuedReceipt && latestIssuedReceipt.studentId === selectedStudent.id && (
            <section
              ref={latestReceiptCardRef}
              className="bg-emerald-50/70 rounded-2xl border-2 border-emerald-400 p-4 sm:p-5 shadow-sm space-y-3.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-emerald-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                      {tx(language, 'Money Receipt Generated', 'মানি রসিদ তৈরি হয়েছে')} ·{' '}
                      <span className="tabular-nums">{latestIssuedReceipt.receiptNo}</span>
                    </p>
                    <p className="text-sm font-extrabold text-[#0B3B8C] leading-tight">
                      Council Collegiate School and College
                    </p>
                    <p className="text-[11px] font-semibold text-slate-600">
                      Council Bazar, Ranishankail, Thakurgaon | ESTD-2024
                    </p>
                  </div>
                </div>
                <div className="text-left sm:text-right text-[11px] font-bold text-slate-600 tabular-nums">
                  <p>
                    School Code: {settings.schoolCode || '491957'} · EMIS Code:{' '}
                    {settings.emisCode || '0070240143'}
                  </p>
                  <p className="text-slate-500 font-semibold">
                    {tx(language, 'Date:', 'তারিখ:')}{' '}
                    {formatDateDMY(latestIssuedReceipt.date, language)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Yearly Total Fee', 'বাৎসরিক মোট ফি')}
                  </span>
                  <span className="text-base font-extrabold text-slate-900 tabular-nums">
                    ৳
                    {fmtDigits(
                      Math.round(
                        latestIssuedReceipt.currentYearTotalFee ??
                          Math.max(
                            0,
                            latestIssuedReceipt.totalPayable -
                              (latestIssuedReceipt.carriedForward2026Due || 0)
                          )
                      ).toLocaleString(),
                      language
                    )}
                  </span>
                  {Number(latestIssuedReceipt.carriedForward2026Due) > 0 ? (
                    <span className="text-[10.5px] font-bold text-amber-800 block tabular-nums">
                      + Due 2026: ৳
                      {fmtDigits(
                        Math.round(Number(latestIssuedReceipt.carriedForward2026Due)).toLocaleString(),
                        language
                      )}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500 block truncate">
                      {latestIssuedReceipt.studentName} · {localizeClassName(latestIssuedReceipt.className, language)}
                    </span>
                  )}
                </div>
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Payment Date & Paid', 'প্রদানের তারিখ ও জমা')}
                  </span>
                  <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                    ৳{fmtDigits(Math.round(latestIssuedReceipt.totalPaid).toLocaleString(), language)}
                  </span>
                  <span className="text-[11px] text-slate-500 block tabular-nums">
                    {formatDateDMY(latestIssuedReceipt.date, language)} · {latestIssuedReceipt.paymentMethod}
                    {Number(latestIssuedReceipt.discountApplied) > 0
                      ? ` · ${tx(language, 'Waiver', 'ছাড়')} ৳${fmtDigits(
                          Math.round(Number(latestIssuedReceipt.discountApplied)).toLocaleString(),
                          language
                        )}`
                      : ''}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Total Paid', 'মোট প্রদানকৃত')}
                  </span>
                  <span className="text-base font-extrabold text-[#0B3B8C] tabular-nums">
                    ৳
                    {fmtDigits(
                      Math.round(latestIssuedReceipt.cumulativeTotalPaid).toLocaleString(),
                      language
                    )}
                  </span>
                  <span className="text-[11px] text-slate-500 block truncate">
                    {latestIssuedReceipt.items[0]?.label || 'Fee Payment'}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Remaining Due', 'অবশিষ্ট বকেয়া')}
                  </span>
                  {(() => {
                    const remDue = Math.max(
                      0,
                      Math.round(
                        latestIssuedReceipt.accruedDueAmount ?? latestIssuedReceipt.remainingDue
                      )
                    );
                    const is2026 = String(latestIssuedReceipt.session || '').startsWith('2026');
                    return (
                      <span
                        className={`text-base font-extrabold tabular-nums ${
                          remDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {remDue === 0
                          ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                          : is2026
                            ? `Due 2026: ৳${fmtDigits(remDue.toLocaleString(), language)}`
                            : `৳${fmtDigits(remDue.toLocaleString(), language)}`}
                      </span>
                    );
                  })()}
                  <span className="text-[11px] text-slate-500 block truncate">
                    {tx(language, 'Collected By:', 'সংগ্রহকারী:')}{' '}
                    {latestIssuedReceipt.collectedByName || htDisplayName}
                  </span>
                </div>
              </div>

              {Array.isArray(latestIssuedReceipt.paymentHistory) &&
                latestIssuedReceipt.paymentHistory.length > 0 && (
                  <div className="rounded-xl bg-white/90 border border-emerald-200/80 p-2.5">
                    <p className="text-[11px] font-extrabold text-slate-700 mb-1.5">
                      {tx(language, 'Payment History Log', 'জমার তারিখ ও পরিমাণের তালিকা')} (
                      {fmtDigits(latestIssuedReceipt.paymentHistory.length, language)})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {latestIssuedReceipt.paymentHistory.map((h, hIdx) => (
                        <span
                          key={`${h.receiptNo || h.date}-${hIdx}`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums border ${
                            h.isCurrent
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {formatDateDMY(h.date, 'en')} · ৳
                          {fmtDigits(Math.round(h.amount).toLocaleString(), language)}
                          {h.isCurrent ? ` (${tx(language, 'Current', 'বর্তমান')})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyReceiptData(
                      latestIssuedReceipt,
                      `inline-${latestIssuedReceipt.receiptNo}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
                >
                  {copiedReceiptKey === `inline-${latestIssuedReceipt.receiptNo}` ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  {copiedReceiptKey === `inline-${latestIssuedReceipt.receiptNo}`
                    ? tx(language, 'Receipt Copied!', 'রসিদ কপি হয়েছে!')
                    : tx(language, 'Copy Receipt', 'রসিদ কপি করুন')}
                </button>
                <button
                  type="button"
                  disabled={
                    downloadingReceiptId ===
                    (latestIssuedReceipt.receiptId || latestIssuedReceipt.receiptNo)
                  }
                  onClick={() =>
                    void handleDownloadDualCopyPdf(
                      latestIssuedReceipt,
                      latestIssuedReceipt.receiptId || latestIssuedReceipt.receiptNo
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
                >
                  <Download className="w-4 h-4" />
                  {downloadingReceiptId ===
                  (latestIssuedReceipt.receiptId || latestIssuedReceipt.receiptNo)
                    ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                    : tx(language, 'Download Receipt (PDF)', 'রসিদ ডাউনলোড (PDF)')}
                </button>
                <button
                  type="button"
                  onClick={() => void openReceiptModalWithImage(latestIssuedReceipt)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs sm:text-sm font-bold transition-colors"
                >
                  <Eye className="w-4 h-4" />
                  {tx(language, 'Preview Office & Student Copy', 'অফিস ও শিক্ষার্থী কপি দেখুন')}
                </button>
              </div>
            </section>
          )}

          {/* Itemized Money Receipts History for This Student */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                {tx(language, 'Money Receipts for This Student', 'এই শিক্ষার্থীর মানি রসিদসমূহ')} (
                {fmtDigits(studentRecentReceipts.length, language)})
              </h3>
              {!isStrictAdmin && (
                <span className="text-xs font-semibold text-amber-700">
                  {tx(
                    language,
                    'Edit/Delete requires Admin Approval',
                    'এডিট/ডিলিটে অ্যাডমিন অনুমোদন আবশ্যক'
                  )}
                </span>
              )}
            </div>

            {studentRecentReceipts.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                {tx(
                  language,
                  'No fee receipts recorded for this student yet.',
                  'এই শিক্ষার্থীর কোনো মানি রসিদ এখনো সংরক্ষিত নেই।'
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {studentRecentReceipts.slice(0, visibleStudentReceiptsCount).map((r) => {
                  const pendingReqType = pendingReceiptApprovals.get(r.id);
                  return (
                    <div
                      key={r.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-3 bg-white text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-slate-900 truncate">
                            {r.feeType}{' '}
                            <span className="font-normal text-slate-500">
                              ({r.month || r.session})
                            </span>
                          </p>
                          {pendingReqType && (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                              · <Clock className="w-3 h-3" />
                              {pendingReqType === 'DELETE_FEE_RECEIPT'
                                ? tx(language, 'Delete Pending Admin', 'ডিলিট অনুমোদন অপেক্ষমাণ')
                                : tx(language, 'Edit Pending Admin', 'এডিট অনুমোদন অপেক্ষমাণ')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {r.receiptNo} · {formatDateDMY(r.createdAt, language)} · {r.paymentMethod}
                          {Number(r.discountApplied) > 0
                            ? ` · ${tx(language, 'Discount', 'ছাড়')}: ৳${fmtDigits(
                                Math.round(Number(r.discountApplied)).toLocaleString(),
                                language
                              )}`
                            : ''}
                          {r.collectedByName
                            ? ` · ${tx(language, 'Collected By', 'সংগ্রহকারী')}: ${r.collectedByName}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 shrink-0">
                        <span className="font-extrabold text-emerald-700 mr-1.5 text-sm tabular-nums">
                          ৳{fmtDigits(Math.round(Number(r.amount) || 0).toLocaleString(), language)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyReceiptRecord(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] whitespace-nowrap"
                        >
                          {copiedReceiptKey === r.id ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedReceiptKey === r.id
                            ? tx(language, 'Receipt Copied!', 'কপি হয়েছে!')
                            : tx(language, 'Copy Receipt', 'কপি')}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingReceiptId === r.id}
                          onClick={() => void handleDownloadReceiptRecordPdf(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 font-bold text-[11px] whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          {downloadingReceiptId === r.id
                            ? tx(language, 'PDF...', 'তৈরি হচ্ছে...')
                            : tx(language, 'Download PDF', 'ডাউনলোড PDF')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOpenPastReceipt(r)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] font-bold text-[11px] whitespace-nowrap"
                        >
                          {tx(language, 'View', 'দেখুন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditReceiptModal(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px] whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          {tx(language, 'Edit', 'এডিট')}
                        </button>
                        {canRequestDelete && pendingReqType !== 'DELETE_FEE_RECEIPT' && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingReceiptConfirm({ mode: 'delete', receipt: r })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3" />
                            {tx(language, 'Delete', 'ডিলিট')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {studentRecentReceipts.length > visibleStudentReceiptsCount && (
                  <div className="p-3 bg-slate-50 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleStudentReceiptsCount((prev) => prev + 20)}
                      className="min-h-[38px] px-5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-[#0B3B8C]"
                    >
                      {tx(
                        language,
                        `Load More (${studentRecentReceipts.length - visibleStudentReceiptsCount} remaining)`,
                        `আরও দেখুন (${fmtDigits(studentRecentReceipts.length - visibleStudentReceiptsCount, language)} টি বাকি)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          4A. TEACHER SALARY DEDICATED FULL-SCREEN DASHBOARD (← Back)
         ===================================================================== */}
      {selectedCategory === 'teacher_salary' && !isTeacherSalaryDetailOpen && (
        <div className="no-print space-y-4 pb-28">
          {/* Sticky Top Header */}
          <header className="sticky top-0 z-20 bg-white border border-[#DCE3EE] rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBackFromTeacherSalaryDashboard}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                {tx(language, 'Back', 'পিছনে')}
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                  {tx(language, 'Teacher Salary Dashboard', 'শিক্ষক বেতন ড্যাশবোর্ড')}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {salaryReturnTo === 'school_expenses'
                    ? tx(language, 'School Expenses', 'স্কুল খরচ')
                    : tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব')}{' '}
                  · {formatYYYYMM(teacherSalaryDashboardStats.monthISO, language)}
                </p>
              </div>
            </div>
            <div className="shrink-0">
              <select
                aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                value={selectedSalaryEduYear}
                onChange={(e) => {
                  const yr = e.target.value;
                  setSelectedSalaryEduYear(yr);
                  setSalaryMonthLabel(getCurrentMonthLabel(yr));
                }}
                className="px-2.5 py-1.5 rounded-xl border border-[#CED0D4] bg-white text-xs sm:text-sm font-extrabold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
              >
                {educationYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {tx(language, 'Year', 'বর্ষ')} {fmtDigits(yr, language)}
                  </option>
                ))}
              </select>
            </div>
          </header>

          {/* A. Top Summary Cards (Total Teachers' Monthly Salary, Total Salary Paid, Remaining Salary Due) */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B3B8C]">
                {tx(language, "Total Teachers' Monthly Salary", 'সকল শিক্ষকের মোট মাসিক বেতন')}
              </p>
              <p className="text-2xl font-extrabold text-[#0B3B8C] mt-1 tabular-nums">
                ৳
                {fmtDigits(
                  Math.round(teacherSalaryDashboardStats.totalTeachersMonthlySalary).toLocaleString(),
                  language
                )}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {fmtDigits(teacherSalaryDashboardStats.activeTeachersCount, language)}{' '}
                {tx(language, 'active teacher(s)', 'জন সক্রিয় শিক্ষক')} ·{' '}
                {formatYYYYMM(teacherSalaryDashboardStats.monthISO, language)}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                {tx(language, 'Total Salary Paid', 'মোট বেতন প্রদান')}
              </p>
              <p className="text-2xl font-extrabold text-emerald-800 mt-1 tabular-nums">
                ৳
                {fmtDigits(
                  Math.round(teacherSalaryDashboardStats.yearly).toLocaleString(),
                  language
                )}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {formatYYYYMM(teacherSalaryDashboardStats.monthISO, language)}:{' '}
                <span className="font-bold text-emerald-700">
                  ৳{fmtDigits(Math.round(teacherSalaryDashboardStats.monthly).toLocaleString(), language)}
                </span>{' '}
                · {tx(language, 'Year', 'বর্ষ')} {fmtDigits(teacherSalaryDashboardStats.yearStr, language)} (
                {fmtDigits(teacherSalaryDashboardStats.yearlyCount, language)}{' '}
                {tx(language, 'receipt(s)', 'টি রসিদ')})
              </p>
            </div>

            <div
              className={`bg-white rounded-2xl border p-4 shadow-xs ${
                teacherWiseDueSummary.totalPendingDue > 0
                  ? 'border-rose-200'
                  : 'border-emerald-200'
              }`}
            >
              <p
                className={`text-[11px] font-bold uppercase tracking-wider ${
                  teacherWiseDueSummary.totalPendingDue > 0
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {selectedSalaryEduYear === '2026' && teacherWiseDueSummary.totalPendingDue > 0
                  ? tx(language, 'Remaining Salary Due (Due 2026)', 'অবশিষ্ট বকেয়া বেতন (Due 2026)')
                  : tx(language, 'Remaining Salary Due', 'অবশিষ্ট বকেয়া বেতন')}
              </p>
              <p
                className={`text-2xl font-extrabold mt-1 tabular-nums ${
                  teacherWiseDueSummary.totalPendingDue > 0
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {selectedSalaryEduYear === '2026' && teacherWiseDueSummary.totalPendingDue > 0
                  ? `Due 2026: ৳${fmtDigits(
                      Math.round(teacherWiseDueSummary.totalPendingDue).toLocaleString(),
                      language
                    )}`
                  : `৳${fmtDigits(
                      Math.round(teacherWiseDueSummary.totalPendingDue).toLocaleString(),
                      language
                    )}`}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {fmtDigits(teacherWiseDueSummary.teachersWithDue, language)} /{' '}
                {fmtDigits(teacherWiseDueSummary.rows.length, language)}{' '}
                {tx(language, 'teacher(s) with due', 'জনের বকেয়া রয়েছে')}
              </p>
            </div>
          </section>

          {/* January 2027+ Automatic Carry-Forward 4-Part Teacher Salary Breakdown */}
          {Number(selectedSalaryEduYear) >= 2027 && (
            <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wide text-[#0B3B8C]">
                  {tx(
                    language,
                    `${selectedSalaryEduYear} Teacher Salary Financial Breakdown`,
                    `${fmtDigits(selectedSalaryEduYear, 'bn')} শিক্ষাবর্ষের শিক্ষক বেতন সারসংক্ষেপ`
                  )}
                </h3>
                {teacherWiseDueSummary.totalCarried2026Due > 0 && (
                  <span className="text-xs font-extrabold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-lg tabular-nums">
                    Due 2026: ৳
                    {fmtDigits(teacherWiseDueSummary.totalCarried2026Due.toLocaleString(), language)}
                  </span>
                )}
              </div>
              <div
                className={`grid gap-2.5 ${
                  teacherWiseDueSummary.totalCarried2026Due > 0
                    ? 'grid-cols-2 lg:grid-cols-4'
                    : 'grid-cols-1 sm:grid-cols-3'
                }`}
              >
                {teacherWiseDueSummary.totalCarried2026Due > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                    <p className="text-[11px] font-bold text-amber-900">
                      {tx(language, 'Previous Due (Due 2026)', 'পূর্ববর্তী বকেয়া (Due 2026)')}
                    </p>
                    <p className="text-lg sm:text-xl font-extrabold text-amber-900 mt-0.5 tabular-nums">
                      Due 2026: ৳
                      {fmtDigits(
                        teacherWiseDueSummary.totalCarried2026Due.toLocaleString(),
                        language
                      )}
                    </p>
                    <p className="text-[10.5px] text-amber-800/80 mt-0.5">
                      {tx(language, 'Carried forward from 2026', '২০২৬ থেকে জের আনা হয়েছে')}
                    </p>
                  </div>
                )}
                <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3">
                  <p className="text-[11px] font-bold text-[#0B3B8C]">
                    {tx(
                      language,
                      `Yearly Total Salary (${selectedSalaryEduYear})`,
                      `বাৎসরিক মোট বেতন (${fmtDigits(selectedSalaryEduYear, 'bn')})`
                    )}
                  </p>
                  <p className="text-lg sm:text-xl font-extrabold text-[#0B3B8C] mt-0.5 tabular-nums">
                    ৳{fmtDigits(teacherWiseDueSummary.totalYearlySalary.toLocaleString(), language)}
                  </p>
                  <p className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
                    {fmtDigits(teacherWiseDueSummary.rows.length, language)}{' '}
                    {tx(language, 'active teacher(s)', 'জন সক্রিয় শিক্ষক')}
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                  <p className="text-[11px] font-bold text-emerald-800">
                    {tx(language, 'Total Paid (মোট প্রদানকৃত)', 'মোট প্রদানকৃত')}
                  </p>
                  <p className="text-lg sm:text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                    ৳{fmtDigits(teacherWiseDueSummary.totalPaidAll.toLocaleString(), language)}
                  </p>
                  <p className="text-[10.5px] text-emerald-700/80 mt-0.5">
                    {tx(language, 'Paid to date', 'এ পর্যন্ত মোট প্রদান')}
                  </p>
                </div>
                <div
                  className={`rounded-xl border p-3 ${
                    teacherWiseDueSummary.totalPendingDue > 0
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <p
                    className={`text-[11px] font-bold ${
                      teacherWiseDueSummary.totalPendingDue > 0
                        ? 'text-rose-800'
                        : 'text-emerald-800'
                    }`}
                  >
                    {tx(language, 'Net Remaining Due (মোট বকেয়া)', 'মোট বকেয়া')}
                  </p>
                  <p
                    className={`text-lg sm:text-xl font-extrabold mt-0.5 tabular-nums ${
                      teacherWiseDueSummary.totalPendingDue > 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {teacherWiseDueSummary.totalPendingDue > 0
                      ? `৳${fmtDigits(teacherWiseDueSummary.totalPendingDue.toLocaleString(), language)}`
                      : tx(language, 'Paid / Clear (৳0)', 'পরিশোধিত (৳০)')}
                  </p>
                  <p className="text-[10.5px] text-slate-600 mt-0.5">
                    {teacherWiseDueSummary.totalCarried2026Due > 0
                      ? tx(
                          language,
                          '(Due 2026 + Yearly Salary) − Paid',
                          '(বকেয়া ২০২৬ + বার্ষিক বেতন) − প্রদান'
                        )
                      : tx(language, 'Yearly Salary − Total Paid', 'বাৎসরিক বেতন − মোট প্রদানকৃত')}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Headteacher-Only Notice for Admin / Read-Only Viewers */}
          {!canManageTeacherSalary && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold">
                  {tx(language, 'Read-Only Teacher Salary View', 'শুধুমাত্র দেখার অনুমতি (Read-Only)')}
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  {tx(
                    language,
                    'Adding due salaries, marking teacher resignations, and recording teacher salary payments are restricted strictly to the Headteacher.',
                    'বকেয়া বেতন যোগ, পদত্যাগ চিহ্নিত করা এবং শিক্ষক বেতন প্রদান শুধুমাত্র প্রধান শিক্ষকের জন্য সংরক্ষিত।'
                  )}
                </p>
              </div>
            </div>
          )}

          {/* B. Clean "Select Teacher" Dropdown Card (Immediately Opens Teacher Salary Payment Receipt Page) */}
          <section className="bg-white rounded-2xl border-2 border-[#0B3B8C]/20 p-4 sm:p-5 shadow-xs space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0B3B8C] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <label
                  htmlFor="eco-salary-select-teacher"
                  className="block text-sm sm:text-base font-extrabold text-slate-900"
                >
                  {tx(language, 'Select Teacher', 'শিক্ষক নির্বাচন করুন')}
                </label>
                <p className="text-xs text-slate-500">
                  {tx(
                    language,
                    'Select a teacher to open their individual Salary Payment Receipt page.',
                    'শিক্ষকের ব্যক্তিগত বেতন প্রদান ও রসিদ পেজ খুলতে তালিকা থেকে নাম নির্বাচন করুন।'
                  )}
                </p>
              </div>
            </div>

            <select
              id="eco-salary-select-teacher"
              value={selectedSalaryStaffId}
              onChange={(e) => {
                const staffId = e.target.value;
                if (!staffId) return;
                const member = salaryStaffList.find((m) => m.id === staffId);
                if (member) {
                  handleOpenTeacherSalaryPage(member);
                }
              }}
              className="w-full px-3.5 py-3 rounded-xl border-2 border-[#0B3B8C]/30 bg-blue-50/30 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
            >
              <option value="">
                {tx(language, '-- Select a Teacher --', '-- শিক্ষক নির্বাচন করুন --')}
              </option>
              {salaryStaffList.map((member) => {
                const summary = teacherAccountSummaryMap.get(member.id);
                const monthlyRate = Math.max(0, Math.round(Number(member.monthlySalary) || 0));
                const statusTag =
                  summary?.status === 'due'
                    ? selectedSalaryEduYear === '2026'
                      ? `Due 2026: ৳${Math.round(summary.dueAmount).toLocaleString()}`
                      : `${tx(language, 'Due', 'বাকি')}: ৳${Math.round(summary.dueAmount).toLocaleString()}`
                    : summary?.status === 'advance'
                      ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${Math.round(summary.advanceAmount).toLocaleString()}`
                      : summary?.status === 'paid'
                        ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                        : summary?.status === 'no_due_added'
                          ? tx(language, 'No Due Added', 'বকেয়া নেই')
                          : tx(language, 'Rate Not Set', 'বেতন নির্ধারিত নয়');
                const monthlyTag =
                  monthlyRate > 0 ? `৳${monthlyRate.toLocaleString()}/${tx(language, 'mo', 'মাস')}` : '';
                const resignedTag = member.resignationDate
                  ? ` [${tx(language, 'Resigned', 'পদত্যাগ')}]`
                  : '';
                return (
                  <option key={member.id} value={member.id}>
                    {member.fullName}
                    {member.designation ? ` (${member.designation})` : ''}
                    {resignedTag}
                    {monthlyTag ? ` — ${monthlyTag}` : ''} · {statusTag}
                  </option>
                );
              })}
            </select>
          </section>

          {/* C. Searchable Teachers Salary Status List (Tap Any Teacher to Open Salary Receipt Page) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {tx(language, 'Teachers Salary Overview', 'শিক্ষকদের বেতন তালিকা')} (
                  {fmtDigits(filteredSalaryStaff.length, language)})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {Number(selectedSalaryEduYear) <= 2026
                    ? tx(
                        language,
                        `${selectedSalaryEduYear} uses manually added due salaries only (automatic monthly salary starts Jan 2027).`,
                        `${fmtDigits(selectedSalaryEduYear, 'bn')} শিক্ষাবর্ষে শুধুমাত্র যোগকৃত বকেয়া বেতন হিসাব হয় (স্বয়ংক্রিয় মাসিক বেতন শুরু জানুয়ারি ২০২৭)।`
                      )
                    : tx(
                        language,
                        `Monthly salary status for ${selectedSalaryEduYear} (through December or Resignation Date).`,
                        `${fmtDigits(selectedSalaryEduYear, 'bn')} শিক্ষাবর্ষের মাসিক বেতন অবস্থা (ডিসেম্বর অথবা পদত্যাগের তারিখ পর্যন্ত)।`
                      )}
                </p>
              </div>

              <div className="w-full sm:w-64">
                <label
                  htmlFor="eco-teacher-search"
                  className="block text-[11px] font-bold text-slate-600 mb-1"
                >
                  {tx(language, 'Search Teacher Name', 'শিক্ষকের নাম খুঁজুন')}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="eco-teacher-search"
                    type="text"
                    value={teacherSalarySearch}
                    onChange={(e) => setTeacherSalarySearch(e.target.value)}
                    placeholder=""
                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
                  {teacherSalarySearch && (
                    <button
                      type="button"
                      onClick={() => setTeacherSalarySearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700"
                      aria-label="Clear teacher search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {filteredSalaryStaff.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                {tx(language, 'No matching teachers found.', 'কোনো শিক্ষক পাওয়া যায়নি।')}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {filteredSalaryStaff.map((member) => {
                  const summary = teacherAccountSummaryMap.get(member.id);
                  const status = summary?.status || 'no_due_added';
                  const isResigned = Boolean(summary?.isResigned);
                  const monthlyRate = Math.max(0, Math.round(Number(member.monthlySalary) || 0));
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handleOpenTeacherSalaryPage(member)}
                      className={`w-full text-left px-3.5 py-3 transition-colors flex items-center justify-between gap-3 ${
                        isResigned ? 'bg-rose-50/30 hover:bg-rose-50/60' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {member.fullName}
                          </p>
                          {isResigned && summary?.resignationDate && (
                            <span className="text-[11px] font-bold text-rose-700">
                              · {tx(language, 'Resigned', 'পদত্যাগ')}{' '}
                              {formatDateDMY(summary.resignationDate, language)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
                          {member.designation || tx(language, 'Teacher', 'শিক্ষক')} ·{' '}
                          {monthlyRate > 0
                            ? `${tx(language, 'Monthly', 'মাসিক')}: ৳${fmtDigits(monthlyRate.toLocaleString(), language)}`
                            : tx(language, 'Monthly salary not set', 'মাসিক বেতন নির্ধারিত নয়')}
                          {summary && summary.totalPaid > 0
                            ? ` · ${tx(language, 'Paid', 'পরিশোধিত')}: ৳${fmtDigits(Math.round(summary.totalPaid).toLocaleString(), language)}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          {Number(selectedSalaryEduYear) >= 2027 &&
                            summary &&
                            summary.carriedForward2026Due > 0 && (
                              <span className="block text-[10.5px] font-extrabold text-amber-800 tabular-nums whitespace-nowrap">
                                Due 2026: ৳
                                {fmtDigits(
                                  Math.round(summary.carriedForward2026Due).toLocaleString(),
                                  language
                                )}
                              </span>
                            )}
                          <span
                            className={`text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap ${
                              status === 'due'
                                ? 'text-rose-700'
                                : status === 'advance'
                                  ? 'text-blue-700'
                                  : status === 'paid'
                                    ? 'text-emerald-700'
                                    : status === 'no_due_added'
                                      ? 'text-slate-600'
                                      : 'text-amber-700'
                            }`}
                          >
                            {status === 'due'
                              ? selectedSalaryEduYear === '2026'
                                ? `Due 2026: ৳${fmtDigits(
                                    Math.round(summary?.dueAmount || 0).toLocaleString(),
                                    language
                                  )}`
                                : `${tx(language, 'Due', 'বাকি')}: ৳${fmtDigits(
                                    Math.round(summary?.dueAmount || 0).toLocaleString(),
                                    language
                                  )}`
                              : status === 'advance'
                                ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                                    Math.round(summary?.advanceAmount || 0).toLocaleString(),
                                    language
                                  )}`
                                : status === 'paid'
                                  ? isResigned
                                    ? tx(language, 'Settled', 'নিষ্পন্ন')
                                    : tx(language, 'Paid / Clear', 'পরিশোধিত (ক্লিয়ার)')
                                  : status === 'no_due_added'
                                    ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                                    : tx(language, 'Salary Not Set', 'বেতন নির্ধারিত নয়')}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          4C. SCHOOL EXPENSES DEDICATED FULL-SCREEN PAGE (← Back)
         ===================================================================== */}
      {selectedCategory === 'school_expenses' && (
        <div className="no-print space-y-4 pb-28">
          {/* Sticky Top Header */}
          <header className="sticky top-0 z-20 bg-white border border-[#DCE3EE] rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBackToEconomicHome}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                {tx(language, 'Back', 'পিছনে')}
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                  {tx(language, 'School Expenses', 'স্কুল খরচ (School Expenses)')}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setExpenseType('');
                setSalaryReturnTo('school_expenses');
                setSelectedCategory('teacher_salary');
                setSelectedSalaryStaffId('');
                setLatestSalaryVoucher(null);
                userEditedSalaryFormRef.current = false;
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] border border-blue-200 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              {tx(language, 'Teacher Salary →', 'শিক্ষক বেতন →')}
            </button>
          </header>

          {/* Expense Summary Cards (Top: Daily, Monthly, Yearly) */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white rounded-2xl border border-rose-200 p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                {tx(language, 'Daily Expenses', 'দৈনিক খরচ')}
              </p>
              <p className="text-2xl font-extrabold text-rose-800 mt-1 tabular-nums">
                ৳{fmtDigits(Math.round(schoolExpenseSummaryStats.daily).toLocaleString(), language)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {formatDateDMY(schoolExpenseSummaryStats.todayISO, language)} ·{' '}
                {fmtDigits(schoolExpenseSummaryStats.dailyCount, language)}{' '}
                {tx(language, 'entry(s)', 'টি এন্ট্রি')}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                {tx(language, 'Monthly Expenses', 'মাসিক খরচ')}
              </p>
              <p className="text-2xl font-extrabold text-amber-900 mt-1 tabular-nums">
                ৳{fmtDigits(Math.round(schoolExpenseSummaryStats.monthly).toLocaleString(), language)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {formatYYYYMM(schoolExpenseSummaryStats.monthISO, language)} ·{' '}
                {fmtDigits(schoolExpenseSummaryStats.monthlyCount, language)}{' '}
                {tx(language, 'entry(s)', 'টি এন্ট্রি')}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-indigo-200 p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                {tx(language, 'Yearly Expenses', 'বার্ষিক খরচ')}
              </p>
              <p className="text-2xl font-extrabold text-indigo-900 mt-1 tabular-nums">
                ৳{fmtDigits(Math.round(schoolExpenseSummaryStats.yearly).toLocaleString(), language)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {tx(language, 'Year', 'বছর')} {fmtDigits(schoolExpenseSummaryStats.yearStr, language)} ·{' '}
                {fmtDigits(schoolExpenseSummaryStats.yearlyCount, language)}{' '}
                {tx(language, 'entry(s)', 'টি এন্ট্রি')}
              </p>
            </div>
          </section>

          {/* D. Record School Expense (Expense Type Unselected by Default; Teacher Salary Opens Dedicated Dashboard) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3.5">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#0B3B8C]" />
                {tx(language, 'Record School Expense', 'স্কুলের খরচ সংরক্ষণ করুন')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {tx(
                  language,
                  'Choose an Expense Type to continue. Selecting Teacher Salary opens the dedicated Teacher Salary Dashboard.',
                  'এগিয়ে যেতে খরচের ধরন নির্বাচন করুন। শিক্ষক বেতন নির্বাচন করলে আলাদা শিক্ষক বেতন ড্যাশবোর্ড খুলবে।'
                )}
              </p>
            </div>

            <form onSubmit={handleSaveSchoolExpense} className="space-y-3.5">
              {/* Expense Type Dropdown — Always Unselected Initially */}
              <div>
                <label
                  htmlFor="expense-type-select"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  {tx(language, 'Expense Type', 'খরচের ধরন')}
                </label>
                <select
                  id="expense-type-select"
                  value={expenseType}
                  onChange={(e) => {
                    const next = e.target.value as '' | SchoolExpenseCategory;
                    if (next === 'teacher_salary') {
                      setExpenseType('');
                      setExpenseStaffId('');
                      setSalaryReturnTo('school_expenses');
                      setSelectedSalaryStaffId('');
                      setLatestSalaryVoucher(null);
                      userEditedSalaryFormRef.current = false;
                      setSelectedCategory('teacher_salary');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      return;
                    }
                    setExpenseType(next);
                    setExpenseStaffId('');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-[#0B3B8C]/30 bg-blue-50/30 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                >
                  <option value="">
                    {tx(language, '-- Select Expense Type --', '-- খরচের ধরন নির্বাচন করুন --')}
                  </option>
                  {EXPENSE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {language === 'bn' ? opt.labelBn : opt.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              {/* Keep Form Fields Below Hidden Until an Expense Type Is Selected */}
              {expenseType !== '' && expenseType !== 'teacher_salary' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {/* Amount */}
                    <div>
                      <label
                        htmlFor="expense-amount-input"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Amount (৳)', 'পরিমাণ (৳)')} *
                      </label>
                      <input
                        id="expense-amount-input"
                        type="number"
                        required
                        min={1}
                        max={10000000}
                        step="1"
                        inputMode="numeric"
                        value={expenseAmount}
                        onChange={(e) => setExpenseAmount(e.target.value)}
                        placeholder=""
                        className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold tabular-nums text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>

                    {/* Date */}
                    <div>
                      <label
                        htmlFor="expense-date-input"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Date', 'তারিখ')} *
                      </label>
                      <div className="relative">
                        <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="expense-date-input"
                          type="date"
                          required
                          value={expenseDate}
                          onChange={(e) => setExpenseDate(e.target.value)}
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Title */}
                    <div>
                      <label
                        htmlFor="expense-title-input"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {expenseType === 'voucher'
                          ? tx(language, 'Voucher Title / Purpose', 'ভাউচারের শিরোনাম / উদ্দেশ্য')
                          : expenseType === 'school_rent'
                            ? tx(language, 'Rent Period / Title', 'ভাড়ার বিবরণ / মাস')
                            : tx(language, 'Title', 'শিরোনাম')}
                      </label>
                      <input
                        id="expense-title-input"
                        type="text"
                        maxLength={160}
                        value={expenseTitle}
                        onChange={(e) => setExpenseTitle(e.target.value)}
                        placeholder=""
                        className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>

                    {/* Payment Method */}
                    <div>
                      <label
                        htmlFor="expense-method-select"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                      </label>
                      <select
                        id="expense-method-select"
                        value={expenseMethod}
                        onChange={(e) =>
                          setExpenseMethod(e.target.value as SchoolExpenseRecord['paymentMethod'])
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                      >
                        {PAYMENT_METHODS.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Description / Note */}
                    <div>
                      <label
                        htmlFor="expense-note-input"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Description / Note', 'বিবরণ / নোট')}
                      </label>
                      <input
                        id="expense-note-input"
                        type="text"
                        maxLength={300}
                        value={expenseNotes}
                        onChange={(e) => setExpenseNotes(e.target.value)}
                        placeholder=""
                        className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={savingExpense || !expenseAmount || Number(expenseAmount) <= 0}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold text-sm shadow-xs transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {savingExpense
                        ? tx(language, 'Saving Expense...', 'সংরক্ষণ হচ্ছে...')
                        : tx(language, 'Save Expense', 'খরচ সংরক্ষণ করুন')}
                    </button>
                  </div>
                </>
              )}
            </form>
          </section>

          {/* School Expenses Ledger List */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {tx(language, 'School Expense List', 'স্কুলের খরচের তালিকা')} (
                  {fmtDigits(unifiedExpenseRows.length, language)})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tx(
                    language,
                    'Every saved expense automatically deducts from the Total Net Balance.',
                    'প্রতিটি খরচ সংরক্ষণের সাথে সাথে মোট নিট হিসাব থেকে স্বয়ংক্রিয়ভাবে বিয়োগ হয়।'
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label
                    htmlFor="expense-filter-type"
                    className="block text-[11px] font-bold text-slate-600 mb-1"
                  >
                    {tx(language, 'Expense Type', 'খরচের ধরন')}
                  </label>
                  <select
                    id="expense-filter-type"
                    value={expenseFilter}
                    onChange={(e) =>
                      setExpenseFilter(e.target.value as 'all' | SchoolExpenseCategory)
                    }
                    className="px-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs font-bold text-slate-700 focus:outline-none focus:border-[#0B3B8C]"
                  >
                    <option value="all">{tx(language, 'All Expense Types', 'সকল খরচ')}</option>
                    {EXPENSE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {language === 'bn' ? opt.labelBn : opt.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="expense-filter-search"
                    className="block text-[11px] font-bold text-slate-600 mb-1"
                  >
                    {tx(language, 'Search Expenses', 'খরচ খুঁজুন')}
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="expense-filter-search"
                      type="text"
                      value={expenseSearch}
                      onChange={(e) => setExpenseSearch(e.target.value)}
                      placeholder=""
                      className="pl-8 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {unifiedExpenseRows.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                {tx(
                  language,
                  'No school expenses recorded yet.',
                  'এখনো কোনো স্কুলের খরচ সংরক্ষণ করা হয়নি।'
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {unifiedExpenseRows.slice(0, visibleExpensesCount).map((row) => {
                  const badge = categoryBadgeMeta(row.category);
                  const isPendingExpenseDelete = pendingExpenseDeleteIds.has(row.id);
                  return (
                    <div
                      key={row.id}
                      className="p-3 sm:px-4 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <p className="text-sm font-bold text-slate-900 truncate">{row.title}</p>
                          {isPendingExpenseDelete && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800">
                              · <Clock className="w-3 h-3" />
                              {tx(language, 'Delete Pending Admin', 'ডিলিট অনুমোদন অপেক্ষমাণ')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatDateDMY(row.expenseDate, language)} · {row.paymentMethod}
                          {row.periodMonth ? ` · ${row.periodMonth}` : ''} ·{' '}
                          {tx(language, 'By', 'সংরক্ষণকারী')}: {row.recordedByName}
                        </p>
                        {row.notes && (
                          <p className="text-xs text-slate-600 line-clamp-2">{row.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <span className="text-base font-extrabold text-rose-700 tabular-nums">
                          −৳{fmtDigits(Math.round(row.amount).toLocaleString(), language)}
                        </span>

                        {canRequestDelete && row.source === 'economic' && !isPendingExpenseDelete && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingExpenseDeleteConfirm({
                                id: row.id,
                                title: row.title,
                                category: row.category,
                                amount: row.amount,
                                expenseDate: row.expenseDate,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] transition-colors"
                            title={tx(language, 'Request Delete Expense', 'খরচ ডিলিট অনুরোধ')}
                            aria-label="Request delete expense"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tx(language, 'Delete', 'ডিলিট')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {unifiedExpenseRows.length > visibleExpensesCount && (
                  <div className="p-3 bg-slate-50 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleExpensesCount((prev) => prev + 25)}
                      className="min-h-[38px] px-5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-[#0B3B8C]"
                    >
                      {tx(
                        language,
                        `Load More (${unifiedExpenseRows.length - visibleExpensesCount} remaining)`,
                        `আরও দেখুন (${fmtDigits(unifiedExpenseRows.length - visibleExpensesCount, language)} টি বাকি)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          4B. DEDICATED FULL-SCREEN TEACHER SALARY ACCOUNT PAGE (← Back to Teacher Salary)
         ===================================================================== */}
      {isTeacherSalaryDetailOpen && selectedSalaryTeacher && selectedTeacherAccountSummary && (
        <div className="no-print space-y-4 pb-28">
          {/* Sticky Top Header */}
          <header className="sticky top-0 z-20 bg-white border border-[#DCE3EE] rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-sm flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBackToTeacherSalaryDashboard}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                {tx(language, 'Back', 'পিছনে')}
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                  {selectedSalaryTeacher.fullName}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {selectedSalaryTeacher.designation || tx(language, 'Teacher', 'শিক্ষক')}
                  {selectedTeacherAccountSummary.isResigned &&
                  selectedTeacherAccountSummary.resignationDate
                    ? ` · ${tx(language, 'Resigned', 'পদত্যাগ')} ${formatDateDMY(selectedTeacherAccountSummary.resignationDate, language)}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                value={selectedSalaryEduYear}
                onChange={(e) => {
                  const yr = e.target.value;
                  userEditedSalaryFormRef.current = false;
                  setSelectedSalaryEduYear(yr);
                  setSalaryPaymentType(
                    Number(yr) <= 2026 ? 'Due Salary Payment' : 'Monthly Salary'
                  );
                  setSalaryMonthLabel(
                    Number(yr) <= 2026 ? `${yr} Due` : getCurrentMonthLabel(yr)
                  );
                  const yrSummary = calculateTeacherAccountSummary(
                    selectedSalaryTeacher,
                    schoolExpenses,
                    teacherSalaries,
                    yr,
                    new Date()
                  );
                  const yrDue = Math.max(0, Math.round(yrSummary.dueAmount));
                  setSalaryPayableInput(yrDue > 0 ? String(yrDue) : '');
                  setSalaryPaidInput(yrDue > 0 ? String(yrDue) : '');
                }}
                className="px-2.5 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs sm:text-sm font-bold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
              >
                {educationYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {fmtDigits(yr, language)}
                  </option>
                ))}
              </select>

              {canManageTeacherSalary &&
                (!selectedTeacherAccountSummary.isResigned ? (
                  !(
                    selectedSalaryTeacher.roleType === 'headteacher' &&
                    activeHeadteacherCount <= 1
                  ) && (
                    <button
                      type="button"
                      onClick={() => {
                        setResignFormOpen((prev) => !prev);
                        setResignDateInput(getTodayISO());
                        setResignReasonInput('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold transition-colors"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {tx(language, 'Resign', 'পদত্যাগ')}
                      </span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReactivateTeacher(selectedSalaryTeacher)}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {tx(language, 'Restore', 'সক্রিয়')}
                    </span>
                  </button>
                ))}
            </div>
          </header>

          {/* Inline Teacher Resignation Date Form (Headteacher Only) */}
          {canManageTeacherSalary &&
            resignFormOpen &&
            !selectedTeacherAccountSummary.isResigned && (
              <form
                onSubmit={handleConfirmTeacherResignation}
                className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-extrabold text-rose-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      {tx(
                        language,
                        `Mark ${selectedSalaryTeacher.fullName} as Resigned`,
                        `${selectedSalaryTeacher.fullName}-কে পদত্যাগ হিসেবে চিহ্নিত করুন`
                      )}
                    </p>
                    <p className="text-xs text-rose-700 mt-0.5">
                      {tx(
                        language,
                        'Monthly salary stops strictly at the Resignation Date with automatic pro-rata calculation.',
                        'পদত্যাগের তারিখে মাসিক বেতন হিসাব স্বয়ংক্রিয়ভাবে বন্ধ হয়ে যাবে।'
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResignFormOpen(false)}
                    className="p-1 rounded-lg hover:bg-rose-100 text-rose-700"
                    aria-label="Close resignation form"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-4">
                    <label
                      htmlFor="teacher-resign-date-input"
                      className="block text-xs font-bold text-rose-900 mb-1"
                    >
                      {tx(language, 'Resignation Date', 'পদত্যাগের তারিখ')} *
                    </label>
                    <input
                      id="teacher-resign-date-input"
                      type="date"
                      required
                      value={resignDateInput}
                      onChange={(e) => setResignDateInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-rose-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-rose-600"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="teacher-resign-reason-input"
                      className="block text-xs font-bold text-rose-900 mb-1"
                    >
                      {tx(language, 'Note / Reason (Optional)', 'কারণ / নোট (ঐচ্ছিক)')}
                    </label>
                    <input
                      id="teacher-resign-reason-input"
                      type="text"
                      maxLength={240}
                      value={resignReasonInput}
                      onChange={(e) => setResignReasonInput(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2 rounded-xl border border-rose-200 bg-white text-sm text-slate-800 focus:outline-none focus:border-rose-600"
                    />
                  </div>
                  <div className="sm:col-span-3 flex items-end">
                    <button
                      type="submit"
                      disabled={savingResignation}
                      className="w-full h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-400 text-white text-xs font-extrabold shadow-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {savingResignation
                        ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                        : tx(language, 'Confirm Resignation', 'পদত্যাগ নিশ্চিত করুন')}
                    </button>
                  </div>
                </div>
              </form>
            )}

          {/* Teacher Salary Summary & Balance Card (Clean 4-Card Layout Matching Student Fee) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-[#0B3B8C] text-white font-extrabold text-base flex items-center justify-center shrink-0 overflow-hidden">
                  {selectedSalaryTeacher.avatarUrl ? (
                    <img
                      src={selectedSalaryTeacher.avatarUrl}
                      alt={selectedSalaryTeacher.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    selectedSalaryTeacher.fullName.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight truncate">
                    {selectedSalaryTeacher.fullName}
                    {selectedSalaryTeacher.fullNameBn ? (
                      <span className="text-sm font-semibold text-slate-500 ml-1.5">
                        ({selectedSalaryTeacher.fullNameBn})
                      </span>
                    ) : null}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    {selectedSalaryTeacher.designation || tx(language, 'Teacher', 'শিক্ষক')} ·{' '}
                    {tx(language, 'Year', 'শিক্ষাবর্ষ')}: {fmtDigits(selectedSalaryEduYear, language)}
                    {selectedTeacherAccountSummary.isResigned &&
                    selectedTeacherAccountSummary.resignationDate
                      ? ` · ${tx(language, 'Resigned', 'পদত্যাগ')}: ${formatDateDMY(selectedTeacherAccountSummary.resignationDate, language)}`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  openEntityProfile({ kind: 'staff', staffId: selectedSalaryTeacher.id })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                {tx(language, 'View Profile', 'প্রোফাইল দেখুন')}
              </button>
            </div>

            {/* 4-Card Summary (2026 Manual Due Only | 2027+ 4-Part Carry-Forward Breakdown) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {!selectedTeacherAccountSummary.isManualDueOnlyYear &&
              selectedTeacherAccountSummary.carriedForward2026Due > 0 ? (
                <div className="rounded-xl border bg-amber-50 border-amber-300 p-3 text-center">
                  <p className="text-[11px] font-bold text-amber-900">
                    {tx(language, 'Previous Due (Due 2026)', 'পূর্ববর্তী বকেয়া (Due 2026)')}
                  </p>
                  <p className="text-base sm:text-lg font-extrabold text-amber-900 mt-0.5 tabular-nums">
                    Due 2026: ৳
                    {fmtDigits(
                      Math.round(
                        selectedTeacherAccountSummary.carriedForward2026Due
                      ).toLocaleString(),
                      language
                    )}
                  </p>
                  <p className="text-[10px] text-amber-800/90 mt-0.5">
                    {tx(language, 'Carried forward from 2026', '২০২৬ থেকে জের আনা হয়েছে')}
                  </p>
                </div>
              ) : (
                <div
                  className={`rounded-xl border p-3 text-center ${
                    selectedTeacherAccountSummary.hasConfiguredSalary
                      ? 'bg-blue-50/70 border-blue-200'
                      : 'bg-amber-50/80 border-amber-200'
                  }`}
                >
                  <p className="text-[11px] font-semibold text-slate-600">
                    {tx(language, 'Monthly Salary Rate', 'মাসিক বেতন হার')}
                  </p>
                  {selectedTeacherAccountSummary.hasConfiguredSalary ? (
                    <p className="text-base sm:text-lg font-extrabold text-[#0B3B8C] mt-0.5 tabular-nums">
                      ৳
                      {fmtDigits(
                        Math.round(selectedTeacherAccountSummary.monthlyRate).toLocaleString(),
                        language
                      )}
                      <span className="text-[11px] font-semibold text-slate-500">
                        /{tx(language, 'mo', 'মাস')}
                      </span>
                    </p>
                  ) : (
                    <p className="text-sm sm:text-base font-extrabold text-amber-800 mt-1">
                      {tx(language, 'Not Set', 'নির্ধারিত নয়')}
                    </p>
                  )}
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {selectedTeacherAccountSummary.isManualDueOnlyYear
                      ? tx(language, '2026: Manual Due Only (auto from 2027)', '২০২৬: শুধু যোগকৃত বকেয়া (স্বয়ংক্রিয় ২০২৭)')
                      : selectedTeacherAccountSummary.isResigned &&
                          selectedTeacherAccountSummary.resignationDate
                        ? tx(
                            language,
                            `Stopped ${formatDateDMY(selectedTeacherAccountSummary.resignationDate, 'en')}`,
                            `স্থগিত ${formatDateDMY(selectedTeacherAccountSummary.resignationDate, 'bn')}`
                          )
                        : selectedTeacherAccountSummary.hasConfiguredSalary
                          ? tx(
                              language,
                              `${fmtDigits(selectedTeacherAccountSummary.billableMonthsInYear, language)} mo (Jan – Dec)`,
                              `${fmtDigits(selectedTeacherAccountSummary.billableMonthsInYear, 'bn')} মাস (জানু – ডিসে)`
                            )
                          : tx(language, 'Set in Teacher Profile', 'শিক্ষক প্রোফাইল থেকে নির্ধারণ করুন')}
                  </p>
                </div>
              )}

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                <p className="text-[11px] font-semibold text-slate-600">
                  {selectedTeacherAccountSummary.isManualDueOnlyYear
                    ? tx(language, 'Total Payable (Added Dues)', 'মোট প্রদেয় (যোগকৃত বকেয়া)')
                    : tx(
                        language,
                        `Yearly Total Salary (${selectedSalaryEduYear})`,
                        `বাৎসরিক মোট বেতন (${fmtDigits(selectedSalaryEduYear, 'bn')})`
                      )}
                </p>
                <p className="text-base sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                  ৳
                  {fmtDigits(
                    Math.round(
                      selectedTeacherAccountSummary.isManualDueOnlyYear
                        ? selectedTeacherAccountSummary.totalPayable
                        : selectedTeacherAccountSummary.currentYearSalaryTotal
                    ).toLocaleString(),
                    language
                  )}
                </p>
                {selectedTeacherAccountSummary.isManualDueOnlyYear ? (
                  <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {tx(
                      language,
                      `${fmtDigits(selectedTeacherAccountSummary.manualDueCount, language)} added due entry(s)`,
                      `${fmtDigits(selectedTeacherAccountSummary.manualDueCount, 'bn')}টি বকেয়া এন্ট্রি`
                    )}
                  </p>
                ) : selectedTeacherAccountSummary.carriedForward2026Due > 0 ? (
                  <p className="text-[10px] text-slate-600 font-semibold mt-0.5 tabular-nums">
                    {tx(language, 'Total incl. 2026:', '২০২৬ সহ মোট:')} ৳
                    {fmtDigits(
                      Math.round(selectedTeacherAccountSummary.totalPayable).toLocaleString(),
                      language
                    )}
                  </p>
                ) : selectedTeacherAccountSummary.manualDueTotal > 0 ? (
                  <p className="text-[10px] text-amber-700 font-semibold mt-0.5 tabular-nums">
                    {tx(language, 'Incl. Added Due', 'যোগকৃত বকেয়াসহ')} ৳
                    {fmtDigits(
                      Math.round(selectedTeacherAccountSummary.manualDueTotal).toLocaleString(),
                      language
                    )}
                  </p>
                ) : (
                  <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {selectedTeacherAccountSummary.hasConfiguredSalary
                      ? `৳${fmtDigits(Math.round(selectedTeacherAccountSummary.monthlyRate).toLocaleString(), language)}/${tx(language, 'mo', 'মাস')} · ${fmtDigits(selectedTeacherAccountSummary.billableMonthsInYear, language)} ${tx(language, 'mo', 'মাস')}`
                      : tx(
                          language,
                          `Jan – Dec ${selectedSalaryEduYear}`,
                          `জানু – ডিসে ${fmtDigits(selectedSalaryEduYear, 'bn')}`
                        )}
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-center">
                <p className="text-[11px] font-semibold text-emerald-700">
                  {tx(language, 'Total Paid (মোট প্রদানকৃত)', 'মোট প্রদানকৃত')}
                </p>
                <p className="text-base sm:text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                  ৳
                  {fmtDigits(
                    Math.round(selectedTeacherAccountSummary.totalPaid).toLocaleString(),
                    language
                  )}
                </p>
                <p className="text-[10px] text-emerald-700/80 mt-0.5 tabular-nums">
                  {tx(
                    language,
                    `${fmtDigits(selectedTeacherAccountSummary.paymentCount, language)} payment(s)`,
                    `${fmtDigits(selectedTeacherAccountSummary.paymentCount, 'bn')}টি পেমেন্ট`
                  )}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3 text-center ${
                  selectedTeacherAccountSummary.status === 'due'
                    ? 'bg-rose-50 border-rose-200'
                    : selectedTeacherAccountSummary.status === 'advance'
                      ? 'bg-blue-50 border-blue-200'
                      : selectedTeacherAccountSummary.status === 'no_due_added'
                        ? 'bg-slate-50 border-slate-200'
                        : selectedTeacherAccountSummary.status === 'not_configured'
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <p
                  className={`text-[11px] font-semibold ${
                    selectedTeacherAccountSummary.status === 'due'
                      ? 'text-rose-700'
                      : selectedTeacherAccountSummary.status === 'advance'
                        ? 'text-blue-700'
                        : selectedTeacherAccountSummary.status === 'no_due_added'
                          ? 'text-slate-600'
                          : selectedTeacherAccountSummary.status === 'not_configured'
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                  }`}
                >
                  {selectedTeacherAccountSummary.status === 'advance'
                    ? tx(language, 'Advance Paid', 'অগ্রিম প্রদান')
                    : selectedTeacherAccountSummary.isManualDueOnlyYear &&
                        selectedTeacherAccountSummary.dueAmount > 0
                      ? tx(language, 'Due 2026', 'বকেয়া ২০২৬ (Due 2026)')
                      : tx(language, 'Net Remaining Due (মোট বকেয়া)', 'মোট বকেয়া')}
                </p>
                <p
                  className={`text-base sm:text-xl font-extrabold mt-0.5 tabular-nums ${
                    selectedTeacherAccountSummary.status === 'due'
                      ? 'text-rose-700'
                      : selectedTeacherAccountSummary.status === 'advance'
                        ? 'text-blue-700'
                        : selectedTeacherAccountSummary.status === 'no_due_added'
                          ? 'text-slate-600'
                          : selectedTeacherAccountSummary.status === 'not_configured'
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                  }`}
                >
                  {selectedTeacherAccountSummary.status === 'not_configured' ||
                  selectedTeacherAccountSummary.status === 'no_due_added'
                    ? '—'
                    : selectedTeacherAccountSummary.status === 'advance'
                      ? `৳${fmtDigits(
                          Math.round(selectedTeacherAccountSummary.advanceAmount).toLocaleString(),
                          language
                        )}`
                      : selectedTeacherAccountSummary.status === 'paid'
                        ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                        : selectedTeacherAccountSummary.isManualDueOnlyYear &&
                            selectedTeacherAccountSummary.dueAmount > 0
                          ? `Due 2026: ৳${fmtDigits(
                              Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                              language
                            )}`
                          : `৳${fmtDigits(
                              Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                              language
                            )}`}
                </p>
                <p className="text-[10px] font-semibold mt-0.5 text-slate-600">
                  {selectedTeacherAccountSummary.status === 'no_due_added'
                    ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                    : selectedTeacherAccountSummary.status === 'not_configured'
                      ? tx(language, 'Salary Not Set', 'বেতন নির্ধারিত নয়')
                      : selectedTeacherAccountSummary.status === 'paid'
                        ? tx(language, 'Paid / Clear (৳0)', 'পরিশোধিত (৳০)')
                        : selectedTeacherAccountSummary.status === 'advance'
                          ? tx(language, 'Advance Credit', 'অগ্রিম ব্যালেন্স')
                          : selectedTeacherAccountSummary.carriedForward2026Due > 0
                            ? tx(
                                language,
                                '(Due 2026 + Yearly Salary) − Paid',
                                '(বকেয়া ২০২৬ + বার্ষিক বেতন) − প্রদান'
                              )
                            : tx(language, 'Unpaid balance', 'বকেয়া রয়েছে')}
                </p>
              </div>
            </div>

            {/* Balance Status Banner */}
            <div
              className={`rounded-xl border p-3.5 ${
                selectedTeacherAccountSummary.status === 'due'
                  ? 'bg-rose-50/75 border-rose-200'
                  : selectedTeacherAccountSummary.status === 'advance'
                    ? 'bg-blue-50/80 border-blue-200'
                    : selectedTeacherAccountSummary.status === 'no_due_added'
                      ? 'bg-slate-50 border-slate-200'
                      : selectedTeacherAccountSummary.status === 'not_configured'
                        ? 'bg-amber-50/85 border-amber-200'
                        : 'bg-emerald-50/80 border-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-slate-700">
                  {selectedTeacherAccountSummary.isManualDueOnlyYear
                    ? tx(
                        language,
                        `${selectedSalaryEduYear} Salary Account (Manual Added Due Only)`,
                        `${fmtDigits(selectedSalaryEduYear, 'bn')} বেতন হিসাব (শুধু যোগকৃত বকেয়া)`
                      )
                    : tx(
                        language,
                        `${selectedSalaryEduYear} Salary Status (${fmtDigits(selectedTeacherAccountSummary.billableMonthsInYear, language)} mo)`,
                        `${fmtDigits(selectedSalaryEduYear, 'bn')} বেতন অবস্থা (${fmtDigits(selectedTeacherAccountSummary.billableMonthsInYear, 'bn')} মাস)`
                      )}
                </span>
                <span
                  className={`text-xs font-extrabold tabular-nums ${
                    selectedTeacherAccountSummary.status === 'due'
                      ? 'text-rose-700'
                      : selectedTeacherAccountSummary.status === 'advance'
                        ? 'text-blue-700'
                        : selectedTeacherAccountSummary.status === 'no_due_added'
                          ? 'text-slate-600'
                          : selectedTeacherAccountSummary.status === 'not_configured'
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                  }`}
                >
                  ·{' '}
                  {selectedTeacherAccountSummary.status === 'due'
                    ? selectedSalaryEduYear === '2026'
                      ? `Due 2026: ৳${fmtDigits(
                          Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                          language
                        )}`
                      : `${tx(language, 'Net Due', 'মোট বকেয়া')}: ৳${fmtDigits(
                          Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                          language
                        )}`
                    : selectedTeacherAccountSummary.status === 'advance'
                      ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                          Math.round(selectedTeacherAccountSummary.advanceAmount).toLocaleString(),
                          language
                        )}`
                      : selectedTeacherAccountSummary.status === 'no_due_added'
                        ? tx(language, 'No Due Added', 'কোনো বকেয়া যোগ করা হয়নি')
                        : selectedTeacherAccountSummary.status === 'not_configured'
                          ? tx(language, 'Salary Not Configured', 'বেতন নির্ধারিত নয়')
                          : tx(language, 'Paid / Clear', 'পরিশোধিত (ক্লিয়ার)')}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {selectedTeacherAccountSummary.status === 'no_due_added'
                  ? tx(
                      language,
                      'Year 2026 uses manually added due salaries only (no automatic monthly salary). Use "Add Previous / Custom Due Salary (৳)" below to add a 2026 due entry.',
                      '২০২৬ শিক্ষাবর্ষে শুধুমাত্র হাতে যোগ করা বকেয়া বেতন প্রযোজ্য (কোনো স্বয়ংক্রিয় মাসিক বেতন নেই)। নিচের "পূর্ববর্তী / কাস্টম বকেয়া বেতন যোগ করুন" অপশন ব্যবহার করুন।'
                    )
                  : selectedTeacherAccountSummary.isManualDueOnlyYear
                    ? tx(
                        language,
                        'Calculated strictly from manually added 2026 due salary entries (automatic monthly salary begins from January 2027).',
                        '২০২৬ সালের হাতে যোগ করা বকেয়া বেতন এন্ট্রি থেকে হিসাব করা হয়েছে (স্বয়ংক্রিয় মাসিক বেতন জানুয়ারি ২০২৭ থেকে শুরু হবে)।'
                      )
                    : selectedTeacherAccountSummary.isResigned &&
                        selectedTeacherAccountSummary.resignationDate
                      ? tx(
                          language,
                          `Monthly salary accrual stopped at Resignation Date (${formatDateDMY(selectedTeacherAccountSummary.resignationDate, 'en')})${
                            selectedTeacherAccountSummary.resignationMonthProrated &&
                            selectedTeacherAccountSummary.resignationWorkedDays &&
                            selectedTeacherAccountSummary.resignationMonthTotalDays
                              ? ` with pro-rata ${selectedTeacherAccountSummary.resignationWorkedDays}/${selectedTeacherAccountSummary.resignationMonthTotalDays} days in the final month.`
                              : '.'
                          }`,
                          `পদত্যাগের তারিখে (${formatDateDMY(selectedTeacherAccountSummary.resignationDate, 'bn')}) মাসিক বেতন হিসাব বন্ধ করা হয়েছে।`
                        )
                      : tx(
                          language,
                          `Calculated from configured monthly salary through December ${selectedSalaryEduYear} plus any added due entries.`,
                          `নির্ধারিত মাসিক বেতন হারের ভিত্তিতে ডিসেম্বর ${fmtDigits(selectedSalaryEduYear, 'bn')} পর্যন্ত হিসাব করা হয়েছে।`
                        )}
              </p>
            </div>
          </section>

          {/* Add Previous / Custom Due Salary (৳) — Headteacher Only */}
          {(canManageTeacherSalary || selectedTeacherAccountSummary.manualDueRows.length > 0) && (
            <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {tx(
                      language,
                      'Add Previous / Custom Due Salary (৳)',
                      'পূর্ববর্তী / কাস্টম বকেয়া বেতন যোগ করুন (৳)'
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {selectedTeacherAccountSummary.manualDueTotal > 0
                      ? tx(
                          language,
                          `Added (${selectedSalaryEduYear}): ৳${selectedTeacherAccountSummary.manualDueTotal.toLocaleString()} · Paid: ৳${selectedTeacherAccountSummary.totalPaid.toLocaleString()} · Remaining Due: ৳${selectedTeacherAccountSummary.dueAmount.toLocaleString()}`,
                          `যোগকৃত (${fmtDigits(selectedSalaryEduYear, 'bn')}): ৳${fmtDigits(selectedTeacherAccountSummary.manualDueTotal.toLocaleString(), 'bn')} · পরিশোধ: ৳${fmtDigits(selectedTeacherAccountSummary.totalPaid.toLocaleString(), 'bn')} · অবশিষ্ট বকেয়া: ৳${fmtDigits(selectedTeacherAccountSummary.dueAmount.toLocaleString(), 'bn')}`
                        )
                      : tx(
                          language,
                          `Saved under ${selectedSalaryTeacher.fullName} for Education Year ${selectedSalaryEduYear} and added to Total Payable & Due Balance immediately.`,
                          `${selectedSalaryTeacher.fullName}-এর ${fmtDigits(selectedSalaryEduYear, 'bn')} শিক্ষাবর্ষের হিসাবে যুক্ত হবে এবং মোট প্রদেয় ও বকেয়ায় তাৎক্ষণিক যোগ হবে।`
                        )}
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {tx(language, 'Headteacher Only', 'শুধুমাত্র প্রধান শিক্ষক')}
                </span>
              </div>

              {canManageTeacherSalary && (
                <form
                  onSubmit={handleAddTeacherCustomDue}
                  className="rounded-xl bg-rose-50/50 border border-rose-200/80 p-3.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <label
                        htmlFor="eco-teacher-custom-due-amount"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Due Salary Amount (৳)', 'বকেয়া বেতন পরিমাণ (৳)')}
                      </label>
                      <input
                        id="eco-teacher-custom-due-amount"
                        type="number"
                        required
                        min={1}
                        max={10000000}
                        step="1"
                        inputMode="numeric"
                        placeholder=""
                        value={customTeacherDueAmount}
                        onChange={(e) => setCustomTeacherDueAmount(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums text-slate-900 focus:outline-none focus:border-rose-500"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label
                        htmlFor="eco-teacher-custom-due-note"
                        className="block text-xs font-bold text-slate-700 mb-1"
                      >
                        {tx(language, 'Reason / Note (Optional)', 'কারণ / বিবরণ (ঐচ্ছিক)')}
                      </label>
                      <input
                        id="eco-teacher-custom-due-note"
                        type="text"
                        maxLength={200}
                        placeholder=""
                        value={customTeacherDueNote}
                        onChange={(e) => setCustomTeacherDueNote(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-rose-500"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={savingTeacherCustomDue || !(Number(customTeacherDueAmount) > 0)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors whitespace-nowrap"
                      >
                        <PlusCircle className="w-4 h-4" />
                        {savingTeacherCustomDue
                          ? tx(language, 'Adding...', 'যোগ হচ্ছে...')
                          : tx(language, 'Add Due Salary', 'বকেয়া বেতন যোগ করুন')}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Itemized Log of Added Due Salary Entries */}
              {selectedTeacherAccountSummary.manualDueRows.length > 0 && (
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>
                      {tx(
                        language,
                        `Added Due Salary Log (${selectedSalaryEduYear})`,
                        `যোগকৃত বকেয়া বেতন তালিকা (${fmtDigits(selectedSalaryEduYear, 'bn')})`
                      )}
                    </span>
                    <span className="tabular-nums">
                      {fmtDigits(selectedTeacherAccountSummary.manualDueRows.length, language)}{' '}
                      {tx(language, 'entry(s)', 'টি এন্ট্রি')}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {selectedTeacherAccountSummary.manualDueRows.map((row) => (
                      <div
                        key={row.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-slate-900 truncate">{row.note}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {tx(language, 'Date:', 'তারিখ:')}{' '}
                            <span className="font-semibold text-slate-700">
                              {row.addedAt ? formatDateDMY(row.addedAt, language) : '—'}
                            </span>
                            {row.addedByName ? ` · ${row.addedByName}` : ''}
                          </p>
                        </div>
                        <p className="text-sm font-extrabold text-rose-700 tabular-nums shrink-0">
                          ৳{fmtDigits(row.amount.toLocaleString(), language)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Salary Payment Receipt Form (Headteacher Only) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {tx(language, 'Salary Payment Receipt Form', 'বেতন প্রদান ও রসিদ ফর্ম')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tx(
                    language,
                    'Record salary payment and generate an official Salary Payment Receipt (Office Copy & Teacher Copy).',
                    'বেতন প্রদান সংরক্ষণ করুন এবং অফিস কপি ও শিক্ষক কপিসহ অফিশিয়াল বেতন রসিদ তৈরি করুন।'
                  )}
                </p>
              </div>
              {canManageTeacherSalary && selectedTeacherAccountSummary.dueAmount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    userEditedSalaryFormRef.current = false;
                    const dueVal = String(Math.round(selectedTeacherAccountSummary.dueAmount));
                    setSalaryPayableInput(dueVal);
                    setSalaryPaidInput(dueVal);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] border border-blue-200 text-xs font-extrabold tabular-nums whitespace-nowrap"
                >
                  {tx(language, 'Fill Current Due', 'চলতি বকেয়া বসান')} (৳
                  {fmtDigits(
                    Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                    language
                  )}
                  )
                </button>
              )}
            </div>

            {canManageTeacherSalary ? (
              <form onSubmit={handleRequestSalaryPaymentConfirm} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Payment Type */}
                  <div>
                    <label
                      htmlFor="eco-salary-type-select"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Payment Type', 'পেমেন্টের ধরন')} *
                    </label>
                    <select
                      id="eco-salary-type-select"
                      value={salaryPaymentType}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        setSalaryPaymentType(nextType);
                        if (nextType === 'Due Salary Payment') {
                          setSalaryMonthLabel(`${selectedSalaryEduYear} Due`);
                        } else if (nextType === 'Monthly Salary') {
                          setSalaryMonthLabel(getCurrentMonthLabel(selectedSalaryEduYear));
                        } else {
                          setSalaryMonthLabel(`Session ${selectedSalaryEduYear}`);
                        }
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      {SALARY_PAYMENT_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {language === 'bn' ? opt.labelBn : opt.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Salary Month / Session */}
                  <div>
                    <label
                      htmlFor="eco-salary-month-select"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Salary Month / Session', 'বেতনের মাস / সেশন')} *
                    </label>
                    <select
                      id="eco-salary-month-select"
                      value={salaryMonthLabel}
                      onChange={(e) => setSalaryMonthLabel(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      <option value={`${selectedSalaryEduYear} Due`}>
                        {language === 'bn'
                          ? `${fmtDigits(selectedSalaryEduYear, 'bn')} বকেয়া (${selectedSalaryEduYear} Due)`
                          : `${selectedSalaryEduYear} Due`}
                      </option>
                      <option value={`Session ${selectedSalaryEduYear}`}>
                        {language === 'bn'
                          ? `সেশন ${fmtDigits(selectedSalaryEduYear, 'bn')}`
                          : `Session ${selectedSalaryEduYear}`}
                      </option>
                      {CALENDAR_MONTH_OPTIONS.map((m) => {
                        const val = `${m.en} ${selectedSalaryEduYear}`;
                        return (
                          <option key={m.index} value={val}>
                            {language === 'bn'
                              ? `${m.bn} ${fmtDigits(selectedSalaryEduYear, 'bn')}`
                              : val}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Payable Amount (৳) */}
                  <div>
                    <label
                      htmlFor="eco-salary-payable-amount"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Payable Amount (৳)', 'প্রদেয় পরিমাণ (৳)')}
                    </label>
                    <input
                      id="eco-salary-payable-amount"
                      type="number"
                      min={0}
                      max={10000000}
                      step="1"
                      inputMode="numeric"
                      value={salaryPayableInput}
                      onChange={(e) => handleSalaryPayableChange(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>

                  {/* Paid Amount (৳) */}
                  <div>
                    <label
                      htmlFor="eco-salary-paid-amount"
                      className="block text-xs font-bold text-emerald-800 mb-1"
                    >
                      {tx(language, 'Paid Amount (৳)', 'পরিশোধিত পরিমাণ (৳)')} *
                    </label>
                    <input
                      id="eco-salary-paid-amount"
                      type="number"
                      required
                      min={1}
                      max={10000000}
                      step="1"
                      inputMode="numeric"
                      value={salaryPaidInput}
                      onChange={(e) => handleSalaryPaidChange(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-emerald-400 bg-emerald-50/30 text-sm font-extrabold tabular-nums text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Payment Date */}
                  <div>
                    <label
                      htmlFor="eco-salary-pay-date"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Payment Date', 'প্রদানের তারিখ')} *
                    </label>
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="eco-salary-pay-date"
                        type="date"
                        required
                        value={salaryPayDate}
                        onChange={(e) => setSalaryPayDate(e.target.value)}
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>
                  </div>

                  {/* Payment Method */}
                  <div>
                    <label
                      htmlFor="eco-salary-method"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                    </label>
                    <select
                      id="eco-salary-method"
                      value={salaryPayMethod}
                      onChange={(e) =>
                        setSalaryPayMethod(e.target.value as SchoolExpenseRecord['paymentMethod'])
                      }
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Note / Remarks */}
                  <div>
                    <label
                      htmlFor="eco-salary-note"
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {tx(language, 'Note / Remarks (Optional)', 'মন্তব্য / নোট (ঐচ্ছিক)')}
                    </label>
                    <input
                      id="eco-salary-note"
                      type="text"
                      maxLength={300}
                      value={salaryPayNote}
                      onChange={(e) => setSalaryPayNote(e.target.value)}
                      placeholder=""
                      className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>
                </div>

                {/* Live Summary Row + Full-Width Stacked Primary Submit Button */}
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 sm:p-3.5 grid grid-cols-3 gap-2 sm:gap-4 items-center">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">
                        {tx(language, 'Total Payable', 'মোট প্রদেয়')}
                      </p>
                      <p className="text-sm sm:text-base font-extrabold text-slate-900 tabular-nums mt-0.5">
                        ৳{fmtDigits(effectiveSalarySummaryPayable.toLocaleString(), language)}
                      </p>
                    </div>
                    <div className="border-l border-emerald-200 pl-2.5 sm:pl-4">
                      <p className="text-[11px] font-bold text-emerald-700">
                        {tx(language, 'Net Paid', 'পরিশোধিত')}
                      </p>
                      <p className="text-base sm:text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
                        ৳{fmtDigits(parsedSalaryPaid.toLocaleString(), language)}
                      </p>
                    </div>
                    <div className="border-l border-slate-200 pl-2.5 sm:pl-4">
                      <p className="text-[11px] font-semibold text-slate-500">
                        {tx(language, 'Est. Remaining Due', 'সম্ভাব্য বাকি')}
                      </p>
                      <p className="text-sm sm:text-base font-extrabold text-slate-900 tabular-nums mt-0.5">
                        ৳
                        {fmtDigits(
                          Math.max(
                            0,
                            selectedTeacherAccountSummary.dueAmount - parsedSalaryPaid
                          ).toLocaleString(),
                          language
                        )}
                      </p>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingSalaryPayment || parsedSalaryPaid <= 0}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold text-sm sm:text-base shadow-sm transition-colors"
                  >
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    {savingSalaryPayment
                      ? tx(language, 'Saving Payment...', 'সংরক্ষণ হচ্ছে...')
                      : tx(
                          language,
                          'Confirm & Generate Salary Receipt',
                          'নিশ্চিত করুন ও বেতন রসিদ তৈরি করুন'
                        )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-extrabold text-amber-950">
                    {tx(
                      language,
                      'Teacher Salary Payouts Restricted to Headteacher',
                      'শিক্ষক বেতন প্রদান শুধুমাত্র প্রধান শিক্ষকের জন্য সংরক্ষিত'
                    )}
                  </p>
                  <p className="text-xs text-amber-900/90">
                    {tx(
                      language,
                      'Only the Headteacher can record teacher salary payments and issue official Salary Payment Receipts.',
                      'শুধুমাত্র প্রধান শিক্ষক শিক্ষকদের বেতন প্রদান ও বেতন রসিদ তৈরি করতে পারবেন।'
                    )}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Prominent Newly Generated Salary Payment Receipt Card (Right Below Form) */}
          {latestSalaryVoucher && latestSalaryVoucher.staffId === selectedSalaryTeacher.id && (
            <section
              ref={latestSalaryVoucherCardRef}
              className="bg-emerald-50/70 rounded-2xl border-2 border-emerald-400 p-4 sm:p-5 shadow-sm space-y-3.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-emerald-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                      {tx(language, 'Salary Payment Receipt', 'বেতন প্রদান রসিদ')} ·{' '}
                      <span className="tabular-nums">{latestSalaryVoucher.voucherNo}</span>
                    </p>
                    <p className="text-sm font-extrabold text-[#0B3B8C] leading-tight">
                      Council Collegiate School and College
                    </p>
                    <p className="text-[11px] font-semibold text-slate-600">
                      Council Bazar, Ranishankail, Thakurgaon | ESTD-2024
                    </p>
                  </div>
                </div>
                <div className="text-left sm:text-right text-[11px] font-bold text-slate-600 tabular-nums">
                  <p>
                    School Code: {settings.schoolCode || '491957'} · EMIS Code:{' '}
                    {settings.emisCode || '0070240143'}
                  </p>
                  <p className="text-slate-500 font-semibold">
                    {tx(language, 'Date:', 'তারিখ:')}{' '}
                    {formatDateDMY(latestSalaryVoucher.date, language)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Yearly Total Salary', 'বাৎসরিক মোট বেতন')}
                  </span>
                  <span className="text-base font-extrabold text-slate-900 tabular-nums">
                    ৳
                    {fmtDigits(
                      Math.round(
                        latestSalaryVoucher.currentYearTotalSalary ??
                          Math.max(
                            0,
                            latestSalaryVoucher.totalPayable -
                              (latestSalaryVoucher.carriedForward2026Due || 0)
                          )
                      ).toLocaleString(),
                      language
                    )}
                  </span>
                  {Number(latestSalaryVoucher.carriedForward2026Due) > 0 ? (
                    <span className="text-[10.5px] font-bold text-amber-800 block tabular-nums">
                      + Due 2026: ৳
                      {fmtDigits(
                        Math.round(Number(latestSalaryVoucher.carriedForward2026Due)).toLocaleString(),
                        language
                      )}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500 block truncate">
                      {latestSalaryVoucher.staffName}
                    </span>
                  )}
                </div>
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Payment Date & Paid', 'প্রদানের তারিখ ও পরিমাণ')}
                  </span>
                  <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                    ৳{fmtDigits(Math.round(latestSalaryVoucher.paidAmount).toLocaleString(), language)}
                  </span>
                  <span className="text-[11px] text-slate-500 block tabular-nums">
                    {formatDateDMY(latestSalaryVoucher.date, language)} · {latestSalaryVoucher.paymentMethod}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Total Paid', 'মোট প্রদানকৃত')}
                  </span>
                  <span className="text-base font-extrabold text-[#0B3B8C] tabular-nums">
                    ৳
                    {fmtDigits(
                      Math.round(latestSalaryVoucher.cumulativeTotalPaid).toLocaleString(),
                      language
                    )}
                  </span>
                  <span className="text-[11px] text-slate-500 block truncate">
                    {latestSalaryVoucher.paymentType} · {latestSalaryVoucher.month}
                  </span>
                </div>
                <div className="rounded-xl bg-white border border-emerald-200/80 p-2.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {tx(language, 'Remaining Due', 'অবশিষ্ট বকেয়া')}
                  </span>
                  {(() => {
                    const remDue = Math.max(0, Math.round(latestSalaryVoucher.remainingDue));
                    const is2026 = String(latestSalaryVoucher.session || '').startsWith('2026');
                    return (
                      <span
                        className={`text-base font-extrabold tabular-nums ${
                          remDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {remDue === 0
                          ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                          : is2026
                            ? `Due 2026: ৳${fmtDigits(remDue.toLocaleString(), language)}`
                            : `৳${fmtDigits(remDue.toLocaleString(), language)}`}
                      </span>
                    );
                  })()}
                  <span className="text-[11px] text-slate-500 block truncate">
                    {tx(language, 'Headteacher:', 'প্রধান শিক্ষক:')} {htDisplayName}
                  </span>
                </div>
              </div>

              {Array.isArray(latestSalaryVoucher.paymentHistory) &&
                latestSalaryVoucher.paymentHistory.length > 0 && (
                  <div className="rounded-xl bg-white/90 border border-emerald-200/80 p-2.5">
                    <p className="text-[11px] font-extrabold text-slate-700 mb-1.5">
                      {tx(language, 'Payment History Log', 'বেতন প্রদানের তারিখ ও পরিমাণের তালিকা')} (
                      {fmtDigits(latestSalaryVoucher.paymentHistory.length, language)})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {latestSalaryVoucher.paymentHistory.map((h, hIdx) => (
                        <span
                          key={`${h.date}-${hIdx}`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums border ${
                            h.isCurrent
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {formatDateDMY(h.date, 'en')} · ৳
                          {fmtDigits(Math.round(h.amount).toLocaleString(), language)}
                          {h.isCurrent ? ` (${tx(language, 'Current', 'বর্তমান')})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopySalaryVoucher(
                      latestSalaryVoucher,
                      `inline-${latestSalaryVoucher.voucherNo}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
                >
                  {copiedVoucherKey === `inline-${latestSalaryVoucher.voucherNo}` ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  {copiedVoucherKey === `inline-${latestSalaryVoucher.voucherNo}`
                    ? tx(language, 'Copied!', 'কপি হয়েছে!')
                    : tx(language, 'Copy Receipt', 'রসিদ কপি করুন')}
                </button>
                <button
                  type="button"
                  disabled={
                    downloadingVoucherId ===
                    (latestSalaryVoucher.voucherId || latestSalaryVoucher.voucherNo)
                  }
                  onClick={() =>
                    void handleDownloadSalaryVoucherPdf(
                      latestSalaryVoucher,
                      latestSalaryVoucher.voucherId || latestSalaryVoucher.voucherNo
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
                >
                  <Download className="w-4 h-4" />
                  {downloadingVoucherId ===
                  (latestSalaryVoucher.voucherId || latestSalaryVoucher.voucherNo)
                    ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                    : tx(language, 'Download Receipt (PDF)', 'রসিদ ডাউনলোড (PDF)')}
                </button>
              </div>
            </section>
          )}

          {/* Itemized Teacher Salary Payment History (With Copy Receipt & Download Receipt PDF) */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                {tx(language, 'Salary Payment History', 'বেতন প্রদানের ইতিহাস')} (
                {fmtDigits(selectedTeacherPayments.length, language)})
              </h3>
              {!isStrictAdmin && (
                <span className="text-xs font-semibold text-amber-700">
                  {tx(language, 'Delete requires Admin Approval', 'ডিলিটে অ্যাডমিন অনুমোদন আবশ্যক')}
                </span>
              )}
            </div>

            {selectedTeacherPayments.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                {tx(
                  language,
                  'No salary payments recorded for this teacher yet.',
                  'এই শিক্ষকের কোনো বেতন প্রদান এখনো সংরক্ষিত হয়নি।'
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {selectedTeacherPayments.slice(0, visibleTeacherPaymentsCount).map((row, idx) => {
                  const isPendingDelete = pendingExpenseDeleteIds.has(row.id);
                  const seqNum = selectedTeacherPayments.length - idx;
                  const rowVoucher = buildVoucherFromPaymentRow(row, seqNum);
                  return (
                    <div
                      key={row.id}
                      className="px-3.5 py-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-bold text-slate-900 truncate">{row.title}</p>
                          {rowVoucher && (
                            <span className="text-[11px] font-bold text-[#0B3B8C] tabular-nums">
                              · {rowVoucher.voucherNo}
                            </span>
                          )}
                          {isPendingDelete && (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                              · <Clock className="w-3 h-3" />
                              {tx(language, 'Delete Pending Admin', 'ডিলিট অনুমোদন অপেক্ষমাণ')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatDateDMY(row.expenseDate, language)} · {row.paymentMethod}
                          {row.periodMonth ? ` · ${row.periodMonth}` : ''} ·{' '}
                          {tx(language, 'By', 'সংরক্ষণকারী')}: {row.recordedByName}
                        </p>
                        {row.notes && (
                          <p className="text-xs text-slate-600 line-clamp-2">{row.notes}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                        <span className="text-base font-extrabold text-emerald-700 tabular-nums mr-1">
                          ৳{fmtDigits(Math.round(row.amount).toLocaleString(), language)}
                        </span>

                        {rowVoucher && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopySalaryVoucher(rowVoucher, row.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] transition-colors"
                            >
                              {copiedVoucherKey === row.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedVoucherKey === row.id
                                ? tx(language, 'Copied!', 'কপি হয়েছে!')
                                : tx(language, 'Copy Receipt', 'রসিদ কপি')}
                            </button>

                            <button
                              type="button"
                              disabled={downloadingVoucherId === row.id}
                              onClick={() => void handleDownloadSalaryVoucherPdf(rowVoucher, row.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-[11px] transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              {downloadingVoucherId === row.id
                                ? tx(language, 'PDF...', 'PDF...')
                                : tx(language, 'Download Receipt (PDF)', 'রসিদ PDF')}
                            </button>
                          </>
                        )}

                        {canRequestDelete && row.source === 'economic' && !isPendingDelete && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingExpenseDeleteConfirm({
                                id: row.id,
                                title: row.title,
                                category: row.category,
                                amount: row.amount,
                                expenseDate: row.expenseDate,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tx(language, 'Delete', 'ডিলিট')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {selectedTeacherPayments.length > visibleTeacherPaymentsCount && (
                  <div className="p-3 bg-slate-50 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleTeacherPaymentsCount((prev) => prev + 20)}
                      className="min-h-[38px] px-5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-[#0B3B8C]"
                    >
                      {tx(
                        language,
                        `Load More (${selectedTeacherPayments.length - visibleTeacherPaymentsCount} remaining)`,
                        `আরও দেখুন (${fmtDigits(selectedTeacherPayments.length - visibleTeacherPaymentsCount, language)} টি বাকি)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          4C. LEFT / DUE ARCHIVE DEDICATED FULL-SCREEN PAGE (← Back)
         ===================================================================== */}
      {selectedCategory === 'left_due_archive' && (
        <div className="no-print space-y-4">
          {/* Sticky Top Header */}
          <header className="sticky top-0 z-20 bg-white border border-[#DCE3EE] rounded-2xl px-3.5 sm:px-4 py-2.5 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleBackToEconomicHome}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                {tx(language, 'Back', 'পিছনে')}
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                  {tx(language, 'Left / Due Archive', 'স্কুল ত্যাগ / বকেয়া আর্কাইভ')}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব')}
                </p>
              </div>
            </div>
          </header>

          {/* Archive Executive Summary Bar */}
          <section className="bg-white rounded-2xl border border-rose-200 p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                  <Archive className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {tx(language, 'Due Archive / Left Students', 'বকেয়া আর্কাইভ / স্কুল ত্যাগকারী শিক্ষার্থী')}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {tx(
                      language,
                      'Former students marked as Left School. Monthly tuition is frozen from their Leaving Date; Certificate & MarkSheet downloads stay locked until due reaches ৳0.',
                      'স্কুল ত্যাগ (Left) হিসেবে চিহ্নিত শিক্ষার্থী তালিকা। স্কুল ত্যাগের তারিখ থেকে মাসিক বেতন স্থগিত রয়েছে; বকেয়া ৳০ না হওয়া পর্যন্ত সার্টিফিকেট ও মার্কশিট ডাউনলোড বন্ধ থাকবে।'
                    )}
                  </p>
                </div>
              </div>
              {!canCollectStudentFee && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold shrink-0 self-start">
                  <Lock className="w-3.5 h-3.5" />
                  {tx(language, 'Fee Collection: Admin & Headteacher Only', 'ফি আদায়: অ্যাডমিন ও প্রধান শিক্ষক')}
                </span>
              )}
            </div>

            {/* 3 Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-[11px] font-bold text-slate-600">
                  {tx(language, 'Total Left Students', 'মোট স্কুল ত্যাগকারী')}
                </p>
                <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-0.5">
                  {fmtDigits(leftArchiveStats.totalLeft, language)}
                </p>
              </div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                <p className="text-[11px] font-bold text-rose-700">
                  {tx(language, 'Left With Unpaid Dues', 'অপরিশোধিত বকেয়া রয়েছে')}
                </p>
                <p className="text-xl font-extrabold font-mono-num text-rose-800 mt-0.5">
                  {fmtDigits(leftArchiveStats.withUnpaidDue, language)}
                </p>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                <p className="text-[11px] font-bold text-amber-800">
                  {tx(language, 'Total Archived Unpaid Dues', 'মোট আর্কাইভ বকেয়া টাকা')}
                </p>
                <p className="text-xl font-extrabold font-mono-num text-amber-950 mt-0.5">
                  ৳{fmtDigits(Math.round(leftArchiveStats.totalUnpaidDue).toLocaleString(), language)}
                </p>
                {leftArchiveStats.totalDue2026 > 0 && (
                  <p className="text-[11px] font-extrabold text-amber-900 mt-0.5 tabular-nums">
                    Due 2026: ৳{fmtDigits(Math.round(leftArchiveStats.totalDue2026).toLocaleString(), language)}
                  </p>
                )}
              </div>
            </div>

            {/* Search Bar (Name or Phone Number) + Filter Toggle */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-1">
              <div className="flex-1">
                <label
                  htmlFor="eco-left-archive-search"
                  className="block text-[11px] font-bold text-slate-600 mb-1"
                >
                  {tx(language, 'Search Returning Student', 'ফিরে আসা শিক্ষার্থী খুঁজুন')}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="eco-left-archive-search"
                    type="text"
                    value={leftArchiveSearch}
                    onChange={(e) => setLeftArchiveSearch(e.target.value)}
                    placeholder=""
                    className="w-full h-10 pl-9 pr-9 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-900 focus:outline-none focus:border-rose-500"
                  />
                  {leftArchiveSearch && (
                    <button
                      type="button"
                      onClick={() => setLeftArchiveSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => setLeftArchiveFilter('unpaid')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                    leftArchiveFilter === 'unpaid'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {tx(language, 'Unpaid Dues', 'বকেয়া তালিকা')} (
                  {fmtDigits(leftArchiveStats.withUnpaidDue, language)})
                </button>
                <button
                  type="button"
                  onClick={() => setLeftArchiveFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                    leftArchiveFilter === 'all'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {tx(language, 'All Left', 'সকল স্কুল ত্যাগকারী')} (
                  {fmtDigits(leftArchiveStats.totalLeft, language)})
                </button>
              </div>
            </div>
          </section>

          {/* Left Students Archive Cards List */}
          <section className="space-y-3">
            {filteredLeftArchiveRows.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
                <Archive className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-bold text-slate-700">
                  {leftArchiveStats.totalLeft === 0
                    ? tx(
                        language,
                        'No students are currently in the Left / Due Archive.',
                        'বর্তমানে স্কুল ত্যাগ / বকেয়া আর্কাইভে কোনো শিক্ষার্থী নেই।'
                      )
                    : leftArchiveFilter === 'unpaid' && !leftArchiveSearch.trim()
                      ? tx(
                          language,
                          'No left students have unpaid dues right now.',
                          'বর্তমানে কোনো স্কুল ত্যাগকারী শিক্ষার্থীর অপরিশোধিত বকেয়া নেই।'
                        )
                      : tx(
                          language,
                          'No archived student matched your search.',
                          'আপনার অনুসন্ধানে কোনো আর্কাইভ শিক্ষার্থী পাওয়া যায়নি।'
                        )}
                </p>
                {leftArchiveFilter === 'unpaid' && leftArchiveStats.totalLeft > 0 && (
                  <button
                    type="button"
                    onClick={() => setLeftArchiveFilter('all')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800"
                  >
                    {tx(
                      language,
                      `View All ${leftArchiveStats.totalLeft} Left Student(s)`,
                      `সকল ${fmtDigits(leftArchiveStats.totalLeft, 'bn')} জন স্কুল ত্যাগকারী দেখুন`
                    )}
                  </button>
                )}
              </div>
            ) : (
              filteredLeftArchiveRows.slice(0, visibleLeftArchiveCount).map((row) => {
                const stu = row.student;
                const telHref = row.phoneDisplay
                  ? `tel:${row.phoneDisplay.replace(/[^\d+]/g, '')}`
                  : '';
                const isCollectingThis = collectingLeftStudentId === stu.id;

                return (
                  <div
                    key={stu.id}
                    className={`bg-white rounded-2xl border-2 p-4 shadow-xs space-y-3 ${
                      row.unpaidDue > 0 ? 'border-rose-200' : 'border-emerald-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      {/* Student Identity & Contact Details */}
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-extrabold text-slate-900">
                            {stu.fullName}
                          </h3>
                          {stu.fullNameBn && (
                            <span className="text-xs font-bold text-slate-500">
                              ({stu.fullNameBn})
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-extrabold border border-rose-200">
                            {tx(language, 'Left School', 'স্কুল ত্যাগ')}
                          </span>
                          {row.unpaidDue > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              {tx(language, 'Docs Locked', 'ডকুমেন্ট লক')}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1 text-xs text-slate-600">
                          <p>
                            <span className="font-semibold text-slate-500">
                              {tx(language, "Father's Name:", 'পিতার নাম:')}{' '}
                            </span>
                            <span className="font-bold text-slate-800">
                              {stu.fatherName || stu.guardianName || '—'}
                            </span>
                          </p>
                          <p>
                            <span className="font-semibold text-slate-500">
                              {tx(language, 'Phone:', 'মোবাইল:')}{' '}
                            </span>
                            {row.phoneDisplay ? (
                              <a
                                href={telHref}
                                className="font-bold font-mono-num text-emerald-700 hover:underline inline-flex items-center gap-1"
                              >
                                <Phone className="w-3 h-3" />
                                {row.phoneDisplay}
                              </a>
                            ) : (
                              <span>—</span>
                            )}
                          </p>
                          <p>
                            <span className="font-semibold text-slate-500">
                              {tx(language, 'Last Class / Session:', 'শেষ শ্রেণি / সেশন:')}{' '}
                            </span>
                            <span className="font-bold text-slate-800">
                              {localizeClassName(stu.className, language)} ·{' '}
                              {tx(language, 'Roll', 'রোল')} {fmtDigits(stu.rollNumber, language)} (
                              {fmtDigits(row.eduYear, language)})
                            </span>
                          </p>
                          <p>
                            <span className="font-semibold text-slate-500">
                              {tx(language, 'Leaving Date:', 'ত্যাগের তারিখ:')}{' '}
                            </span>
                            <span className="font-bold font-mono-num text-rose-700">
                              {stu.leftDate
                                ? formatDateDMY(stu.leftDate, language)
                                : tx(language, 'Recorded', 'নথিভুক্ত')}
                            </span>
                          </p>
                        </div>

                        {stu.leftReason && (
                          <p className="text-[11px] text-slate-500">
                            <span className="font-bold">{tx(language, 'Note:', 'মন্তব্য:')}</span>{' '}
                            {stu.leftReason}
                          </p>
                        )}
                      </div>

                      {/* Exact Unpaid Due Badge + Action Buttons */}
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-2.5 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                        <div
                          className={`rounded-xl px-3.5 py-2 border text-right min-w-[148px] ${
                            row.unpaidDue > 0
                              ? 'bg-rose-50 border-rose-200'
                              : 'bg-emerald-50 border-emerald-200'
                          }`}
                        >
                          <p
                            className={`text-[10px] font-bold uppercase tracking-wide ${
                              row.unpaidDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {row.unpaidDue > 0
                              ? row.eduYear === '2026'
                                ? tx(language, 'Unpaid Due 2026', 'অপরিশোধিত বকেয়া ২০২৬')
                                : tx(language, 'Exact Unpaid Due', 'অপরিশোধিত বকেয়া')
                              : tx(language, 'Due Status', 'বকেয়া অবস্থা')}
                          </p>
                          <p
                            className={`text-lg font-extrabold font-mono-num ${
                              row.unpaidDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {row.unpaidDue > 0
                              ? row.eduYear === '2026'
                                ? `Due 2026: ৳${fmtDigits(row.unpaidDue.toLocaleString(), language)}`
                                : `৳${fmtDigits(row.unpaidDue.toLocaleString(), language)}`
                              : tx(language, 'Paid / Clear (৳0)', 'পরিশোধিত (৳০)')}
                          </p>
                          {row.eduYear !== '2026' && row.due2026 > 0 && (
                            <p className="text-[10.5px] font-extrabold text-amber-800 font-mono-num mt-0.5">
                              Due 2026: ৳{fmtDigits(row.due2026.toLocaleString(), language)}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {canCollectStudentFee && row.unpaidDue > 0 && (
                            <button
                              type="button"
                              onClick={() => handleOpenLeftDueCollectForm(stu, row.unpaidDue)}
                              className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              {isCollectingThis
                                ? tx(language, 'Close Form', 'বন্ধ করুন')
                                : tx(language, 'Collect Old Due', 'বকেয়া আদায়')}
                            </button>
                          )}
                          {canManageLeftArchive && (
                            <button
                              type="button"
                              onClick={() => setConfirmReactivateStudent(stu)}
                              className="h-9 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#0B3B8C] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              {tx(language, 'Re-activate', 'পুনরায় সক্রিয়')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openEntityProfile({ kind: 'student', studentId: stu.id })
                            }
                            className="h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {tx(language, 'Profile', 'প্রোফাইল')}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Inline Old Due Payment Collection Panel (Headteacher Only) */}
                    {isCollectingThis && canCollectStudentFee && (
                      <form
                        onSubmit={(e) => void handleCollectLeftStudentDue(e, row)}
                        className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <p className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                            <Wallet className="w-4 h-4 text-emerald-700" />
                            {tx(
                              language,
                              `Collect Archived Old Due — ${stu.fullName} (Frozen Payable: ৳${Math.round(row.summary.accruedPayable).toLocaleString()} · Paid: ৳${Math.round(row.summary.totalPaid).toLocaleString()})`,
                              `আর্কাইভ বকেয়া আদায় — ${stu.fullNameBn || stu.fullName} (মোট প্রদেয়: ৳${fmtDigits(Math.round(row.summary.accruedPayable).toLocaleString(), 'bn')} · জমা: ৳${fmtDigits(Math.round(row.summary.totalPaid).toLocaleString(), 'bn')})`
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => setLeftDuePayAmount(String(row.unpaidDue))}
                            className="text-[11px] font-bold text-emerald-700 hover:underline"
                          >
                            {tx(language, 'Fill Full Due', 'সম্পূর্ণ বকেয়া বসান')} (৳
                            {fmtDigits(row.unpaidDue.toLocaleString(), language)})
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {tx(language, 'Amount Received (৳) *', 'আদায়কৃত টাকা (৳) *')}
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={1000000}
                              required
                              value={leftDuePayAmount}
                              onChange={(e) => setLeftDuePayAmount(e.target.value)}
                              className="w-full h-10 px-3 rounded-xl bg-white border border-emerald-300 text-sm font-extrabold font-mono-num text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {tx(language, 'Payment Method', 'পরিশোধের মাধ্যম')}
                            </label>
                            <select
                              value={leftDuePayMethod}
                              onChange={(e) =>
                                setLeftDuePayMethod(
                                  e.target.value as FeeReceiptRecord['paymentMethod']
                                )
                              }
                              className="w-full h-10 px-3 rounded-xl bg-white border border-emerald-300 text-xs font-bold text-slate-900"
                            >
                              {PAYMENT_METHODS.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {tx(language, 'Receipt Note', 'রসিদের মন্তব্য')}
                            </label>
                            <input
                              type="text"
                              value={leftDuePayNote}
                              onChange={(e) => setLeftDuePayNote(e.target.value)}
                              placeholder=""
                              className="w-full h-10 px-3 rounded-xl bg-white border border-emerald-300 text-xs text-slate-900"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setCollectingLeftStudentId(null)}
                            className="h-9 px-3.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            {tx(language, 'Cancel', 'বাতিল')}
                          </button>
                          <button
                            type="submit"
                            disabled={savingLeftDuePay}
                            className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {savingLeftDuePay
                              ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                              : tx(
                                  language,
                                  'Save Payment & Make Received Copy',
                                  'বকেয়া সংরক্ষণ ও মানি রসিদ তৈরি করুন'
                                )}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* View-only notice for Admin if student has unpaid due */}
                    {isStrictAdmin && row.unpaidDue > 0 && (
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span>
                          {tx(
                            language,
                            'Admin View-Only for fee collection: Headteacher collects the old due payment; once cleared (৳0), documents unlock automatically.',
                            'ফি আদায়ের ক্ষেত্রে এডমিন শুধুমাত্র দেখতে পারবেন: প্রধান শিক্ষক বকেয়া আদায় করবেন; বকেয়া ৳০ হলে ডকুমেন্ট স্বয়ংক্রিয়ভাবে আনলক হবে।'
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {filteredLeftArchiveRows.length > visibleLeftArchiveCount && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleLeftArchiveCount((prev) => prev + 24)}
                  className="min-h-[40px] px-5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 text-xs font-bold text-[#0B3B8C]"
                >
                  {tx(
                    language,
                    `Load More (${filteredLeftArchiveRows.length - visibleLeftArchiveCount} remaining)`,
                    `আরও দেখুন (${fmtDigits(filteredLeftArchiveRows.length - visibleLeftArchiveCount, language)} জন বাকি)`
                  )}
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          5. MONEY RECEIPT (OFFICE COPY & STUDENT COPY) MODAL (COPY, PDF & PRINT)
         ===================================================================== */}
      {activeReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[92dvh] flex flex-col bg-white rounded-2xl shadow-2xl my-auto">
            {/* Modal Top Action Bar (hidden during print) */}
            <div className="no-print shrink-0 rounded-t-2xl flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#0B3B8C] text-white">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-amber-300" />
                <h3 className="text-sm sm:text-base font-extrabold">
                  {tx(
                    language,
                    'Money Receipt (Office Copy & Student Copy)',
                    'মানি রসিদ (অফিস কপি ও শিক্ষার্থী কপি)'
                  )}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
                aria-label="Close receipt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Copy Receipt / Download PDF / Print Controls */}
            <div className="no-print flex flex-wrap items-center gap-2 px-4 py-3 bg-slate-50 border-b border-slate-200">
              <button
                type="button"
                onClick={() => void handleCopyReceiptData(activeReceipt, 'modal-active')}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] text-white font-bold text-xs sm:text-sm whitespace-nowrap"
              >
                {copiedReceiptKey === 'modal-active' ? (
                  <Check className="w-4 h-4 text-emerald-300" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copiedReceiptKey === 'modal-active'
                  ? tx(language, 'Copied!', 'কপি হয়েছে!')
                  : tx(language, 'Copy Receipt', 'রসিদ কপি করুন')}
              </button>

              <button
                type="button"
                disabled={Boolean(downloadingReceiptId)}
                onClick={() => void handleDownloadReceiptPdf()}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-bold text-xs sm:text-sm whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                {downloadingReceiptId
                  ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                  : tx(language, 'Download Receipt (PDF)', 'রসিদ ডাউনলোড (PDF)')}
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs sm:text-sm whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                {tx(language, 'Print', 'প্রিন্ট')}
              </button>
            </div>

            {/* Printable Dual-Copy Money Receipt Sheet (OFFICE COPY + Cut Line + STUDENT / GUARDIAN COPY) */}
            <div className="flex-1 min-h-0 p-4 sm:p-5 pb-[110px] bg-white space-y-4 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] rounded-b-2xl">
              {(
                [
                  { label: 'OFFICE COPY', badgeCls: 'bg-[#0B3B8C]' },
                  { label: 'STUDENT / GUARDIAN COPY', badgeCls: 'bg-emerald-700' },
                ] as const
              ).map((copySpec, copyIdx) => (
                <React.Fragment key={copySpec.label}>
                  {copyIdx === 1 && (
                    <div className="flex items-center gap-2 py-1">
                      <div className="flex-1 border-t-2 border-dashed border-slate-400" />
                      <span className="text-[10px] font-extrabold text-slate-500 tracking-wider whitespace-nowrap">
                        ✂ CUT HERE — OFFICE COPY / STUDENT COPY ✂
                      </span>
                      <div className="flex-1 border-t-2 border-dashed border-slate-400" />
                    </div>
                  )}
                  <div
                    data-keep-overflow-hidden="true"
                    className="relative overflow-hidden border-2 border-[#0B3B8C] rounded-xl p-3.5 sm:p-4 bg-white"
                  >
                    {/* Centered Official School Logo Watermark */}
                    <img
                      src={schoolLogoUrl}
                      alt=""
                      aria-hidden="true"
                      data-pdf-logo="true"
                      data-pdf-watermark="true"
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      style={{
                        position: 'absolute',
                        top: '54%',
                        left: '50%',
                        transform: 'translate(-50%, -50%)',
                        width: '280px',
                        height: '280px',
                        objectFit: 'contain',
                        opacity: 0.12,
                        pointerEvents: 'none',
                        zIndex: 0,
                      }}
                    />
                    <div className="relative z-10 space-y-3" style={{ position: 'relative', zIndex: 10 }}>
                    {/* School Codes & Copy Label */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
                      <span>School Code: {settings.schoolCode || '491957'}</span>
                      <span
                        className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold text-white tracking-wider ${copySpec.badgeCls}`}
                      >
                        {copySpec.label}
                      </span>
                      <span>EMIS Code: {settings.emisCode || '0070240143'}</span>
                    </div>

                    {/* School Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b-2 border-[#0B3B8C]">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={schoolLogoUrl}
                          alt="School Logo"
                          className="w-11 h-11 rounded-full object-cover border-2 border-amber-500 shrink-0"
                        />
                        <div>
                          <h4 className="text-sm sm:text-base font-extrabold text-[#0B3B8C] leading-tight">
                            Council Collegiate School and College
                          </h4>
                          <p className="text-[11px] text-slate-600 font-medium">
                            Council Bazar, Ranishankail, Thakurgaon | ESTD-2024
                          </p>
                        </div>
                      </div>
                      <div className="sm:text-right">
                        <p className="text-[11px] font-extrabold text-emerald-700 tracking-wide">
                          MONEY RECEIPT
                        </p>
                        <p className="text-xs font-extrabold text-slate-900 tabular-nums">
                          No: {fmtDigits(activeReceipt.receiptNo, language)}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Date: {formatDateDMY(activeReceipt.date, language)}
                        </p>
                      </div>
                    </div>

                    {/* Student Info */}
                    <div
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-slate-200 p-2.5 text-xs"
                      style={{ backgroundColor: 'transparent' }}
                    >
                      <div>
                        <span className="text-[10px] text-slate-500 font-semibold block">
                          {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
                        </span>
                        <span className="font-extrabold text-slate-900">
                          {activeReceipt.studentName}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 font-semibold block">
                          {tx(language, 'Class & Roll', 'শ্রেণি ও রোল')}
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {localizeClassName(activeReceipt.className, language)} · Roll{' '}
                          {activeReceipt.rollNumber
                            ? fmtDigits(activeReceipt.rollNumber, language)
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 font-semibold block">
                          {tx(language, 'Session', 'সেশন')}
                        </span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          {fmtDigits(activeReceipt.session, language)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 font-semibold block">
                          {tx(language, 'Method', 'মাধ্যম')}
                        </span>
                        <span className="font-bold text-emerald-700">
                          {activeReceipt.paymentMethod}
                        </span>
                      </div>
                    </div>

                    {/* Itemized Fee Table */}
                    <div className="overflow-hidden rounded-lg border border-slate-200" style={{ backgroundColor: 'transparent' }}>
                      <table className="money-receipt-table w-full text-xs" style={{ backgroundColor: 'transparent' }}>
                        <thead className="bg-[#0B3B8C] text-white">
                          <tr>
                            <th className="py-1.5 px-2.5 text-left font-bold">SL</th>
                            <th className="py-1.5 px-2.5 text-left font-bold">
                              {tx(language, 'Fee Type', 'ফির ধরন')}
                            </th>
                            <th className="py-1.5 px-2.5 text-left font-bold">
                              {tx(language, 'Month / Session', 'মাস / সেশন')}
                            </th>
                            <th className="py-1.5 px-2.5 text-right font-bold">
                              {tx(language, 'Amount (৳)', 'পরিমাণ (৳)')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200" style={{ backgroundColor: 'transparent' }}>
                          {activeReceipt.items.map((item, idx) => (
                            <tr key={`${item.label}-${idx}`} style={{ backgroundColor: 'transparent' }}>
                              <td className="py-1.5 px-2.5 font-semibold text-slate-500 tabular-nums" style={{ backgroundColor: 'transparent' }}>
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-1.5 px-2.5 font-bold text-slate-900" style={{ backgroundColor: 'transparent' }}>
                                {item.label}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600" style={{ backgroundColor: 'transparent' }}>
                                {item.month || activeReceipt.session}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-extrabold text-emerald-700 tabular-nums" style={{ backgroundColor: 'transparent' }}>
                                ৳{fmtDigits(Math.round(item.amount).toLocaleString(), language)}
                              </td>
                            </tr>
                          ))}
                          {Number(activeReceipt.discountApplied) > 0 && (
                            <tr style={{ backgroundColor: 'transparent' }}>
                              <td
                                colSpan={3}
                                className="py-1.5 px-2.5 font-bold text-amber-900"
                                style={{ backgroundColor: 'transparent' }}
                              >
                                {tx(language, 'Discount / Waiver', 'ছাড় / মওকুফ')}
                              </td>
                              <td
                                className="py-1.5 px-2.5 text-right font-extrabold text-amber-800 tabular-nums"
                                style={{ backgroundColor: 'transparent' }}
                              >
                                −৳
                                {fmtDigits(
                                  Math.round(Number(activeReceipt.discountApplied)).toLocaleString(),
                                  language
                                )}
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr
                            className="border-t-2 border-emerald-500"
                            style={{ backgroundColor: 'rgba(236, 253, 245, 0.5)' }}
                          >
                            <td colSpan={3} className="py-2 px-2.5 font-extrabold text-emerald-900">
                              {tx(language, 'TOTAL PAID (THIS RECEIPT)', 'মোট পরিশোধিত')}
                            </td>
                            <td className="py-2 px-2.5 text-right text-sm font-extrabold text-emerald-700 tabular-nums">
                              ৳
                              {fmtDigits(
                                Math.round(activeReceipt.totalPaid).toLocaleString(),
                                language
                              )}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* 4-Box Summary Strip */}
                    {(() => {
                      const modalCarried2026 = Math.max(
                        0,
                        Math.round(Number(activeReceipt.carriedForward2026Due) || 0)
                      );
                      const modalYearlyFee = Math.max(
                        0,
                        Math.round(
                          activeReceipt.currentYearTotalFee ??
                            Math.max(0, activeReceipt.totalPayable - modalCarried2026)
                        )
                      );
                      const modalRemDue = Math.max(
                        0,
                        Math.round(activeReceipt.accruedDueAmount ?? activeReceipt.remainingDue)
                      );
                      const modalIs2026 = String(activeReceipt.session || '').startsWith('2026');
                      const modalHistory = Array.isArray(activeReceipt.paymentHistory)
                        ? activeReceipt.paymentHistory
                        : [];
                      return (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                              <span className="text-slate-600 font-semibold block text-[10px]">
                                {tx(language, 'Yearly Total Fee', 'বাৎসরিক মোট ফি')}
                              </span>
                              <span className="text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums">
                                ৳{fmtDigits(modalYearlyFee.toLocaleString(), language)}
                              </span>
                              {modalCarried2026 > 0 && (
                                <span className="block text-[9.5px] font-extrabold text-amber-800 tabular-nums">
                                  + Due 2026: ৳{fmtDigits(modalCarried2026.toLocaleString(), language)}
                                </span>
                              )}
                            </div>
                            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2">
                              <span className="text-emerald-800 font-semibold block text-[10px]">
                                {tx(language, 'Paid Now', 'জমা')} (
                                {formatDateDMY(activeReceipt.date, 'en')})
                              </span>
                              <span className="text-xs sm:text-sm font-extrabold text-emerald-700 tabular-nums">
                                ৳
                                {fmtDigits(
                                  Math.round(activeReceipt.totalPaid).toLocaleString(),
                                  language
                                )}
                              </span>
                            </div>
                            <div className="rounded-lg bg-blue-50 border border-blue-200 p-2">
                              <span className="text-[#0B3B8C] font-semibold block text-[10px]">
                                {tx(language, 'Total Paid', 'মোট প্রদানকৃত')}
                              </span>
                              <span className="text-xs sm:text-sm font-extrabold text-[#0B3B8C] tabular-nums">
                                ৳
                                {fmtDigits(
                                  Math.round(activeReceipt.cumulativeTotalPaid).toLocaleString(),
                                  language
                                )}
                              </span>
                            </div>
                            <div
                              className={`rounded-lg border p-2 ${
                                modalRemDue > 0
                                  ? 'bg-rose-50 border-rose-200'
                                  : 'bg-emerald-50 border-emerald-200'
                              }`}
                            >
                              <span
                                className={`font-semibold block text-[10px] ${
                                  modalRemDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                                }`}
                              >
                                {tx(language, 'Remaining Due', 'অবশিষ্ট বকেয়া')}
                              </span>
                              <span
                                className={`text-xs sm:text-sm font-extrabold tabular-nums ${
                                  modalRemDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                                }`}
                              >
                                {modalRemDue === 0
                                  ? tx(language, 'Paid / Clear', 'পরিশোধিত')
                                  : modalIs2026
                                    ? `Due 2026: ৳${fmtDigits(modalRemDue.toLocaleString(), language)}`
                                    : `৳${fmtDigits(modalRemDue.toLocaleString(), language)}`}
                              </span>
                            </div>
                          </div>

                          {modalHistory.length > 0 && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                              <p className="text-[10px] font-extrabold text-slate-600 mb-1">
                                {tx(
                                  language,
                                  'Payment History Log (Date & Amount)',
                                  'জমার তালিকা (তারিখ ও পরিমাণ)'
                                )}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {modalHistory.map((h, hIdx) => (
                                  <span
                                    key={`${h.receiptNo || h.date}-${hIdx}`}
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums border ${
                                      h.isCurrent
                                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                                        : 'bg-white border-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {formatDateDMY(h.date, 'en')} · ৳
                                    {fmtDigits(Math.round(h.amount).toLocaleString(), language)}
                                    {h.isCurrent ? ` (${tx(language, 'Current', 'বর্তমান')})` : ''}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    {activeReceipt.notes && (
                      <p className="text-xs text-slate-600">
                        <span className="font-bold">{tx(language, 'Note:', 'মন্তব্য:')}</span>{' '}
                        {activeReceipt.notes}
                      </p>
                    )}

                    {/* Signatures Footer */}
                    <div className="grid grid-cols-2 gap-6 pt-5 text-center text-xs">
                      <div>
                        <p className="font-bold text-slate-800 mb-1">
                          {activeReceipt.collectedByName || htDisplayName}
                        </p>
                        <div className="border-t border-slate-400 pt-1 text-slate-600 font-bold">
                          {tx(language, 'Received By', 'গ্রহণকারী')}
                        </div>
                      </div>
                      <div>
                        {settings.headteacherSignature ? (
                          <img
                            src={settings.headteacherSignature}
                            alt="Headteacher Signature"
                            className="h-8 mx-auto object-contain mb-1"
                          />
                        ) : (
                          <p className="font-serif italic text-sm text-[#0B3B8C] mb-1">
                            {htDisplayName}
                          </p>
                        )}
                        <div className="border-t border-slate-800 pt-1 text-slate-800 font-bold">
                          {tx(language, 'Headteacher:', 'প্রধান শিক্ষক:')} {htDisplayName}
                        </div>
                      </div>
                    </div>
                    </div>
                  </div>
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Fee Collection Modal (Before Saving) */}
      <ConfirmModal
        open={Boolean(pendingCollectFeeConfirm)}
        destructive={false}
        busy={savingFee}
        title={tx(language, 'Confirm Fee Collection', 'ফি আদায় নিশ্চিত করুন')}
        message={
          pendingCollectFeeConfirm
            ? tx(
                language,
                `Confirm fee collection of ৳${pendingCollectFeeConfirm.collectedAmount.toLocaleString()} for ${pendingCollectFeeConfirm.student.fullName}?\n\nFee Type: ${pendingCollectFeeConfirm.feeType} (${pendingCollectFeeConfirm.month})\nPayment Method: ${pendingCollectFeeConfirm.paymentMethod}${
                  pendingCollectFeeConfirm.discountApplied > 0
                    ? `\nDiscount / Waiver: ৳${pendingCollectFeeConfirm.discountApplied.toLocaleString()}`
                    : ''
                }`,
                `${pendingCollectFeeConfirm.student.fullName}-এর জন্য ৳${fmtDigits(pendingCollectFeeConfirm.collectedAmount.toLocaleString(), 'bn')} ফি আদায় নিশ্চিত করবেন?\n\nফির ধরন: ${pendingCollectFeeConfirm.feeType} (${pendingCollectFeeConfirm.month})\nপেমেন্ট মাধ্যম: ${pendingCollectFeeConfirm.paymentMethod}${
                  pendingCollectFeeConfirm.discountApplied > 0
                    ? `\nছাড় / মওকুফ: ৳${fmtDigits(pendingCollectFeeConfirm.discountApplied.toLocaleString(), 'bn')}`
                    : ''
                }`
              )
            : ''
        }
        confirmLabel={tx(language, 'Confirm & Issue Receipt', 'নিশ্চিত করুন ও রসিদ তৈরি করুন')}
        onConfirm={() => void handleConfirmSaveFeeCollection()}
        onCancel={() => {
          if (!savingFee) setPendingCollectFeeConfirm(null);
        }}
      />

      {/* Confirm Teacher Salary Payment Modal (Before Saving) */}
      <ConfirmModal
        open={Boolean(pendingSalaryPayConfirm)}
        destructive={false}
        busy={savingSalaryPayment}
        title={tx(language, 'Confirm Salary Payment', 'বেতন প্রদান নিশ্চিত করুন')}
        message={
          pendingSalaryPayConfirm
            ? tx(
                language,
                `Confirm salary payment of ৳${pendingSalaryPayConfirm.paidAmount.toLocaleString()} to ${pendingSalaryPayConfirm.teacher.fullName}?\n\nPayment Type: ${pendingSalaryPayConfirm.paymentType} (${pendingSalaryPayConfirm.month})\nPayment Date: ${formatDateDMY(pendingSalaryPayConfirm.paymentDate, 'en')}\nPayment Method: ${pendingSalaryPayConfirm.paymentMethod}`,
                `${pendingSalaryPayConfirm.teacher.fullName}-কে ৳${fmtDigits(pendingSalaryPayConfirm.paidAmount.toLocaleString(), 'bn')} বেতন প্রদান নিশ্চিত করবেন?\n\nপেমেন্টের ধরন: ${pendingSalaryPayConfirm.paymentType} (${pendingSalaryPayConfirm.month})\nপ্রদানের তারিখ: ${formatDateDMY(pendingSalaryPayConfirm.paymentDate, 'bn')}\nপেমেন্ট মাধ্যম: ${pendingSalaryPayConfirm.paymentMethod}`
              )
            : ''
        }
        confirmLabel={tx(
          language,
          'Confirm & Generate Salary Receipt',
          'নিশ্চিত করুন ও বেতন রসিদ তৈরি করুন'
        )}
        onConfirm={() => void handleConfirmSaveSalaryPayment()}
        onCancel={() => {
          if (!savingSalaryPayment) setPendingSalaryPayConfirm(null);
        }}
      />

      {/* Edit Money Receipt Modal */}
      {editingReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[92dvh] flex flex-col bg-white rounded-2xl shadow-2xl my-auto">
            <div className="shrink-0 rounded-t-2xl flex items-center justify-between px-5 py-4 bg-[#0B3B8C] text-white">
              <div>
                <h3 className="text-base font-extrabold">
                  {tx(language, 'Edit Money Receipt', 'মানি রসিদ এডিট করুন')}
                </h3>
                <p className="text-xs text-blue-100">
                  {editingReceipt.receiptNo} · {editingReceipt.studentName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingReceipt(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25"
                aria-label="Close edit modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isStrictAdmin && (
              <div className="shrink-0 mx-5 mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p>
                  {tx(
                    language,
                    'Changes will not take effect immediately. Saving sends an approval request to the Admin.',
                    'পরিবর্তন তাৎক্ষণিকভাবে কার্যকর হবে না। সেভ করলে অ্যাডমিনের কাছে অনুমোদনের অনুরোধ যাবে।'
                  )}
                </p>
              </div>
            )}

            <form onSubmit={handleSubmitEditReceiptForm} className="flex-1 min-h-0 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] p-5 pb-[110px] space-y-3.5 rounded-b-2xl">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tx(language, 'Fee Category', 'ফির ধরন')}
                </label>
                <select
                  value={editFeeType}
                  onChange={(e) => setEditFeeType(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                >
                  {['Monthly Fee', 'Exam Fee', 'Session Fee', 'Admission Fee', 'Others Fee'].map(
                    (ft) => (
                      <option key={ft} value={ft}>
                        {ft}
                      </option>
                    )
                  )}
                  {![
                    'Monthly Fee',
                    'Exam Fee',
                    'Session Fee',
                    'Admission Fee',
                    'Others Fee',
                  ].includes(editFeeType) && <option value={editFeeType}>{editFeeType}</option>}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tx(language, 'Amount (৳)', 'পরিমাণ (৳)')} *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000000}
                    step="1"
                    inputMode="numeric"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                  </label>
                  <select
                    value={editPaymentMethod}
                    onChange={(e) =>
                      setEditPaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tx(language, 'Period / Month', 'মাস / সময়কাল')}
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={editMonth}
                  onChange={(e) => setEditMonth(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tx(language, 'Notes', 'মন্তব্য')}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingReceipt(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] text-white text-sm font-bold"
                >
                  {isStrictAdmin
                    ? tx(language, 'Save Changes', 'পরিবর্তন সেভ করুন')
                    : tx(language, 'Request Admin Approval', 'অ্যাডমিন অনুমোদন চান')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Money Receipt Edit / Delete (Headteacher requests delete -> Admin approves) */}
      <ConfirmModal
        open={Boolean(pendingReceiptConfirm)}
        destructive={pendingReceiptConfirm?.mode === 'delete'}
        busy={processingReceiptAction}
        title={
          pendingReceiptConfirm?.mode === 'delete'
            ? language === 'bn'
              ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.titleBn
              : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.titleEn
            : isStrictAdmin
              ? tx(language, 'Save Receipt Changes?', 'রসিদের পরিবর্তন সেভ করবেন?')
              : language === 'bn'
                ? ADMIN_APPROVAL_ALERT_MESSAGES.EDIT_FEE_RECEIPT.titleBn
                : ADMIN_APPROVAL_ALERT_MESSAGES.EDIT_FEE_RECEIPT.titleEn
        }
        message={
          pendingReceiptConfirm?.mode === 'delete'
            ? `${language === 'bn' ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.bn : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.en}\n\n${pendingReceiptConfirm.receipt.receiptNo} · ${pendingReceiptConfirm.receipt.studentName} · ৳${Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString()}`
            : pendingReceiptConfirm?.mode === 'edit'
              ? isStrictAdmin
                ? tx(
                    language,
                    `Update Money Receipt ${pendingReceiptConfirm.receipt.receiptNo} (${pendingReceiptConfirm.receipt.studentName}) from ৳${Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString()} to ৳${pendingReceiptConfirm.patch.amount.toLocaleString()}?\nStudent Total Paid, Remaining Due, and Net Balance will recalculate immediately.`,
                    `মানি রসিদ ${pendingReceiptConfirm.receipt.receiptNo} (${pendingReceiptConfirm.receipt.studentName}) ৳${fmtDigits(Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString(), 'bn')} থেকে ৳${fmtDigits(pendingReceiptConfirm.patch.amount.toLocaleString(), 'bn')} এ আপডেট করবেন?\nশিক্ষার্থীর মোট জমা, বাকি এবং নিট হিসাব স্বয়ংক্রিয়ভাবে হালনাগাদ হবে।`
                  )
                : `${language === 'bn' ? ADMIN_APPROVAL_ALERT_MESSAGES.EDIT_FEE_RECEIPT.bn : ADMIN_APPROVAL_ALERT_MESSAGES.EDIT_FEE_RECEIPT.en}\n\n${pendingReceiptConfirm.receipt.receiptNo} · ${pendingReceiptConfirm.receipt.studentName}\n${pendingReceiptConfirm.receipt.feeType} ৳${Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString()} → ${pendingReceiptConfirm.patch.feeType} ৳${pendingReceiptConfirm.patch.amount.toLocaleString()}`
              : ''
        }
        confirmLabel={
          pendingReceiptConfirm?.mode === 'delete'
            ? language === 'bn'
              ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.confirmBn
              : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.confirmEn
            : isStrictAdmin
              ? tx(language, 'Save Changes', 'পরিবর্তন সেভ করুন')
              : language === 'bn'
                ? ADMIN_APPROVAL_ALERT_MESSAGES.EDIT_FEE_RECEIPT.confirmBn
                : ADMIN_APPROVAL_ALERT_MESSAGES.EDIT_FEE_RECEIPT.confirmEn
        }
        onConfirm={handleConfirmReceiptAction}
        onCancel={() => {
          if (!processingReceiptAction) setPendingReceiptConfirm(null);
        }}
      />

      {/* Confirmation Modal for School Expense Delete Request (Headteacher -> Admin Approval) */}
      <ConfirmModal
        open={Boolean(pendingExpenseDeleteConfirm)}
        destructive={true}
        busy={requestingExpenseDelete}
        title={
          language === 'bn'
            ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_SCHOOL_EXPENSE.titleBn
            : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_SCHOOL_EXPENSE.titleEn
        }
        message={
          pendingExpenseDeleteConfirm
            ? `${language === 'bn' ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_SCHOOL_EXPENSE.bn : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_SCHOOL_EXPENSE.en}\n\n${pendingExpenseDeleteConfirm.title} · ৳${Math.round(Number(pendingExpenseDeleteConfirm.amount) || 0).toLocaleString()} (${formatDateDMY(pendingExpenseDeleteConfirm.expenseDate, language)})`
            : ''
        }
        confirmLabel={
          language === 'bn'
            ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_SCHOOL_EXPENSE.confirmBn
            : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_SCHOOL_EXPENSE.confirmEn
        }
        onConfirm={handleConfirmExpenseDeleteRequest}
        onCancel={() => {
          if (!requestingExpenseDelete) setPendingExpenseDeleteConfirm(null);
        }}
      />

      {/* Confirmation Modal for Student Due Fee Delete Request (Headteacher -> Admin Approval) */}
      <ConfirmModal
        open={Boolean(pendingDueDeleteConfirm)}
        destructive={true}
        busy={requestingDueDelete}
        title={
          language === 'bn'
            ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.titleBn
            : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.titleEn
        }
        message={
          pendingDueDeleteConfirm
            ? `${language === 'bn' ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.bn : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.en}\n\n${pendingDueDeleteConfirm.studentName} (${pendingDueDeleteConfirm.className}) · ৳${Math.round(Number(pendingDueDeleteConfirm.amount) || 0).toLocaleString()} — ${pendingDueDeleteConfirm.note}`
            : ''
        }
        confirmLabel={
          language === 'bn'
            ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.confirmBn
            : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_STUDENT_DUE.confirmEn
        }
        onConfirm={handleConfirmDueDeleteRequest}
        onCancel={() => {
          if (!requestingDueDelete) setPendingDueDeleteConfirm(null);
        }}
      />

      {/* Confirm Re-activate Left Student Modal */}
      <ConfirmModal
        open={Boolean(confirmReactivateStudent)}
        destructive={false}
        busy={reactivatingLeftBusy}
        title={tx(language, 'Re-activate Left Student?', 'শিক্ষার্থীকে পুনরায় সক্রিয় করবেন?')}
        message={
          confirmReactivateStudent
            ? tx(
                language,
                `Restore ${confirmReactivateStudent.fullName} (Class ${confirmReactivateStudent.className}, Roll ${confirmReactivateStudent.rollNumber}) back to Active status? They will reappear in active class rosters, QR attendance, and merit lists, and regular monthly tuition will resume.`,
                `${confirmReactivateStudent.fullNameBn || confirmReactivateStudent.fullName} (শ্রেণি ${localizeClassName(confirmReactivateStudent.className, 'bn')}, রোল ${fmtDigits(confirmReactivateStudent.rollNumber, 'bn')})-কে পুনরায় সক্রিয় (Active) করবেন? শিক্ষার্থী আবার সক্রিয় শ্রেণি তালিকা, QR হাজিরা ও মেধাতালিকায় যুক্ত হবে এবং নিয়মিত মাসিক বেতন চালু হবে।`
              )
            : ''
        }
        confirmLabel={tx(language, 'Re-activate Student', 'পুনরায় সক্রিয় করুন')}
        onConfirm={handleConfirmReactivateLeftStudent}
        onCancel={() => {
          if (!reactivatingLeftBusy) setConfirmReactivateStudent(null);
        }}
      />

      {/* Confirm Restore Resigned Teacher Modal (Headteacher Only) */}
      <ConfirmModal
        open={Boolean(confirmReactivateTeacher)}
        destructive={false}
        busy={reactivatingTeacherBusy}
        title={tx(language, 'Restore Resigned Teacher to Active?', 'পদত্যাগকারী শিক্ষককে পুনরায় সক্রিয় করবেন?')}
        message={
          confirmReactivateTeacher
            ? tx(
                language,
                `Restore ${confirmReactivateTeacher.fullName} back to Active status? Their resignation date will be cleared and regular monthly salary accrual and QR attendance will resume.`,
                `${confirmReactivateTeacher.fullName}-কে পুনরায় সক্রিয় (Active) করবেন? পদত্যাগের তারিখ মুছে যাবে এবং নিয়মিত মাসিক বেতন হিসাব ও QR হাজিরা পুনরায় চালু হবে।`
              )
            : ''
        }
        confirmLabel={tx(language, 'Restore to Active', 'পুনরায় সক্রিয় করুন')}
        onConfirm={handleConfirmReactivateTeacher}
        onCancel={() => {
          if (!reactivatingTeacherBusy) setConfirmReactivateTeacher(null);
        }}
      />

      {/* Universal Document Preview Modal for WebView / APK fallback — mounted on demand */}
      {universalPreviewOpen && activeReceipt && (
        <UniversalDocumentPreviewModal
          open={true}
          title={tx(language, 'Money Receipt (Received Copy)', 'মানি রসিদ (রিসিভড কপি)')}
          subtitle={`${activeReceipt.studentName} · ${activeReceipt.receiptNo}`}
          orientationBadge="Portrait"
          imageDataUrl={receiptPngUrl}
          filename={`Money_Receipt_${activeReceipt.studentName.replace(/[^a-zA-Z0-9]+/g, '_')}_${activeReceipt.receiptNo.replace(/[^a-zA-Z0-9-]+/g, '')}.pdf`}
          loading={generatingReceiptImg}
          onClose={() => setUniversalPreviewOpen(false)}
        />
      )}
    </div>
  );
};
