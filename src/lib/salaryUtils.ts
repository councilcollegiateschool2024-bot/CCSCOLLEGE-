import type { AppLang } from './i18n';
import { fmtDigits, tx } from './i18n';
import type { StaffMember, TeacherSalaryTransaction } from '../types';

export interface MonthlySalaryBreakdownRow {
  month: string; // YYYY-MM
  monthlySalary: number;
  cashPaid: number;
  advanceAdjusted: number;
  totalSettled: number;
  due: number;
  status: 'paid' | 'partial' | 'unpaid' | 'not_configured';
}

export interface TeacherSalaryLedgerSummary {
  staffId: string;
  monthlySalary: number;
  targetMonth: string;
  monthCashPaid: number;
  monthAdvanceAdjusted: number;
  monthTotalSettled: number;
  monthDue: number;
  monthStatus: 'paid' | 'partial' | 'unpaid' | 'not_configured';
  totalAdvancesTaken: number;
  totalAdvancesAdjusted: number;
  totalAdvancesRefunded: number;
  outstandingAdvance: number;
  autoAdvanceDeductible: number;
  netCashPayableAfterAdvance: number;
  monthlyUnpaidDue: number;
  manualDueTotal: number;
  duePaymentsTotal: number;
  cumulativeDue: number;
  totalCashPaidAllTime: number;
  monthlyRows: MonthlySalaryBreakdownRow[];
  transactions: TeacherSalaryTransaction[];
}

export function getCurrentYYYYMM(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

export function isValidYYYYMM(val?: string): boolean {
  return Boolean(val && /^\d{4}-(0[1-9]|1[0-2])$/.test(val.trim()));
}

const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_NAMES_BN = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

export function formatYYYYMM(ym?: string, lang: AppLang = 'en'): string {
  if (!ym) return '-';
  if (ym === 'previous') {
    return tx(lang, 'Previous Balance', 'পূর্ববর্তী বকেয়া');
  }
  if (!isValidYYYYMM(ym)) return ym;
  const [yyyy, mmStr] = ym.split('-');
  const monthIndex = Number(mmStr) - 1;
  const monthLabel =
    lang === 'bn'
      ? MONTH_NAMES_BN[monthIndex] || mmStr
      : MONTH_NAMES_EN[monthIndex] || mmStr;
  return lang === 'bn' ? `${monthLabel} ${fmtDigits(yyyy, 'bn')}` : `${monthLabel} ${yyyy}`;
}

function buildMonthSequence(startYM: string, endYM: string): string[] {
  if (!isValidYYYYMM(startYM) || !isValidYYYYMM(endYM)) return [];
  const [sy, sm] = startYM.split('-').map(Number);
  const [ey, em] = endYM.split('-').map(Number);
  const startAbs = sy * 12 + (sm - 1);
  const endAbs = ey * 12 + (em - 1);
  if (endAbs < startAbs) return [];
  const out: string[] = [];
  for (let abs = startAbs; abs <= endAbs; abs += 1) {
    const y = Math.floor(abs / 12);
    const m = (abs % 12) + 1;
    out.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  return out;
}

export function isValidISODate(val?: string): boolean {
  return Boolean(val && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(val.trim()));
}

function getDaysInYearMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

export function calculateTeacherSalaryLedger(
  member: Pick<
    StaffMember,
    'id' | 'monthlySalary' | 'joiningDate' | 'salaryStartMonth' | 'resignationDate'
  >,
  allTransactions: TeacherSalaryTransaction[],
  targetMonthInput?: string
): TeacherSalaryLedgerSummary {
  const targetMonth = isValidYYYYMM(targetMonthInput) ? targetMonthInput!.trim() : getCurrentYYYYMM();
  const monthlySalary = Math.max(0, Math.round(Number(member.monthlySalary || 0)));

  const transactions = allTransactions
    .filter((t) => t.staffId === member.id)
    .slice()
    .sort((a, b) => {
      const dateCmp = String(b.paymentDate || '').localeCompare(String(a.paymentDate || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

  let totalAdvancesTaken = 0;
  let totalAdvancesAdjusted = 0;
  let totalAdvancesRefunded = 0;
  let totalCashPaidAllTime = 0;
  let manualDueTotal = 0;
  let duePaymentsTotal = 0;

  const byMonth = new Map<string, { cashPaid: number; advanceAdjusted: number }>();

  for (const t of transactions) {
    const amt = Math.max(0, Math.round(Number(t.amount || 0)));
    const advAdj = Math.max(0, Math.round(Number(t.advanceAdjusted || 0)));
    if (t.type === 'advance') {
      totalAdvancesTaken += amt;
    } else if (t.type === 'advance_refund') {
      totalAdvancesRefunded += amt;
    } else if (t.type === 'due_entry') {
      manualDueTotal += amt;
    } else if (t.type === 'due_payment') {
      duePaymentsTotal += amt;
      totalCashPaidAllTime += amt;
    } else {
      // salary_payment
      totalCashPaidAllTime += amt;
      totalAdvancesAdjusted += advAdj;
      const ym = isValidYYYYMM(t.salaryMonth) ? t.salaryMonth : targetMonth;
      const prev = byMonth.get(ym) || { cashPaid: 0, advanceAdjusted: 0 };
      prev.cashPaid += amt;
      prev.advanceAdjusted += advAdj;
      byMonth.set(ym, prev);
    }
  }

  const outstandingAdvance = Math.max(
    0,
    totalAdvancesTaken - totalAdvancesAdjusted - totalAdvancesRefunded
  );

  // Strict start month: ONLY from salaryStartMonth (or earliest recorded salary month / targetMonth if legacy); NEVER backfill whole year
  const cleanResignDate = isValidISODate(member.resignationDate)
    ? member.resignationDate!.trim()
    : '';
  const resignYM = cleanResignDate ? cleanResignDate.slice(0, 7) : '';
  const effectiveEndMonth = resignYM && resignYM < targetMonth ? resignYM : targetMonth;

  let startYM = isValidYYYYMM(member.salaryStartMonth) ? member.salaryStartMonth!.trim() : '';
  if (!startYM && monthlySalary > 0) {
    const txMonths = Array.from(byMonth.keys()).sort();
    startYM = txMonths[0] && txMonths[0] <= effectiveEndMonth ? txMonths[0] : effectiveEndMonth;
  }

  const monthsSet = new Set<string>(
    startYM && monthlySalary > 0 ? buildMonthSequence(startYM, effectiveEndMonth) : []
  );
  for (const ym of byMonth.keys()) {
    if (!startYM || ym >= startYM) {
      monthsSet.add(ym);
    }
  }
  const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

  const monthlyRows: MonthlySalaryBreakdownRow[] = sortedMonths.map((ym) => {
    const stats = byMonth.get(ym) || { cashPaid: 0, advanceAdjusted: 0 };
    const totalSettled = stats.cashPaid + stats.advanceAdjusted;
    let expectedForMonth = monthlySalary;
    if (cleanResignDate && ym === resignYM && monthlySalary > 0) {
      const [ry, rm] = resignYM.split('-').map(Number);
      const totalDays = getDaysInYearMonth(ry, rm);
      const workedDays = Math.min(totalDays, Math.max(1, Number(cleanResignDate.slice(8, 10)) || totalDays));
      expectedForMonth =
        workedDays >= totalDays ? monthlySalary : Math.round((monthlySalary * workedDays) / totalDays);
    } else if (cleanResignDate && ym > resignYM) {
      expectedForMonth = 0;
    }
    const due = expectedForMonth > 0 ? Math.max(0, expectedForMonth - totalSettled) : 0;
    let status: MonthlySalaryBreakdownRow['status'] = 'not_configured';
    if (expectedForMonth > 0) {
      if (due === 0 && totalSettled >= expectedForMonth) status = 'paid';
      else if (totalSettled > 0) status = 'partial';
      else status = 'unpaid';
    } else if (totalSettled > 0) {
      status = 'paid';
    }
    return {
      month: ym,
      monthlySalary: expectedForMonth,
      cashPaid: stats.cashPaid,
      advanceAdjusted: stats.advanceAdjusted,
      totalSettled,
      due,
      status,
    };
  });

  const targetRow = monthlyRows.find((r) => r.month === effectiveEndMonth) || {
    month: effectiveEndMonth,
    monthlySalary: startYM ? monthlySalary : 0,
    cashPaid: 0,
    advanceAdjusted: 0,
    totalSettled: 0,
    due: startYM ? monthlySalary : 0,
    status: startYM && monthlySalary > 0 ? 'unpaid' : 'not_configured',
  };

  const autoAdvanceDeductible = Math.min(outstandingAdvance, targetRow.due);
  const netCashPayableAfterAdvance = Math.max(0, targetRow.due - autoAdvanceDeductible);

  // Unpaid/partial monthly due strictly from salaryStartMonth up to effectiveEndMonth
  const monthlyUnpaidDue = monthlyRows
    .filter((r) => r.month <= effectiveEndMonth)
    .reduce((sum, r) => sum + r.due, 0);

  // Total Due Salary = unpaid/partial monthly balances + manually added due entries - due payments
  const cumulativeDue = Math.max(0, monthlyUnpaidDue + manualDueTotal - duePaymentsTotal);

  return {
    staffId: member.id,
    monthlySalary,
    targetMonth: effectiveEndMonth,
    monthCashPaid: targetRow.cashPaid,
    monthAdvanceAdjusted: targetRow.advanceAdjusted,
    monthTotalSettled: targetRow.totalSettled,
    monthDue: targetRow.due,
    monthStatus: targetRow.status,
    totalAdvancesTaken,
    totalAdvancesAdjusted,
    totalAdvancesRefunded,
    outstandingAdvance,
    autoAdvanceDeductible,
    netCashPayableAfterAdvance,
    monthlyUnpaidDue,
    manualDueTotal,
    duePaymentsTotal,
    cumulativeDue,
    totalCashPaidAllTime,
    monthlyRows,
    transactions,
  };
}

export function localizeSalaryTxType(type: TeacherSalaryTransaction['type'], lang: AppLang): string {
  if (type === 'advance') return tx(lang, 'Salary Advance', 'অগ্রিম বেতন');
  if (type === 'advance_refund') return tx(lang, 'Advance Refund', 'অগ্রিম ফেরত');
  if (type === 'due_entry') return tx(lang, 'Due Salary Added', 'বকেয়া বেতন যোগ');
  if (type === 'due_payment') return tx(lang, 'Due Salary Paid (Receipt)', 'বকেয়া বেতন পরিশোধ (রসিদ)');
  return tx(lang, 'Monthly Salary Payment', 'মাসিক বেতন পরিশোধ');
}

export interface MonthlyAccrualEntry {
  yearMonth: string; // YYYY-MM
  earned: number;
  isResignationMonth: boolean;
  isProrated: boolean;
  workedDays?: number;
  totalDays?: number;
}

export interface TeacherAccountSalarySummary {
  staffId: string;
  monthlyRate: number;
  currentMonthSalary: number;
  hasConfiguredSalary: boolean;
  startYearMonth: string; // Exact YYYY-MM when salary was first added ('' if not yet configured)
  currentYearMonth: string; // Current active YYYY-MM
  effectiveEndYearMonth: string; // Frozen at resignation YYYY-MM if resigned, else currentYearMonth
  isResigned: boolean;
  resignationDate?: string; // YYYY-MM-DD
  resignationMonthProrated: boolean;
  resignationWorkedDays?: number;
  resignationMonthTotalDays?: number;
  elapsedMonths: number;
  monthlyBreakdown: MonthlyAccrualEntry[];
  monthlyAccruedPayable: number; // Total Earned from startYearMonth through effectiveEndYearMonth (frozen at resignationDate)
  manualDueTotal: number; // Previous / manually added due salary entries
  manualDueCount: number;
  totalPayable: number; // monthlyAccruedPayable + manualDueTotal
  totalPaid: number;
  dueAmount: number; // Final Payable Due (or current due)
  advanceAmount: number; // Settled advance / overpayment
  status: 'due' | 'paid' | 'advance' | 'not_configured';
  paymentCount: number;
}

/**
 * Automatic Monthly Teacher Salary Due / Paid (Clear) / Advance & Resignation Settlement Engine.
 * - Starts STRICTLY from the exact Month & Year (`salaryStartMonth`, YYYY-MM) when the Headteacher
 *   first configured the teacher's monthly salary (NEVER backfills earlier months or full year).
 * - Automatically adds each calendar month from `salaryStartMonth` up through the current active month.
 * - If the teacher is marked as Resigned with a `resignationDate` (YYYY-MM-DD):
 *     * Freezes monthly salary accrual strictly at `resignationDate` (no future months accrue).
 *     * Calculates exact pro-rata for the resignation month if mid-month, or full month on month-end.
 *     * Computes Final Salary Settlement = Total Earned up to Resignation Date + Previous Due - Total Paid.
 */
export function calculateTeacherAccountSummary(
  member: Pick<
    StaffMember,
    'id' | 'fullName' | 'monthlySalary' | 'joiningDate' | 'salaryStartMonth' | 'resignationDate'
  >,
  schoolExpenses: Array<{
    id: string;
    category: string;
    staffId?: string;
    recipientName?: string;
    amount: number;
    linkedSalaryId?: string;
    periodMonth?: string;
    expenseDate?: string;
  }>,
  teacherSalaries: TeacherSalaryTransaction[],
  _academicSession?: string,
  referenceDate: Date = new Date()
): TeacherAccountSalarySummary {
  const monthlyRate = Math.max(0, Math.round(Number(member.monthlySalary || 0)));
  const curYear = referenceDate.getFullYear();
  const curMonth = referenceDate.getMonth() + 1;
  const currentYearMonth = `${curYear}-${String(curMonth).padStart(2, '0')}`;

  const cleanResignDate = isValidISODate(member.resignationDate)
    ? member.resignationDate!.trim()
    : '';
  const isResigned = Boolean(cleanResignDate);
  const resignationYearMonth = isResigned ? cleanResignDate.slice(0, 7) : '';

  // Gather all paid amounts & manually added due entries for this teacher without double-counting linked entries
  const linkedSalaryIds = new Set<string>();
  const normalizedMemberName = (member.fullName || '').trim().toLowerCase();
  let totalPaid = 0;
  let paymentCount = 0;
  let manualDueTotal = 0;
  let manualDueCount = 0;
  let earliestRecordedMonth = '';

  const trackEarliestYM = (candidate?: string) => {
    const ym = (candidate || '').trim().slice(0, 7);
    if (!isValidYYYYMM(ym)) return;
    if (!earliestRecordedMonth || ym < earliestRecordedMonth) {
      earliestRecordedMonth = ym;
    }
  };

  for (const exp of schoolExpenses) {
    if (exp.category !== 'teacher_salary') continue;
    const matchesStaff =
      (exp.staffId && exp.staffId === member.id) ||
      (!exp.staffId &&
        normalizedMemberName &&
        (exp.recipientName || '').trim().toLowerCase() === normalizedMemberName);
    if (!matchesStaff) continue;
    if (exp.linkedSalaryId) linkedSalaryIds.add(exp.linkedSalaryId);
    trackEarliestYM(exp.periodMonth || exp.expenseDate);
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    if (amt > 0) {
      totalPaid += amt;
      paymentCount += 1;
    }
  }

  for (const sal of teacherSalaries) {
    if (sal.staffId !== member.id) continue;
    const amt = Math.max(0, Math.round(Number(sal.amount) || 0));
    if (amt <= 0) continue;
    if (sal.type === 'due_entry') {
      manualDueTotal += amt;
      manualDueCount += 1;
      continue;
    }
    if (linkedSalaryIds.has(sal.id)) continue;
    trackEarliestYM(sal.salaryMonth !== 'previous' ? sal.salaryMonth : sal.paymentDate);
    if (sal.type === 'salary_payment' || sal.type === 'advance' || sal.type === 'due_payment') {
      totalPaid += amt;
      paymentCount += 1;
    } else if (sal.type === 'advance_refund') {
      totalPaid = Math.max(0, totalPaid - amt);
    }
  }

  // Determine exact start month (NO whole-year or pre-configuration backfill!)
  let startYearMonth = '';
  if (isValidYYYYMM(member.salaryStartMonth)) {
    startYearMonth = member.salaryStartMonth!.trim();
  } else if (monthlyRate > 0) {
    // Legacy fallback: start from earliest recorded payment month or current active month (never January backfill)
    startYearMonth =
      earliestRecordedMonth && earliestRecordedMonth <= currentYearMonth
        ? earliestRecordedMonth
        : currentYearMonth;
  }

  const hasConfiguredSalary = monthlyRate > 0 && isValidYYYYMM(startYearMonth);

  // Freeze effective end month strictly at resignation month when resigned
  const effectiveEndYearMonth =
    isResigned && resignationYearMonth
      ? resignationYearMonth <= currentYearMonth
        ? resignationYearMonth
        : currentYearMonth
      : currentYearMonth;

  const monthlyBreakdown: MonthlyAccrualEntry[] = [];
  let monthlyAccruedPayable = 0;
  let resignationMonthProrated = false;
  let resignationWorkedDays: number | undefined;
  let resignationMonthTotalDays: number | undefined;

  if (hasConfiguredSalary && startYearMonth <= effectiveEndYearMonth) {
    const seq = buildMonthSequence(startYearMonth, effectiveEndYearMonth);
    for (const ym of seq) {
      if (isResigned && ym === resignationYearMonth) {
        const [ry, rm] = ym.split('-').map(Number);
        const totalDays = getDaysInYearMonth(ry, rm);
        const workedDays = Math.min(
          totalDays,
          Math.max(1, Number(cleanResignDate.slice(8, 10)) || totalDays)
        );
        const isProrated = workedDays < totalDays;
        const earned = isProrated
          ? Math.round((monthlyRate * workedDays) / totalDays)
          : monthlyRate;
        resignationMonthProrated = isProrated;
        resignationWorkedDays = workedDays;
        resignationMonthTotalDays = totalDays;
        monthlyBreakdown.push({
          yearMonth: ym,
          earned,
          isResignationMonth: true,
          isProrated,
          workedDays,
          totalDays,
        });
        monthlyAccruedPayable += earned;
      } else {
        monthlyBreakdown.push({
          yearMonth: ym,
          earned: monthlyRate,
          isResignationMonth: false,
          isProrated: false,
        });
        monthlyAccruedPayable += monthlyRate;
      }
    }
  }

  const elapsedMonths = monthlyBreakdown.length;
  const totalPayable = monthlyAccruedPayable + manualDueTotal;
  const dueAmount = Math.max(0, totalPayable - totalPaid);
  const advanceAmount = Math.max(0, totalPaid - totalPayable);

  let status: TeacherAccountSalarySummary['status'] = 'not_configured';
  if (!hasConfiguredSalary && manualDueTotal === 0 && totalPaid === 0) {
    status = 'not_configured';
  } else if (totalPaid < totalPayable) {
    status = 'due';
  } else if (totalPaid > totalPayable) {
    status = 'advance';
  } else {
    status = 'paid';
  }

  return {
    staffId: member.id,
    monthlyRate,
    currentMonthSalary: isResigned ? 0 : monthlyRate,
    hasConfiguredSalary,
    startYearMonth,
    currentYearMonth,
    effectiveEndYearMonth,
    isResigned,
    resignationDate: cleanResignDate || undefined,
    resignationMonthProrated,
    resignationWorkedDays,
    resignationMonthTotalDays,
    elapsedMonths,
    monthlyBreakdown,
    monthlyAccruedPayable,
    manualDueTotal,
    manualDueCount,
    totalPayable,
    totalPaid,
    dueAmount,
    advanceAmount,
    status,
    paymentCount,
  };
}
