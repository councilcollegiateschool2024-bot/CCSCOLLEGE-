import { exportDocumentToPDF } from './universalDownload';
import { formatDateDMY } from './utils';
import type {
  EconomicMoneyReceiptData,
  ReceiptPaymentHistoryEntry,
  SchoolSettings,
} from '../types';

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

function resolveRemainingDueValue(receipt: EconomicMoneyReceiptData): number {
  if (typeof receipt.accruedDueAmount === 'number' && Number.isFinite(receipt.accruedDueAmount)) {
    return Math.max(0, Math.round(receipt.accruedDueAmount));
  }
  return Math.max(0, Math.round(Number(receipt.remainingDue) || 0));
}

function resolveReceiptFinancials(receipt: EconomicMoneyReceiptData) {
  const is2026Session = String(receipt.session || '').trim().startsWith('2026');
  const totalPayable = Math.max(0, Math.round(Number(receipt.totalPayable) || 0));
  const carriedForward2026Due = Math.max(0, Math.round(Number(receipt.carriedForward2026Due) || 0));
  const currentYearTotalFee =
    typeof receipt.currentYearTotalFee === 'number' && Number.isFinite(receipt.currentYearTotalFee)
      ? Math.max(0, Math.round(receipt.currentYearTotalFee))
      : Math.max(0, totalPayable - carriedForward2026Due);
  const totalPaid = Math.max(0, Math.round(Number(receipt.totalPaid) || 0));
  const discountApplied = Math.max(0, Math.round(Number(receipt.discountApplied) || 0));
  const payableAmount = Math.max(0, Math.round(Number(receipt.payableAmount) || 0));
  const cumulativeTotalPaid = Math.max(0, Math.round(Number(receipt.cumulativeTotalPaid) || 0));
  const remainingDue = resolveRemainingDueValue(receipt);
  const paymentHistory: ReceiptPaymentHistoryEntry[] = Array.isArray(receipt.paymentHistory)
    ? receipt.paymentHistory
    : [];

  return {
    is2026Session,
    totalPayable,
    carriedForward2026Due,
    currentYearTotalFee,
    totalPaid,
    discountApplied,
    payableAmount,
    cumulativeTotalPaid,
    remainingDue,
    paymentHistory,
  };
}

function buildCompactHistoryStripHtml(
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
  const earlierSum = earlierSlice.reduce((sum, item) => sum + Math.max(0, Math.round(item.amount || 0)), 0);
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
        <span>Payment History Log (জমার তারিখ ও পরিমাণ)</span>
        <span style="color:#000000;font-weight:700;">${normalized.length} ${normalized.length === 1 ? 'entry' : 'entries'}</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${chips.join('')}
      </div>
    </div>
  `;
}

/**
 * Formats a clean plain-text Money Receipt summary for clipboard sharing (SMS / WhatsApp / Messenger).
 */
export function formatMoneyReceiptCopyText(
  receipt: EconomicMoneyReceiptData,
  settings: SchoolSettings
): string {
  const schoolCode = settings.schoolCode || '491957';
  const emisCode = settings.emisCode || '0070240143';
  const htName = resolveHeadteacherDisplay(settings);
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const feeTypeSummary =
    items.length > 0
      ? items
          .map((item) => `${item.label}${item.month ? ` (${item.month})` : ''}`)
          .join(', ')
      : 'Student Fee';

  const {
    is2026Session,
    totalPayable,
    carriedForward2026Due,
    currentYearTotalFee,
    totalPaid,
    discountApplied,
    cumulativeTotalPaid,
    remainingDue,
    paymentHistory,
  } = resolveReceiptFinancials(receipt);

  const dateStr = formatDateDMY(receipt.date, 'en');
  const collectedBy = (receipt.collectedByName || htName).trim();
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
    'MONEY RECEIPT',
    `Receipt No: ${receipt.receiptNo}`,
    `Date: ${dateStr}`,
    `Student Name: ${receipt.studentName}`,
    `Class: ${receipt.className} | Roll: ${receipt.rollNumber || '—'}`,
    `Session: ${receipt.session}`,
    `Fee Type: ${feeTypeSummary}`,
    ...(discountApplied > 0 ? [`Discount / Waiver: ৳${discountApplied.toLocaleString()}`] : []),
    `Yearly Total Fee (${receipt.session} / বাৎসরিক মোট ফি): ৳${currentYearTotalFee.toLocaleString()}`,
    ...(carriedForward2026Due > 0
      ? [
          `Previous Due (Due 2026): ৳${carriedForward2026Due.toLocaleString()}`,
          `Total Payable (Due 2026 + Yearly Fee): ৳${totalPayable.toLocaleString()}`,
        ]
      : []),
    `Payment Date & Amount Paid (প্রদানের তারিখ ও জমা): ${dateStr} — ৳${totalPaid.toLocaleString()} (${receipt.paymentMethod})`,
    ...(previousPayments.length > 0
      ? [
          'Previous Payment History (পূর্ববর্তী জমা):',
          ...previousPayments.map(
            (entry) =>
              `  - ${formatDateDMY(entry.date, 'en')}: ৳${Math.max(0, Math.round(entry.amount || 0)).toLocaleString()}`
          ),
        ]
      : []),
    `Total Paid (মোট প্রদানকৃত): ৳${cumulativeTotalPaid.toLocaleString()}`,
    `Remaining Due (অবশিষ্ট বকেয়া): ${remainingDueText}`,
    ...(receipt.notes ? [`Note: ${receipt.notes}`] : []),
    `Collected By: ${collectedBy}`,
    `Headteacher: ${htName}`,
  ];

  return lines.join('\n');
}

/**
 * Copies plain text to clipboard using navigator.clipboard with a reliable textarea execCommand fallback
 * so copying works seamlessly on Android WebView, Capacitor APK, and desktop browsers.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea execCommand fallback
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    textarea.style.fontSize = '16px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}

function buildSingleCopyMarkup(params: {
  copyLabel: 'OFFICE COPY' | 'STUDENT / GUARDIAN COPY';
  copyAccentBg: string;
  receipt: EconomicMoneyReceiptData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
}): string {
  const { copyLabel, copyAccentBg, receipt, settings, schoolLogoUrl } = params;
  const schoolCode = escapeHtml(settings.schoolCode || '491957');
  const emisCode = escapeHtml(settings.emisCode || '0070240143');
  const htName = escapeHtml(resolveHeadteacherDisplay(settings));
  const collectedBy = escapeHtml(receipt.collectedByName || resolveHeadteacherDisplay(settings));
  const dateStr = escapeHtml(formatDateDMY(receipt.date, 'en'));
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const {
    is2026Session,
    totalPayable,
    carriedForward2026Due,
    currentYearTotalFee,
    totalPaid,
    discountApplied,
    payableAmount,
    cumulativeTotalPaid,
    remainingDue,
    paymentHistory,
  } = resolveReceiptFinancials(receipt);

  const itemRowsHtml = items
    .map(
      (item, idx) => `
      <tr style="background-color:transparent;border-bottom:1px solid #000000;">
        <td style="background-color:transparent;padding:5px 8px;color:#000000;font-weight:700;width:34px;border:1px solid #000000;">${String(idx + 1).padStart(2, '0')}</td>
        <td style="background-color:transparent;padding:5px 8px;color:#000000;font-weight:800;border:1px solid #000000;">${escapeHtml(item.label)}</td>
        <td style="background-color:transparent;padding:5px 8px;color:#000000;font-weight:700;border:1px solid #000000;">${escapeHtml(item.month || receipt.session)}</td>
        <td style="background-color:transparent;padding:5px 8px;text-align:right;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;border:1px solid #000000;">৳${Math.round(item.amount).toLocaleString()}</td>
      </tr>`
    )
    .join('');

  const discountRowHtml =
    discountApplied > 0
      ? `
      <tr style="background-color:transparent;border-bottom:1px solid #000000;">
        <td colspan="3" style="background-color:transparent;padding:4px 8px;color:#92400e;font-weight:800;border:1px solid #000000;">
          Discount / Waiver${payableAmount > 0 ? ` (Payable: ৳${payableAmount.toLocaleString()})` : ''}
        </td>
        <td style="background-color:transparent;padding:4px 8px;text-align:right;color:#92400e;font-weight:800;font-variant-numeric:tabular-nums;border:1px solid #000000;">−৳${discountApplied.toLocaleString()}</td>
      </tr>`
      : '';

  const historyStripHtml = buildCompactHistoryStripHtml(paymentHistory, receipt.date, totalPaid);

  const signatureHtml = settings.headteacherSignature
    ? `<img src="${escapeHtml(settings.headteacherSignature)}" alt="Headteacher Signature" style="height:28px;max-width:125px;object-fit:contain;margin:0 auto 2px auto;display:block;" />`
    : `<div style="font-family:Georgia,serif;font-style:italic;font-size:13.5px;color:#0B3B8C;font-weight:700;margin-bottom:3px;line-height:1.2;">${htName}</div>`;

  const remainingDueDisplay =
    remainingDue === 0
      ? `<div style="font-size:11.5px;color:#047857;font-weight:800;">Paid / Clear</div><div style="font-size:9px;color:#047857;font-weight:800;">৳0</div>`
      : `<div style="font-size:11.5px;color:#b91c1c;font-weight:800;font-variant-numeric:tabular-nums;">${is2026Session ? `Due 2026: ৳${remainingDue.toLocaleString()}` : `৳${remainingDue.toLocaleString()}`}</div>`;

  return `
    <div data-keep-overflow-hidden="true" style="position:relative;overflow:hidden;border:2px solid #0B3B8C;border-radius:10px;padding:10px 14px;background:#ffffff;box-sizing:border-box;">
      <!-- Centered Official School Logo Watermark -->
      <img
        src="${escapeHtml(schoolLogoUrl)}"
        alt=""
        aria-hidden="true"
        data-pdf-logo="true"
        data-pdf-watermark="true"
        crossorigin="anonymous"
        referrerpolicy="no-referrer"
        style="position:absolute;top:54%;left:50%;transform:translate(-50%,-50%);width:280px;height:280px;object-fit:contain;opacity:0.07;pointer-events:none;z-index:0;"
      />
      <div style="position:relative;z-index:10;">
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
          <div style="font-size:11px;font-weight:800;color:#047857;letter-spacing:0.4px;">MONEY RECEIPT</div>
          <div style="font-size:11px;font-weight:800;color:#000000;margin-top:1px;font-variant-numeric:tabular-nums;">
            No: ${escapeHtml(receipt.receiptNo)}
          </div>
          <div style="font-size:10.5px;color:#000000;font-weight:700;font-variant-numeric:tabular-nums;">
            Date: ${dateStr}
          </div>
        </div>
      </div>

      <!-- Student Details Grid -->
      <div style="display:grid;grid-template-columns:1.5fr 1fr 0.75fr 0.9fr;gap:7px;background-color:transparent;border:1px solid #000000;border-radius:7px;padding:6px 9px;margin-bottom:7px;font-size:10.5px;">
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Student Name</div>
          <div style="font-size:12px;color:#000000;font-weight:800;">${escapeHtml(receipt.studentName)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Class &amp; Roll</div>
          <div style="font-size:11.5px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">${escapeHtml(receipt.className)} · Roll ${escapeHtml(receipt.rollNumber || '—')}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Session</div>
          <div style="font-size:11.5px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">${escapeHtml(receipt.session)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#000000;font-weight:700;">Payment Method</div>
          <div style="font-size:11.5px;color:#047857;font-weight:800;">${escapeHtml(receipt.paymentMethod)}</div>
        </div>
      </div>

      <!-- Itemized Fee Table -->
      <table class="money-receipt-table" style="width:100%;border-collapse:collapse;border:1px solid #000000;font-size:11px;margin-bottom:7px;background-color:transparent;">
        <thead>
          <tr style="background:#0B3B8C;color:#ffffff;">
            <th style="padding:4px 8px;text-align:left;font-weight:800;width:34px;border:1px solid #000000;">SL</th>
            <th style="padding:4px 8px;text-align:left;font-weight:800;border:1px solid #000000;">Fee Type / Description</th>
            <th style="padding:4px 8px;text-align:left;font-weight:800;border:1px solid #000000;">Month / Session</th>
            <th style="padding:4px 8px;text-align:right;font-weight:800;border:1px solid #000000;">Amount (৳)</th>
          </tr>
        </thead>
        <tbody style="background-color:transparent;">
          ${itemRowsHtml}
          ${discountRowHtml}
        </tbody>
        <tfoot>
          <tr style="background:rgba(236,253,245,0.45);border-top:2px solid #000000;">
            <td colspan="3" style="padding:5px 8px;font-weight:800;color:#000000;border:1px solid #000000;">TOTAL PAID ON ${dateStr} (THIS RECEIPT)</td>
            <td style="padding:5px 8px;text-align:right;font-size:12.5px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;border:1px solid #000000;">৳${totalPaid.toLocaleString()}</td>
          </tr>
        </tfoot>
      </table>

      <!-- Balance Summary Strip -->
      <div style="display:grid;grid-template-columns:1.15fr 0.95fr 0.9fr 1fr;gap:5px;text-align:center;margin-bottom:6px;">
        <div style="border:1px solid #000000;border-radius:6px;background:rgba(248,250,252,0.55);padding:4px 5px;">
          <div style="font-size:9px;color:#000000;font-weight:800;">Yearly Total Fee / বাৎসরিক মোট ফি</div>
          <div style="font-size:12px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">৳${currentYearTotalFee.toLocaleString()}</div>
          ${
            carriedForward2026Due > 0
              ? `<div style="font-size:8.5px;color:#92400e;font-weight:800;font-variant-numeric:tabular-nums;">+ Due 2026: ৳${carriedForward2026Due.toLocaleString()} (Tot ৳${totalPayable.toLocaleString()})</div>`
              : ''
          }
        </div>
        <div style="border:1px solid #000000;border-radius:6px;background:rgba(236,253,245,0.55);padding:4px 5px;">
          <div style="font-size:9px;color:#065f46;font-weight:800;">Paid Now (${dateStr})</div>
          <div style="font-size:12px;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;">৳${totalPaid.toLocaleString()}</div>
        </div>
        <div style="border:1px solid #000000;border-radius:6px;background:rgba(239,246,255,0.55);padding:4px 5px;">
          <div style="font-size:9px;color:#0B3B8C;font-weight:800;">Total Paid (মোট জমা)</div>
          <div style="font-size:12px;color:#000000;font-weight:800;font-variant-numeric:tabular-nums;">৳${cumulativeTotalPaid.toLocaleString()}</div>
        </div>
        <div style="border:1px solid #000000;border-radius:6px;background:${remainingDue > 0 ? 'rgba(255,241,242,0.55)' : 'rgba(236,253,245,0.55)'};padding:4px 5px;">
          <div style="font-size:9px;color:${remainingDue > 0 ? '#b91c1c' : '#047857'};font-weight:800;">Remaining Due (অবশিষ্ট বকেয়া)</div>
          ${remainingDueDisplay}
        </div>
      </div>

      ${historyStripHtml}

      ${
        receipt.notes
          ? `<div style="font-size:10px;color:#000000;font-weight:600;margin-bottom:5px;"><strong style="color:#000000;">Note:</strong> ${escapeHtml(receipt.notes)}</div>`
          : ''
      }

      <!-- Signatures Footer -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:36px;padding-top:11px;text-align:center;font-size:10.5px;">
        <div>
          <div style="font-weight:800;color:#000000;margin-bottom:3px;min-height:16px;">${collectedBy}</div>
          <div style="border-top:1px solid #000000;padding-top:2px;color:#000000;font-weight:800;">Received By</div>
        </div>
        <div>
          <div style="min-height:16px;">${signatureHtml}</div>
          <div style="border-top:1px solid #000000;padding-top:2px;color:#000000;font-weight:800;">Headteacher: ${htName}</div>
        </div>
      </div>
      </div>
    </div>
  `;
}

/**
 * Builds an offscreen-ready A4 portrait DOM node containing two identical Money Receipts
 * on a single page: OFFICE COPY on top, dashed cut line in middle, STUDENT / GUARDIAN COPY below.
 */
export function buildDualCopyMoneyReceiptElement(params: {
  receipt: EconomicMoneyReceiptData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
}): HTMLDivElement {
  const { receipt, settings, schoolLogoUrl } = params;
  const wrapper = document.createElement('div');
  wrapper.style.width = '794px';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.background = '#ffffff';
  wrapper.style.color = '#000000';
  wrapper.style.padding = '12px 18px';
  wrapper.style.fontFamily =
    '"Plus Jakarta Sans", "Noto Sans Bengali", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const officeCopyHtml = buildSingleCopyMarkup({
    copyLabel: 'OFFICE COPY',
    copyAccentBg: '#0B3B8C',
    receipt,
    settings,
    schoolLogoUrl,
  });

  const studentCopyHtml = buildSingleCopyMarkup({
    copyLabel: 'STUDENT / GUARDIAN COPY',
    copyAccentBg: '#047857',
    receipt,
    settings,
    schoolLogoUrl,
  });

  wrapper.innerHTML = `
    ${officeCopyHtml}
    <div style="display:flex;align-items:center;gap:10px;margin:9px 0;">
      <div style="flex:1;border-top:2px dashed #000000;"></div>
      <div style="font-size:9.5px;font-weight:800;color:#000000;letter-spacing:0.8px;white-space:nowrap;">✂ CUT HERE — OFFICE COPY / STUDENT COPY ✂</div>
      <div style="flex:1;border-top:2px dashed #000000;"></div>
    </div>
    ${studentCopyHtml}
  `;

  return wrapper;
}

/**
 * Directly generates and downloads an A4 PDF containing OFFICE COPY (top) + dashed cut line
 * + STUDENT / GUARDIAN COPY (bottom), rendered via html2canvas (backgroundColor: '#ffffff') + jsPDF.
 */
export async function downloadDualCopyMoneyReceiptPdf(params: {
  receipt: EconomicMoneyReceiptData;
  settings: SchoolSettings;
  schoolLogoUrl: string;
  language: 'en' | 'bn';
}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { receipt, settings, schoolLogoUrl, language } = params;
  const safeStudent = (receipt.studentName || 'Student').replace(/[^a-zA-Z0-9]+/g, '_');
  const safeReceipt = (receipt.receiptNo || 'Receipt').replace(/[^a-zA-Z0-9-]+/g, '');
  const fileName = `Money_Receipt_${safeStudent}_${safeReceipt}.pdf`;

  const receiptEl = buildDualCopyMoneyReceiptElement({
    receipt,
    settings,
    schoolLogoUrl,
  });

  return exportDocumentToPDF(receiptEl, fileName, {
    orientation: 'portrait',
    marginMm: 4,
    multiPage: false,
    minCaptureWidth: 794,
    containerPaddingPx: 0,
    scale: 3,
    settleMs: 450,
    dialogTitle:
      language === 'bn'
        ? 'মানি রসিদ (অফিস কপি ও শিক্ষার্থী কপি)'
        : 'Money Receipt (Office Copy & Student Copy)',
  });
}
