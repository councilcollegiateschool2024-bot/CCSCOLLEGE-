import React, { useEffect, useMemo, useState } from 'react';
import {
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
  Printer,
  Receipt,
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
  getLocalizedHeadteacherName,
  getTodayISO,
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

type EconomicCategory = 'student_fee' | 'school_expenses';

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
    deleteFee,
    submitAdminApprovalRequest,
    addSchoolExpense,
    deleteSchoolExpense,
    updateStaffMonthlySalary,
    pushToast,
  } = useSchool();

  const isStrictAdmin = effectiveRole === 'admin';
  const canCollectStudentFee = effectiveRole === 'headteacher';
  const canEditTeacherSalaryRate = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canDeleteExpense = effectiveRole === 'headteacher' || effectiveRole === 'admin';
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
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);

  // --- Teacher Individual Salary Setup & Dashboard state ---
  const [teacherSalarySearch, setTeacherSalarySearch] = useState<string>('');
  const [selectedSalaryStaffId, setSelectedSalaryStaffId] = useState<string>('');
  const [salaryRateInput, setSalaryRateInput] = useState<string>('');
  const [savingSalaryRate, setSavingSalaryRate] = useState<boolean>(false);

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
    const set = new Set<string>([defaultEduYear, String(new Date().getFullYear())]);
    students.forEach((s) => {
      if (s.session) set.add(extractEducationYear(s.session));
    });
    fees.forEach((f) => {
      if (f.session) set.add(extractEducationYear(f.session));
    });
    return Array.from(set)
      .filter(Boolean)
      .sort((a, b) => Number(b) - Number(a));
  }, [defaultEduYear, fees, students]);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status !== 'alumni')
        .sort((a, b) => {
          const cIdxA = CLASS_LIST.indexOf(a.className as (typeof CLASS_LIST)[number]);
          const cIdxB = CLASS_LIST.indexOf(b.className as (typeof CLASS_LIST)[number]);
          if (cIdxA !== cIdxB) return (cIdxA === -1 ? 99 : cIdxA) - (cIdxB === -1 ? 99 : cIdxB);
          return (Number(a.rollNumber) || 9999) - (Number(b.rollNumber) || 9999);
        }),
    [students]
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (selectedClass !== 'All' && s.className !== selectedClass) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        (s.fullNameBn || '').toLowerCase().includes(q) ||
        String(s.rollNumber || '').toLowerCase().includes(q) ||
        String(s.phoneNumber || '').toLowerCase().includes(q)
      );
    });
  }, [activeStudents, selectedClass, studentSearch]);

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
        const { receipt } = pendingReceiptConfirm;
        if (isStrictAdmin) {
          await deleteFee(receipt.id);
          setPendingReceiptConfirm(null);
        } else {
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
  const activeStaffList = useMemo(
    () =>
      staff
        .filter((s) => s.status !== 'inactive')
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [staff]
  );

  // Automatic Monthly Teacher Salary Due / Paid (Clear) / Advance summaries (recalculates on calendarMonthKey rollover)
  const teacherAccountSummaryMap = useMemo(() => {
    void calendarMonthKey;
    const map = new Map<string, TeacherAccountSalarySummary>();
    const now = new Date();
    for (const member of activeStaffList) {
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
  }, [activeStaffList, calendarMonthKey, schoolExpenses, settings.academicSession, teacherSalaries]);

  const filteredSalaryStaff = useMemo(() => {
    const q = teacherSalarySearch.trim().toLowerCase();
    if (!q) return activeStaffList;
    return activeStaffList.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        (m.fullNameBn || '').toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q)
    );
  }, [activeStaffList, teacherSalarySearch]);

  const selectedSalaryTeacher: StaffMember | null = useMemo(
    () => activeStaffList.find((m) => m.id === selectedSalaryStaffId) || null,
    [activeStaffList, selectedSalaryStaffId]
  );

  const selectedTeacherAccountSummary: TeacherAccountSalarySummary | null = useMemo(() => {
    if (!selectedSalaryTeacher) return null;
    return teacherAccountSummaryMap.get(selectedSalaryTeacher.id) || null;
  }, [selectedSalaryTeacher, teacherAccountSummaryMap]);

  const handleSelectSalaryTeacherCard = (member: StaffMember) => {
    setSelectedSalaryStaffId(member.id);
    setSalaryRateInput(
      member.monthlySalary && member.monthlySalary > 0
        ? String(Math.round(member.monthlySalary))
        : ''
    );
    setExpenseStaffId(member.id);
    setExpenseTitle(`Teacher Salary - ${member.fullName}`);
    const summary = teacherAccountSummaryMap.get(member.id);
    if (!expenseAmount) {
      if (summary && summary.dueAmount > 0) {
        setExpenseAmount(String(Math.round(summary.dueAmount)));
      } else if (member.monthlySalary && member.monthlySalary > 0) {
        setExpenseAmount(String(Math.round(member.monthlySalary)));
      }
    }
  };

  const handleSaveTeacherMonthlyRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSalaryTeacher || !canEditTeacherSalaryRate) return;
    const cleanRate = Math.max(0, Math.round(Number(salaryRateInput) || 0));
    if (!Number.isFinite(cleanRate) || cleanRate > 10000000) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid monthly salary rate.', 'অনুগ্রহ করে সঠিক মাসিক বেতনের হার লিখুন।')
      );
      return;
    }
    setSavingSalaryRate(true);
    try {
      await updateStaffMonthlySalary(selectedSalaryTeacher.id, cleanRate);
      setSalaryRateInput(cleanRate > 0 ? String(cleanRate) : '');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save monthly salary rate.', 'মাসিক বেতনের হার সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingSalaryRate(false);
    }
  };

  const handleSelectExpenseStaff = (id: string) => {
    setExpenseStaffId(id);
    setSelectedSalaryStaffId(id);
    const found = activeStaffList.find((s) => s.id === id);
    if (found) {
      setSalaryRateInput(
        found.monthlySalary && found.monthlySalary > 0
          ? String(Math.round(found.monthlySalary))
          : ''
      );
      setExpenseTitle(`Teacher Salary - ${found.fullName}`);
      if (!expenseAmount && found.monthlySalary && found.monthlySalary > 0) {
        setExpenseAmount(String(Math.round(found.monthlySalary)));
      }
    }
  };

  const handleSaveSchoolExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAmt = Math.round(Number(expenseAmount) || 0);
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
      pushToast('error', tx(language, 'Please enter a valid expense amount.', 'সঠিক খরচের পরিমাণ লিখুন।'));
      return;
    }

    const selectedTeacher =
      expenseType === 'teacher_salary'
        ? activeStaffList.find((s) => s.id === expenseStaffId)
        : undefined;

    const computedTitle =
      expenseTitle.trim() ||
      (expenseType === 'teacher_salary'
        ? selectedTeacher
          ? `Teacher Salary - ${selectedTeacher.fullName}`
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

  const handleDeleteExpenseRecord = async (expenseId: string) => {
    setDeletingExpenseId(expenseId);
    try {
      await deleteSchoolExpense(expenseId);
      setConfirmDeleteExpenseId(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not delete expense.', 'খরচ মুছে ফেলা যায়নি।')
      );
    } finally {
      setDeletingExpenseId(null);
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
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0B3B8C] flex items-center justify-center shrink-0">
              {selectedCategory === 'student_fee' ? (
                <Receipt className="w-5 h-5" />
              ) : (
                <Building2 className="w-5 h-5" />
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
                  'Choose Student Fee collection or School Expenses management',
                  'শিক্ষার্থীর ফি আদায় অথবা স্কুলের খরচ পরিচালনা নির্বাচন করুন'
                )}
              </p>
            </div>
          </div>

          <select
            id="economic-category-select"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as EconomicCategory)}
            className="w-full sm:w-64 px-3.5 py-2.5 rounded-xl border-2 border-[#0B3B8C]/30 bg-blue-50/40 text-sm font-bold text-[#0B3B8C] focus:outline-none focus:border-[#0B3B8C]"
          >
            <option value="student_fee">
              {tx(language, 'Student Fee', 'Student Fee (শিক্ষার্থী ফি)')}
            </option>
            <option value="school_expenses">
              {tx(language, 'School Expenses', 'School Expenses (স্কুল খরচ)')}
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
                    'No students found matching this class/search.',
                    'এই শ্রেণি বা অনুসন্ধানে কোনো শিক্ষার্থী পাওয়া যায়নি।'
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

              {/* Yearly Student Fee Summary (Total Yearly Fee, Total Paid So Far, Remaining Due) */}
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <p className="text-[11px] font-semibold text-slate-600">
                    {tx(language, 'Total Yearly Fee (৳)', 'মোট বাৎসরিক ফি (৳)')}
                  </p>
                  <p className="text-base sm:text-xl font-extrabold text-slate-900 mt-0.5">
                    ৳{fmtDigits(Math.round(selectedStudentSummary.yearlyTotal).toLocaleString(), language)}
                  </p>
                  {selectedStudentSummary.extraDuesTotal > 0 && (
                    <p className="text-[10px] text-amber-700 font-semibold mt-0.5">
                      {tx(language, 'Incl. Prev. Due', 'পূর্বের বকেয়াসহ')} ৳
                      {fmtDigits(Math.round(selectedStudentSummary.extraDuesTotal).toLocaleString(), language)}
                    </p>
                  )}
                </div>
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-center">
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {tx(language, 'Total Paid So Far (৳)', 'এখন পর্যন্ত মোট জমা (৳)')}
                  </p>
                  <p className="text-base sm:text-xl font-extrabold text-emerald-700 mt-0.5">
                    ৳{fmtDigits(Math.round(selectedStudentSummary.totalPaid).toLocaleString(), language)}
                  </p>
                </div>
                <div
                  className={`rounded-xl border p-3 text-center ${
                    selectedStudentSummary.remainingYearlyBalance > 0
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <p
                    className={`text-[11px] font-semibold ${
                      selectedStudentSummary.remainingYearlyBalance > 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {tx(language, 'Remaining Yearly Due (৳)', 'বাৎসরিক অবশিষ্ট (৳)')}
                  </p>
                  <p
                    className={`text-base sm:text-xl font-extrabold mt-0.5 ${
                      selectedStudentSummary.remainingYearlyBalance > 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    ৳
                    {fmtDigits(
                      Math.round(selectedStudentSummary.remainingYearlyBalance).toLocaleString(),
                      language
                    )}
                  </p>
                </div>
              </div>

              {/* Automatic Monthly Accrued Payable & Live Balance Status (Due / Paid Clear / Advance) */}
              <div
                className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  selectedStudentSummary.balanceStatus === 'due'
                    ? 'bg-rose-50/75 border-rose-200'
                    : selectedStudentSummary.balanceStatus === 'advance'
                      ? 'bg-blue-50/80 border-blue-200'
                      : 'bg-emerald-50/80 border-emerald-200'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                      {tx(
                        language,
                        `Monthly Account Status (${fmtDigits(selectedStudentSummary.elapsedMonths, language)} mo accrued)`,
                        `মাসিক হিসাব অবস্থা (${fmtDigits(selectedStudentSummary.elapsedMonths, 'bn')} মাস প্রযোজ্য)`
                      )}
                    </span>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-extrabold border ${
                        selectedStudentSummary.balanceStatus === 'due'
                          ? 'bg-rose-600 text-white border-rose-700'
                          : selectedStudentSummary.balanceStatus === 'advance'
                            ? 'bg-blue-600 text-white border-blue-700'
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
                          : tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {tx(language, 'Accrued Payable up to', 'চলতি মাস পর্যন্ত প্রদেয়')}{' '}
                    <span className="font-bold text-slate-800">
                      {formatYYYYMM(calendarMonthKey, language)}
                    </span>
                    :{' '}
                    <span className="font-extrabold text-slate-900">
                      ৳{fmtDigits(Math.round(selectedStudentSummary.accruedPayable).toLocaleString(), language)}
                    </span>{' '}
                    · {tx(language, 'Paid', 'পরিশোধ')}:{' '}
                    <span className="font-extrabold text-emerald-700">
                      ৳{fmtDigits(Math.round(selectedStudentSummary.totalPaid).toLocaleString(), language)}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {selectedStudentSummary.balanceStatus === 'advance'
                      ? tx(
                          language,
                          'Advance balance automatically carries forward to cover upcoming months as each new month ends.',
                          'অগ্রিম জমা টাকা পরবর্তী মাসগুলোর ফি হিসেবে স্বয়ংক্রিয়ভাবে সমন্বয় হবে।'
                        )
                      : tx(
                          language,
                          'Recalculates automatically at the end of every calendar month without manual reset.',
                          'প্রতি মাসের শেষে স্বয়ংক্রিয়ভাবে হিসাব হালনাগাদ হয়।'
                        )}
                  </p>
                </div>

                <div className="sm:text-right shrink-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {tx(language, 'Monthly Tuition Rate', 'মাসিক বেতন হার')}
                  </p>
                  <p className="text-sm font-extrabold text-slate-900">
                    ৳{fmtDigits(Math.round(selectedStudentSummary.applicableMonthlyFee).toLocaleString(), language)}
                    <span className="text-xs font-semibold text-slate-500">
                      /{tx(language, 'mo', 'মাস')}
                    </span>
                  </p>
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
                            <button
                              type="button"
                              onClick={() =>
                                setPendingReceiptConfirm({ mode: 'delete', receipt: r })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]"
                              title={tx(language, 'Delete Receipt', 'রসিদ ডিলিট করুন')}
                            >
                              <Trash2 className="w-3 h-3" />
                              {tx(language, 'Delete', 'ডিলিট')}
                            </button>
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
                        'View, print, edit, or delete saved student Money Receipts.',
                        'সংরক্ষিত মানি রসিদ দেখুন, প্রিন্ট, এডিট বা ডিলিট করুন।'
                      )
                    : tx(
                        language,
                        'Editing or deleting any saved Money Receipt requires mandatory Admin Approval.',
                        'সংরক্ষিত মানি রসিদ এডিট বা ডিলিট করতে অ্যাডমিনের অনুমোদন আবশ্যক।'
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
                        <button
                          type="button"
                          onClick={() => setPendingReceiptConfirm({ mode: 'delete', receipt: r })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]"
                        >
                          <Trash2 className="w-3 h-3" />
                          {tx(language, 'Delete', 'ডিলিট')}
                        </button>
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
          {/* Individual Teacher Monthly Salary Setup & Automatic Due / Paid / Advance Dashboard */}
          {expenseType === 'teacher_salary' && (
            <section className="bg-white rounded-2xl border border-[#DCE3EE] p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0B3B8C]" />
                    {tx(
                      language,
                      'Teacher Monthly Salary Setup & Account Status',
                      'শিক্ষক মাসিক বেতন নির্ধারণ ও হিসাব অবস্থা'
                    )}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {tx(
                      language,
                      `Click any teacher to set their fixed Monthly Salary Rate and view automatic Due / Paid (Clear) / Advance up to ${formatYYYYMM(calendarMonthKey, language)}.`,
                      `${formatYYYYMM(calendarMonthKey, 'bn')} পর্যন্ত স্বয়ংক্রিয় বকেয়া / পরিশোধ / অগ্রিম হিসাব দেখতে ও মাসিক বেতন নির্ধারণ করতে যেকোনো শিক্ষকের নামে ক্লিক করুন।`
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

              {/* Teacher Selector Grid with Live Status Badges */}
              {filteredSalaryStaff.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  {tx(language, 'No active teachers found.', 'কোনো সক্রিয় শিক্ষক পাওয়া যায়নি।')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                  {filteredSalaryStaff.map((member) => {
                    const summary = teacherAccountSummaryMap.get(member.id);
                    const isSelected = member.id === selectedSalaryStaffId;
                    const status = summary?.status || 'not_configured';
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => handleSelectSalaryTeacherCard(member)}
                        className={`text-left rounded-xl border px-3 py-2.5 transition-all flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'border-[#0B3B8C] bg-blue-50/80 ring-2 ring-[#0B3B8C]/20'
                            : 'border-slate-200 bg-white hover:border-[#0B3B8C]/40 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {member.fullName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {member.designation || tx(language, 'Teacher', 'শিক্ষক')} ·{' '}
                            {summary && summary.monthlyRate > 0
                              ? `৳${fmtDigits(summary.monthlyRate.toLocaleString(), language)}/${tx(language, 'mo', 'মাস')}`
                              : tx(language, 'Rate not set', 'বেতন নির্ধারিত নয়')}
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
                                ? tx(language, 'Paid (Clear)', 'পরিশোধিত (ক্লিয়ার)')
                                : tx(language, 'Set Rate', 'হার সেট করুন')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Selected Teacher Salary Summary Dashboard */}
              {selectedSalaryTeacher && selectedTeacherAccountSummary && (
                <div className="rounded-2xl border-2 border-[#0B3B8C]/20 bg-slate-50/60 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-slate-900">
                          {selectedSalaryTeacher.fullName}
                        </h3>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {selectedSalaryTeacher.designation || tx(language, 'Teacher', 'শিক্ষক')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {tx(language, 'Period:', 'হিসাবকাল:')}{' '}
                        {formatYYYYMM(selectedTeacherAccountSummary.startYearMonth, language)} –{' '}
                        {formatYYYYMM(selectedTeacherAccountSummary.currentYearMonth, language)} (
                        {fmtDigits(selectedTeacherAccountSummary.elapsedMonths, language)}{' '}
                        {tx(language, 'months', 'মাস')})
                      </p>
                    </div>

                    {/* Fixed Monthly Salary Rate Setup Form */}
                    {canEditTeacherSalaryRate && (
                      <form
                        onSubmit={handleSaveTeacherMonthlyRate}
                        className="flex flex-wrap items-end gap-2"
                      >
                        <div>
                          <label
                            htmlFor="teacher-monthly-rate-input"
                            className="block text-[11px] font-bold text-slate-700 mb-1"
                          >
                            {tx(language, 'Monthly Salary Rate (৳)', 'মাসিক বেতনের হার (৳)')}
                          </label>
                          <input
                            id="teacher-monthly-rate-input"
                            type="number"
                            min={0}
                            max={10000000}
                            step="1"
                            inputMode="numeric"
                            value={salaryRateInput}
                            onChange={(e) => setSalaryRateInput(e.target.value)}
                            placeholder="e.g. 12000"
                            className="w-36 px-3 py-2 rounded-xl border border-[#CED0D4] bg-white text-sm font-extrabold text-slate-900 focus:outline-none focus:border-[#0B3B8C]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={savingSalaryRate}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] disabled:bg-slate-400 text-white text-xs font-extrabold shadow-sm"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {savingSalaryRate
                            ? tx(language, 'Saving...', 'সেভ হচ্ছে...')
                            : tx(language, 'Save Rate', 'বেতন সেট করুন')}
                        </button>
                      </form>
                    )}
                  </div>

                  {/* 4-Card Teacher Salary Summary Dashboard */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {/* 1. Monthly Salary Rate */}
                    <div className="rounded-xl bg-white border border-slate-200 p-3">
                      <p className="text-[11px] font-semibold text-slate-500">
                        {tx(language, 'Monthly Salary Rate', 'মাসিক বেতন হার')}
                      </p>
                      <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                        ৳
                        {fmtDigits(
                          Math.round(selectedTeacherAccountSummary.monthlyRate).toLocaleString(),
                          language
                        )}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {tx(language, 'Fixed per month', 'প্রতি মাসের নির্ধারিত বেতন')}
                      </p>
                    </div>

                    {/* 2. Total Payable */}
                    <div className="rounded-xl bg-white border border-slate-200 p-3">
                      <p className="text-[11px] font-semibold text-slate-500">
                        {tx(language, 'Total Payable', 'মোট প্রাপ্য বেতন')}
                      </p>
                      <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                        ৳
                        {fmtDigits(
                          Math.round(selectedTeacherAccountSummary.totalPayable).toLocaleString(),
                          language
                        )}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {fmtDigits(selectedTeacherAccountSummary.elapsedMonths, language)} × ৳
                        {fmtDigits(
                          Math.round(selectedTeacherAccountSummary.monthlyRate).toLocaleString(),
                          language
                        )}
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
                        {tx(
                          language,
                          'Auto-rolls over each calendar month',
                          'প্রতি মাসে স্বয়ংক্রিয়ভাবে হালনাগাদ হয়'
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Quick Prefill Action Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-slate-600">
                      {selectedTeacherAccountSummary.status === 'advance'
                        ? tx(
                            language,
                            'Advance balance will automatically cover upcoming months as each new month begins.',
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
                            setExpenseTitle(`Teacher Salary - ${selectedSalaryTeacher.fullName}`);
                            setExpenseAmount(
                              String(Math.round(selectedTeacherAccountSummary.dueAmount))
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px]"
                        >
                          {tx(language, 'Prefill Due', 'বকেয়া বসান')} (৳
                          {fmtDigits(
                            Math.round(selectedTeacherAccountSummary.dueAmount).toLocaleString(),
                            language
                          )}
                          )
                        </button>
                      )}
                      {selectedTeacherAccountSummary.monthlyRate > 0 && (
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
                      {activeStaffList.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.fullName}
                          {member.designation ? ` (${member.designation})` : ''}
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
                  const isConfirming = confirmDeleteExpenseId === row.id;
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

                        {canDeleteExpense && row.source === 'economic' && (
                          isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingExpenseId === row.id}
                                onClick={() => void handleDeleteExpenseRecord(row.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
                              >
                                {deletingExpenseId === row.id
                                  ? '...'
                                  : tx(language, 'Confirm', 'নিশ্চিত')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteExpenseId(null)}
                                className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
                              >
                                {tx(language, 'Cancel', 'বাতিল')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteExpenseId(row.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              title={tx(language, 'Delete Expense', 'খরচ মুছুন')}
                              aria-label="Delete expense"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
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

                {/* Live Monthly Accrued Balance Status (Due / Paid Clear / Advance) */}
                {activeReceipt.balanceStatus && (
                  <div
                    className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
                      activeReceipt.balanceStatus === 'due'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : activeReceipt.balanceStatus === 'advance'
                          ? 'bg-blue-50 border-blue-300 text-blue-800'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    }`}
                  >
                    <span>
                      {tx(language, 'Current Monthly Status', 'বর্তমান মাসিক অবস্থা')}
                      {activeReceipt.elapsedMonths !== undefined
                        ? ` (${fmtDigits(activeReceipt.elapsedMonths, language)} ${tx(language, 'mo accrued', 'মাস')})`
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

      {/* Confirmation Modal for Money Receipt Edit / Delete (Direct for Admin, Approval Request for Non-Admin) */}
      <ConfirmModal
        open={Boolean(pendingReceiptConfirm)}
        destructive={pendingReceiptConfirm?.mode === 'delete'}
        busy={processingReceiptAction}
        title={
          pendingReceiptConfirm?.mode === 'delete'
            ? isStrictAdmin
              ? tx(language, 'Delete Money Receipt?', 'মানি রসিদ ডিলিট করবেন?')
              : language === 'bn'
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
            ? isStrictAdmin
              ? tx(
                  language,
                  `Permanently delete Money Receipt ${pendingReceiptConfirm.receipt.receiptNo} (${pendingReceiptConfirm.receipt.studentName} — ৳${Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString()})?\nStudent Total Paid, Remaining Due, and Net Balance will recalculate immediately.`,
                  `মানি রসিদ ${pendingReceiptConfirm.receipt.receiptNo} (${pendingReceiptConfirm.receipt.studentName} — ৳${fmtDigits(Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString(), 'bn')}) স্থায়ীভাবে ডিলিট করবেন?\nশিক্ষার্থীর মোট জমা, বাকি এবং নিট হিসাব স্বয়ংক্রিয়ভাবে হালনাগাদ হবে।`
                )
              : `${language === 'bn' ? ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.bn : ADMIN_APPROVAL_ALERT_MESSAGES.DELETE_FEE_RECEIPT.en}\n\n${pendingReceiptConfirm.receipt.receiptNo} · ${pendingReceiptConfirm.receipt.studentName} · ৳${Math.round(Number(pendingReceiptConfirm.receipt.amount) || 0).toLocaleString()}`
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
            ? isStrictAdmin
              ? tx(language, 'Delete Permanently', 'স্থায়ীভাবে ডিলিট করুন')
              : language === 'bn'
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
