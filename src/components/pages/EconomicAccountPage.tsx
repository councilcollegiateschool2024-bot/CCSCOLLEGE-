import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Building2,
  Calculator,
  Calendar,
  CheckCircle2,
  Clock,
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
} from '../../lib/utils';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  downloadDataUrl,
  renderEconomicMoneyReceiptToPngDataUrl,
} from '../../lib/documentExport';
import { downloadPDF, isAndroidWebView, isCapacitorNative } from '../../lib/universalDownload';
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
  CLASS_LIST,
  type EconomicMoneyReceiptData,
  type EconomicReceiptItem,
  type FeeReceiptRecord,
  type SchoolExpenseCategory,
  type SchoolExpenseRecord,
  type StaffMember,
  type StudentRecord,
} from '../../types';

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

type EconomicCategory = 'student_fee' | 'school_expenses' | 'left_due_archive';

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
    markStaffResigned,
    reactivateResignedStaff,
    updateStudent,
    addStudentExtraDue,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const isStrictAdmin = effectiveRole === 'admin';
  const canCollectStudentFee = effectiveRole === 'headteacher';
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

  // Main category selector ("Student Fee" | "School Expenses")
  const [selectedCategory, setSelectedCategory] = useState<EconomicCategory>('student_fee');

  // --- Student Fee state ---
  const [selectedClass, setSelectedClass] = useState<string>('All');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedEduYear, setSelectedEduYear] = useState<string>(defaultEduYear);
  const [feeMonthLabel, setFeeMonthLabel] = useState<string>(() =>
    getCurrentMonthLabel(defaultEduYear)
  );
  const [feePaymentMethod, setFeePaymentMethod] =
    useState<FeeReceiptRecord['paymentMethod']>('Cash');
  const [feeNote, setFeeNote] = useState<string>('');

  // 5 explicit fee input boxes
  const [monthlyFeeInput, setMonthlyFeeInput] = useState<string>('');
  const [examFeeInput, setExamFeeInput] = useState<string>('');
  const [sessionFeeInput, setSessionFeeInput] = useState<string>('');
  const [admissionFeeInput, setAdmissionFeeInput] = useState<string>('');
  const [othersFeeInput, setOthersFeeInput] = useState<string>('');
  const [savingFee, setSavingFee] = useState<boolean>(false);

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

  // Money Receipt (Received Copy) modal & export preview
  const [activeReceipt, setActiveReceipt] = useState<EconomicMoneyReceiptData | null>(null);
  const [receiptPngUrl, setReceiptPngUrl] = useState<string | null>(null);
  const [generatingReceiptImg, setGeneratingReceiptImg] = useState<boolean>(false);
  const [universalPreviewOpen, setUniversalPreviewOpen] = useState<boolean>(false);

  // Money Receipt History Search + Edit / Delete Approval Flow
  const [receiptHistorySearch, setReceiptHistorySearch] = useState<string>('');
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
  const [expenseType, setExpenseType] = useState<SchoolExpenseCategory>('teacher_salary');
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
  const [pendingExpenseDeleteConfirm, setPendingExpenseDeleteConfirm] = useState<{
    id: string;
    title: string;
    category: SchoolExpenseCategory;
    amount: number;
    expenseDate: string;
  } | null>(null);
  const [requestingExpenseDelete, setRequestingExpenseDelete] = useState<boolean>(false);

  // --- Teacher Individual Salary Dashboard & Resignation state ---
  const [teacherSalarySearch, setTeacherSalarySearch] = useState<string>('');
  const [selectedSalaryStaffId, setSelectedSalaryStaffId] = useState<string>('');
  const [resignFormOpen, setResignFormOpen] = useState<boolean>(false);
  const [resignDateInput, setResignDateInput] = useState<string>(() => getTodayISO());
  const [resignReasonInput, setResignReasonInput] = useState<string>('');
  const [savingResignation, setSavingResignation] = useState<boolean>(false);
  const [confirmReactivateTeacher, setConfirmReactivateTeacher] = useState<StaffMember | null>(null);
  const [reactivatingTeacherBusy, setReactivatingTeacherBusy] = useState<boolean>(false);

  // --- Left / Due Archive state ---
  const [leftArchiveSearch, setLeftArchiveSearch] = useState<string>('');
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
      .filter((s) => s.status === 'left')
      .map((s) => {
        const eduYear = extractEducationYear(s.session || settings.academicSession);
        const summary = calculateStudentFeeSummary(s, fees, settings, eduYear);
        const unpaidDue = Math.max(0, Math.round(summary.accruedDueAmount));
        const phoneDisplay = formatDisplayMobile(s.normalizedPhone, s.phoneNumber);
        return {
          student: s,
          eduYear,
          summary,
          unpaidDue,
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
    for (const row of leftArchiveRows) {
      if (row.unpaidDue > 0) {
        withUnpaidDue += 1;
        totalUnpaidDue += row.unpaidDue;
      }
    }
    return {
      totalLeft: leftArchiveRows.length,
      withUnpaidDue,
      totalUnpaidDue,
    };
  }, [leftArchiveRows]);

  const filteredLeftArchiveRows = useMemo(() => {
    const q = leftArchiveSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return leftArchiveRows.filter((row) => {
      if (!q && leftArchiveFilter === 'unpaid' && row.unpaidDue <= 0) return false;
      if (q && leftArchiveFilter === 'unpaid' && row.unpaidDue <= 0) {
        // Still allow searching a cleared returning student only when filter is 'all', OR match both?
        // Let's keep strict filter behavior when filter === 'unpaid', unless user toggles 'All Left Students'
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
  }, [leftArchiveFilter, leftArchiveRows, leftArchiveSearch]);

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
          'Only the Headteacher (Md Sohel Rana) is authorized to collect student fees.',
          'শুধুমাত্র প্রধান শিক্ষক (মোঃ সোহেল রানা) শিক্ষার্থীর ফি আদায় করতে পারবেন।'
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

      const receiptPayload: EconomicMoneyReceiptData = {
        receiptNo: created.receiptNo,
        receiptId: created.id,
        date: getTodayISO(),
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
        cumulativeTotalPaid: updatedSummary.totalPaid,
        totalPayable: updatedSummary.yearlyTotal,
        previousDue,
        remainingDue: Math.max(0, Math.round(updatedSummary.accruedDueAmount)),
        accruedPayable: updatedSummary.accruedPayable,
        accruedDueAmount: updatedSummary.accruedDueAmount,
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

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (!isStudentEnrolledInYear(s, selectedEduYear, settings.academicSession)) return false;
      if (selectedClass !== 'All' && s.className !== selectedClass) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        (s.fullNameBn || '').toLowerCase().includes(q) ||
        String(s.rollNumber || '').toLowerCase().includes(q) ||
        String(s.phoneNumber || '').toLowerCase().includes(q)
      );
    });
  }, [activeStudents, selectedClass, selectedEduYear, settings.academicSession, studentSearch]);

  const selectedStudent: StudentRecord | null = useMemo(
    () => activeStudents.find((s) => s.id === selectedStudentId) || null,
    [activeStudents, selectedStudentId]
  );

  const selectedStudentSummary = useMemo(() => {
    if (!selectedStudent) return null;
    void calendarMonthKey;
    return calculateStudentFeeSummary(selectedStudent, fees, settings, selectedEduYear);
  }, [calendarMonthKey, fees, selectedEduYear, selectedStudent, settings]);

  const studentRecentReceipts = useMemo(() => {
    if (!selectedStudent) return [];
    return fees
      .filter((f) => f.studentId === selectedStudent.id)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 20);
  }, [fees, selectedStudent]);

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
    const q = receiptHistorySearch.trim().toLowerCase();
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
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 40);
  }, [fees, receiptHistorySearch, selectedClass]);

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

  const enteredFeeItems: EconomicReceiptItem[] = useMemo(() => {
    const list: EconomicReceiptItem[] = [];
    const monthly = parseFeeVal(monthlyFeeInput);
    const exam = parseFeeVal(examFeeInput);
    const session = parseFeeVal(sessionFeeInput);
    const admission = parseFeeVal(admissionFeeInput);
    const others = parseFeeVal(othersFeeInput);

    if (monthly > 0) {
      list.push({
        label: 'Monthly Fee',
        amount: monthly,
        month: feeMonthLabel || getCurrentMonthLabel(selectedEduYear),
      });
    }
    if (exam > 0) {
      list.push({ label: 'Exam Fee', amount: exam, month: selectedEduYear });
    }
    if (session > 0) {
      list.push({ label: 'Session Fee', amount: session, month: selectedEduYear });
    }
    if (admission > 0) {
      list.push({ label: 'Admission Fee', amount: admission, month: selectedEduYear });
    }
    if (others > 0) {
      list.push({ label: 'Others Fee', amount: others, month: selectedEduYear });
    }
    return list;
  }, [
    admissionFeeInput,
    examFeeInput,
    feeMonthLabel,
    monthlyFeeInput,
    othersFeeInput,
    selectedEduYear,
    sessionFeeInput,
  ]);

  const enteredFeeSubtotal = useMemo(
    () => enteredFeeItems.reduce((sum, i) => sum + i.amount, 0),
    [enteredFeeItems]
  );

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

  const handleSaveFeeAndMakeReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCollectStudentFee) {
      pushToast(
        'error',
        tx(
          language,
          'Only the Headteacher (Md Sohel Rana) is authorized to collect student fees.',
          'শুধুমাত্র প্রধান শিক্ষক (মোঃ সোহেল রানা) শিক্ষার্থীর ফি আদায় করতে পারবেন।'
        )
      );
      return;
    }
    if (!selectedStudent || !selectedStudentSummary) {
      pushToast('error', tx(language, 'Please select a student first.', 'অনুগ্রহ করে প্রথমে একজন শিক্ষার্থী নির্বাচন করুন।'));
      return;
    }
    if (enteredFeeItems.length === 0 || enteredFeeSubtotal <= 0) {
      pushToast(
        'error',
        tx(
          language,
          'Please enter an amount in at least one fee box.',
          'অনুগ্রহ করে কমপক্ষে একটি ফির ঘরে টাকার পরিমাণ লিখুন।'
        )
      );
      return;
    }

    setSavingFee(true);
    try {
      const previousDue = selectedStudentSummary.remainingYearlyBalance;
      const createdReceipts: FeeReceiptRecord[] = [];

      for (const item of enteredFeeItems) {
        const rec = await collectFee({
          studentId: selectedStudent.id,
          studentName: selectedStudent.fullName,
          className: selectedStudent.className,
          rollNumber: selectedStudent.rollNumber || '',
          feeType: item.label,
          month: item.month || selectedEduYear,
          session: selectedEduYear,
          amount: item.amount,
          paymentMethod: feePaymentMethod,
          notes: feeNote.trim(),
        });
        createdReceipts.push(rec);
      }

      // Compute fresh yearly summary immediately including just-saved records
      const mergedFeesForReceipt = [
        ...createdReceipts,
        ...fees.filter((f) => !createdReceipts.some((c) => c.id === f.id)),
      ];
      const updatedSummary = calculateStudentFeeSummary(
        selectedStudent,
        mergedFeesForReceipt,
        settings,
        selectedEduYear
      );

      const primaryReceiptNo =
        createdReceipts.length === 1
          ? createdReceipts[0].receiptNo
          : `${createdReceipts[0]?.receiptNo || `CCS-${new Date().getFullYear()}`}${
              createdReceipts.length > 1 ? ` (+${createdReceipts.length - 1})` : ''
            }`;

      const receiptPayload: EconomicMoneyReceiptData = {
        receiptNo: primaryReceiptNo,
        receiptId: createdReceipts[0]?.id,
        date: getTodayISO(),
        studentId: selectedStudent.id,
        studentName: selectedStudent.fullName,
        studentNameBn: selectedStudent.fullNameBn,
        className: selectedStudent.className,
        rollNumber: selectedStudent.rollNumber || '',
        session: selectedEduYear,
        paymentMethod: feePaymentMethod,
        items: enteredFeeItems,
        totalPaid: enteredFeeSubtotal,
        cumulativeTotalPaid: updatedSummary.totalPaid,
        totalPayable: updatedSummary.yearlyTotal,
        previousDue,
        remainingDue: updatedSummary.remainingYearlyBalance,
        accruedPayable: updatedSummary.accruedPayable,
        accruedDueAmount: updatedSummary.accruedDueAmount,
        advanceAmount: updatedSummary.advanceAmount,
        balanceStatus: updatedSummary.balanceStatus,
        elapsedMonths: updatedSummary.elapsedMonths,
        notes: feeNote.trim(),
        collectedByName:
          createdReceipts[0]?.collectedByName || currentProfile?.fullName || 'Headteacher Office',
      };

      // Clear the 5 input fields
      setMonthlyFeeInput('');
      setExamFeeInput('');
      setSessionFeeInput('');
      setAdmissionFeeInput('');
      setOthersFeeInput('');
      setFeeNote('');

      await openReceiptModalWithImage(receiptPayload);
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

  const handleOpenPastReceipt = async (r: FeeReceiptRecord) => {
    const matchedStudent =
      students.find((s) => s.id === r.studentId) ||
      (selectedStudent && selectedStudent.id === r.studentId ? selectedStudent : null);
    const receiptSessionYear = extractEducationYear(r.session || selectedEduYear);
    const summary = matchedStudent
      ? calculateStudentFeeSummary(matchedStudent, fees, settings, receiptSessionYear)
      : null;

    const currentAmt = Math.round(Number(r.amount) || 0);
    const yearlyTotal = summary ? summary.yearlyTotal : currentAmt;
    const cumulativePaid = summary ? summary.totalPaid : currentAmt;
    const remainingDue = summary ? summary.remainingYearlyBalance : 0;

    const payload: EconomicMoneyReceiptData = {
      receiptNo: r.receiptNo,
      receiptId: r.id,
      date: typeof r.createdAt === 'string' ? r.createdAt : getTodayISO(),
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
      cumulativeTotalPaid: cumulativePaid,
      totalPayable: yearlyTotal,
      previousDue: remainingDue + currentAmt,
      remainingDue,
      ...(summary
        ? {
            accruedPayable: summary.accruedPayable,
            accruedDueAmount: summary.accruedDueAmount,
            advanceAmount: summary.advanceAmount,
            balanceStatus: summary.balanceStatus,
            elapsedMonths: summary.elapsedMonths,
          }
        : {}),
      notes: r.notes || '',
      collectedByName: r.collectedByName || 'Headteacher Office',
    };
    await openReceiptModalWithImage(payload);
  };

  const handleDownloadReceiptPdf = async () => {
    if (!activeReceipt) return;
    let imgUrl = receiptPngUrl;
    if (!imgUrl) {
      setGeneratingReceiptImg(true);
      try {
        imgUrl = await renderEconomicMoneyReceiptToPngDataUrl({
          receipt: activeReceipt,
          settings,
          schoolLogoUrl,
          language,
        });
        setReceiptPngUrl(imgUrl || null);
      } finally {
        setGeneratingReceiptImg(false);
      }
    }
    if (!imgUrl) {
      pushToast('error', tx(language, 'Receipt image could not be generated.', 'রসিদের ছবি তৈরি করা যায়নি।'));
      return;
    }

    const safeFileName = `Money_Receipt_${activeReceipt.studentName.replace(/[^a-zA-Z0-9]+/g, '_')}_${activeReceipt.receiptNo.replace(/[^a-zA-Z0-9-]+/g, '')}.pdf`;

    if (isCapacitorNative() || isAndroidWebView()) {
      setUniversalPreviewOpen(true);
      return;
    }

    try {
      await downloadPDF(
        { imageDataUrl: imgUrl, orientation: 'portrait' },
        safeFileName,
        { dialogTitle: tx(language, 'Money Receipt (Received Copy)', 'মানি রসিদ (রিসিভড কপি)') }
      );
      pushToast('success', tx(language, 'Money Receipt PDF downloaded!', 'মানি রসিদ PDF ডাউনলোড হয়েছে!'));
    } catch {
      setUniversalPreviewOpen(true);
    }
  };

  const handleDownloadReceiptPng = async () => {
    if (!activeReceipt || !receiptPngUrl) return;
    const safeFileName = `Money_Receipt_${activeReceipt.studentName.replace(/[^a-zA-Z0-9]+/g, '_')}_${activeReceipt.receiptNo.replace(/[^a-zA-Z0-9-]+/g, '')}.png`;
    if (isCapacitorNative() || isAndroidWebView()) {
      setUniversalPreviewOpen(true);
      return;
    }
    try {
      await downloadDataUrl(receiptPngUrl, safeFileName);
      pushToast('success', tx(language, 'Receipt image downloaded!', 'রসিদের ছবি ডাউনলোড হয়েছে!'));
    } catch {
      setUniversalPreviewOpen(true);
    }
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

  // Automatic Monthly Teacher Salary Due / Paid (Clear) / Advance & Resignation Settlement summaries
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
          settings.academicSession,
          now
        )
      );
    }
    return map;
  }, [salaryStaffList, calendarMonthKey, schoolExpenses, settings.academicSession, teacherSalaries]);

  const filteredSalaryStaff = useMemo(() => {
    const q = teacherSalarySearch.trim().toLowerCase();
    if (!q) return salaryStaffList;
    return salaryStaffList.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        (m.fullNameBn || '').toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q) ||
        (m.resignationDate || '').toLowerCase().includes(q)
    );
  }, [salaryStaffList, teacherSalarySearch]);

  const selectedSalaryTeacher: StaffMember | null = useMemo(
    () => salaryStaffList.find((m) => m.id === selectedSalaryStaffId) || null,
    [salaryStaffList, selectedSalaryStaffId]
  );

  const selectedTeacherAccountSummary: TeacherAccountSalarySummary | null = useMemo(() => {
    if (!selectedSalaryTeacher) return null;
    return teacherAccountSummaryMap.get(selectedSalaryTeacher.id) || null;
  }, [selectedSalaryTeacher, teacherAccountSummaryMap]);

  const handleSelectSalaryTeacherCard = (member: StaffMember) => {
    setSelectedSalaryStaffId(member.id);
    setResignFormOpen(false);
    setResignDateInput(getTodayISO());
    setResignReasonInput('');
    setExpenseStaffId(member.id);
    setExpenseTitle(`Teacher Salary - ${member.fullName}`);
    const summary = teacherAccountSummaryMap.get(member.id);
    if (!expenseAmount) {
      if (summary && summary.dueAmount > 0) {
        setExpenseAmount(String(Math.round(summary.dueAmount)));
      } else if (!member.resignationDate && member.monthlySalary && member.monthlySalary > 0) {
        setExpenseAmount(String(Math.round(member.monthlySalary)));
      }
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
    setSelectedSalaryStaffId(id);
    const found = salaryStaffList.find((s) => s.id === id);
    if (found) {
      setExpenseTitle(`Teacher Salary - ${found.fullName}`);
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
    if (expenseType === 'teacher_salary' && !canManageTeacherSalary) {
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
      expenseType === 'teacher_salary'
        ? salaryStaffList.find((s) => s.id === expenseStaffId)
        : undefined;

    const computedTitle =
      expenseTitle.trim() ||
      (expenseType === 'teacher_salary'
        ? selectedTeacher
          ? selectedTeacher.resignationDate
            ? `Final Salary Settlement - ${selectedTeacher.fullName}`
            : `Teacher Salary - ${selectedTeacher.fullName}`
          : 'Teacher Salary'
        : expenseType === 'school_rent'
          ? 'School Rent'
          : 'Voucher Expense');

    setSavingExpense(true);
    try {
      await addSchoolExpense({
        category: expenseType,
        title: computedTitle,
        recipientName: selectedTeacher?.fullName || '',
        staffId: selectedTeacher?.id || '',
        periodMonth: expenseType === 'teacher_salary' ? expensePeriodMonth : '',
        expenseDate: expenseDate || getTodayISO(),
        amount: cleanAmt,
        paymentMethod: expenseMethod,
        notes: expenseNotes.trim(),
      });

      setExpenseAmount('');
      setExpenseNotes('');
      setExpenseTitle('');
      if (expenseType === 'teacher_salary') {
        setExpenseStaffId('');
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

    const q = expenseSearch.trim().toLowerCase();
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
  }, [expenseFilter, expenseSearch, schoolExpenses, unlinkedSalaryPayouts]);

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

  const htDisplayName = getLocalizedHeadteacherName(settings) || 'Md Sohel Rana';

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

  return (
    <div className="space-y-4 pb-6">
      {/* =====================================================================
          1. TOP NET BALANCE DASHBOARD (REAL-TIME EXECUTIVE SUMMARY)
         ===================================================================== */}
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
          <span className="text-[11px] font-bold bg-white/15 border border-white/20 px-2.5 py-1 rounded-lg">
            {tx(language, 'Session', 'সেশন')}: {fmtDigits(settings.academicSession, language)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Total Student Fee Collected */}
          <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-semibold text-emerald-200">
                {tx(language, 'Total Student Fee Collected', 'মোট শিক্ষার্থী ফি আদায়')}
              </span>
              <TrendingUp className="w-4 h-4 text-emerald-300 shrink-0" />
            </div>
            <p className="text-2xl font-extrabold tracking-tight text-white">
              ৳{fmtDigits(Math.round(totalFeeCollected).toLocaleString(), language)}
            </p>
            <p className="text-[11px] text-blue-100/80 mt-0.5">
              {fmtDigits(fees.length, language)}{' '}
              {tx(language, 'fee receipts recorded', 'টি ফি রসিদ সংরক্ষিত')}
            </p>
          </div>

          {/* Total School Expenses */}
          <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-semibold text-rose-200">
                {tx(language, 'Total School Expenses', 'মোট স্কুল খরচ')}
              </span>
              <TrendingDown className="w-4 h-4 text-rose-300 shrink-0" />
            </div>
            <p className="text-2xl font-extrabold tracking-tight text-white">
              ৳{fmtDigits(Math.round(totalSchoolExpenses).toLocaleString(), language)}
            </p>
            <p className="text-[11px] text-blue-100/80 mt-0.5">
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
            className={`rounded-xl border p-3.5 backdrop-blur-sm ${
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
            <p className="text-2xl font-extrabold tracking-tight text-white">
              {totalNetBalance < 0 ? '−' : ''}৳
              {fmtDigits(Math.abs(Math.round(totalNetBalance)).toLocaleString(), language)}
            </p>
            <p className="text-[11px] text-white/85 mt-0.5">
              {tx(language, 'Total Fee Collected − Total Expenses', 'মোট ফি আদায় − মোট স্কুল খরচ')}
            </p>
          </div>
        </div>
      </section>

      {/* =====================================================================
          2. MAIN CATEGORY DROPDOWN ("Select Category")
         ===================================================================== */}
      <section className="no-print bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                selectedCategory === 'left_due_archive'
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-blue-50 text-[#0B3B8C]'
              }`}
            >
              {selectedCategory === 'student_fee' ? (
                <Receipt className="w-5 h-5" />
              ) : selectedCategory === 'school_expenses' ? (
                <Building2 className="w-5 h-5" />
              ) : (
                <Archive className="w-5 h-5" />
              )}
            </div>
            <div>
              <label
                htmlFor="economic-category-select"
                className="block text-sm font-bold text-slate-900"
              >
                {tx(language, 'Select Category', 'ক্যাটাগরি নির্বাচন করুন (Select Category)')}
              </label>
              <p className="text-xs text-slate-500">
                {tx(
                  language,
                  'Choose Student Fee, School Expenses, or Left / Due Archive',
                  'শিক্ষার্থীর ফি আদায়, স্কুল খরচ অথবা স্কুল ত্যাগ বকেয়া আর্কাইভ নির্বাচন করুন'
                )}
              </p>
            </div>
          </div>

          <select
            id="economic-category-select"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as EconomicCategory)}
            className="w-full sm:w-72 px-3.5 py-2.5 rounded-xl border-2 border-[#0B3B8C]/30 bg-blue-50/40 text-sm font-bold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
          >
            <option value="student_fee">
              {tx(language, 'Student Fee', 'Student Fee (শিক্ষার্থী ফি)')}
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

      {/* =====================================================================
          3. STUDENT FEE PANEL
         ===================================================================== */}
      {selectedCategory === 'student_fee' && (
        <div className="no-print space-y-4">
          {/* Class Dropdown + Student Name Search Box */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 shadow-sm space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              {/* Class Dropdown */}
              <div className="sm:col-span-4">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tx(language, 'Class', 'শ্রেণি নির্বাচন করুন')}
                </label>
                <select
                  value={selectedClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value);
                  }}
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

              {/* Student Name Search Box */}
              <div className="sm:col-span-5">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tx(language, 'Search Student Name', 'শিক্ষার্থীর নাম খুঁজুন')}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder={tx(
                      language,
                      'Type student name or roll number...',
                      'শিক্ষার্থীর নাম বা রোল নম্বর লিখুন...'
                    )}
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

              {/* Education Year */}
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                </label>
                <select
                  value={selectedEduYear}
                  onChange={(e) => {
                    const yr = e.target.value;
                    setSelectedEduYear(yr);
                    setFeeMonthLabel(getCurrentMonthLabel(yr));
                    if (
                      selectedStudent &&
                      !isStudentEnrolledInYear(selectedStudent, yr, settings.academicSession)
                    ) {
                      setSelectedStudentId('');
                    }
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
            </div>

            {/* Matching Students List */}
            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#0B3B8C]" />
                  {tx(language, 'Select a Student', 'শিক্ষার্থী নির্বাচন করুন')} (
                  {tx(language, 'Session', 'সেশন')} {fmtDigits(selectedEduYear, language)} ·{' '}
                  {fmtDigits(filteredStudents.length, language)})
                </span>
                {selectedStudent && (
                  <button
                    type="button"
                    onClick={() => setSelectedStudentId('')}
                    className="text-xs font-semibold text-[#0B3B8C] hover:underline"
                  >
                    {tx(language, 'Clear selection', 'নির্বাচন বাতিল')}
                  </button>
                )}
              </div>

              {filteredStudents.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  {tx(
                    language,
                    `No students found for Session ${selectedEduYear} in this class/search.`,
                    `সেশন ${fmtDigits(selectedEduYear, language)}-এ এই শ্রেণি বা অনুসন্ধানে কোনো শিক্ষার্থী পাওয়া যায়নি।`
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                  {filteredStudents.map((stu) => {
                    const isSelected = stu.id === selectedStudentId;
                    const quickSummary = calculateStudentFeeSummary(
                      stu,
                      fees,
                      settings,
                      selectedEduYear
                    );
                    return (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => setSelectedStudentId(stu.id)}
                        className={`text-left rounded-xl border px-3 py-2.5 transition-all flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'border-[#0B3B8C] bg-blue-50/80 ring-2 ring-[#0B3B8C]/20'
                            : 'border-slate-200 bg-white hover:border-[#0B3B8C]/40 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {stu.fullName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {localizeClassName(stu.className, language)} ·{' '}
                            {tx(language, 'Roll', 'রোল')}{' '}
                            {stu.rollNumber ? fmtDigits(stu.rollNumber, language) : '—'}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                            quickSummary.balanceStatus === 'due'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : quickSummary.balanceStatus === 'advance'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : quickSummary.balanceStatus === 'no_due_added'
                                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                                  : quickSummary.balanceStatus === 'not_set'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {quickSummary.balanceStatus === 'due'
                            ? `${tx(language, 'Due', 'বাকি')}: ৳${fmtDigits(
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
                                  : tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Selected Student Total Fee Summary + 5 Fee Input Boxes */}
          {selectedStudent && selectedStudentSummary && (
            <section className="bg-white rounded-2xl border-2 border-[#0B3B8C]/20 p-4 sm:p-5 shadow-sm space-y-4">
              {/* Student Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3">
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
                  <div>
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
                      {selectedStudent.fullName}
                    </h2>
                    <p className="text-xs text-slate-600">
                      {localizeClassName(selectedStudent.className, language)} ·{' '}
                      {tx(language, 'Roll', 'রোল')}:{' '}
                      {selectedStudent.rollNumber
                        ? fmtDigits(selectedStudent.rollNumber, language)
                        : '—'}{' '}
                      · {tx(language, 'Year', 'শিক্ষাবর্ষ')}:{' '}
                      {fmtDigits(selectedEduYear, language)}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-[#0B3B8C]">
                  <UserCheck className="w-3.5 h-3.5" />
                  {tx(language, 'Fee Account Active', 'ফি হিসাব সক্রিয়')}
                </span>
              </div>

              {/* Academic-Year Student Fee Summary (2026: Manual Added Due Only | 2027+: Auto Monthly Through December) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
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
                    <p className="text-base sm:text-lg font-extrabold text-[#0B3B8C] mt-0.5 font-mono-num">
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

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <p className="text-[11px] font-semibold text-slate-600">
                    {selectedStudentSummary.isManualDueOnlyYear
                      ? tx(language, 'Total Payable (Added Dues)', 'মোট প্রদেয় (যোগকৃত বকেয়া)')
                      : tx(language, 'Total Payable (Up to Dec)', 'মোট প্রদেয় (ডিসেম্বর পর্যন্ত)')}
                  </p>
                  <p className="text-base sm:text-xl font-extrabold text-slate-900 mt-0.5 font-mono-num">
                    ৳{fmtDigits(Math.round(selectedStudentSummary.accruedPayable).toLocaleString(), language)}
                  </p>
                  {selectedStudentSummary.isManualDueOnlyYear ? (
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {tx(
                        language,
                        `${fmtDigits(selectedStudentSummary.extraDueRows.length, language)} added due entry(s)`,
                        `${fmtDigits(selectedStudentSummary.extraDueRows.length, 'bn')}টি বকেয়া এন্ট্রি`
                      )}
                    </p>
                  ) : selectedStudentSummary.carriedForward2026Due > 0 ? (
                    <p className="text-[10px] text-amber-700 font-semibold mt-0.5">
                      {tx(language, 'Incl. 2026 Due', '২০২৬ বকেয়াসহ')} ৳
                      {fmtDigits(Math.round(selectedStudentSummary.carriedForward2026Due).toLocaleString(), language)}
                    </p>
                  ) : selectedStudentSummary.extraDuesTotal > 0 ? (
                    <p className="text-[10px] text-amber-700 font-semibold mt-0.5">
                      {tx(language, 'Incl. Added Due', 'যোগকৃত বকেয়াসহ')} ৳
                      {fmtDigits(Math.round(selectedStudentSummary.extraDuesTotal).toLocaleString(), language)}
                    </p>
                  ) : (
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {tx(
                        language,
                        `Jan – Dec ${selectedEduYear}`,
                        `জানু – ডিসে ${fmtDigits(selectedEduYear, 'bn')}`
                      )}
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-center">
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {tx(language, 'Total Paid', 'মোট পরিশোধিত')}
                  </p>
                  <p className="text-base sm:text-xl font-extrabold text-emerald-700 mt-0.5 font-mono-num">
                    ৳{fmtDigits(Math.round(selectedStudentSummary.totalPaid).toLocaleString(), language)}
                  </p>
                  <p className="text-[10px] text-emerald-700/80 mt-0.5">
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
                      : selectedStudentSummary.isManualDueOnlyYear
                        ? tx(language, 'Due Balance', 'বকেয়া স্থিতি')
                        : tx(language, 'Due (Up to Dec)', 'বাকি (ডিসেম্বর পর্যন্ত)')}
                  </p>
                  <p
                    className={`text-base sm:text-xl font-extrabold mt-0.5 font-mono-num ${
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
                        : `৳${fmtDigits(Math.round(selectedStudentSummary.accruedDueAmount).toLocaleString(), language)}`}
                  </p>
                  <p className="text-[10px] font-semibold mt-0.5 text-slate-600">
                    {selectedStudentSummary.balanceStatus === 'no_due_added'
                      ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                      : selectedStudentSummary.balanceStatus === 'not_set'
                        ? tx(language, 'Fee Not Added', 'ফি নির্ধারিত নয়')
                        : selectedStudentSummary.balanceStatus === 'paid'
                          ? tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')
                          : selectedStudentSummary.balanceStatus === 'advance'
                            ? tx(language, 'Overpaid / Advance', 'অগ্রিম ব্যালেন্স')
                            : tx(language, 'Unpaid balance', 'বকেয়া রয়েছে')}
                  </p>
                </div>
              </div>

              {/* Current Balance Status Banner (2026: Manual Due Only | 2027+: Auto Monthly Through December) */}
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
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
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
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-extrabold border ${
                        selectedStudentSummary.balanceStatus === 'due'
                          ? 'bg-rose-600 text-white border-rose-700'
                          : selectedStudentSummary.balanceStatus === 'advance'
                            ? 'bg-blue-600 text-white border-blue-700'
                            : selectedStudentSummary.balanceStatus === 'no_due_added'
                              ? 'bg-slate-200 text-slate-700 border-slate-300'
                              : selectedStudentSummary.balanceStatus === 'not_set'
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-emerald-600 text-white border-emerald-700'
                      }`}
                    >
                      {selectedStudentSummary.balanceStatus === 'due'
                        ? `${tx(language, 'Due', 'বকেয়া')}: ৳${fmtDigits(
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
                              : tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {selectedStudentSummary.balanceStatus === 'no_due_added' ? (
                      tx(
                        language,
                        'Year 2026 uses manually added due fees only (no automatic monthly tuition). Use "Add Previous / Custom Due Fee (৳)" below to add a 2026 due entry.',
                        '২০২৬ শিক্ষাবর্ষে শুধুমাত্র হাতে যোগ করা বকেয়া ফি প্রযোজ্য (কোনো স্বয়ংক্রিয় মাসিক বেতন নেই)। ২০২৬ সালের বকেয়া যোগ করতে নিচের "বকেয়া ফি যোগ করুন" অপশন ব্যবহার করুন।'
                      )
                    ) : selectedStudentSummary.balanceStatus === 'not_set' ? (
                      tx(
                        language,
                        'Monthly tuition fee has not been configured yet for this student or class. Set a class or custom monthly fee rate to begin tracking dues through December.',
                        'এই শিক্ষার্থী বা শ্রেণির মাসিক বেতন এখনো নির্ধারণ করা হয়নি। ডিসেম্বর পর্যন্ত বকেয়া হিসাব শুরু করতে মাসিক ফি নির্ধারণ করুন।'
                      )
                    ) : (
                      <>
                        {selectedStudentSummary.isManualDueOnlyYear
                          ? tx(
                              language,
                              `2026 Total Payable (Added Dues)`,
                              `২০২৬ মোট প্রদেয় (যোগকৃত বকেয়া)`
                            )
                          : tx(
                              language,
                              `Total Payable (Jan – Dec ${selectedEduYear})`,
                              `মোট প্রদেয় (জানু – ডিসে ${fmtDigits(selectedEduYear, 'bn')})`
                            )}
                        :{' '}
                        <span className="font-extrabold text-slate-900">
                          ৳{fmtDigits(Math.round(selectedStudentSummary.accruedPayable).toLocaleString(), language)}
                        </span>{' '}
                        · {tx(language, 'Total Paid', 'মোট পরিশোধ')}:{' '}
                        <span className="font-extrabold text-emerald-700">
                          ৳{fmtDigits(Math.round(selectedStudentSummary.totalPaid).toLocaleString(), language)}
                        </span>
                      </>
                    )}
                  </p>
                  {selectedStudentSummary.balanceStatus !== 'not_set' &&
                    selectedStudentSummary.balanceStatus !== 'no_due_added' && (
                      <p className="text-[11px] text-slate-500">
                        {selectedStudentSummary.isManualDueOnlyYear
                          ? tx(
                              language,
                              'Calculated strictly from manually added 2026 due entries (automatic monthly tuition starts from January 2027).',
                              '২০২৬ সালের হাতে যোগ করা বকেয়া এন্ট্রি থেকে হিসাব করা হয়েছে (স্বয়ংক্রিয় মাসিক বেতন জানুয়ারি ২০২৭ থেকে শুরু হবে)।'
                            )
                          : selectedStudentSummary.balanceStatus === 'advance'
                            ? tx(
                                language,
                                'Total collected exceeds the full-year payable through December; excess amount is recorded as Advance.',
                                'ডিসেম্বর পর্যন্ত মোট প্রদেয় ফি-এর চেয়ে বেশি জমা হয়েছে; অতিরিক্ত অংশ অগ্রিম হিসেবে সংরক্ষিত আছে।'
                              )
                            : selectedStudentSummary.balanceStatus === 'paid'
                              ? tx(
                                  language,
                                  'Full academic year obligation through December is completely paid.',
                                  'ডিসেম্বর পর্যন্ত সম্পূর্ণ শিক্ষাবর্ষের ফি পরিশোধ হয়েছে।'
                                )
                              : tx(
                                  language,
                                  selectedStudentSummary.carriedForward2026Due > 0
                                    ? `Includes Jan–Dec monthly tuition, applicable fees & ৳${selectedStudentSummary.carriedForward2026Due.toLocaleString()} carried forward from 2026.`
                                    : 'Calculated cumulatively across all billable months through December plus applicable exams, admission & other fees.',
                                  selectedStudentSummary.carriedForward2026Due > 0
                                    ? `জানুয়ারি–ডিসেম্বর মাসিক বেতন, প্রযোজ্য ফি এবং ২০২৬ সালের বকেয়া জের ৳${fmtDigits(selectedStudentSummary.carriedForward2026Due.toLocaleString(), 'bn')} সহ হিসাব করা হয়েছে।`
                                    : 'জানুয়ারি থেকে ডিসেম্বর পর্যন্ত সকল প্রযোজ্য মাসের বেতন ও অন্যান্য ফি মিলিয়ে স্বয়ংক্রিয়ভাবে হিসাব করা হয়েছে।'
                                )}
                      </p>
                    )}
                </div>

                <div className="sm:text-right shrink-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {selectedStudentSummary.isManualDueOnlyYear
                      ? tx(language, 'Monthly Tuition (2026)', 'মাসিক বেতন (২০২৬)')
                      : tx(language, 'Monthly Fee Rate', 'মাসিক বেতন হার')}
                  </p>
                  {selectedStudentSummary.isManualDueOnlyYear ? (
                    <p className="text-sm font-extrabold text-slate-700">
                      {tx(language, 'Disabled (Manual Due)', 'প্রযোজ্য নয় (শুধু বকেয়া)')}
                    </p>
                  ) : selectedStudentSummary.isMonthlyFeeConfigured ? (
                    <p className="text-sm font-extrabold text-slate-900">
                      ৳{fmtDigits(Math.round(selectedStudentSummary.applicableMonthlyFee).toLocaleString(), language)}
                      <span className="text-xs font-semibold text-slate-500">
                        /{tx(language, 'month', 'মাস')}
                      </span>
                    </p>
                  ) : (
                    <p className="text-sm font-extrabold text-amber-800">
                      {tx(language, 'Not Set', 'নির্ধারিত নয়')}
                    </p>
                  )}
                </div>
              </div>

              {/* 5 Explicit Fee Input Boxes Form — Strictly Headteacher Only; Admin View-Only */}
              {canCollectStudentFee ? (
              <form onSubmit={handleSaveFeeAndMakeReceipt} className="space-y-4">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">
                    {tx(language, 'Enter Fee Amounts (৳)', 'ফি এর পরিমাণ লিখুন (৳)')}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    {/* 1. Monthly Fee */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <label
                        htmlFor="eco-monthly-fee"
                        className="block text-xs font-bold text-slate-800 mb-1"
                      >
                        {tx(language, 'Monthly Fee', 'মাসিক ফি (Monthly Fee)')}
                      </label>
                      <input
                        id="eco-monthly-fee"
                        type="number"
                        min={0}
                        max={1000000}
                        step="1"
                        inputMode="numeric"
                        value={monthlyFeeInput}
                        onChange={(e) => setMonthlyFeeInput(e.target.value)}
                        placeholder={`৳${selectedStudentSummary.applicableMonthlyFee || 0}`}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>

                    {/* 2. Exam Fee */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <label
                        htmlFor="eco-exam-fee"
                        className="block text-xs font-bold text-slate-800 mb-1"
                      >
                        {tx(language, 'Exam Fee', 'পরীক্ষার ফি (Exam Fee)')}
                      </label>
                      <input
                        id="eco-exam-fee"
                        type="number"
                        min={0}
                        max={1000000}
                        step="1"
                        inputMode="numeric"
                        value={examFeeInput}
                        onChange={(e) => setExamFeeInput(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>

                    {/* 3. Session Fee */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <label
                        htmlFor="eco-session-fee"
                        className="block text-xs font-bold text-slate-800 mb-1"
                      >
                        {tx(language, 'Session Fee', 'সেশন ফি (Session Fee)')}
                      </label>
                      <input
                        id="eco-session-fee"
                        type="number"
                        min={0}
                        max={1000000}
                        step="1"
                        inputMode="numeric"
                        value={sessionFeeInput}
                        onChange={(e) => setSessionFeeInput(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>

                    {/* 4. Admission Fee */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <label
                        htmlFor="eco-admission-fee"
                        className="block text-xs font-bold text-slate-800 mb-1"
                      >
                        {tx(language, 'Admission Fee', 'ভর্তি ফি (Admission Fee)')}
                      </label>
                      <input
                        id="eco-admission-fee"
                        type="number"
                        min={0}
                        max={1000000}
                        step="1"
                        inputMode="numeric"
                        value={admissionFeeInput}
                        onChange={(e) => setAdmissionFeeInput(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>

                    {/* 5. Others Fee */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <label
                        htmlFor="eco-others-fee"
                        className="block text-xs font-bold text-slate-800 mb-1"
                      >
                        {tx(language, 'Others Fee', 'অন্যান্য ফি (Others Fee)')}
                      </label>
                      <input
                        id="eco-others-fee"
                        type="number"
                        min={0}
                        max={1000000}
                        step="1"
                        inputMode="numeric"
                        value={othersFeeInput}
                        onChange={(e) => setOthersFeeInput(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                      />
                    </div>
                  </div>
                </div>

                {/* Secondary options: Month, Payment Method, Note */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {tx(language, 'Month (for Monthly Fee)', 'মাস (মাসিক ফির জন্য)')}
                    </label>
                    <select
                      value={feeMonthLabel}
                      onChange={(e) => setFeeMonthLabel(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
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

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                    </label>
                    <select
                      value={feePaymentMethod}
                      onChange={(e) =>
                        setFeePaymentMethod(e.target.value as FeeReceiptRecord['paymentMethod'])
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {tx(language, 'Note (Optional)', 'মন্তব্য (ঐচ্ছিক)')}
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={feeNote}
                      onChange={(e) => setFeeNote(e.target.value)}
                      placeholder={tx(language, 'e.g. Received in cash', 'যেমন: নগদে প্রাপ্ত')}
                      className="w-full px-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>
                </div>

                {/* Live Subtotal + Primary Submit CTA */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        {tx(language, 'Total Receiving Now', 'এখন মোট গ্রহণ')}
                      </p>
                      <p className="text-xl font-extrabold text-emerald-700">
                        ৳{fmtDigits(enteredFeeSubtotal.toLocaleString(), language)}
                      </p>
                    </div>
                    {enteredFeeSubtotal > 0 && (
                      <div className="pl-3 border-l border-slate-200">
                        <p className="text-[11px] font-semibold text-slate-500">
                          {tx(language, 'Est. Remaining Due', 'সম্ভাব্য অবশিষ্ট বাকি')}
                        </p>
                        <p className="text-sm font-extrabold text-slate-800">
                          ৳
                          {fmtDigits(
                            Math.max(
                              0,
                              selectedStudentSummary.remainingYearlyBalance - enteredFeeSubtotal
                            ).toLocaleString(),
                            language
                          )}
                        </p>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={savingFee || enteredFeeSubtotal <= 0}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold text-sm shadow-sm transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {savingFee
                      ? tx(language, 'Saving Payment...', 'সংরক্ষণ হচ্ছে...')
                      : tx(language, 'Save & Make Received Copy', 'সেভ ও রিসিভড কপি তৈরি করুন')}
                  </button>
                </div>
              </form>
              ) : (
                <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                    {isStrictAdmin ? <Eye className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs sm:text-sm font-extrabold text-amber-950">
                      {isStrictAdmin
                        ? tx(
                            language,
                            'View-Only Mode for Fee Collection (Headteacher Restricted)',
                            'ফি আদায়ের জন্য শুধুমাত্র দেখার অনুমতি (প্রধান শিক্ষকের জন্য সংরক্ষিত)'
                          )
                        : tx(
                            language,
                            'Fee Collection Restricted to Headteacher',
                            'ফি আদায় শুধুমাত্র প্রধান শিক্ষকের জন্য সংরক্ষিত'
                          )}
                    </p>
                    <p className="text-xs text-amber-900/90">
                      {isStrictAdmin
                        ? tx(
                            language,
                            `Collecting new student fees is strictly restricted to the Headteacher (${htDisplayName}). As Admin, you can review all dashboards, student fee histories, Money Receipts, and approve edit/delete requests.`,
                            `নতুন শিক্ষার্থী ফি আদায় শুধুমাত্র প্রধান শিক্ষক (${htDisplayName})-এর জন্য সংরক্ষিত। অ্যাডমিন হিসেবে আপনি সকল ড্যাশবোর্ড, ফি ইতিহাস ও মানি রসিদ দেখতে পারবেন এবং এডিট/ডিলিট অনুমোদন দিতে পারবেন।`
                          )
                        : tx(
                            language,
                            `Only the Headteacher (${htDisplayName}) is authorized to enter and collect student fees.`,
                            `শুধুমাত্র প্রধান শিক্ষক (${htDisplayName}) শিক্ষার্থীর ফি আদায় করতে পারবেন।`
                          )}
                    </p>
                  </div>
                </div>
              )}

              {/* Add Previous / Custom Due Fee (৳) — Headteacher Only (Admin Read-Only), Delete Requires Admin Approval */}
              {(canCollectStudentFee || selectedStudentSummary.extraDueRows.length > 0) && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                        <PlusCircle className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                          {tx(
                            language,
                            'Add Previous / Custom Due Fee (৳)',
                            'পূর্ববর্তী / কাস্টম বকেয়া ফি যোগ করুন (৳)'
                          )}
                        </h3>
                        <p className="text-[11px] text-slate-500">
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
                    </div>
                    {isStrictAdmin ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg">
                        <Eye className="w-3 h-3" />
                        {tx(language, 'Read-Only (Headteacher Adds)', 'শুধুমাত্র দেখার জন্য (প্রধান শিক্ষক যোগ করেন)')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                        <ShieldAlert className="w-3 h-3" />
                        {tx(language, 'Delete requires Admin Approval', 'ডিলিটে অ্যাডমিন অনুমোদন আবশ্যক')}
                      </span>
                    )}
                  </div>

                  {canCollectStudentFee && (
                    <form
                      onSubmit={handleAddStudentCustomDue}
                      className="rounded-xl bg-rose-50/50 border border-rose-200/80 p-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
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
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-bold font-mono-num text-slate-900 focus:outline-none focus:border-rose-500"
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
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-rose-500"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <button
                            type="submit"
                            disabled={savingCustomDue || !(Number(customDueAmount) > 0)}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold shadow-sm transition-colors min-h-[38px]"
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

                  {/* Itemized Log of Added Due Entries (Date, Amount, Note) */}
                  {selectedStudentSummary.extraDueRows.length > 0 && (
                    <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                        <span>
                          {tx(
                            language,
                            `Added Due Fee Log (${selectedEduYear})`,
                            `যোগকৃত বকেয়া ফি তালিকা (${fmtDigits(selectedEduYear, 'bn')})`
                          )}
                        </span>
                        <span>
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
                              className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-slate-900">{row.note}</span>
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
                                <p className="text-[11px] text-slate-500">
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
                                <div className="text-right">
                                  <p className="text-sm font-extrabold font-mono-num text-rose-700">
                                    ৳{fmtDigits(row.amount.toLocaleString(), language)}
                                  </p>
                                  {row.due !== row.amount && (
                                    <p className="text-[10px] font-semibold text-slate-500 font-mono-num">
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
                </div>
              )}

              {/* Recent Receipts for this Student */}
              {studentRecentReceipts.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h4 className="text-xs font-bold text-slate-700">
                      {tx(language, 'Money Receipts for This Student', 'এই শিক্ষার্থীর মানি রসিদসমূহ')} (
                      {fmtDigits(studentRecentReceipts.length, language)})
                    </h4>
                    {!isStrictAdmin && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                        <ShieldAlert className="w-3 h-3" />
                        {tx(
                          language,
                          'Edit/Delete requires Admin Approval',
                          'এডিট/ডিলিটে অ্যাডমিন অনুমোদন আবশ্যক'
                        )}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                    {studentRecentReceipts.map((r) => {
                      const pendingReqType = pendingReceiptApprovals.get(r.id);
                      return (
                        <div
                          key={r.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 bg-white text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-bold text-slate-800 truncate">
                                {r.feeType}{' '}
                                <span className="font-normal text-slate-500">
                                  ({r.month || r.session})
                                </span>
                              </p>
                              {pendingReqType && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                  <Clock className="w-3 h-3" />
                                  {pendingReqType === 'DELETE_FEE_RECEIPT'
                                    ? tx(language, 'Delete Pending Admin', 'ডিলিট অনুমোদন অপেক্ষমাণ')
                                    : tx(language, 'Edit Pending Admin', 'এডিট অনুমোদন অপেক্ষমাণ')}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {r.receiptNo} · {formatDateDMY(r.createdAt, language)} ·{' '}
                              {r.paymentMethod}
                            </p>
                          </div>
                          <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
                            <span className="font-extrabold text-emerald-700 mr-1">
                              ৳{fmtDigits(Math.round(Number(r.amount) || 0).toLocaleString(), language)}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleOpenPastReceipt(r)}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] font-bold text-[11px]"
                            >
                              {tx(language, 'Receipt', 'রসিদ')}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditReceiptModal(r)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px]"
                              title={tx(language, 'Edit Receipt', 'রসিদ এডিট করুন')}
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
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]"
                                title={tx(language, 'Request Delete Receipt', 'রসিদ ডিলিট অনুরোধ')}
                              >
                                <Trash2 className="w-3 h-3" />
                                {tx(language, 'Delete', 'ডিলিট')}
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

          {/* All Money Receipts / Fee Transaction History */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#0B3B8C]" />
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
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={receiptHistorySearch}
                  onChange={(e) => setReceiptHistorySearch(e.target.value)}
                  placeholder={tx(
                    language,
                    'Search receipt no, student...',
                    'রসিদ নম্বর বা শিক্ষার্থীর নাম খুঁজুন...'
                  )}
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                />
              </div>
            </div>

            {filteredAllReceipts.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                {tx(language, 'No fee receipts recorded yet.', 'এখনো কোনো মানি রসিদ সংরক্ষণ করা হয়নি।')}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {filteredAllReceipts.map((r) => {
                  const pendingReqType = pendingReceiptApprovals.get(r.id);
                  return (
                    <div
                      key={r.id}
                      className="p-3 sm:px-4 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-extrabold text-[#0B3B8C] bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                            {r.receiptNo}
                          </span>
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {r.studentName}
                          </p>
                          <span className="text-[11px] font-semibold text-slate-500">
                            ({localizeClassName(r.className, language)})
                          </span>
                          {pendingReqType && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              <Clock className="w-3 h-3" />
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
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
                        <span className="text-sm font-extrabold text-emerald-700 mr-1.5">
                          ৳{fmtDigits(Math.round(Number(r.amount) || 0).toLocaleString(), language)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleOpenPastReceipt(r)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0B3B8C] font-bold text-[11px]"
                        >
                          {tx(language, 'Receipt', 'রসিদ')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditReceiptModal(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px]"
                        >
                          <Pencil className="w-3 h-3" />
                          {tx(language, 'Edit', 'এডিট')}
                        </button>
                        {canRequestDelete && pendingReqType !== 'DELETE_FEE_RECEIPT' && (
                          <button
                            type="button"
                            onClick={() => setPendingReceiptConfirm({ mode: 'delete', receipt: r })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]"
                          >
                            <Trash2 className="w-3 h-3" />
                            {tx(language, 'Delete', 'ডিলিট')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          4. SCHOOL EXPENSES PANEL
         ===================================================================== */}
      {selectedCategory === 'school_expenses' && (
        <div className="no-print space-y-4">
          {/* Individual Teacher Monthly Salary Setup, Resignation Settlement & Automatic Due / Paid / Advance Dashboard */}
          {expenseType === 'teacher_salary' && (
            <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0B3B8C]" />
                    {tx(
                      language,
                      'Teacher Monthly Salary Summary & Ledger',
                      'শিক্ষক মাসিক বেতন সারসংক্ষেপ ও লেজার'
                    )}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {tx(
                      language,
                      `Live summary up to ${formatYYYYMM(calendarMonthKey, language)}. To set or edit monthly salary rates & start months, go to Menu → Settings → Teacher Salary Settings.`,
                      `${formatYYYYMM(calendarMonthKey, 'bn')} পর্যন্ত লাইভ হিসাব। মাসিক বেতনের হার ও শুরুর মাস নির্ধারণ বা পরিবর্তন করতে মেনু → সেটিংস → শিক্ষক বেতন সেটিংস ব্যবহার করুন।`
                    )}
                  </p>
                </div>

                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={teacherSalarySearch}
                    onChange={(e) => setTeacherSalarySearch(e.target.value)}
                    placeholder={tx(language, 'Search teacher name...', 'শিক্ষকের নাম খুঁজুন...')}
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
                </div>
              </div>

              {/* Headteacher-Only Read-Only Banner for Admin / Other Viewers */}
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
                        'Setting or editing monthly salaries, adding due salaries, marking teacher resignations, and recording teacher salary payments are restricted strictly to the Headteacher.',
                        'মাসিক বেতন নির্ধারণ বা পরিবর্তন, বকেয়া যোগ, পদত্যাগের তারিখ সংরক্ষণ এবং শিক্ষক বেতন প্রদান শুধুমাত্র প্রধান শিক্ষকের জন্য সংরক্ষিত।'
                      )}
                    </p>
                  </div>
                </div>
              )}

              {/* Teacher Selector Grid with Live Status & Resigned Badges */}
              {filteredSalaryStaff.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  {tx(language, 'No teachers found.', 'কোনো শিক্ষক পাওয়া যায়নি।')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                  {filteredSalaryStaff.map((member) => {
                    const summary = teacherAccountSummaryMap.get(member.id);
                    const isSelected = member.id === selectedSalaryStaffId;
                    const status = summary?.status || 'not_configured';
                    const isResigned = Boolean(summary?.isResigned);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => handleSelectSalaryTeacherCard(member)}
                        className={`text-left rounded-xl border px-3 py-2.5 transition-all flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'border-[#0B3B8C] bg-blue-50/80 ring-2 ring-[#0B3B8C]/20'
                            : isResigned
                              ? 'border-rose-200/80 bg-rose-50/30 hover:border-rose-300'
                              : 'border-slate-200 bg-white hover:border-[#0B3B8C]/40 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {member.fullName}
                            </p>
                            {isResigned && summary?.resignationDate && (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                                {tx(language, 'Resigned', 'পদত্যাগ')}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {summary && summary.hasConfiguredSalary
                              ? `৳${fmtDigits(summary.monthlyRate.toLocaleString(), language)}/${tx(language, 'mo', 'মাস')} · ${tx(language, 'From', 'শুরু')} ${formatYYYYMM(summary.startYearMonth, language)}`
                              : tx(language, 'Salary not configured', 'বেতন নির্ধারিত নয়')}
                          </p>
                        </div>

                        <span
                          className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                            status === 'due'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : status === 'advance'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : status === 'paid'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {status === 'due'
                            ? `${tx(language, 'Due', 'বাকি')}: ৳${fmtDigits(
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
                                  : tx(language, 'Paid (Clear)', 'পরিশোধিত')
                                : tx(language, 'Not Set', 'নির্ধারিত নয়')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Selected Teacher Salary Summary Dashboard */}
              {selectedSalaryTeacher && selectedTeacherAccountSummary && (
                <div className="rounded-2xl border-2 border-[#0B3B8C]/20 bg-slate-50/60 p-4 space-y-4">
                  {/* Header Row: Teacher Name, Start Month, Resignation Badge & Resign / Restore Action */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-200">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-slate-900">
                          {selectedSalaryTeacher.fullName}
                        </h3>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {selectedSalaryTeacher.designation || tx(language, 'Teacher', 'শিক্ষক')}
                        </span>
                        {selectedTeacherAccountSummary.isResigned &&
                          selectedTeacherAccountSummary.resignationDate && (
                            <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300">
                              {tx(language, 'Resigned on', 'পদত্যাগের তারিখ')}{' '}
                              {formatDateDMY(selectedTeacherAccountSummary.resignationDate, language)}
                            </span>
                          )}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {selectedTeacherAccountSummary.hasConfiguredSalary ? (
                          selectedTeacherAccountSummary.isResigned &&
                          selectedTeacherAccountSummary.resignationDate ? (
                            <>
                              {tx(language, 'Salary Started:', 'বেতন শুরু:')}{' '}
                              <strong>
                                {formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, language)}
                              </strong>{' '}
                              · {tx(language, 'Frozen on:', 'স্থগিত তারিখ:')}{' '}
                              <strong>
                                {formatDateDMY(selectedTeacherAccountSummary.resignationDate, language)}
                              </strong>{' '}
                              ({fmtDigits(selectedTeacherAccountSummary.elapsedMonths, language)}{' '}
                              {tx(language, 'month(s)', 'মাস')})
                            </>
                          ) : (
                            <>
                              {tx(language, 'Salary Started:', 'বেতন শুরু:')}{' '}
                              <strong>
                                {formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, language)}
                              </strong>{' '}
                              –{' '}
                              {formatYYYYMM(selectedTeacherAccountSummary.currentYearMonth, language)} (
                              {fmtDigits(selectedTeacherAccountSummary.elapsedMonths, language)}{' '}
                              {tx(language, 'month(s)', 'মাস')})
                            </>
                          )
                        ) : (
                          tx(
                            language,
                            'Monthly salary not configured yet. Set rate & start month in Menu → Settings → Teacher Salary Settings.',
                            'মাসিক বেতন এখনো নির্ধারিত হয়নি। মেনু → সেটিংস → শিক্ষক বেতন সেটিংস থেকে হার ও শুরুর মাস নির্ধারণ করুন।'
                          )
                        )}
                      </p>
                    </div>

                    {/* Headteacher-Only Resign / Restore Button */}
                    {canManageTeacherSalary && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!selectedTeacherAccountSummary.isResigned ? (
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
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold transition-colors"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              {tx(language, 'Mark as Resigned', 'পদত্যাগ চিহ্নিত করুন')}
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmReactivateTeacher(selectedSalaryTeacher)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {tx(language, 'Restore to Active', 'পুনরায় সক্রিয় করুন')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Inline Teacher Resignation Date Form (Headteacher Only) */}
                  {canManageTeacherSalary &&
                    resignFormOpen &&
                    !selectedTeacherAccountSummary.isResigned && (
                      <form
                        onSubmit={handleConfirmTeacherResignation}
                        className="rounded-xl bg-rose-50 border-2 border-rose-200 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                              {tx(
                                language,
                                `Mark ${selectedSalaryTeacher.fullName} as Resigned`,
                                `${selectedSalaryTeacher.fullName}-কে পদত্যাগ হিসেবে চিহ্নিত করুন`
                              )}
                            </p>
                            <p className="text-[11px] text-rose-700 mt-0.5">
                              {tx(
                                language,
                                'Automatic monthly salary addition will freeze strictly after the Resignation Date, and Final Salary Settlement will be calculated automatically.',
                                'পদত্যাগের তারিখের পর স্বয়ংক্রিয় মাসিক বেতন যোগ হওয়া বন্ধ হয়ে যাবে এবং চূড়ান্ত বেতন নিষ্পত্তি স্বয়ংক্রিয়ভাবে হিসাব হবে।'
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setResignFormOpen(false)}
                            className="p-1 rounded-lg hover:bg-rose-100 text-rose-700"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-4">
                            <label
                              htmlFor="teacher-resign-date-input"
                              className="block text-[11px] font-bold text-rose-900 mb-1"
                            >
                              {tx(language, 'Resignation Date *', 'পদত্যাগের তারিখ *')}
                            </label>
                            <input
                              id="teacher-resign-date-input"
                              type="date"
                              required
                              value={resignDateInput}
                              onChange={(e) => setResignDateInput(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-rose-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-rose-600"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label
                              htmlFor="teacher-resign-reason-input"
                              className="block text-[11px] font-bold text-rose-900 mb-1"
                            >
                              {tx(language, 'Note / Reason (optional)', 'কারণ / নোট (ঐচ্ছিক)')}
                            </label>
                            <input
                              id="teacher-resign-reason-input"
                              type="text"
                              maxLength={240}
                              value={resignReasonInput}
                              onChange={(e) => setResignReasonInput(e.target.value)}
                              placeholder={tx(
                                language,
                                'e.g. Left job / Personal reason',
                                'যেমন: চাকরি ত্যাগ / ব্যক্তিগত কারণ'
                              )}
                              className="w-full px-3 py-2 rounded-xl border border-rose-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-rose-600"
                            />
                          </div>
                          <div className="sm:col-span-3 flex items-end">
                            <button
                              type="submit"
                              disabled={savingResignation}
                              className="w-full h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-400 text-white text-xs font-extrabold shadow-sm"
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

                  {/* Resigned Teacher: Final Salary Settlement Executive Card */}
                  {selectedTeacherAccountSummary.isResigned &&
                  selectedTeacherAccountSummary.resignationDate ? (
                    <div className="rounded-xl border-2 border-rose-200 bg-rose-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                            <Calculator className="w-4 h-4 text-rose-700" />
                            {tx(
                              language,
                              'Final Salary Settlement (Frozen at Resignation Date)',
                              'চূড়ান্ত বেতন নিষ্পত্তি (পদত্যাগের তারিখ পর্যন্ত)'
                            )}
                          </p>
                          <p className="text-[11px] text-rose-800/90 mt-0.5">
                            {tx(
                              language,
                              `Resignation Date: ${formatDateDMY(selectedTeacherAccountSummary.resignationDate, 'en')} — No future monthly salaries accrue after this date.`,
                              `পদত্যাগের তারিখ: ${formatDateDMY(selectedTeacherAccountSummary.resignationDate, 'bn')} — এই তারিখের পর আর কোনো মাসিক বেতন যোগ হবে না।`
                            )}
                            {selectedSalaryTeacher.resignationReason
                              ? ` · ${selectedSalaryTeacher.resignationReason}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {/* 1. Total Earned up to Resignation Date */}
                        <div className="rounded-xl bg-white border border-rose-200 p-3">
                          <p className="text-[11px] font-semibold text-slate-600">
                            {tx(
                              language,
                              'Total Earned up to Resignation',
                              'পদত্যাগ পর্যন্ত মোট অর্জিত'
                            )}
                          </p>
                          <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                            ৳
                            {fmtDigits(
                              Math.round(
                                selectedTeacherAccountSummary.monthlyAccruedPayable
                              ).toLocaleString(),
                              language
                            )}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            {selectedTeacherAccountSummary.resignationMonthProrated &&
                            selectedTeacherAccountSummary.resignationWorkedDays &&
                            selectedTeacherAccountSummary.resignationMonthTotalDays
                              ? tx(
                                  language,
                                  `Pro-rata ${selectedTeacherAccountSummary.resignationWorkedDays}/${selectedTeacherAccountSummary.resignationMonthTotalDays} days in last month`,
                                  `শেষ মাসে ${fmtDigits(selectedTeacherAccountSummary.resignationWorkedDays, 'bn')}/${fmtDigits(selectedTeacherAccountSummary.resignationMonthTotalDays, 'bn')} দিনের হিসাব`
                                )
                              : `${fmtDigits(selectedTeacherAccountSummary.elapsedMonths, language)} ${tx(language, 'month(s) accrued', 'মাসের অর্জিত বেতন')}`}
                          </p>
                        </div>

                        {/* 2. Previous / Added Due */}
                        <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-3">
                          <p className="text-[11px] font-semibold text-amber-800">
                            {tx(language, 'Previous / Added Due', 'পূর্বের / যোগকৃত বকেয়া')}
                          </p>
                          <p className="text-lg font-extrabold text-amber-900 mt-0.5">
                            +৳
                            {fmtDigits(
                              Math.round(
                                selectedTeacherAccountSummary.manualDueTotal
                              ).toLocaleString(),
                              language
                            )}
                          </p>
                          <p className="text-[10px] text-amber-800/80 mt-0.5">
                            {tx(language, 'Added manual due', 'যোগকৃত বকেয়া এন্ট্রি')}
                          </p>
                        </div>

                        {/* 3. Total Paid */}
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                          <p className="text-[11px] font-semibold text-emerald-700">
                            {tx(language, 'Total Paid', 'মোট পরিশোধিত')}
                          </p>
                          <p className="text-lg font-extrabold text-emerald-700 mt-0.5">
                            −৳
                            {fmtDigits(
                              Math.round(selectedTeacherAccountSummary.totalPaid).toLocaleString(),
                              language
                            )}
                          </p>
                          <p className="text-[10px] text-emerald-700/80 mt-0.5">
                            {fmtDigits(selectedTeacherAccountSummary.paymentCount, language)}{' '}
                            {tx(language, 'payment(s) recorded', 'টি পেমেন্ট')}
                          </p>
                        </div>

                        {/* 4. Final Payable Due / Settled / Advance */}
                        <div
                          className={`rounded-xl border p-3 ${
                            selectedTeacherAccountSummary.dueAmount > 0
                              ? 'bg-rose-100 border-rose-300'
                              : selectedTeacherAccountSummary.advanceAmount > 0
                                ? 'bg-blue-50 border-blue-300'
                                : 'bg-emerald-50 border-emerald-300'
                          }`}
                        >
                          <p
                            className={`text-[11px] font-bold ${
                              selectedTeacherAccountSummary.dueAmount > 0
                                ? 'text-rose-800'
                                : selectedTeacherAccountSummary.advanceAmount > 0
                                  ? 'text-blue-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {tx(language, 'Final Settlement', 'চূড়ান্ত নিষ্পত্তি')}
                          </p>
                          <p
                            className={`text-base sm:text-lg font-extrabold mt-0.5 ${
                              selectedTeacherAccountSummary.dueAmount > 0
                                ? 'text-rose-800'
                                : selectedTeacherAccountSummary.advanceAmount > 0
                                  ? 'text-blue-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {selectedTeacherAccountSummary.dueAmount > 0
                              ? `${tx(language, 'Final Due', 'চূড়ান্ত বকেয়া')}: ৳${fmtDigits(
                                  Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                                  language
                                )}`
                              : selectedTeacherAccountSummary.advanceAmount > 0
                                ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                                    Math.round(
                                      selectedTeacherAccountSummary.advanceAmount
                                    ).toLocaleString(),
                                    language
                                  )}`
                                : tx(language, 'Settled (Clear)', 'নিষ্পন্ন (ক্লিয়ার)')}
                          </p>
                          <p className="text-[10px] text-slate-600 mt-0.5">
                            {tx(
                              language,
                              'Earned + Due − Paid',
                              'অর্জিত + বকেয়া − পরিশোধ'
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Active Teacher: 4-Card Monthly Teacher Salary Status Dashboard (Zero Whole-Year View) */
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {/* 1. Current Month Salary */}
                      <div className="rounded-xl bg-white border border-slate-200 p-3">
                        <p className="text-[11px] font-semibold text-slate-500">
                          {tx(language, 'Current Month Salary', 'চলতি মাসের বেতন')}
                        </p>
                        <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                          ৳
                          {fmtDigits(
                            Math.round(
                              selectedTeacherAccountSummary.currentMonthSalary
                            ).toLocaleString(),
                            language
                          )}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {formatYYYYMM(selectedTeacherAccountSummary.currentYearMonth, language)}
                        </p>
                      </div>

                      {/* 2. Added / Previous Due Salary */}
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3">
                        <p className="text-[11px] font-semibold text-amber-800">
                          {tx(language, 'Added / Previous Due', 'যোগকৃত / পূর্বের বকেয়া')}
                        </p>
                        <p className="text-lg font-extrabold text-amber-900 mt-0.5">
                          ৳
                          {fmtDigits(
                            Math.round(selectedTeacherAccountSummary.manualDueTotal).toLocaleString(),
                            language
                          )}
                        </p>
                        <p className="text-[10px] text-amber-800/80 mt-0.5">
                          {selectedTeacherAccountSummary.manualDueCount > 0
                            ? `${fmtDigits(selectedTeacherAccountSummary.manualDueCount, language)} ${tx(
                                language,
                                'manual due entry',
                                'টি বকেয়া এন্ট্রি'
                              )}`
                            : tx(language, 'No manual due added', 'কোনো পূর্বের বকেয়া নেই')}
                        </p>
                      </div>

                      {/* 3. Total Paid */}
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                        <p className="text-[11px] font-semibold text-emerald-700">
                          {tx(language, 'Total Paid', 'মোট পরিশোধিত')}
                        </p>
                        <p className="text-lg font-extrabold text-emerald-700 mt-0.5">
                          ৳
                          {fmtDigits(
                            Math.round(selectedTeacherAccountSummary.totalPaid).toLocaleString(),
                            language
                          )}
                        </p>
                        <p className="text-[10px] text-emerald-700/80 mt-0.5">
                          {fmtDigits(selectedTeacherAccountSummary.paymentCount, language)}{' '}
                          {tx(language, 'payment(s) recorded', 'টি পেমেন্ট সংরক্ষিত')}
                        </p>
                      </div>

                      {/* 4. Current Status Badge & Exact Amount */}
                      <div
                        className={`rounded-xl border p-3 ${
                          selectedTeacherAccountSummary.status === 'due'
                            ? 'bg-rose-50 border-rose-300'
                            : selectedTeacherAccountSummary.status === 'advance'
                              ? 'bg-blue-50 border-blue-300'
                              : selectedTeacherAccountSummary.status === 'paid'
                                ? 'bg-emerald-50 border-emerald-300'
                                : 'bg-slate-100 border-slate-200'
                        }`}
                      >
                        <p
                          className={`text-[11px] font-bold ${
                            selectedTeacherAccountSummary.status === 'due'
                              ? 'text-rose-700'
                              : selectedTeacherAccountSummary.status === 'advance'
                                ? 'text-blue-700'
                                : selectedTeacherAccountSummary.status === 'paid'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                          }`}
                        >
                          {tx(language, 'Current Status', 'বর্তমান অবস্থা')}
                        </p>
                        <p
                          className={`text-base sm:text-lg font-extrabold mt-0.5 ${
                            selectedTeacherAccountSummary.status === 'due'
                              ? 'text-rose-700'
                              : selectedTeacherAccountSummary.status === 'advance'
                                ? 'text-blue-700'
                                : selectedTeacherAccountSummary.status === 'paid'
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                          }`}
                        >
                          {selectedTeacherAccountSummary.status === 'due'
                            ? `${tx(language, 'Due', 'বাকি')}: ৳${fmtDigits(
                                Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                                language
                              )}`
                            : selectedTeacherAccountSummary.status === 'advance'
                              ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                                  Math.round(
                                    selectedTeacherAccountSummary.advanceAmount
                                  ).toLocaleString(),
                                  language
                                )}`
                              : selectedTeacherAccountSummary.status === 'paid'
                                ? tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')
                                : tx(language, 'Rate Not Set', 'হার নির্ধারিত নয়')}
                        </p>
                        <p className="text-[10px] text-slate-600 mt-0.5">
                          {selectedTeacherAccountSummary.hasConfiguredSalary
                            ? tx(
                                language,
                                `Auto-adds month-end from ${formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, 'en')}`,
                                `${formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, 'bn')} থেকে মাস শেষে যোগ হয়`
                              )
                            : tx(
                                language,
                                'Set Monthly Salary to begin tracking',
                                'ট্র্যাকিং শুরু করতে মাসিক বেতন সেট করুন'
                              )}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Strictly-From-Start-Month Breakdown (Zero prior months, Zero whole-year view) */}
                  {selectedTeacherAccountSummary.monthlyBreakdown.length > 0 && (
                    <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs font-extrabold text-slate-800">
                          {tx(
                            language,
                            `Monthly Salary Ledger (Starting ${formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, 'en')})`,
                            `মাসিক বেতন তালিকা (${formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, 'bn')} থেকে)`
                          )}
                        </p>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {tx(language, 'Total Accrued:', 'মোট অর্জিত:')} ৳
                          {fmtDigits(
                            Math.round(
                              selectedTeacherAccountSummary.monthlyAccruedPayable
                            ).toLocaleString(),
                            language
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedTeacherAccountSummary.monthlyBreakdown.map((entry) => (
                          <div
                            key={entry.yearMonth}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                              entry.isResignationMonth
                                ? 'bg-rose-50 border-rose-200 text-rose-800'
                                : 'bg-slate-50 border-slate-200 text-slate-800'
                            }`}
                          >
                            <span>{formatYYYYMM(entry.yearMonth, language)}</span>
                            <span className="font-extrabold">
                              ৳{fmtDigits(entry.earned.toLocaleString(), language)}
                            </span>
                            {entry.isProrated && entry.workedDays && entry.totalDays && (
                              <span className="text-[10px] text-rose-700">
                                ({fmtDigits(entry.workedDays, language)}/
                                {fmtDigits(entry.totalDays, language)} {tx(language, 'days', 'দিন')})
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick Prefill Action Strip (Headteacher Only) */}
                  {canManageTeacherSalary && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-slate-600">
                        {selectedTeacherAccountSummary.isResigned
                          ? selectedTeacherAccountSummary.dueAmount > 0
                            ? tx(
                                language,
                                'Prefill the Final Payable Due below to settle this resigned teacher’s account.',
                                'পদত্যাগকারী শিক্ষকের চূড়ান্ত বকেয়া পরিশোধ করতে নিচের বাটনে ক্লিক করুন।'
                              )
                            : tx(
                                language,
                                'This resigned teacher’s final salary settlement is cleared.',
                                'পদত্যাগকারী এই শিক্ষকের চূড়ান্ত বেতন হিসাব নিষ্পন্ন হয়েছে।'
                              )
                          : selectedTeacherAccountSummary.status === 'advance'
                            ? tx(
                                language,
                                'Advance balance will automatically cover upcoming months as each new month ends.',
                                'অগ্রিম প্রদত্ত টাকা পরবর্তী মাসের বেতনের সাথে স্বয়ংক্রিয়ভাবে সমন্বয় হবে।'
                              )
                            : tx(
                                language,
                                'Use the Record School Expense form below to log a salary or advance payout for this teacher.',
                                'এই শিক্ষকের বেতন বা অগ্রিম প্রদান সংরক্ষণ করতে নিচের ফর্মটি ব্যবহার করুন।'
                              )}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedTeacherAccountSummary.dueAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setExpenseStaffId(selectedSalaryTeacher.id);
                              setExpenseTitle(
                                selectedTeacherAccountSummary.isResigned
                                  ? `Final Salary Settlement - ${selectedSalaryTeacher.fullName}`
                                  : `Teacher Salary - ${selectedSalaryTeacher.fullName}`
                              );
                              setExpenseAmount(
                                String(Math.round(selectedTeacherAccountSummary.dueAmount))
                              );
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px]"
                          >
                            {selectedTeacherAccountSummary.isResigned
                              ? tx(language, 'Prefill Final Payable Due', 'চূড়ান্ত বকেয়া বসান')
                              : tx(language, 'Prefill Due', 'বকেয়া বসান')}{' '}
                            (৳
                            {fmtDigits(
                              Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                              language
                            )}
                            )
                          </button>
                        )}
                        {!selectedTeacherAccountSummary.isResigned &&
                          selectedTeacherAccountSummary.monthlyRate > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setExpenseStaffId(selectedSalaryTeacher.id);
                                setExpenseTitle(`Teacher Salary - ${selectedSalaryTeacher.fullName}`);
                                setExpenseAmount(
                                  String(Math.round(selectedTeacherAccountSummary.monthlyRate))
                                );
                              }}
                              className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[11px]"
                            >
                              {tx(language, 'Prefill 1 Month', '১ মাসের বেতন')} (৳
                              {fmtDigits(
                                Math.round(selectedTeacherAccountSummary.monthlyRate).toLocaleString(),
                                language
                              )}
                              )
                            </button>
                          )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Add Expense Form */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-sm">
            <h2 className="text-base font-extrabold text-slate-900 mb-3 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0B3B8C]" />
              {tx(language, 'Record School Expense', 'স্কুলের খরচ সংরক্ষণ করুন')}
            </h2>

            <form onSubmit={handleSaveSchoolExpense} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* Expense Type Dropdown */}
                <div>
                  <label
                    htmlFor="expense-type-select"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    {tx(language, 'Expense Type', 'খরচের ধরন (Expense Type)')}
                  </label>
                  <select
                    id="expense-type-select"
                    value={expenseType}
                    onChange={(e) => {
                      const next = e.target.value as SchoolExpenseCategory;
                      setExpenseType(next);
                      if (next !== 'teacher_salary') {
                        setExpenseStaffId('');
                      }
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  >
                    {EXPENSE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {language === 'bn' ? opt.labelBn : opt.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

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
                    placeholder={tx(language, 'Enter amount in BDT', 'টাকার পরিমাণ লিখুন')}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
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

              {/* Conditional Teacher Selector when Teacher Salary is chosen */}
              {expenseType === 'teacher_salary' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-indigo-50/50 border border-indigo-100">
                  <div>
                    <label className="block text-xs font-bold text-indigo-900 mb-1">
                      {tx(language, 'Select Teacher / Staff', 'শিক্ষক / স্টাফ নির্বাচন করুন')}
                    </label>
                    <select
                      value={expenseStaffId}
                      onChange={(e) => handleSelectExpenseStaff(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-indigo-200 bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    >
                      <option value="">
                        {tx(language, '-- Select Teacher / Staff --', '-- শিক্ষক / স্টাফ নির্বাচন করুন --')}
                      </option>
                      {salaryStaffList.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.fullName}
                          {member.designation ? ` (${member.designation})` : ''}
                          {member.resignationDate
                            ? ` [${tx(language, 'Resigned', 'পদত্যাগ')}: ${formatDateDMY(member.resignationDate, language)}]`
                            : ''}
                          {member.monthlySalary ? ` — ৳${member.monthlySalary.toLocaleString()}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-indigo-900 mb-1">
                      {tx(language, 'Salary Month', 'বেতনের মাস')}
                    </label>
                    <input
                      type="month"
                      value={expensePeriodMonth}
                      onChange={(e) => setExpensePeriodMonth(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-indigo-200 bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Optional Title / Voucher / Payee */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {expenseType === 'voucher'
                      ? tx(language, 'Voucher Title / Purpose', 'ভাউচারের শিরোনাম / উদ্দেশ্য')
                      : expenseType === 'school_rent'
                        ? tx(language, 'Rent Period / Title', 'ভাড়ার বিবরণ / মাস')
                        : tx(language, 'Title (Auto-filled)', 'শিরোনাম')}
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={expenseTitle}
                    onChange={(e) => setExpenseTitle(e.target.value)}
                    placeholder={
                      expenseType === 'voucher'
                        ? tx(language, 'e.g. Chalk, Stationery, Electricity Bill', 'যেমন: চক, স্টেশনারি, বিদ্যুৎ বিল')
                        : expenseType === 'school_rent'
                          ? tx(language, 'e.g. School Building Rent - March', 'যেমন: স্কুল ভবন ভাড়া - মার্চ')
                          : tx(language, 'e.g. Teacher Salary', 'যেমন: শিক্ষক বেতন')
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
                </div>

                {/* Payment Method */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                  </label>
                  <select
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
                    placeholder={tx(
                      language,
                      'Details, voucher no. or remarks...',
                      'বিস্তারিত বিবরণ বা ভাউচার নম্বর...'
                    )}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CED0D4] bg-white text-sm text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
                </div>
              </div>

              {expenseType === 'teacher_salary' && !canManageTeacherSalary ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-amber-900">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {tx(
                      language,
                      'Only the Headteacher can record Teacher Salary payouts. Switch Expense Type to Voucher or School Rent to record other expenses.',
                      'শুধুমাত্র প্রধান শিক্ষক শিক্ষকদের বেতন প্রদান সংরক্ষণ করতে পারবেন। অন্য খরচের জন্য ভাউচার বা স্কুল ভাড়া নির্বাচন করুন।'
                    )}
                  </span>
                </div>
              ) : (
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingExpense || !expenseAmount || Number(expenseAmount) <= 0}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold text-sm shadow-sm transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {savingExpense
                      ? tx(language, 'Saving Expense...', 'সংরক্ষণ হচ্ছে...')
                      : tx(language, 'Save Expense', 'খরচ সংরক্ষণ করুন (Save Expense)')}
                  </button>
                </div>
              )}
            </form>
          </section>

          {/* School Expenses Ledger List */}
          <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {tx(language, 'School Expense List', 'স্কুলের খরচের তালিকা')} (
                  {fmtDigits(unifiedExpenseRows.length, language)})
                </h3>
                <p className="text-xs text-slate-500">
                  {tx(
                    language,
                    'Every saved expense automatically deducts from the Total Net Balance.',
                    'প্রতিটি খরচ সংরক্ষণের সাথে সাথে মোট নিট হিসাব থেকে স্বয়ংক্রিয়ভাবে বিয়োগ হয়।'
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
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

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={expenseSearch}
                    onChange={(e) => setExpenseSearch(e.target.value)}
                    placeholder={tx(language, 'Filter expenses...', 'খরচ খুঁজুন...')}
                    className="pl-8 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0B3B8C]"
                  />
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
                {unifiedExpenseRows.map((row) => {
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
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              <Clock className="w-3 h-3" />
                              {tx(language, 'Delete Pending Admin', 'ডিলিট অনুমোদন অপেক্ষমাণ')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {formatDateDMY(row.expenseDate, language)} · {row.paymentMethod}
                          {row.periodMonth ? ` · ${row.periodMonth}` : ''} ·{' '}
                          {tx(language, 'By', 'সংরক্ষণকারী')}: {row.recordedByName}
                        </p>
                        {row.notes && (
                          <p className="text-xs text-slate-600 line-clamp-2">{row.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <span className="text-base font-extrabold text-rose-700">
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
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          4B. LEFT / DUE ARCHIVE PANEL (FORMER STUDENTS WITH FROZEN TUITION & DUES)
         ===================================================================== */}
      {selectedCategory === 'left_due_archive' && (
        <div className="no-print space-y-4">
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
                  {tx(language, 'Fee Collection: Headteacher Only', 'ফি আদায়: শুধুমাত্র প্রধান শিক্ষক')}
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
              </div>
            </div>

            {/* Search Bar (Name or Phone Number) + Filter Toggle */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={leftArchiveSearch}
                  onChange={(e) => setLeftArchiveSearch(e.target.value)}
                  placeholder={tx(
                    language,
                    'Search returning student by Name, Father Name, or Phone Number...',
                    'ফিরে আসা শিক্ষার্থীর নাম, পিতার নাম বা মোবাইল নম্বর দিয়ে খুঁজুন...'
                  )}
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
              filteredLeftArchiveRows.map((row) => {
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
                          className={`rounded-xl px-3.5 py-2 border text-right min-w-[138px] ${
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
                              ? tx(language, 'Exact Unpaid Due', 'অপরিশোধিত বকেয়া')
                              : tx(language, 'Due Status', 'বকেয়া অবস্থা')}
                          </p>
                          <p
                            className={`text-lg font-extrabold font-mono-num ${
                              row.unpaidDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {row.unpaidDue > 0
                              ? `৳${fmtDigits(row.unpaidDue.toLocaleString(), language)}`
                              : tx(language, 'Cleared (৳0)', 'পরিশোধিত (৳০)')}
                          </p>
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
                              placeholder={tx(
                                language,
                                'Old Due Recovery (Left School)',
                                'বকেয়া পরিশোধ (স্কুল ত্যাগ)'
                              )}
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
          </section>
        </div>
      )}

      {/* =====================================================================
          5. MONEY RECEIPT (RECEIVED COPY) MODAL (PRINTABLE & DOWNLOADABLE)
         ===================================================================== */}
      {activeReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden my-auto">
            {/* Modal Top Action Bar (hidden during print) */}
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#0B3B8C] text-white">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-amber-300" />
                <h3 className="text-sm sm:text-base font-extrabold">
                  {tx(language, 'Money Receipt (Received Copy)', 'মানি রসিদ (রিসিভড কপি)')}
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

            {/* Download / Print Controls */}
            <div className="no-print flex flex-wrap items-center gap-2 px-4 py-3 bg-slate-50 border-b border-slate-200">
              <button
                type="button"
                disabled={generatingReceiptImg}
                onClick={() => void handleDownloadReceiptPdf()}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-bold text-xs sm:text-sm"
              >
                <Download className="w-4 h-4" />
                {tx(language, 'Download / Save Receipt (PDF)', 'রসিদ ডাউনলোড (PDF)')}
              </button>

              <button
                type="button"
                disabled={generatingReceiptImg || !receiptPngUrl}
                onClick={() => void handleDownloadReceiptPng()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs sm:text-sm"
              >
                <Download className="w-4 h-4" />
                {tx(language, 'Save Image', 'ছবি সেভ')}
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs sm:text-sm"
              >
                <Printer className="w-4 h-4" />
                {tx(language, 'Print', 'প্রিন্ট')}
              </button>
            </div>

            {/* Printable Institutional Money Receipt Sheet */}
            <div className="p-4 sm:p-6 bg-white">
              <div className="border-2 border-[#0B3B8C] rounded-xl p-4 sm:p-5 space-y-4">
                {/* School Codes Row */}
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                  <span>School Code: {settings.schoolCode || '491957'}</span>
                  <span>EMIS Code: {settings.emisCode || '0070240143'}</span>
                </div>

                {/* School Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b-2 border-[#0B3B8C]">
                  <div className="flex items-center gap-3">
                    <img
                      src={schoolLogoUrl}
                      alt="School Logo"
                      className="w-12 h-12 rounded-full object-cover border-2 border-amber-500 shrink-0"
                    />
                    <div>
                      <h4 className="text-base sm:text-lg font-extrabold text-[#0B3B8C] leading-tight">
                        Council Collegiate School and College
                      </h4>
                      <p className="text-xs text-slate-600 font-medium">
                        Council Bazar, Ranishankail, Thakurgaon | ESTD-2024
                      </p>
                    </div>
                  </div>
                  <div className="sm:text-right">
                    <span className="inline-block px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-extrabold tracking-wide">
                      MONEY RECEIPT (RECEIVED COPY)
                    </span>
                    <p className="text-xs font-bold text-slate-800 mt-1">
                      Receipt No: {fmtDigits(activeReceipt.receiptNo, language)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Date: {formatDateDMY(activeReceipt.date, language)}
                    </p>
                  </div>
                </div>

                {/* Student Info */}
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs">
                  <div>
                    <span className="text-slate-500 font-semibold block">
                      {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {activeReceipt.studentName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold block">
                      {tx(language, 'Class & Roll', 'শ্রেণি ও রোল')}
                    </span>
                    <span className="text-sm font-bold text-slate-900">
                      {localizeClassName(activeReceipt.className, language)} · Roll{' '}
                      {activeReceipt.rollNumber ? fmtDigits(activeReceipt.rollNumber, language) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold block">
                      {tx(language, 'Session / Year', 'সেশন / শিক্ষাবর্ষ')}
                    </span>
                    <span className="font-bold text-slate-800">
                      {fmtDigits(activeReceipt.session, language)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold block">
                      {tx(language, 'Payment Method', 'পেমেন্ট মাধ্যম')}
                    </span>
                    <span className="font-bold text-emerald-700">
                      {activeReceipt.paymentMethod}
                    </span>
                  </div>
                </div>

                {/* Itemized Fee Table */}
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-[#0B3B8C] text-white">
                      <tr>
                        <th className="py-2 px-3 text-left font-bold">SL</th>
                        <th className="py-2 px-3 text-left font-bold">
                          {tx(language, 'Fee Description', 'ফির বিবরণ')}
                        </th>
                        <th className="py-2 px-3 text-left font-bold">
                          {tx(language, 'Period', 'সময়কাল')}
                        </th>
                        <th className="py-2 px-3 text-right font-bold">
                          {tx(language, 'Amount (৳)', 'পরিমাণ (৳)')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeReceipt.items.map((item, idx) => (
                        <tr key={`${item.label}-${idx}`} className="bg-white">
                          <td className="py-2 px-3 font-semibold text-slate-500">
                            {String(idx + 1).padStart(2, '0')}
                          </td>
                          <td className="py-2 px-3 font-bold text-slate-900">{item.label}</td>
                          <td className="py-2 px-3 text-slate-600">
                            {item.month || activeReceipt.session}
                          </td>
                          <td className="py-2 px-3 text-right font-extrabold text-emerald-700">
                            ৳{fmtDigits(Math.round(item.amount).toLocaleString(), language)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-emerald-50 border-t-2 border-emerald-500">
                        <td colSpan={3} className="py-2.5 px-3 font-extrabold text-emerald-900">
                          {tx(language, 'TOTAL PAID (THIS RECEIPT)', 'মোট পরিশোধিত')}
                        </td>
                        <td className="py-2.5 px-3 text-right text-base font-extrabold text-emerald-700">
                          ৳{fmtDigits(Math.round(activeReceipt.totalPaid).toLocaleString(), language)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Prominent 4-Item Yearly Fee Summary Box */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-slate-50 border border-slate-300 p-2.5">
                    <span className="text-slate-600 font-semibold block text-[11px]">
                      {tx(language, 'Total Yearly Fee', 'মোট বাৎসরিক ফি')}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 mt-0.5 block">
                      ৳{fmtDigits(Math.round(activeReceipt.totalPayable).toLocaleString(), language)}
                    </span>
                  </div>
                  <div className="rounded-lg bg-emerald-50 border border-emerald-300 p-2.5">
                    <span className="text-emerald-800 font-semibold block text-[11px]">
                      {tx(language, 'Current Paid (এখন জমা)', 'এখন জমা (Current Paid)')}
                    </span>
                    <span className="text-sm font-extrabold text-emerald-700 mt-0.5 block">
                      ৳{fmtDigits(Math.round(activeReceipt.totalPaid).toLocaleString(), language)}
                    </span>
                  </div>
                  <div className="rounded-lg bg-blue-50 border border-blue-300 p-2.5">
                    <span className="text-[#0B3B8C] font-semibold block text-[11px]">
                      {tx(language, 'Total Paid (মোট জমা)', 'মোট জমা (Total Paid)')}
                    </span>
                    <span className="text-sm font-extrabold text-[#0B3B8C] mt-0.5 block">
                      ৳
                      {fmtDigits(
                        Math.round(activeReceipt.cumulativeTotalPaid).toLocaleString(),
                        language
                      )}
                    </span>
                  </div>
                  <div
                    className={`rounded-lg border p-2.5 ${
                      activeReceipt.remainingDue > 0
                        ? 'bg-rose-50 border-rose-300'
                        : 'bg-emerald-50 border-emerald-300'
                    }`}
                  >
                    <span
                      className={`font-semibold block text-[11px] ${
                        activeReceipt.remainingDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {tx(language, 'Remaining Due (বাকি)', 'অবশিষ্ট বাকি (Remaining Due)')}
                    </span>
                    <span
                      className={`text-sm font-extrabold mt-0.5 block ${
                        activeReceipt.remainingDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      ৳{fmtDigits(Math.round(activeReceipt.remainingDue).toLocaleString(), language)}
                    </span>
                  </div>
                </div>

                {/* Balance Status (2026 Manual Due Only / 2027+ Up to December) */}
                {activeReceipt.balanceStatus && (
                  <div
                    className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
                      activeReceipt.balanceStatus === 'due'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : activeReceipt.balanceStatus === 'advance'
                          ? 'bg-blue-50 border-blue-300 text-blue-800'
                          : activeReceipt.balanceStatus === 'no_due_added'
                            ? 'bg-slate-100 border-slate-300 text-slate-700'
                            : activeReceipt.balanceStatus === 'not_set'
                              ? 'bg-amber-50 border-amber-300 text-amber-900'
                              : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    }`}
                  >
                    <span>
                      {activeReceipt.elapsedMonths === 0
                        ? tx(language, 'Balance Status (Manual Due)', 'হিসাব অবস্থা (যোগকৃত বকেয়া)')
                        : tx(language, 'Balance Status (Up to December)', 'হিসাব অবস্থা (ডিসেম্বর পর্যন্ত)')}
                      {activeReceipt.elapsedMonths && activeReceipt.elapsedMonths > 0
                        ? ` (${fmtDigits(activeReceipt.elapsedMonths, language)} ${tx(language, 'mo', 'মাস')})`
                        : ''}
                      :
                    </span>
                    <span className="font-extrabold">
                      {activeReceipt.balanceStatus === 'due'
                        ? `${tx(language, 'Due', 'বকেয়া')}: ৳${fmtDigits(
                            Math.round(activeReceipt.accruedDueAmount || 0).toLocaleString(),
                            language
                          )}`
                        : activeReceipt.balanceStatus === 'advance'
                          ? `${tx(language, 'Advance', 'অগ্রিম')}: ৳${fmtDigits(
                              Math.round(activeReceipt.advanceAmount || 0).toLocaleString(),
                              language
                            )}`
                          : activeReceipt.balanceStatus === 'no_due_added'
                            ? tx(language, 'No Due Added', 'কোনো বকেয়া নেই')
                            : activeReceipt.balanceStatus === 'not_set'
                              ? tx(language, 'Fee Not Added / Pending Setup', 'ফি নির্ধারিত নয় / সেটআপ বাকি')
                              : tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')}
                    </span>
                  </div>
                )}

                {activeReceipt.notes && (
                  <p className="text-xs text-slate-600">
                    <span className="font-bold">{tx(language, 'Note:', 'মন্তব্য:')}</span>{' '}
                    {activeReceipt.notes}
                  </p>
                )}

                {/* Signatures Footer */}
                <div className="grid grid-cols-2 gap-6 pt-8 text-center text-xs">
                  <div>
                    <p className="font-bold text-slate-800 mb-1">
                      {activeReceipt.collectedByName}
                    </p>
                    <div className="border-t border-slate-400 pt-1 text-slate-600 font-semibold">
                      {tx(language, 'Collected By / Accounts', 'সংগ্রহকারী / হিসাবরক্ষক')}
                    </div>
                  </div>
                  <div>
                    {settings.headteacherSignature ? (
                      <img
                        src={settings.headteacherSignature}
                        alt="Headteacher Signature"
                        className="h-9 mx-auto object-contain mb-1"
                      />
                    ) : (
                      <p className="font-serif italic text-sm text-[#0B3B8C] mb-1">
                        {htDisplayName}
                      </p>
                    )}
                    <div className="border-t border-slate-800 pt-1 text-slate-800 font-bold">
                      {tx(language, 'Headteacher', 'প্রধান শিক্ষক')}, {htDisplayName}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Money Receipt Modal */}
      {editingReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 bg-[#0B3B8C] text-white">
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
              <div className="mx-5 mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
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

            <form onSubmit={handleSubmitEditReceiptForm} className="p-5 space-y-3.5">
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

      {/* Universal Document Preview Modal for WebView / APK fallback */}
      <UniversalDocumentPreviewModal
        open={universalPreviewOpen && Boolean(activeReceipt)}
        title={tx(language, 'Money Receipt (Received Copy)', 'মানি রসিদ (রিসিভড কপি)')}
        subtitle={
          activeReceipt
            ? `${activeReceipt.studentName} · ${activeReceipt.receiptNo}`
            : undefined
        }
        orientationBadge="Portrait"
        imageDataUrl={receiptPngUrl}
        filename={
          activeReceipt
            ? `Money_Receipt_${activeReceipt.studentName.replace(/[^a-zA-Z0-9]+/g, '_')}_${activeReceipt.receiptNo.replace(/[^a-zA-Z0-9-]+/g, '')}.pdf`
            : 'Money_Receipt.pdf'
        }
        loading={generatingReceiptImg}
        onClose={() => setUniversalPreviewOpen(false)}
      />
    </div>
  );
};
