import { exportDocumentToPDF } from './universalDownload';
import { copyTextToClipboard } from './moneyReceiptExport';
import { formatDateDMY } from './utils';
import type { ReceiptPaymentHistoryEntry, SchoolSettings } from '../types';

export interface TeacherSalaryVoucherData {
  voucherNo: string;
  voucherId?: string;
  date: string;
  staffId: string;
  staffName: string;
  staffNameBn?: string;
  designation?: string;
  session: string;
  paymentType: string;
  month: string;
  payableAmount: number;
  paidAmount: number;
  totalPayable: number;
  currentYearTotalSalary?: number;
  carriedForward2026Due?: number;
  cumulativeTotalPaid: number;
  remainingDue: number;
  advanceAmount?: number;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Bank';
  notes?: string;
  paidByName: string;
  paymentHistory?: ReceiptPaymentHistoryEntry[];
}

export { copyTextToClipboard };

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveHeadteacherDisplay(settings: SchoolSettings): string {
  const raw = String(settings.headteacherName || '').trim();
  if (
    !raw ||
    raw.toLowerCase() === 'md sohel rana' ||
    raw.toLowerCase() === 'md. sohel rana' ||
    raw === 'মোঃ সোহেল রানা'
  ) {
    return 'Md. Sohel Rana';
  }
  return raw;
}

function resolveVoucherFinancials(voucher: TeacherSalaryVoucherData) {
  const is2026Session = String(voucher.session || '').trim().startsWith('2026');
  const totalPayable = Math.max(0, Math.round(Number(voucher.totalPayable) || 0));
  const carriedForward2026Due = Math.max(0, Math.round(Number(voucher.carriedForward2026Due) || 0));
  const currentYearTotalSalary =
    typeof voucher.currentYearTotalSalary === 'number' &&
    Number.isFinite(voucher.currentYearTotalSalary)
      ? Math.max(0, Math.round(voucher.currentYearTotalSalary))
      : Math.max(0, totalPayable - carriedForward2026Due);
  const paidAmount = Math.max(0, Math.round(Number(voucher.paidAmount) || 0));
  const cumulativeTotalPaid = Math.max(0, Math.round(Number(voucher.cumulativeTotalPaid) || 0));
  const remainingDue = Math.max(0, Math.round(Number(voucher.remainingDue) || 0));
  const paymentHistory: ReceiptPaymentHistoryEntry[] = Array.isArray(voucher.paymentHistory)
    ? voucher.paymentHistory
    : [];

  return {
    is2026Session,
    totalPayable,
    carriedForward2026Due,
    currentYearTotalSalary,
    paidAmount,
    cumulativeTotalPaid,
    remainingDue,
    paymentHistory,
  };
}

function buildCompactVoucherHistoryStripHtml(
  history: ReceiptPaymentHistoryEntry[],
  fallbackDate: string,
  fallbackAmount: number
): string {
  const normalized: ReceiptPaymentHistoryEntry[] =
    history.length > 0
      ? history
      : [{ date: fallbackDate, amount: fallbackAmount, isCurrent: true }];

  const maxVisible = 8;
  const overflowCount = Math.max(0, normalized.length - maxVisible);
  const earlierSlice = overflowCount > 0 ? normalized.slice(0, overflowCount) : [];
  const earlierSum = earlierSlice.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.amount || 0)),
    0
  );
  const visibleEntries = overflowCount > 0 ? normalized.slice(overflowCount) : normalized;

  const chips: string[] = [];
  if (overflowCount > 0) {
    chips.push(
      `<span style="display:inline-flex;align-items:center;gap:3px;padding:1.5px 6px;border-radius:4px;border:1px solid #000000;background:#f1f5f9;color:#000000;font-size:9.5px;font-weight:700;font-variant-numeric:tabular-nums;">+${overflowCount} earlier · ৳${earlierSum.toLocaleString()}</span>`
    );
  }

  for (const entry of visibleEntries) {
    const entryDate = escapeHtml(formatDateDMY(entry.date, 'en'));
    const entryAmount = Math.max(0, Math.round(Number(entry.amount) || 0));
    if (entry.isCurrent) {
      chips.push(
        `<span style="display:inline-flex;align-items:center;gap:3px;padding:1.5px 6px;border-radius:4px;border:1px solid #065f46;background:#ecfdf5;color:#065f46;font-size:9.5px;font-weight:800;font-variant-numeric:tabular-nums;">${entryDate} · ৳${entryAmount.toLocaleString()} (Current)</span>`
      );
    } else {
      chips.push(
        `<span style="display:inline-flex;align-items:center;gap:3px;padding:1.5px 6px;border-radius:4px;border:1px solid #000000;background:#ffffff;color:#000000;font-size:9.5px;font-weight:700;font-variant-numeric:tabular-nums;">${entryDate} · ৳${entryAmount.toLocaleString()}</span>`
      );
    }
  }

  return `
    <div style="border:1px solid #000000;border-radius:6px;background:#ffffff;padding:5px 8px;margin-bottom:6px;">
      <div style="font-size:9.5px;font-weight:800;color:#000000;margin-bottom:3px;display:flex;justify-content:space-between;align-items:center;">
        <span>Payment History Log (বেতন প্রদানের তারিখ ও পরিমাণ)</span>
        <span style="color:#000000;font-weight:700;">${normalized.length} ${normalized.length === 1 ? 'entry' : 'entries'}</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${chips.join('')}
      </div>
    </div>
  `;
}

/**
 * Generates a deterministic, clean Salary Voucher number (e.g. CCS-SAL-2026-0001).
 */
export function buildSalaryVoucherNo(
  year: string,
  sequenceOrId: number | string
): string {
  const cleanYear = String(year || '2026').match(/\d{4}/)?.[0] || '2026';
  if (typeof sequenceOrId === 'number' && Number.isFinite(sequenceOrId) && sequenceOrId > 0) {
    return `CCS-SAL-${cleanYear}-${String(Math.round(sequenceOrId)).padStart(4, '0')}`;
  }
  const suffix = String(sequenceOrId || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-4)
    .toUpperCase()
    .padStart(4, '0');
  return `CCS-SAL-${cleanYear}-${suffix}`;
}

/**
 * Formats a clean plain-text Salary Payment Voucher for clipboard sharing (SMS / WhatsApp / Messenger).
 */
export function formatSalaryVoucherCopyText(
  voucher: TeacherSalaryVoucherData,
  settings: SchoolSettings
): string {
  const schoolCode = settings.schoolCode || '491957';
  const emisCode = settings.emisCode || '0070240143';
  const htName = resolveHeadteacherDisplay(settings);
  const {
    is2026Session,
    totalPayable,
    carriedForward2026Due,
    currentYearTotalSalary,
    paidAmount,
    cumulativeTotalPaid,
    remainingDue,
    paymentHistory,
  } = resolveVoucherFinancials(voucher);
  const dateStr = formatDateDMY(voucher.date, 'en');
  const paidBy = (voucher.paidByName || htName).trim();
  const previousPayments = paymentHistory.filter((entry) => !entry.isCurrent);
  const remainingDueText =
    remainingDue > 0
      ? `${is2026Session ? 'Due 2026: ' : ''}৳${remainingDue.toLocaleString()}`
      : 'Paid / Clear (৳0)';

  const lines: string[] = [
    'Council Collegiate School and College',
    'Council Bazar, Ranishankail, Thakurgaon | ESTD-2024',
    `School Code: ${schoolCode} | EMIS Code: ${emisCode}`,
    '----------------------------------------',
    'TEACHER SALARY PAYMENT RECEIPT',
    `Receipt No: ${voucher.voucherNo}`,
    `Date: ${dateStr}`,
    `Teacher Name: ${voucher.staffName}`,
    `Designation: ${voucher.designation || 'Teacher'}`,
    `Education Year: ${voucher.session}`,
    `Payment Type: ${voucher.paymentType}`,
    `Salary Month / Session: ${voucher.month}`,
    `Yearly Total Salary (${voucher.session} / বাৎসরিক মোট বেতন): ৳${currentYearTotalSalary.toLocaleString()}`,
    ...(carriedForward2026Due > 0
      ? [
          `Previous Due (Due 2026): ৳${carriedForward2026Due.toLocaleString()}`,
          `Total Payable (Due 2026 + Yearly Salary): ৳${totalPayable.toLocaleString()}`,
        ]
      : []),
    `Payment Date & Amount Paid (প্রদানের তারিখ ও পরিমাণ): ${dateStr} — ৳${paidAmount.toLocaleString()} (${voucher.paymentMethod})`,
    ...(previousPayments.length > 0
      ? [
          'Previous Payment History (পূর্ববর্তী প্রদান):',
          ...previousPayments.map(
            (entry) =>
              `  - ${formatDateDMY(entry.date, 'en')}: ৳${Math.max(0, Math.round(entry.amount || 0)).toLocaleString()}`
          ),
        ]
      : []),
    `Total Paid (মোট প্রদানকৃত): ৳${cumulativeTotalPaid.toLocaleString()}`,
    `Remaining Due (অবশিষ্ট বকেয়া): ${remainingDueText}`,
    ...(voucher.notes ? [`Note: ${voucher.notes}`] : []),
    `Paid By: ${paidBy}`,
    `Headteacher: ${htName}`,
  ];

  return lines.join('\n');
}

function buildSingleVoucherCopyMarkup(params: {
  copyLabel: 'OFFICE COPY' | 'TEACHER COPY';
  copyAccentBg: string;
  voucher: TeacherSalaryVoucherData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
}): string {
  const { copyLabel, copyAccentBg, voucher, settings, schoolLogoUrl } = params;
  const schoolCode = escapeHtml(settings.schoolCode || '491957');
  const emisCode = escapeHtml(settings.emisCode || '0070240143');
  const htName = escapeHtml(resolveHeadteacherDisplay(settings));
  const dateStr = escapeHtml(formatDateDMY(voucher.date, 'en'));
  const {
    is2026Session,
    totalPayable,
    carriedForward2026Due,
    currentYearTotalSalary,
    paidAmount,
    cumulativeTotalPaid,
    remainingDue,
    paymentHistory,
  } = resolveVoucherFinancials(voucher);

  const historyStripHtml = buildCompactVoucherHistoryStripHtml(
    paymentHistory,
    voucher.date,
    paidAmount
  );

  const signatureHtml = settings.headteacherSignature
    ? `<img src="${escapeHtml(settings.headteacherSignature)}" alt="Headteacher Signature" style="height:28px;max-width:125px;object-fit:contain;margin:0 auto 2px auto;display:block;" />`
    : `<div style="font-family:Georgia,serif;font-style:italic;font-size:13.5px;color:#0B3B8C;font-weight:700;margin-bottom:3px;line-height:1.2;">${htName}</div>`;

  const remainingDueDisplay =
    remainingDue === 0
      ? `<div style="font-size:11.5px;color:#047857;font-weight:800;">Paid / Clear</div><div style="font-size:8.5px;color:#059669;font-weight:700;">৳0</div>`
      : `<div style="font-size:11.5px;color:#be123c;font-weight:800;font-variant-numeric:tabular-nums;">${is2026Session ? `Due 2026: ৳${remainingDue.toLocaleString()}` : `৳${remainingDue.toLocaleString()}`}</div>`;

  return `
    <div style="border:2px solid #0B3B8C;border-radius:10px;padding:10px 14px;background:#ffffff;box-sizing:border-box;">
      <!-- Top Codes & Copy Strip -->
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;font-weight:800;color:#000000;margin-bottom:5px;">
        <span>School Code: ${schoolCode}</span>
        <span style="display:inline-block;padding:2px 10px;border-radius:4px;background:${copyAccentBg};color:#ffffff;font-size:9.5px;font-weight:800;letter-spacing:0.6px;">${copyLabel}</span>
        <span>EMIS Code: ${emisCode}</span>
      </div>

      <!-- Institutional Header -->
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding-bottom:7px;border-bottom:2px solid #000000;margin-bottom:7px;">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;">
          <img
            src="${escapeHtml(schoolLogoUrl)}"
            alt="School Logo"
            style="width:40px;height:40px;border-radius:9999px;object-fit:cover;border:2px solid #d97706;flex-shrink:0;background:#ffffff;"
          />
          <div>
            <div style="font-size:15.5px;font-weight:800;color:#0B3B8C;line-height:1.15;">
              Council Collegiate School and College
            </div>
            <div style="font-size:10.5px;font-weight:700;color:#000000;margin-top:1px;">
              Council Bazar, Ranishankail, Thakurgaon | ESTD-2024
            </div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:11px;font-weight:800;color:#0B3B8C;letter-spacing:0.4px;">SALARY PAYMENT RECEIPT</div>
          <div style="font-size:11px;font-weight:800;color:#000000;margin-top:1px;font-variant-numeric:tabular-nums;">
            No: ${escapeHtml(voucher.voucherNo)}
          </div>
          <div style="font-size:10.5px;color:#000000;font-weight:700;font-variant-numeric:tabular-nums;">
            Date: ${dateStr}
          </div>
        </div>
      </div>

      <!-- Teacher Details Grid -->
      <div style="display:grid;grid-template-columns:1.5fr 1fr 0.75fr 0.9fr;gap:7px;background:#ffffff;border:1px solid #000000;border-radius:7px;padding:6px 9px;margin-bottom:7px;font-size:10.5px;">
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Teacher Name</div>
          <div style="font-size:12px;color:#000000;font-weight:800;">${escapeHtml(voucher.staffName)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Designation</div>
          <div style="font-size:11.5px;color:#000000;font-weight:800;">${escapeHtml(voucher.designation || 'Teacher')}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Year</div>
          <div style="font-size:11.5px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">${escapeHtml(voucher.session)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Payment Method</div>
          <div style="font-size:11.5px;color:#047857;font-weight:800;">${escapeHtml(voucher.paymentMethod)}</div>
        </div>
      </div>

      <!-- Itemized Salary Table -->
      <table style="width:100%;border-collapse:collapse;border:1px solid #000000;font-size:11px;margin-bottom:7px;">
        <thead>
          <tr style="background:#0B3B8C;color:#ffffff;">
            <th style="padding:4px 8px;text-align:left;font-weight:800;width:34px;border:1px solid #000000;">SL</th>
            <th style="padding:4px 8px;text-align:left;font-weight:800;border:1px solid #000000;">Payment Type / Purpose</th>
            <th style="padding:4px 8px;text-align:left;font-weight:800;border:1px solid #000000;">Salary Month / Session</th>
            <th style="padding:4px 8px;text-align:right;font-weight:800;border:1px solid #000000;">Amount (৳)</th>
          </tr>
        </thead>
        <tbody>
          <tr style="background:#ffffff;border-bottom:1px solid #000000;">
            <td style="padding:5px 8px;color:#000000;font-weight:700;width:34px;border:1px solid #000000;">01</td>
            <td style="padding:5px 8px;color:#000000;font-weight:800;border:1px solid #000000;">${escapeHtml(voucher.paymentType)}</td>
            <td style="padding:5px 8px;color:#000000;font-weight:700;border:1px solid #000000;">${escapeHtml(voucher.month || voucher.session)}</td>
            <td style="padding:5px 8px;text-align:right;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;border:1px solid #000000;">৳${paidAmount.toLocaleString()}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr style="background:#ecfdf5;border-top:2px solid #000000;">
            <td colspan="3" style="padding:5px 8px;font-weight:800;color:#000000;border:1px solid #000000;">TOTAL PAID ON ${dateStr} (THIS RECEIPT)</td>
            <td style="padding:5px 8px;text-align:right;font-size:12.5px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;border:1px solid #000000;">৳${paidAmount.toLocaleString()}</td>
          </tr>
        </tfoot>
      </table>

      <!-- Balance Summary Strip -->
      <div style="display:grid;grid-template-columns:1.15fr 0.95fr 0.9fr 1fr;gap:5px;text-align:center;margin-bottom:6px;">
        <div style="border:1px solid #000000;border-radius:6px;background:#f8fafc;padding:4px 5px;">
          <div style="font-size:9px;color:#000000;font-weight:800;">Yearly Total Salary / বাৎসরিক মোট বেতন</div>
          <div style="font-size:12px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">৳${currentYearTotalSalary.toLocaleString()}</div>
          ${
            carriedForward2026Due > 0
              ? `<div style="font-size:8.5px;color:#92400e;font-weight:800;font-variant-numeric:tabular-nums;">+ Due 2026: ৳${carriedForward2026Due.toLocaleString()} (Tot ৳${totalPayable.toLocaleString()})</div>`
              : ''
          }
        </div>
        <div style="border:1px solid #000000;border-radius:6px;background:#ecfdf5;padding:4px 5px;">
          <div style="font-size:9px;color:#065f46;font-weight:800;">Paid Now (${dateStr})</div>
          <div style="font-size:12px;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;">৳${paidAmount.toLocaleString()}</div>
        </div>
        <div style="border:1px solid #000000;border-radius:6px;background:#eff6ff;padding:4px 5px;">
          <div style="font-size:9px;color:#0B3B8C;font-weight:800;">Total Paid (মোট প্রদান)</div>
          <div style="font-size:12px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">৳${cumulativeTotalPaid.toLocaleString()}</div>
        </div>
        <div style="border:1px solid #000000;border-radius:6px;background:${remainingDue > 0 ? '#fff1f2' : '#ecfdf5'};padding:4px 5px;">
          <div style="font-size:9px;color:${remainingDue > 0 ? '#b91c1c' : '#047857'};font-weight:800;">Remaining Due (অবশিষ্ট বকেয়া)</div>
          ${remainingDueDisplay}
        </div>
      </div>

      ${historyStripHtml}

      ${
        voucher.notes
          ? `<div style="font-size:10px;color:#000000;font-weight:600;margin-bottom:5px;"><strong style="color:#000000;">Note:</strong> ${escapeHtml(voucher.notes)}</div>`
          : ''
      }

      <!-- Signatures Footer -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:36px;padding-top:11px;text-align:center;font-size:10.5px;">
        <div>
          <div style="font-weight:800;color:#000000;margin-bottom:3px;min-height:16px;">${escapeHtml(voucher.staffName)}</div>
          <div style="border-top:1px solid #000000;padding-top:2px;color:#000000;font-weight:800;">Received By Teacher</div>
        </div>
        <div>
          <div style="min-height:16px;">${signatureHtml}</div>
          <div style="border-top:1px solid #000000;padding-top:2px;color:#000000;font-weight:800;">Headteacher: ${htName}</div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Builds an A4 portrait DOM node containing two identical Teacher Salary Vouchers on one page:
 * OFFICE COPY on top, dashed cut line in middle, TEACHER COPY below.
 */
export function buildDualCopySalaryVoucherElement(params: {
  voucher: TeacherSalaryVoucherData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
}): HTMLDivElement {
  const { voucher, settings, schoolLogoUrl } = params;
  const wrapper = document.createElement('div');
  wrapper.style.width = '794px';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.background = '#ffffff';
  wrapper.style.color = '#000000';
  wrapper.style.padding = '12px 18px';
  wrapper.style.fontFamily =
    '"Plus Jakarta Sans", "Noto Sans Bengali", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const officeCopyHtml = buildSingleVoucherCopyMarkup({
    copyLabel: 'OFFICE COPY',
    copyAccentBg: '#0B3B8C',
    voucher,
    settings,
    schoolLogoUrl,
  });

  const teacherCopyHtml = buildSingleVoucherCopyMarkup({
    copyLabel: 'TEACHER COPY',
    copyAccentBg: '#047857',
    voucher,
    settings,
    schoolLogoUrl,
  });

  wrapper.innerHTML = `
    ${officeCopyHtml}
    <div style="display:flex;align-items:center;gap:10px;margin:9px 0;">
      <div style="flex:1;border-top:2px dashed #000000;"></div>
      <div style="font-size:9.5px;font-weight:800;color:#000000;letter-spacing:0.8px;white-space:nowrap;">✂ CUT HERE — OFFICE COPY / TEACHER COPY ✂</div>
      <div style="flex:1;border-top:2px dashed #000000;"></div>
    </div>
    ${teacherCopyHtml}
  `;

  return wrapper;
}

/**
 * Directly generates and downloads an A4 PDF containing OFFICE COPY (top) + dashed cut line
 * + TEACHER COPY (bottom), rendered via html2canvas (backgroundColor: '#ffffff') + jsPDF.
 */
export async function downloadDualCopySalaryVoucherPdf(params: {
  voucher: TeacherSalaryVoucherData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: 'en' | 'bn';
}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { voucher, settings, schoolLogoUrl, language } = params;
  const safeTeacher = (voucher.staffName || 'Teacher').replace(/[^a-zA-Z0-9]+/g, '_');
  const safeVoucher = (voucher.voucherNo || 'Receipt').replace(/[^a-zA-Z0-9-]+/g, '');
  const fileName = `Salary_Receipt_${safeTeacher}_${safeVoucher}.pdf`;

  const voucherEl = buildDualCopySalaryVoucherElement({
    voucher,
    settings,
    schoolLogoUrl,
  });

  return exportDocumentToPDF(voucherEl, fileName, {
    orientation: 'portrait',
    marginMm: 4,
    multiPage: false,
    minCaptureWidth: 794,
    containerPaddingPx: 0,
    scale: 3,
    settleMs: 450,
    dialogTitle:
      language === 'bn'
        ? 'শিক্ষক বেতন রসিদ (অফিস কপি ও শিক্ষক কপি)'
        : 'Teacher Salary Payment Receipt (Office Copy & Teacher Copy)',
  });
}
