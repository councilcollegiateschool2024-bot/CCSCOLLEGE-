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

function getYearMonthRange(year: number, startMonth: number, endMonth: number): string[] {
  const out: string[] = [];
  for (let m = Math.max(1, startMonth); m <= Math.min(12, endMonth); m += 1) {
    out.push(`${year}-${String(m).padStart(2, '0')}`);
  }
  return out;
}

export function calculateTeacherSalaryLedger(
  member: Pick<StaffMember, 'id' | 'monthlySalary' | 'joiningDate'>,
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

  // Determine months in the target year up through the targetMonth (starting from joining month if joined in same year)
  const targetYear = Number(targetMonth.slice(0, 4)) || new Date().getFullYear();
  const targetMonthNum = Number(targetMonth.slice(5, 7)) || new Date().getMonth() + 1;

  let startMonthNum = 1;
  if (member.joiningDate && /^\d{4}-\d{2}-\d{2}/.test(member.joiningDate)) {
    const joinYear = Number(member.joiningDate.slice(0, 4));
    const joinMonth = Number(member.joiningDate.slice(5, 7));
    if (joinYear === targetYear && joinMonth >= 1 && joinMonth <= 12) {
      startMonthNum = Math.min(joinMonth, targetMonthNum);
    } else if (joinYear > targetYear) {
      startMonthNum = targetMonthNum;
    }
  }

  const monthsSet = new Set<string>(getYearMonthRange(targetYear, startMonthNum, targetMonthNum));
  for (const ym of byMonth.keys()) {
    if (ym.startsWith(`${targetYear}-`)) {
      monthsSet.add(ym);
    }
  }
  const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

  const monthlyRows: MonthlySalaryBreakdownRow[] = sortedMonths.map((ym) => {
    const stats = byMonth.get(ym) || { cashPaid: 0, advanceAdjusted: 0 };
    const totalSettled = stats.cashPaid + stats.advanceAdjusted;
    const due = monthlySalary > 0 ? Math.max(0, monthlySalary - totalSettled) : 0;
    let status: MonthlySalaryBreakdownRow['status'] = 'not_configured';
    if (monthlySalary > 0) {
      if (due === 0 && totalSettled >= monthlySalary) status = 'paid';
      else if (totalSettled > 0) status = 'partial';
      else status = 'unpaid';
    } else if (totalSettled > 0) {
      status = 'paid';
    }
    return {
      month: ym,
      monthlySalary,
      cashPaid: stats.cashPaid,
      advanceAdjusted: stats.advanceAdjusted,
      totalSettled,
      due,
      status,
    };
  });

  const targetRow = monthlyRows.find((r) => r.month === targetMonth) || {
    month: targetMonth,
    monthlySalary,
    cashPaid: 0,
    advanceAdjusted: 0,
    totalSettled: 0,
    due: monthlySalary,
    status: monthlySalary > 0 ? 'unpaid' : 'not_configured',
  };

  const autoAdvanceDeductible = Math.min(outstandingAdvance, targetRow.due);
  const netCashPayableAfterAdvance = Math.max(0, targetRow.due - autoAdvanceDeductible);

  // Unpaid/partial monthly due across months in target year up to targetMonth
  const monthlyUnpaidDue = monthlyRows
    .filter((r) => r.month <= targetMonth)
    .reduce((sum, r) => sum + r.due, 0);

  // Total Due Salary = unpaid/partial monthly balances + manually added due entries - due payments
  const cumulativeDue = Math.max(0, monthlyUnpaidDue + manualDueTotal - duePaymentsTotal);

  return {
    staffId: member.id,
    monthlySalary,
    targetMonth,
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

export interface TeacherAccountSalarySummary {
  staffId: string;
  monthlyRate: number;
  startYearMonth: string; // YYYY-MM
  currentYearMonth: string; // YYYY-MM
  elapsedMonths: number;
  totalPayable: number;
  totalPaid: number;
  dueAmount: number;
  advanceAmount: number;
  status: 'due' | 'paid' | 'advance' | 'not_configured';
  paymentCount: number;
}

/**
 * Automatic Monthly Teacher Salary Due / Paid (Clear) / Advance Engine.
 * Recalculates live against the current calendar Year-Month (YYYY-MM):
 * - Total Payable = elapsedMonths (from joining/session start through current month) × monthlyRate
 * - Total Paid = all teacher_salary school expenses for this teacher + unlinked salary ledger payouts
 * - If Total Paid < Total Payable => Due: ৳ (Total Payable - Total Paid)
 * - If Total Paid === Total Payable => Paid (Clear)
 * - If Total Paid > Total Payable => Advance: ৳ (Total Paid - Total Payable)
 * Rolls over automatically whenever a new calendar month begins without manual reset.
 */
export function calculateTeacherAccountSummary(
  member: Pick<StaffMember, 'id' | 'fullName' | 'monthlySalary' | 'joiningDate'>,
  schoolExpenses: Array<{
    id: string;
    category: string;
    staffId?: string;
    recipientName?: string;
    amount: number;
    linkedSalaryId?: string;
  }>,
  teacherSalaries: TeacherSalaryTransaction[],
  academicSession?: string,
  referenceDate: Date = new Date()
): TeacherAccountSalarySummary {
  const monthlyRate = Math.max(0, Math.round(Number(member.monthlySalary || 0)));
  const curYear = referenceDate.getFullYear();
  const curMonth = referenceDate.getMonth() + 1;
  const currentYearMonth = `${curYear}-${String(curMonth).padStart(2, '0')}`;

  const sessionMatch = String(academicSession || '').match(/\d{4}/);
  const sessionYear = sessionMatch ? Number(sessionMatch[0]) : curYear;
  let startYear = sessionYear;
  let startMonth = 1;

  if (member.joiningDate && /^\d{4}-\d{2}/.test(member.joiningDate.trim())) {
    const jYear = Number(member.joiningDate.slice(0, 4));
    const jMonth = Number(member.joiningDate.slice(5, 7));
    if (jYear >= 2000 && jYear <= 2100 && jMonth >= 1 && jMonth <= 12) {
      // Start from joining date if it falls within or after the session start
      const joinIndex = jYear * 12 + (jMonth - 1);
      const sessionStartIndex = sessionYear * 12;
      if (joinIndex >= sessionStartIndex) {
        startYear = jYear;
        startMonth = jMonth;
      }
    }
  }

  const startYearMonth = `${startYear}-${String(startMonth).padStart(2, '0')}`;
  const startAbs = startYear * 12 + (startMonth - 1);
  const curAbs = curYear * 12 + (curMonth - 1);
  const elapsedMonths = curAbs >= startAbs ? curAbs - startAbs + 1 : 0;

  const totalPayable = elapsedMonths * monthlyRate;

  // Gather all paid amounts for this teacher without double-counting linked entries
  const linkedSalaryIds = new Set<string>();
  const normalizedMemberName = (member.fullName || '').trim().toLowerCase();
  let totalPaid = 0;
  let paymentCount = 0;

  for (const exp of schoolExpenses) {
    if (exp.category !== 'teacher_salary') continue;
    const matchesStaff =
      (exp.staffId && exp.staffId === member.id) ||
      (!exp.staffId &&
        normalizedMemberName &&
        (exp.recipientName || '').trim().toLowerCase() === normalizedMemberName);
    if (!matchesStaff) continue;
    if (exp.linkedSalaryId) linkedSalaryIds.add(exp.linkedSalaryId);
    const amt = Math.max(0, Math.round(Number(exp.amount) || 0));
    if (amt > 0) {
      totalPaid += amt;
      paymentCount += 1;
    }
  }

  for (const sal of teacherSalaries) {
    if (sal.staffId !== member.id) continue;
    if (linkedSalaryIds.has(sal.id)) continue;
    const amt = Math.max(0, Math.round(Number(sal.amount) || 0));
    if (amt <= 0) continue;
    if (sal.type === 'salary_payment' || sal.type === 'advance' || sal.type === 'due_payment') {
      totalPaid += amt;
      paymentCount += 1;
    } else if (sal.type === 'advance_refund') {
      totalPaid = Math.max(0, totalPaid - amt);
    }
  }

  const dueAmount = Math.max(0, totalPayable - totalPaid);
  const advanceAmount = Math.max(0, totalPaid - totalPayable);

  let status: TeacherAccountSalarySummary['status'] = 'not_configured';
  if (monthlyRate === 0 && totalPaid === 0) {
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
    startYearMonth,
    currentYearMonth,
    elapsedMonths,
    totalPayable,
    totalPaid,
    dueAmount,
    advanceAmount,
    status,
    paymentCount,
  };
}
