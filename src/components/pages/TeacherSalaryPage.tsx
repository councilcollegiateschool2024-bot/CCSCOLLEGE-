import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  PlusCircle,
  Receipt,
  Save,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeRole, tx } from '../../lib/i18n';
import {
  calculateTeacherSalaryLedger,
  formatYYYYMM,
  getCurrentYYYYMM,
  localizeSalaryTxType,
} from '../../lib/salaryUtils';
import { formatDateDMYDash, getTodayISO } from '../../lib/utils';
import type { SalaryTransactionType, StaffMember, TeacherSalaryTransaction } from '../../types';
import { ConfirmModal } from '../ConfirmModal';

const PAYMENT_METHODS: Array<TeacherSalaryTransaction['paymentMethod']> = [
  'Cash',
  'bKash',
  'Nagad',
  'Bank',
];

export const TeacherSalaryPage: React.FC = () => {
  const {
    currentProfile,
    effectiveRole,
    language,
    staff,
    teacherSalaries,
    updateStaffMonthlySalary,
    recordTeacherSalary,
    deleteTeacherSalary,
    pushToast,
  } = useSchool();

  const canManageSalary = effectiveRole === 'admin' || effectiveRole === 'headteacher';
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentYYYYMM());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');

  // Inline Monthly Salary edit state
  const [editingSalary, setEditingSalary] = useState(false);
  const [salaryAmountDraft, setSalaryAmountDraft] = useState('');
  const [savingSalaryRate, setSavingSalaryRate] = useState(false);

  // Payment / Advance form state
  const [formTab, setFormTab] = useState<'pay_salary' | 'advance'>('pay_salary');
  const [advanceActionType, setAdvanceActionType] = useState<'advance' | 'advance_refund'>('advance');
  const [cashAmount, setCashAmount] = useState('');
  const [advanceAdjustedInput, setAdvanceAdjustedInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<TeacherSalaryTransaction['paymentMethod']>('Cash');
  const [paymentDate, setPaymentDate] = useState<string>(() => getTodayISO());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TeacherSalaryTransaction | null>(null);

  // Add Due Salary (+ বকেয়া বেতন যোগ করুন) panel state
  const [showAddDueForm, setShowAddDueForm] = useState(false);
  const [duePeriodType, setDuePeriodType] = useState<'month' | 'previous'>('month');
  const [dueMonthInput, setDueMonthInput] = useState<string>(() => getCurrentYYYYMM());
  const [dueAmountInput, setDueAmountInput] = useState('');
  const [dueReasonInput, setDueReasonInput] = useState('');
  const [dueEntryDate, setDueEntryDate] = useState<string>(() => getTodayISO());
  const [savingDueEntry, setSavingDueEntry] = useState(false);

  // One-Click Pay Due (বকেয়া পরিশোধ) panel state
  const [showPayDueForm, setShowPayDueForm] = useState(false);
  const [payDueAmountInput, setPayDueAmountInput] = useState('');
  const [payDueMethod, setPayDueMethod] = useState<TeacherSalaryTransaction['paymentMethod']>('Cash');
  const [payDueDate, setPayDueDate] = useState<string>(() => getTodayISO());
  const [payDueNote, setPayDueNote] = useState('');
  const [savingPayDue, setSavingPayDue] = useState(false);

  const activeStaffList = useMemo(() => {
    return staff
      .filter((m) => m.status !== 'inactive')
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [staff]);

  // For non-admin staff/teachers: strictly isolate to their own staff record
  const ownStaffMember: StaffMember | null = useMemo(() => {
    if (!currentProfile) return null;
    return (
      staff.find(
        (m) =>
          (currentProfile.normalizedPhone && m.normalizedPhone === currentProfile.normalizedPhone) ||
          m.ownerId === currentProfile.uid ||
          m.fullName.trim().toLowerCase() === currentProfile.fullName.trim().toLowerCase()
      ) || null
    );
  }, [currentProfile, staff]);

  const visibleStaffList = useMemo(() => {
    if (!canManageSalary) {
      return ownStaffMember ? [ownStaffMember] : [];
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeStaffList;
    return activeStaffList.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        (m.fullNameBn || '').toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q) ||
        (m.phoneNumber || '').includes(q)
    );
  }, [activeStaffList, canManageSalary, ownStaffMember, searchQuery]);

  // Ensure a valid selectedStaffId is active
  useEffect(() => {
    if (!canManageSalary) {
      if (ownStaffMember && selectedStaffId !== ownStaffMember.id) {
        setSelectedStaffId(ownStaffMember.id);
      }
      return;
    }
    if (visibleStaffList.length > 0 && !visibleStaffList.some((m) => m.id === selectedStaffId)) {
      setSelectedStaffId(visibleStaffList[0].id);
    }
  }, [canManageSalary, ownStaffMember, selectedStaffId, visibleStaffList]);

  const ledgerByStaffId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateTeacherSalaryLedger>>();
    for (const m of activeStaffList) {
      map.set(m.id, calculateTeacherSalaryLedger(m, teacherSalaries, selectedMonth));
    }
    if (ownStaffMember && !map.has(ownStaffMember.id)) {
      map.set(ownStaffMember.id, calculateTeacherSalaryLedger(ownStaffMember, teacherSalaries, selectedMonth));
    }
    return map;
  }, [activeStaffList, ownStaffMember, selectedMonth, teacherSalaries]);

  const schoolKpis = useMemo(() => {
    let totalMonthlyPayroll = 0;
    let totalPaidThisMonth = 0;
    let totalDueAll = 0;
    let totalOutstandingAdvances = 0;
    for (const m of activeStaffList) {
      const l = ledgerByStaffId.get(m.id);
      if (!l) continue;
      totalMonthlyPayroll += l.monthlySalary;
      totalPaidThisMonth += l.monthTotalSettled;
      totalDueAll += l.cumulativeDue;
      totalOutstandingAdvances += l.outstandingAdvance;
    }
    return {
      totalMonthlyPayroll,
      totalPaidThisMonth,
      totalDueAll,
      totalOutstandingAdvances,
    };
  }, [activeStaffList, ledgerByStaffId]);

  const selectedMember = useMemo(() => {
    if (!canManageSalary) return ownStaffMember;
    return activeStaffList.find((m) => m.id === selectedStaffId) || visibleStaffList[0] || null;
  }, [activeStaffList, canManageSalary, ownStaffMember, selectedStaffId, visibleStaffList]);

  const selectedLedger = useMemo(() => {
    if (!selectedMember) return null;
    return (
      ledgerByStaffId.get(selectedMember.id) ||
      calculateTeacherSalaryLedger(selectedMember, teacherSalaries, selectedMonth)
    );
  }, [ledgerByStaffId, selectedMember, selectedMonth, teacherSalaries]);

  // Auto-populate suggested cash payable & automatic advance adjustment when teacher or month changes
  useEffect(() => {
    if (!selectedLedger || !selectedMember) return;
    setSalaryAmountDraft(String(selectedLedger.monthlySalary || 0));
    setEditingSalary(false);
    setShowAddDueForm(false);
    setShowPayDueForm(false);
    setDueMonthInput(selectedMonth);
    if (formTab === 'pay_salary') {
      setAdvanceAdjustedInput(
        selectedLedger.autoAdvanceDeductible > 0 ? String(selectedLedger.autoAdvanceDeductible) : ''
      );
      setCashAmount(
        selectedLedger.netCashPayableAfterAdvance > 0
          ? String(selectedLedger.netCashPayableAfterAdvance)
          : ''
      );
    } else {
      setCashAmount('');
      setAdvanceAdjustedInput('');
    }
  }, [
    formTab,
    selectedLedger?.autoAdvanceDeductible,
    selectedLedger?.monthlySalary,
    selectedLedger?.netCashPayableAfterAdvance,
    selectedMember?.id,
    selectedMonth,
  ]);

  const fmtTk = (amount: number) => `৳${fmtDigits(Math.round(amount).toLocaleString(), language)}`;

  const handleSaveMonthlySalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    const parsed = Math.max(0, Math.round(Number(salaryAmountDraft) || 0));
    setSavingSalaryRate(true);
    try {
      await updateStaffMonthlySalary(selectedMember.id, parsed);
      setEditingSalary(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to update monthly salary', 'মাসিক বেতন হালনাগাদ করা যায়নি')
      );
    } finally {
      setSavingSalaryRate(false);
    }
  };

  const handleSubmitTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember || !selectedLedger) return;

    const amt = Math.max(0, Math.round(Number(cashAmount) || 0));
    const advAdj =
      formTab === 'pay_salary' ? Math.max(0, Math.round(Number(advanceAdjustedInput) || 0)) : 0;

    if (formTab === 'pay_salary' && advAdj > selectedLedger.outstandingAdvance) {
      pushToast(
        'error',
        tx(
          language,
          `Advance adjustment cannot exceed outstanding advance balance (${fmtTk(selectedLedger.outstandingAdvance)}).`,
          `অগ্রিম সমন্বয় বকেয়া অগ্রিম ব্যালেন্সের (${fmtTk(selectedLedger.outstandingAdvance)}) বেশি হতে পারবে না।`
        )
      );
      return;
    }

    if (formTab === 'pay_salary' && amt <= 0 && advAdj <= 0) {
      pushToast(
        'error',
        tx(
          language,
          'Enter a cash salary payment or advance adjustment amount greater than 0.',
          'শূন্যের বেশি নগদ বেতন বা অগ্রিম সমন্বয়ের পরিমাণ লিখুন।'
        )
      );
      return;
    }

    if (formTab === 'advance' && amt <= 0) {
      pushToast(
        'error',
        tx(language, 'Enter a valid amount greater than 0.', 'শূন্যের বেশি সঠিক পরিমাণ লিখুন।')
      );
      return;
    }

    const txType: SalaryTransactionType =
      formTab === 'pay_salary' ? 'salary_payment' : advanceActionType;

    setSubmitting(true);
    try {
      await recordTeacherSalary({
        staffId: selectedMember.id,
        type: txType,
        salaryMonth: selectedMonth,
        amount: amt,
        advanceAdjusted: advAdj,
        paymentMethod,
        paymentDate: paymentDate || getTodayISO(),
        notes: notes.trim(),
      });
      setNotes('');
      if (txType === 'salary_payment') {
        const autoDueAfter = Math.max(0, selectedLedger.monthDue - (amt + advAdj));
        if (autoDueAfter > 0) {
          pushToast(
            'info',
            tx(
              language,
              `Partial payment saved. Remaining ${fmtTk(autoDueAfter)} automatically added to Salary Due.`,
              `আংশিক বেতন সংরক্ষিত হয়েছে। অবশিষ্ট ${fmtTk(autoDueAfter)} স্বয়ংক্রিয়ভাবে বকেয়া বেতনে যোগ হয়েছে।`
            )
          );
        }
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to record salary transaction', 'বেতন লেনদেন সংরক্ষণ করা যায়নি')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDueEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    const dueAmt = Math.max(0, Math.round(Number(dueAmountInput) || 0));
    if (dueAmt <= 0) {
      pushToast(
        'error',
        tx(language, 'Enter a valid due amount greater than 0.', 'শূন্যের বেশি সঠিক বকেয়া পরিমাণ লিখুন।')
      );
      return;
    }
    const targetPeriod = duePeriodType === 'previous' ? 'previous' : dueMonthInput || selectedMonth;
    setSavingDueEntry(true);
    try {
      await recordTeacherSalary({
        staffId: selectedMember.id,
        type: 'due_entry',
        salaryMonth: targetPeriod,
        amount: dueAmt,
        advanceAdjusted: 0,
        paymentMethod: 'Cash',
        paymentDate: dueEntryDate || getTodayISO(),
        notes:
          dueReasonInput.trim() ||
          (duePeriodType === 'previous'
            ? tx(language, 'Previous balance unpaid salary', 'পূর্ববর্তী বকেয়া বেতন')
            : tx(language, 'Unpaid / partial monthly salary due', 'অপরিশোধিত / আংশিক মাসিক বকেয়া বেতন')),
      });
      setDueAmountInput('');
      setDueReasonInput('');
      setShowAddDueForm(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to add due salary', 'বকেয়া বেতন যোগ করা যায়নি')
      );
    } finally {
      setSavingDueEntry(false);
    }
  };

  const handleOpenPayDue = () => {
    if (!selectedLedger || selectedLedger.cumulativeDue <= 0) return;
    setShowAddDueForm(false);
    setPayDueAmountInput(String(selectedLedger.cumulativeDue));
    setPayDueDate(getTodayISO());
    setPayDueNote('');
    setShowPayDueForm(true);
  };

  const handleSubmitPayDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember || !selectedLedger) return;
    const payAmt = Math.max(0, Math.round(Number(payDueAmountInput) || 0));
    if (payAmt <= 0) {
      pushToast(
        'error',
        tx(language, 'Enter a valid payment amount greater than 0.', 'শূন্যের বেশি সঠিক পরিশোধের পরিমাণ লিখুন।')
      );
      return;
    }
    if (payAmt > selectedLedger.cumulativeDue) {
      pushToast(
        'error',
        tx(
          language,
          `Payment cannot exceed Total Due Salary (${fmtTk(selectedLedger.cumulativeDue)}).`,
          `পরিশোধের পরিমাণ মোট বকেয়া বেতনের (${fmtTk(selectedLedger.cumulativeDue)}) বেশি হতে পারবে না।`
        )
      );
      return;
    }
    setSavingPayDue(true);
    try {
      await recordTeacherSalary({
        staffId: selectedMember.id,
        type: 'due_payment',
        salaryMonth: selectedMonth,
        amount: payAmt,
        advanceAdjusted: 0,
        paymentMethod: payDueMethod,
        paymentDate: payDueDate || getTodayISO(),
        notes:
          payDueNote.trim() ||
          (payAmt === selectedLedger.cumulativeDue
            ? tx(language, 'Full due salary cleared', 'সম্পূর্ণ বকেয়া বেতন পরিশোধ')
            : tx(language, 'Partial due salary payment', 'আংশিক বকেয়া বেতন পরিশোধ')),
      });
      setPayDueAmountInput('');
      setPayDueNote('');
      setShowPayDueForm(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to record due payment', 'বকেয়া পরিশোধ সংরক্ষণ করা যায়নি')
      );
    } finally {
      setSavingPayDue(false);
    }
  };

  const previewCash = Math.max(0, Math.round(Number(cashAmount) || 0));
  const previewAdvAdj =
    formTab === 'pay_salary' ? Math.max(0, Math.round(Number(advanceAdjustedInput) || 0)) : 0;
  const previewTotalSettling = previewCash + previewAdvAdj;
  const previewRemainingDue = selectedLedger
    ? Math.max(0, selectedLedger.monthDue - previewTotalSettling)
    : 0;

  return (
    <div className="space-y-4 pb-6">
      {/* Top Banner & Month Filter */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Wallet className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#050505]">
              {canManageSalary
                ? tx(language, 'Teacher Salary, Due & Advance Management', 'শিক্ষক বেতন, বকেয়া ও অগ্রিম ব্যবস্থাপনা')
                : tx(language, 'My Salary, Due & Advance Ledger', 'আমার মাসিক বেতন, বকেয়া ও অগ্রিম হিসাব')}
            </h2>
            <p className="text-xs text-[#65676B]">
              {canManageSalary
                ? tx(
                    language,
                    'Manage monthly salaries, partial payment dues, and automatic advance deductions',
                    'মাসিক বেতন নির্ধারণ, আংশিক পরিশোধের বকেয়া এবং স্বয়ংক্রিয় অগ্রিম সমন্বয় পরিচালনা করুন'
                  )
                : tx(
                    language,
                    'Read-only personal record of your monthly salary payments, dues, and advances',
                    'আপনার মাসিক বেতন পরিশোধ, বকেয়া ও অগ্রিমের ব্যক্তিগত হিসাব'
                  )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="text-xs font-bold text-[#65676B] whitespace-nowrap">
            {tx(language, 'Salary Month', 'বেতনের মাস')}:
          </label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value || getCurrentYYYYMM())}
            className="min-h-[40px] px-3 rounded-xl border border-[#CED0D4] bg-[#F7F8FA] text-sm font-semibold text-[#050505] focus:outline-none focus:border-[#1877F2]"
          />
        </div>
      </div>

      {/* School-Wide KPI Strip (Admin & Headteacher only) */}
      {canManageSalary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 border-l-4 border-[#1877F2]">
            <p className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Monthly Payroll', 'মোট মাসিক বেতন')}
            </p>
            <p className="text-lg font-extrabold text-[#050505] mt-1 font-mono-num">
              {fmtTk(schoolKpis.totalMonthlyPayroll)}
            </p>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {fmtDigits(activeStaffList.length, language)} {tx(language, 'Teachers/Staff', 'শিক্ষক/কর্মচারী')}
            </p>
          </div>

          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 border-l-4 border-emerald-500">
            <p className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Paid', 'পরিশোধিত')} ({formatYYYYMM(selectedMonth, language)})
            </p>
            <p className="text-lg font-extrabold text-emerald-700 mt-1 font-mono-num">
              {fmtTk(schoolKpis.totalPaidThisMonth)}
            </p>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {tx(language, 'Cash + Advance Adjusted', 'নগদ + অগ্রিম সমন্বয়')}
            </p>
          </div>

          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 border-l-4 border-rose-500">
            <p className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Total Due Salary', 'মোট বকেয়া বেতন')}
            </p>
            <p className="text-lg font-extrabold text-[#E41E3F] mt-1 font-mono-num">
              {fmtTk(schoolKpis.totalDueAll)}
            </p>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {tx(language, 'Monthly + Added Due Balance', 'মাসিক + যোগকৃত বকেয়া')}
            </p>
          </div>

          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 border-l-4 border-amber-500">
            <p className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Outstanding Advances', 'মোট অগ্রিম ব্যালেন্স')}
            </p>
            <p className="text-lg font-extrabold text-amber-700 mt-1 font-mono-num">
              {fmtTk(schoolKpis.totalOutstandingAdvances)}
            </p>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {tx(language, 'Auto-deducts from salary', 'পরবর্তী বেতন থেকে স্বয়ংক্রিয় কর্তন')}
            </p>
          </div>
        </div>
      )}

      {/* Teacher / Staff Selector Grid (Admin & Headteacher only) */}
      {canManageSalary && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h3 className="text-sm font-bold text-[#050505]">
              {tx(language, 'Select Teacher / Staff Member', 'শিক্ষক / কর্মচারী নির্বাচন করুন')}
            </h3>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-[#65676B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tx(language, 'Search teacher name...', 'শিক্ষকের নাম খুঁজুন...')}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-[#F7F8FA] text-xs font-medium text-[#050505] focus:outline-none focus:border-[#1877F2]"
              />
            </div>
          </div>

          {visibleStaffList.length === 0 ? (
            <p className="text-xs text-[#65676B] py-4 text-center">
              {tx(language, 'No teachers or staff found.', 'কোনো শিক্ষক বা কর্মচারী পাওয়া যায়নি।')}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[290px] overflow-y-auto pr-0.5">
              {visibleStaffList.map((member) => {
                const l = ledgerByStaffId.get(member.id);
                const isSelected = selectedMember?.id === member.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setSelectedStaffId(member.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center gap-3 ${
                      isSelected
                        ? 'border-[#1877F2] bg-[#E7F3FF]/60 ring-1 ring-[#1877F2]'
                        : 'border-[#E4E6EB] bg-white hover:bg-[#F7F8FA]'
                    }`}
                  >
                    {member.avatarUrl ? (
                      <img
                        src={member.avatarUrl}
                        alt={member.fullName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-sm font-bold shrink-0">
                        {member.fullName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <p className="text-sm font-bold text-[#050505] truncate">
                          {language === 'bn' && member.fullNameBn ? member.fullNameBn : member.fullName}
                        </p>
                        {l && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              l.monthStatus === 'paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : l.monthStatus === 'partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : l.monthStatus === 'unpaid'
                                    ? 'bg-rose-100 text-[#E41E3F]'
                                    : 'bg-[#F0F2F5] text-[#65676B]'
                            }`}
                          >
                            {l.monthStatus === 'paid'
                              ? tx(language, 'Paid', 'পরিশোধিত')
                              : l.monthStatus === 'partial'
                                ? tx(language, 'Due', 'আংশিক বকেয়া')
                                : l.monthStatus === 'unpaid'
                                  ? tx(language, 'Unpaid', 'অপরিশোধিত')
                                  : tx(language, 'Set Salary', 'বেতন সেট করুন')}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#65676B] truncate">
                        {member.designation || localizeRole(member.roleType, language)}
                      </p>
                      {l && (
                        <div className="flex items-center gap-2.5 mt-1 text-[11px] font-mono-num flex-wrap">
                          <span className="font-semibold text-[#050505]">
                            {tx(language, 'Salary', 'বেতন')}: {fmtTk(l.monthlySalary)}
                          </span>
                          {l.cumulativeDue > 0 && (
                            <span className="font-bold text-[#E41E3F]">
                              {tx(language, 'Total Due', 'মোট বকেয়া')}: {fmtTk(l.cumulativeDue)}
                            </span>
                          )}
                          {l.outstandingAdvance > 0 && (
                            <span className="font-bold text-amber-700">
                              {tx(language, 'Adv', 'অগ্রিম')}: {fmtTk(l.outstandingAdvance)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Selected Teacher Detailed Salary & Advance Ledger */}
      {!selectedMember || !selectedLedger ? (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-2">
          <AlertCircle className="w-8 h-8 text-[#65676B] mx-auto" />
          <p className="text-sm font-bold text-[#050505]">
            {tx(language, 'No staff salary profile linked yet', 'এখনো কোনো শিক্ষক/কর্মচারী বেতন প্রোফাইল যুক্ত নেই')}
          </p>
          <p className="text-xs text-[#65676B]">
            {tx(
              language,
              'Contact the Headteacher or Admin to link your teacher profile.',
              'আপনার শিক্ষক প্রোফাইল যুক্ত করতে প্রধান শিক্ষক বা অ্যাডমিনের সাথে যোগাযোগ করুন।'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Teacher Profile Summary & Editable Monthly Salary Rate */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E4E6EB] pb-3.5">
              <div className="flex items-center gap-3 min-w-0">
                {selectedMember.avatarUrl ? (
                  <img
                    src={selectedMember.avatarUrl}
                    alt={selectedMember.fullName}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-full object-cover border border-[#E4E6EB] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-lg font-bold shrink-0">
                    {selectedMember.fullName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#050505] truncate">
                    {language === 'bn' && selectedMember.fullNameBn
                      ? selectedMember.fullNameBn
                      : selectedMember.fullName}
                  </h3>
                  <p className="text-xs text-[#65676B]">
                    {selectedMember.designation || localizeRole(selectedMember.roleType, language)}
                    {selectedMember.joiningDate
                      ? ` · ${tx(language, 'Joined', 'যোগদান')}: ${formatDateDMYDash(selectedMember.joiningDate, language)}`
                      : ''}
                  </p>
                </div>
              </div>

              {/* Monthly Salary Inline Editor (Admin/Headteacher) */}
              <div className="shrink-0">
                {canManageSalary && editingSalary ? (
                  <form onSubmit={handleSaveMonthlySalary} className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={10000000}
                      value={salaryAmountDraft}
                      onChange={(e) => setSalaryAmountDraft(e.target.value)}
                      placeholder="15000"
                      className="w-28 min-h-[38px] px-2.5 rounded-lg border border-[#1877F2] text-sm font-bold text-[#050505] font-mono-num focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="submit"
                      disabled={savingSalaryRate}
                      className="min-h-[38px] px-3 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {tx(language, 'Save', 'সংরক্ষণ')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSalary(false);
                        setSalaryAmountDraft(String(selectedLedger.monthlySalary || 0));
                      }}
                      className="min-h-[38px] px-2.5 rounded-lg bg-[#F0F2F5] text-xs font-semibold text-[#65676B]"
                    >
                      {tx(language, 'Cancel', 'বাতিল')}
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-2 bg-[#F7F8FA] border border-[#E4E6EB] rounded-xl px-3 py-2">
                    <div>
                      <p className="text-[10px] font-bold text-[#65676B] uppercase">
                        {tx(language, 'Monthly Salary', 'মাসিক বেতন')}
                      </p>
                      <p className="text-base font-extrabold text-[#1877F2] font-mono-num">
                        {fmtTk(selectedLedger.monthlySalary)}
                      </p>
                    </div>
                    {canManageSalary && (
                      <button
                        type="button"
                        onClick={() => {
                          setSalaryAmountDraft(String(selectedLedger.monthlySalary || 0));
                          setEditingSalary(true);
                        }}
                        className="p-2 rounded-lg bg-white border border-[#CED0D4] hover:border-[#1877F2] text-[#050505] hover:text-[#1877F2] transition-colors"
                        title={tx(language, 'Set / Edit Monthly Salary', 'মাসিক বেতন নির্ধারণ / সম্পাদনা')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* 4 Key Metrics for Selected Teacher */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <p className="text-[11px] font-bold text-emerald-800">
                  {tx(language, 'Settled', 'পরিশোধিত')} ({formatYYYYMM(selectedMonth, language)})
                </p>
                <p className="text-base font-extrabold text-emerald-700 font-mono-num mt-0.5">
                  {fmtTk(selectedLedger.monthTotalSettled)}
                </p>
                <p className="text-[10px] text-emerald-700/80 mt-0.5 font-mono-num">
                  {tx(language, 'Cash', 'নগদ')}: {fmtTk(selectedLedger.monthCashPaid)}
                  {selectedLedger.monthAdvanceAdjusted > 0
                    ? ` · ${tx(language, 'Adv Adj', 'অগ্রিম সমন্বয়')}: ${fmtTk(selectedLedger.monthAdvanceAdjusted)}`
                    : ''}
                </p>
              </div>

              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                <p className="text-[11px] font-bold text-[#E41E3F]">
                  {tx(language, 'Total Due Salary', 'মোট বকেয়া বেতন')}
                </p>
                <p className="text-base font-extrabold text-[#E41E3F] font-mono-num mt-0.5">
                  {fmtTk(selectedLedger.cumulativeDue)}
                </p>
                <p className="text-[10px] text-rose-700/85 mt-0.5 font-mono-num">
                  {tx(language, 'Month Due', 'এই মাসের বাকি')}: {fmtTk(selectedLedger.monthDue)}
                  {selectedLedger.manualDueTotal > 0
                    ? ` · ${tx(language, 'Added', 'যোগ')}: ${fmtTk(selectedLedger.manualDueTotal)}`
                    : ''}
                </p>
              </div>

              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                <p className="text-[11px] font-bold text-amber-800">
                  {tx(language, 'Salary Advance Balance', 'অগ্রিম বেতন ব্যালেন্স')}
                </p>
                <p className="text-base font-extrabold text-amber-700 font-mono-num mt-0.5">
                  {fmtTk(selectedLedger.outstandingAdvance)}
                </p>
                <p className="text-[10px] text-amber-800/80 mt-0.5">
                  {selectedLedger.outstandingAdvance > 0
                    ? tx(language, 'Auto-deducts from payable salary', 'বেতন থেকে স্বয়ংক্রিয়ভাবে সমন্বয় হবে')
                    : tx(language, 'No pending advance', 'কোনো অগ্রিম বকেয়া নেই')}
                </p>
              </div>

              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                <p className="text-[11px] font-bold text-[#1877F2]">
                  {tx(language, 'Net Cash Payable Now', 'এখন নগদ প্রদেয়')}
                </p>
                <p className="text-base font-extrabold text-[#1877F2] font-mono-num mt-0.5">
                  {fmtTk(selectedLedger.netCashPayableAfterAdvance)}
                </p>
                <p className="text-[10px] text-blue-700/80 mt-0.5 font-mono-num">
                  {selectedLedger.autoAdvanceDeductible > 0
                    ? `${tx(language, 'After', 'অগ্রিম কর্তনের পর')} -${fmtTk(selectedLedger.autoAdvanceDeductible)}`
                    : tx(language, 'For selected month', 'নির্বাচিত মাসের জন্য')}
                </p>
              </div>
            </div>

            {/* Prominent Quick Actions Bar: + Add Due Salary & Pay Due (Admin & Headteacher) */}
            {canManageSalary && (
              <div className="pt-2 border-t border-[#E4E6EB] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowPayDueForm(false);
                        setShowAddDueForm((prev) => !prev);
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-[#E41E3F] hover:bg-[#C81936] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                    >
                      <PlusCircle className="w-4 h-4" />
                      {tx(language, '+ Add Due Salary', '+ বকেয়া বেতন যোগ করুন')}
                    </button>

                    {selectedLedger.cumulativeDue > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (showPayDueForm) {
                            setShowPayDueForm(false);
                          } else {
                            handleOpenPayDue();
                          }
                        }}
                        className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Receipt className="w-4 h-4" />
                        {tx(
                          language,
                          `Pay Due (${fmtTk(selectedLedger.cumulativeDue)})`,
                          `বকেয়া পরিশোধ (${fmtTk(selectedLedger.cumulativeDue)})`
                        )}
                      </button>
                    )}
                  </div>

                  {selectedLedger.duePaymentsTotal > 0 && (
                    <span className="text-[11px] font-bold text-emerald-700 font-mono-num">
                      {tx(language, 'Total Due Paid', 'মোট বকেয়া পরিশোধ')}:{' '}
                      {fmtTk(selectedLedger.duePaymentsTotal)}
                    </span>
                  )}
                </div>

                {/* Inline + Add Due Salary Form */}
                {showAddDueForm && (
                  <form
                    onSubmit={handleSaveDueEntry}
                    className="rounded-2xl bg-rose-50/70 border border-rose-200 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-[#E41E3F]" />
                        <h4 className="text-xs font-extrabold text-[#B71C1C]">
                          {tx(language, 'Add Teacher Due Salary Entry', 'শিক্ষকের বকেয়া বেতন এন্ট্রি')}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAddDueForm(false)}
                        className="p-1 rounded-lg hover:bg-rose-100 text-[#65676B]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                          {tx(language, 'Period Type', 'সময়কাল ধরন')}
                        </label>
                        <select
                          value={duePeriodType}
                          onChange={(e) => setDuePeriodType(e.target.value as 'month' | 'previous')}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-bold text-[#050505]"
                        >
                          <option value="month">
                            {tx(language, 'Specific Month & Year', 'নির্দিষ্ট মাস ও বছর')}
                          </option>
                          <option value="previous">
                            {tx(language, 'Previous Balance', 'পূর্ববর্তী বকেয়া')}
                          </option>
                        </select>
                      </div>

                      {duePeriodType === 'month' ? (
                        <div>
                          <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                            {tx(language, 'Month & Year', 'মাস ও বছর')}
                          </label>
                          <input
                            type="month"
                            required
                            value={dueMonthInput}
                            onChange={(e) => setDueMonthInput(e.target.value || selectedMonth)}
                            className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-bold text-[#050505]"
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                            {tx(language, 'Entry Date', 'তারিখ')} ({formatDateDMYDash(dueEntryDate, language)})
                          </label>
                          <input
                            type="date"
                            value={dueEntryDate}
                            onChange={(e) => setDueEntryDate(e.target.value)}
                            className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-bold text-[#050505]"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-bold text-[#B71C1C] mb-1">
                          {tx(language, 'Due Amount (৳) *', 'বকেয়া টাকার পরিমাণ (৳) *')}
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={10000000}
                          value={dueAmountInput}
                          onChange={(e) => setDueAmountInput(e.target.value)}
                          placeholder="e.g. 5000"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-rose-300 bg-white text-sm font-extrabold font-mono-num text-[#E41E3F]"
                        />
                      </div>

                      {duePeriodType === 'month' && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                            {tx(language, 'Entry Date', 'তারিখ')} ({formatDateDMYDash(dueEntryDate, language)})
                          </label>
                          <input
                            type="date"
                            value={dueEntryDate}
                            onChange={(e) => setDueEntryDate(e.target.value)}
                            className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs font-bold text-[#050505]"
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                        {tx(language, 'Reason / Note *', 'কারণ / বিবরণ *')}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={280}
                        value={dueReasonInput}
                        onChange={(e) => setDueReasonInput(e.target.value)}
                        placeholder={tx(
                          language,
                          'e.g. Previous month unpaid salary, Partial payment balance...',
                          'যেমন: পূর্ববর্তী মাসের অপরিশোধিত বেতন, আংশিক পরিশোধের বাকি...'
                        )}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-rose-200 bg-white text-xs text-[#050505]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={savingDueEntry}
                        className="min-h-[40px] px-4 rounded-xl bg-[#E41E3F] hover:bg-[#C81936] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingDueEntry
                          ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                          : tx(language, 'Save Due', 'বকেয়া সংরক্ষণ করুন')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddDueForm(false)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#CED0D4] text-xs font-semibold text-[#65676B]"
                      >
                        {tx(language, 'Cancel', 'বাতিল')}
                      </button>
                    </div>
                  </form>
                )}

                {/* Inline One-Click Pay Due Form (বকেয়া পরিশোধ) */}
                {showPayDueForm && selectedLedger.cumulativeDue > 0 && (
                  <form
                    onSubmit={handleSubmitPayDue}
                    className="rounded-2xl bg-emerald-50/75 border border-emerald-200 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-emerald-700" />
                        <h4 className="text-xs font-extrabold text-emerald-900">
                          {tx(language, 'Pay Teacher Due Salary (Receipt Entry)', 'শিক্ষকের বকেয়া বেতন পরিশোধ (রসিদ এন্ট্রি)')}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPayDueForm(false)}
                        className="p-1 rounded-lg hover:bg-emerald-100 text-[#65676B]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                          {tx(language, 'Pay Due Amount (৳) *', 'বকেয়া পরিশোধের পরিমাণ (৳) *')}
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={selectedLedger.cumulativeDue}
                          value={payDueAmountInput}
                          onChange={(e) => setPayDueAmountInput(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-300 bg-white text-sm font-extrabold font-mono-num text-emerald-800"
                        />
                        <div className="flex items-center justify-between text-[10px] text-emerald-800/80 mt-1 font-mono-num">
                          <span>
                            {tx(language, 'Total Due', 'মোট বকেয়া')}: {fmtTk(selectedLedger.cumulativeDue)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPayDueAmountInput(String(selectedLedger.cumulativeDue))}
                            className="font-bold underline text-emerald-700"
                          >
                            {tx(language, 'Full Due', 'সম্পূর্ণ বকেয়া')}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                          {tx(language, 'Payment Method', 'পরিশোধের মাধ্যম')}
                        </label>
                        <select
                          value={payDueMethod}
                          onChange={(e) =>
                            setPayDueMethod(e.target.value as TeacherSalaryTransaction['paymentMethod'])
                          }
                          className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-200 bg-white text-xs font-bold text-[#050505]"
                        >
                          {PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                          {tx(language, 'Payment Date', 'তারিখ')} ({formatDateDMYDash(payDueDate, language)})
                        </label>
                        <input
                          type="date"
                          value={payDueDate}
                          onChange={(e) => setPayDueDate(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-200 bg-white text-xs font-bold text-[#050505]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                        {tx(language, 'Receipt Note (Optional)', 'রসিদ নোট (ঐচ্ছিক)')}
                      </label>
                      <input
                        type="text"
                        maxLength={280}
                        value={payDueNote}
                        onChange={(e) => setPayDueNote(e.target.value)}
                        placeholder={tx(
                          language,
                          'e.g. Cleared previous unpaid due balance in cash',
                          'যেমন: পূর্ববর্তী বকেয়া বেতন নগদে পরিশোধ করা হলো'
                        )}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-200 bg-white text-xs text-[#050505]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] font-bold text-emerald-900 font-mono-num">
                        {tx(language, 'Due Remaining After Payment', 'পরিশোধের পর অবশিষ্ট বকেয়া')}:{' '}
                        <span className="text-[#E41E3F]">
                          {fmtTk(
                            Math.max(
                              0,
                              selectedLedger.cumulativeDue - Math.max(0, Math.round(Number(payDueAmountInput) || 0))
                            )
                          )}
                        </span>
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={savingPayDue}
                          className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {savingPayDue
                            ? tx(language, 'Processing...', 'সংরক্ষণ হচ্ছে...')
                            : tx(language, 'Confirm Pay Due', 'বকেয়া পরিশোধ নিশ্চিত করুন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPayDueForm(false)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#CED0D4] text-xs font-semibold text-[#65676B]"
                        >
                          {tx(language, 'Cancel', 'বাতিল')}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Record Salary Payment or Salary Advance Form (Admin & Headteacher only) */}
          {canManageSalary && (
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-4">
              <div className="flex flex-wrap items-center gap-2 border-b border-[#E4E6EB] pb-3">
                <button
                  type="button"
                  onClick={() => setFormTab('pay_salary')}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    formTab === 'pay_salary'
                      ? 'bg-[#1877F2] text-white shadow-xs'
                      : 'bg-[#F0F2F5] text-[#65676B] hover:text-[#050505]'
                  }`}
                >
                  <Banknote className="w-4 h-4" />
                  {tx(language, 'Record Monthly Salary Payment', 'মাসিক বেতন পরিশোধ এন্ট্রি')}
                </button>
                <button
                  type="button"
                  onClick={() => setFormTab('advance')}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    formTab === 'advance'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-[#F0F2F5] text-[#65676B] hover:text-[#050505]'
                  }`}
                >
                  <PlusCircle className="w-4 h-4" />
                  {tx(language, 'Record Salary Advance', 'অগ্রিম বেতন এন্ট্রি')}
                </button>
              </div>

              <form onSubmit={handleSubmitTransaction} className="space-y-3">
                {formTab === 'advance' && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setAdvanceActionType('advance')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        advanceActionType === 'advance'
                          ? 'bg-amber-50 border-amber-400 text-amber-900'
                          : 'bg-white border-[#CED0D4] text-[#65676B]'
                      }`}
                    >
                      {tx(language, 'Issue New Salary Advance', 'নতুন অগ্রিম বেতন প্রদান')}
                    </button>
                    {selectedLedger.outstandingAdvance > 0 && (
                      <button
                        type="button"
                        onClick={() => setAdvanceActionType('advance_refund')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                          advanceActionType === 'advance_refund'
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                            : 'bg-white border-[#CED0D4] text-[#65676B]'
                        }`}
                      >
                        {tx(language, 'Teacher Returned Advance Cash', 'শিক্ষক অগ্রিম নগদ ফেরত দিয়েছেন')}
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#65676B] mb-1">
                      {formTab === 'pay_salary'
                        ? tx(language, 'Cash / Bank Paid (৳)', 'নগদ / ব্যাংক পরিশোধ (৳)')
                        : advanceActionType === 'advance'
                          ? tx(language, 'Advance Amount (৳)', 'অগ্রিম বেতনের পরিমাণ (৳)')
                          : tx(language, 'Refund Amount (৳)', 'ফেরত পরিমাণ (৳)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10000000}
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#CED0D4] bg-white text-sm font-bold text-[#050505] font-mono-num focus:outline-none focus:border-[#1877F2]"
                    />
                  </div>

                  {formTab === 'pay_salary' && (
                    <div>
                      <label className="block text-xs font-bold text-amber-800 mb-1">
                        {tx(language, 'Deduct from Advance (৳)', 'অগ্রিম থেকে সমন্বয় (৳)')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={selectedLedger.outstandingAdvance}
                        value={advanceAdjustedInput}
                        onChange={(e) => setAdvanceAdjustedInput(e.target.value)}
                        disabled={selectedLedger.outstandingAdvance <= 0}
                        placeholder="0"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-amber-300 bg-amber-50/40 disabled:opacity-50 text-sm font-bold text-amber-900 font-mono-num focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-[#65676B] mb-1">
                      {tx(language, 'Payment Method', 'পরিশোধের মাধ্যম')}
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(e.target.value as TeacherSalaryTransaction['paymentMethod'])
                      }
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-[#050505] focus:outline-none focus:border-[#1877F2]"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#65676B] mb-1">
                      {tx(language, 'Payment Date', 'তারিখ')} ({formatDateDMYDash(paymentDate, language)})
                    </label>
                    <input
                      type="date"
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#CED0D4] bg-white text-sm font-semibold text-[#050505] focus:outline-none focus:border-[#1877F2]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#65676B] mb-1">
                    {tx(language, 'Note / Remarks (Optional)', 'মন্তব্য / নোট (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    maxLength={280}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      formTab === 'pay_salary'
                        ? tx(
                            language,
                            'e.g. Partial payment, remaining balance kept as Salary Due',
                            'যেমন: আংশিক বেতন পরিশোধ, অবশিষ্ট টাকা বকেয়া থাকবে'
                          )
                        : tx(
                            language,
                            'e.g. Emergency advance to be adjusted next month',
                            'যেমন: জরুরি অগ্রিম বেতন, আগামী মাসে সমন্বয় হবে'
                          )
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#CED0D4] bg-white text-sm text-[#050505] focus:outline-none focus:border-[#1877F2]"
                  />
                </div>

                {formTab === 'pay_salary' && (
                  <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-bold text-[#050505]">
                        {tx(language, 'Settlement Preview', 'হিসাবের পূর্বাভাস')} ({formatYYYYMM(selectedMonth, language)}):
                      </p>
                      <p className="text-[#65676B] font-mono-num">
                        {tx(language, 'Cash', 'নগদ')} {fmtTk(previewCash)} +{' '}
                        {tx(language, 'Advance Deducted', 'অগ্রিম সমন্বয়')} {fmtTk(previewAdvAdj)} ={' '}
                        <strong className="text-emerald-700">{fmtTk(previewTotalSettling)}</strong>
                      </p>
                    </div>
                    <div className="text-right font-mono-num">
                      <p className="text-[11px] text-[#65676B]">
                        {previewRemainingDue > 0
                          ? tx(language, 'Auto-Added to Salary Due', 'স্বয়ংক্রিয়ভাবে বকেয়া যোগ হবে')
                          : tx(language, 'Remaining Month Due', 'এই মাসের অবশিষ্ট বকেয়া')}
                      </p>
                      <p
                        className={`text-sm font-extrabold ${
                          previewRemainingDue > 0 ? 'text-[#E41E3F]' : 'text-emerald-700'
                        }`}
                      >
                        {fmtTk(previewRemainingDue)}
                      </p>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full sm:w-auto min-h-[44px] px-5 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                    formTab === 'pay_salary'
                      ? 'bg-[#1877F2] hover:bg-[#166FE5]'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : formTab === 'pay_salary'
                      ? tx(language, 'Save Salary Payment', 'বেতন পরিশোধ সংরক্ষণ করুন')
                      : advanceActionType === 'advance'
                        ? tx(language, 'Save Salary Advance', 'অগ্রিম বেতন সংরক্ষণ করুন')
                        : tx(language, 'Save Advance Refund', 'অগ্রিম ফেরত সংরক্ষণ করুন')}
                </button>
              </form>
            </div>
          )}

          {/* Month-by-Month Breakdown Table */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1877F2]" />
              <h3 className="text-sm font-bold text-[#050505]">
                {tx(language, 'Monthly Salary & Due Breakdown', 'মাসভিত্তিক বেতন ও বকেয়ার বিবরণ')}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F7F8FA] text-[#65676B] border-b border-[#E4E6EB]">
                    <th className="py-2 px-2.5 text-left font-bold">{tx(language, 'Month', 'মাস')}</th>
                    <th className="py-2 px-2.5 text-right font-bold">{tx(language, 'Salary', 'বেতন')}</th>
                    <th className="py-2 px-2.5 text-right font-bold">{tx(language, 'Cash Paid', 'নগদ')}</th>
                    <th className="py-2 px-2.5 text-right font-bold">{tx(language, 'Adv Adj', 'অগ্রিম সমন্বয়')}</th>
                    <th className="py-2 px-2.5 text-right font-bold">{tx(language, 'Due', 'বকেয়া')}</th>
                    <th className="py-2 px-2.5 text-center font-bold">{tx(language, 'Status', 'অবস্থা')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB]">
                  {selectedLedger.monthlyRows.map((row) => (
                    <tr
                      key={row.month}
                      onClick={() => setSelectedMonth(row.month)}
                      className={`cursor-pointer hover:bg-[#F7F8FA] transition-colors ${
                        row.month === selectedMonth ? 'bg-[#E7F3FF]/40' : ''
                      }`}
                    >
                      <td className="py-2.5 px-2.5 font-bold text-[#050505] whitespace-nowrap">
                        {formatYYYYMM(row.month, language)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-[#050505]">
                        {fmtTk(row.monthlySalary)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-emerald-700 font-semibold">
                        {fmtTk(row.cashPaid)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num text-amber-700 font-semibold">
                        {fmtTk(row.advanceAdjusted)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-num font-bold text-[#E41E3F]">
                        {fmtTk(row.due)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            row.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : row.status === 'partial'
                                ? 'bg-amber-100 text-amber-800'
                                : row.status === 'unpaid'
                                  ? 'bg-rose-100 text-[#E41E3F]'
                                  : 'bg-[#F0F2F5] text-[#65676B]'
                          }`}
                        >
                          {row.status === 'paid'
                            ? tx(language, 'Paid', 'পরিশোধিত')
                            : row.status === 'partial'
                              ? tx(language, 'Partial Due', 'আংশিক বকেয়া')
                              : row.status === 'unpaid'
                                ? tx(language, 'Unpaid', 'অপরিশোধিত')
                                : tx(language, 'Not Set', 'নির্ধারিত নয়')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Transaction History */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#1877F2]" />
                <h3 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Salary & Advance Transaction History', 'বেতন ও অগ্রিম লেনদেনের ইতিহাস')}
                </h3>
              </div>
              <span className="text-xs font-bold text-[#65676B] font-mono-num">
                {fmtDigits(selectedLedger.transactions.length, language)} {tx(language, 'entries', 'টি এন্ট্রি')}
              </span>
            </div>

            {selectedLedger.transactions.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#65676B] flex flex-col items-center gap-1.5">
                <Clock className="w-6 h-6 text-[#CED0D4]" />
                <span>
                  {tx(
                    language,
                    'No salary or advance transactions recorded yet for this teacher.',
                    'এই শিক্ষকের জন্য এখনো কোনো বেতন বা অগ্রিম লেনদেন যুক্ত করা হয়নি।'
                  )}
                </span>
              </div>
            ) : (
              <div className="divide-y divide-[#E4E6EB]">
                {selectedLedger.transactions.map((entry) => (
                  <div
                    key={entry.id}
                    className="py-3 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                          entry.type === 'due_entry'
                            ? 'bg-rose-100 text-[#E41E3F]'
                            : entry.type === 'due_payment'
                              ? 'bg-emerald-100 text-emerald-700'
                              : entry.type === 'advance'
                                ? 'bg-amber-100 text-amber-700'
                                : entry.type === 'advance_refund'
                                  ? 'bg-blue-100 text-[#1877F2]'
                                  : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {entry.type === 'due_entry' ? (
                          <AlertCircle className="w-4 h-4" />
                        ) : entry.type === 'due_payment' ? (
                          <Receipt className="w-4 h-4" />
                        ) : entry.type === 'advance' ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[#050505]">
                            {localizeSalaryTxType(entry.type, language)}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F0F2F5] text-[#65676B]">
                            {formatYYYYMM(entry.salaryMonth, language)}
                          </span>
                          {entry.type !== 'due_entry' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-[#1877F2]">
                              {entry.paymentMethod}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#65676B] mt-0.5">
                          {formatDateDMYDash(entry.paymentDate, language)} · {tx(language, 'By', 'এন্ট্রি')}: {entry.recordedByName}
                        </p>
                        {entry.notes && (
                          <p className="text-xs text-[#050505] mt-1 bg-[#F7F8FA] rounded-lg px-2.5 py-1 border border-[#E4E6EB]">
                            {entry.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono-num">
                        <p
                          className={`text-sm font-extrabold ${
                            entry.type === 'due_entry'
                              ? 'text-[#E41E3F]'
                              : entry.type === 'advance'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {entry.type === 'due_entry' ? '+' : ''}
                          {fmtTk(entry.amount)}
                        </p>
                        {entry.type === 'due_entry' && (
                          <p className="text-[10px] font-bold text-[#E41E3F]">
                            {tx(language, 'Added to Due', 'বকেয়ায় যোগ')}
                          </p>
                        )}
                        {entry.type === 'due_payment' && (
                          <p className="text-[10px] font-bold text-emerald-700">
                            {tx(language, 'Deducted from Due', 'বকেয়া থেকে পরিশোধ')}
                          </p>
                        )}
                        {Number(entry.advanceAdjusted || 0) > 0 && (
                          <p className="text-[10px] font-bold text-amber-700">
                            + {fmtTk(Number(entry.advanceAdjusted || 0))} {tx(language, 'Adv Adj', 'অগ্রিম সমন্বয়')}
                          </p>
                        )}
                      </div>
                      {canManageSalary && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(entry)}
                          className="p-2 rounded-lg text-[#65676B] hover:text-[#E41E3F] hover:bg-rose-50 transition-colors"
                          title={tx(language, 'Delete transaction', 'লেনদেন মুছুন')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={tx(language, 'Delete Salary Transaction?', 'বেতন লেনদেন মুছে ফেলবেন?')}
        message={tx(
          language,
          `Delete this ${deleteTarget ? localizeSalaryTxType(deleteTarget.type, 'en') : ''} entry (${deleteTarget ? fmtTk(deleteTarget.amount) : ''}) permanently?`,
          `এই ${deleteTarget ? localizeSalaryTxType(deleteTarget.type, 'bn') : ''} এন্ট্রিটি (${deleteTarget ? fmtTk(deleteTarget.amount) : ''}) স্থায়ীভাবে মুছে ফেলবেন?`
        )}
        confirmLabel={tx(language, 'Delete Permanently', 'স্থায়ীভাবে মুছুন')}
        destructive={true}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteTeacherSalary(deleteTarget.id);
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error
                ? err.message
                : tx(language, 'Unable to delete transaction', 'লেনদেন মুছা যায়নি')
            );
          } finally {
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
};
