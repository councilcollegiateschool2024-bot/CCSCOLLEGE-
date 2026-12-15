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

export interface TeacherManualDueRow {
  id: string;
  amount: number;
  note: string;
  addedAt: string;
  addedByName: string;
  educationYear: string;
}

export interface TeacherAccountSalarySummary {
  staffId: string;
  educationYear: string;
  isManualDueOnlyYear: boolean;
  monthlyRate: number;
  currentMonthSalary: number;
  hasConfiguredSalary: boolean;
  startYearMonth: string; // Exact YYYY-MM when salary starts in this year ('' if not configured)
  currentYearMonth: string; // Current active YYYY-MM
  effectiveEndYearMonth: string; // Frozen at resignation YYYY-MM if resigned, else Dec of target year
  isResigned: boolean;
  resignationDate?: string; // YYYY-MM-DD
  resignationMonthProrated: boolean;
  resignationWorkedDays?: number;
  resignationMonthTotalDays?: number;
  elapsedMonths: number;
  billableMonthsInYear: number;
  monthlyBreakdown: MonthlyAccrualEntry[];
  monthlyAccruedPayable: number; // 0 in 2026; Jan–Dec (or up to Resignation Date) from 2027+
  manualDueTotal: number; // Manually added due salary entries for the selected year
  manualDueCount: number;
  manualDueRows: TeacherManualDueRow[];
  carriedForward2026Due: number; // Unpaid 2026 manual due carried forward into 2027+
  due2026: number; // Explicit 2026 unpaid due (in 2026: remaining due; in 2027+: carriedForward2026Due)
  currentYearSalaryTotal: number; // monthlyAccruedPayable + manualDueTotal (active year salary without 2026 carry-forward)
  totalPayable: number; // monthlyAccruedPayable + manualDueTotal + carriedForward2026Due
  totalPaid: number;
  dueAmount: number; // Remaining payable due
  advanceAmount: number; // Overpayment / advance credit
  status: 'due' | 'paid' | 'advance' | 'not_configured' | 'no_due_added';
  paymentCount: number;
}

function extractSalaryEducationYear(raw?: string, fallbackYear: string = '2026'): string {
  const m = String(raw || '').match(/\b(20\d{2})\b/);
  return m ? m[1] : fallbackYear;
}

function extractEntryYear(periodOrMonth?: string, fallbackDate?: string, fallbackYear: string = '2026'): string {
  const fromPeriod = String(periodOrMonth || '').match(/\b(20\d{2})\b/);
  if (fromPeriod) return fromPeriod[1];
  const fromDate = String(fallbackDate || '').match(/\b(20\d{2})\b/);
  if (fromDate) return fromDate[1];
  return fallbackYear;
}

/**
 * Year-Based Teacher Salary Account Engine (Matches Student Fee Rules):
 * - Year <= 2026: Manual Added Due Only (NO automatic monthly salary accrual).
 *   Total Payable = sum of manually added Due Salary entries for 2026.
 *   Status = 'no_due_added' if 0 due & 0 paid, 'due' if Due > Paid, 'paid' if Paid === Due > 0, 'advance' if Paid > Due.
 * - Year >= 2027: Automatic Monthly Salary through December (Jan–Dec), stopping strictly at Resignation Date
 *   if the teacher resigned (with exact pro-rata for mid-month resignation), plus any manual dues and
 *   unpaid 2026 due carried forward into 2027.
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
  academicSessionOrYear?: string,
  referenceDate: Date = new Date()
): TeacherAccountSalarySummary {
  const monthlyRate = Math.max(0, Math.round(Number(member.monthlySalary || 0)));
  const curYear = referenceDate.getFullYear();
  const curMonth = referenceDate.getMonth() + 1;
  const currentYearMonth = `${curYear}-${String(curMonth).padStart(2, '0')}`;

  const targetYear = extractSalaryEducationYear(academicSessionOrYear, String(curYear));
  const targetYearNum = Number(targetYear) || curYear;
  const isManualDueOnlyYear = targetYearNum <= 2026;

  const cleanResignDate = isValidISODate(member.resignationDate)
    ? member.resignationDate!.trim()
    : '';
  const isResigned = Boolean(cleanResignDate);
  const resignationYearMonth = isResigned ? cleanResignDate.slice(0, 7) : '';

  const normalizedMemberName = (member.fullName || '').trim().toLowerCase();

  // Compute year-scoped totals for any given 4-digit year without double-counting linked entries
  const computeYearLedgers = (yearStr: string) => {
    const linkedSalaryIds = new Set<string>();
    let paid = 0;
    let count = 0;
    let manualTotal = 0;
    const dueRows: TeacherManualDueRow[] = [];

    for (const exp of schoolExpenses) {
      if (exp.category !== 'teacher_salary') continue;
      const matchesStaff =
        (exp.staffId && exp.staffId === member.id) ||
        (!exp.staffId &&
          normalizedMemberName &&
          (exp.recipientName || '').trim().toLowerCase() === normalizedMemberName);
      if (!matchesStaff) continue;
      if (exp.linkedSalaryId) linkedSalaryIds.add(exp.linkedSalaryId);
      const entryYear = extractEntryYear(exp.periodMonth, exp.expenseDate, '2026');
      if (entryYear !== yearStr) continue;
      const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
      if (amt > 0) {
        paid += amt;
        count += 1;
      }
    }

    for (const sal of teacherSalaries) {
      if (sal.staffId !== member.id) continue;
      const amt = Math.max(0, Math.round(Number(sal.amount) || 0));
      if (amt <= 0) continue;
      const entryYear = extractEntryYear(
        sal.salaryMonth !== 'previous' ? sal.salaryMonth : '',
        sal.paymentDate,
        '2026'
      );
      if (sal.type === 'due_entry') {
        if (entryYear === yearStr) {
          manualTotal += amt;
          dueRows.push({
            id: sal.id,
            amount: amt,
            note: (sal.notes || '').trim() || 'Previous / Custom Due Salary',
            addedAt: sal.paymentDate || (typeof sal.createdAt === 'string' ? sal.createdAt : ''),
            addedByName: sal.recordedByName || 'Md. Sohel Rana',
            educationYear: yearStr,
          });
        }
        continue;
      }
      if (linkedSalaryIds.has(sal.id)) continue;
      if (entryYear !== yearStr) continue;
      if (sal.type === 'salary_payment' || sal.type === 'advance' || sal.type === 'due_payment') {
        paid += amt;
        count += 1;
      } else if (sal.type === 'advance_refund') {
        paid = Math.max(0, paid - amt);
      }
    }

    dueRows.sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
    return { paid, count, manualTotal, dueRows };
  };

  const yearLedger = computeYearLedgers(targetYear);
  const totalPaid = yearLedger.paid;
  const paymentCount = yearLedger.count;
  const manualDueTotal = yearLedger.manualTotal;
  const manualDueRows = yearLedger.dueRows;
  const manualDueCount = manualDueRows.length;

  // Carry forward unpaid 2026 manual due into 2027+ (matching Student Fee 2026 -> 2027+ rule)
  let carriedForward2026Due = 0;
  if (targetYearNum >= 2027) {
    const ledger2026 = computeYearLedgers('2026');
    carriedForward2026Due = Math.max(0, ledger2026.manualTotal - ledger2026.paid);
    if (carriedForward2026Due > 0 && targetYearNum > 2027) {
      let intervening2026Paid = 0;
      for (const exp of schoolExpenses) {
        if (exp.category !== 'teacher_salary') continue;
        const matchesStaff =
          (exp.staffId && exp.staffId === member.id) ||
          (!exp.staffId &&
            normalizedMemberName &&
            (exp.recipientName || '').trim().toLowerCase() === normalizedMemberName);
        if (!matchesStaff) continue;
        const entryYr = Number(extractEntryYear(exp.periodMonth, exp.expenseDate, '2026')) || 0;
        if (entryYr < 2027 || entryYr >= targetYearNum) continue;
        const desc = `${exp.periodMonth || ''} ${exp.recipientName || ''}`.toLowerCase();
        if (desc.includes('2026') || desc.includes('due')) {
          intervening2026Paid += Math.max(0, Math.round(Number(exp.amount) || 0));
        }
      }
      carriedForward2026Due = Math.max(0, carriedForward2026Due - intervening2026Paid);
    }
  }

  const yearStartYM = `${targetYear}-01`;
  const yearEndYM = `${targetYear}-12`;

  let startYearMonth = '';
  let effectiveEndYearMonth = yearEndYM;
  const monthlyBreakdown: MonthlyAccrualEntry[] = [];
  let monthlyAccruedPayable = 0;
  let resignationMonthProrated = false;
  let resignationWorkedDays: number | undefined;
  let resignationMonthTotalDays: number | undefined;

  const hasConfiguredSalary = monthlyRate > 0;

  if (!isManualDueOnlyYear && hasConfiguredSalary) {
    // Determine start month inside targetYear (2027+)
    startYearMonth = yearStartYM;
    if (isValidYYYYMM(member.salaryStartMonth)) {
      const cfgStart = member.salaryStartMonth!.trim();
      if (cfgStart > yearEndYM) {
        startYearMonth = '';
      } else if (cfgStart > yearStartYM) {
        startYearMonth = cfgStart;
      }
    } else if (isValidISODate(member.joiningDate)) {
      const joinYM = member.joiningDate!.trim().slice(0, 7);
      if (joinYM > yearEndYM) {
        startYearMonth = '';
      } else if (joinYM > yearStartYM) {
        startYearMonth = joinYM;
      }
    }

    // End month in targetYear: December, or frozen strictly at Resignation Date if resigned
    effectiveEndYearMonth =
      isResigned && resignationYearMonth
        ? resignationYearMonth < yearEndYM
          ? resignationYearMonth
          : yearEndYM
        : yearEndYM;

    if (startYearMonth && startYearMonth <= effectiveEndYearMonth) {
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
  }

  const elapsedMonths = monthlyBreakdown.length;
  const billableMonthsInYear = monthlyBreakdown.length;
  const totalPayable = monthlyAccruedPayable + manualDueTotal + carriedForward2026Due;
  const dueAmount = Math.max(0, totalPayable - totalPaid);
  const advanceAmount = Math.max(0, totalPaid - totalPayable);

  let status: TeacherAccountSalarySummary['status'] = 'not_configured';
  if (isManualDueOnlyYear) {
    if (totalPayable === 0 && totalPaid === 0) {
      status = 'no_due_added';
    } else if (totalPaid < totalPayable) {
      status = 'due';
    } else if (totalPaid > totalPayable) {
      status = 'advance';
    } else {
      status = 'paid';
    }
  } else {
    if (!hasConfiguredSalary && manualDueTotal === 0 && carriedForward2026Due === 0 && totalPaid === 0) {
      status = 'not_configured';
    } else if (totalPaid < totalPayable) {
      status = 'due';
    } else if (totalPaid > totalPayable) {
      status = 'advance';
    } else {
      status = 'paid';
    }
  }

  const currentYearSalaryTotal = monthlyAccruedPayable + manualDueTotal;
  const due2026 =
    targetYear === '2026'
      ? Math.max(0, Math.round(dueAmount))
      : Math.max(0, Math.round(carriedForward2026Due));

  return {
    staffId: member.id,
    educationYear: targetYear,
    isManualDueOnlyYear,
    monthlyRate,
    currentMonthSalary: isManualDueOnlyYear || isResigned ? 0 : monthlyRate,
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
    billableMonthsInYear,
    monthlyBreakdown,
    monthlyAccruedPayable,
    manualDueTotal,
    manualDueCount,
    manualDueRows,
    carriedForward2026Due,
    due2026,
    currentYearSalaryTotal,
    totalPayable,
    totalPaid,
    dueAmount,
    advanceAmount,
    status,
    paymentCount,
  };
}
