import { exportDocumentToPDF } from './universalDownload';
import { formatDateDMY } from './utils';
import type { EconomicMoneyReceiptData, SchoolSettings } from '../types';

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

  const paidAmount = Math.max(0, Math.round(Number(receipt.totalPaid) || 0));
  const discountApplied = Math.max(0, Math.round(Number(receipt.discountApplied) || 0));
  const remainingDue = resolveRemainingDueValue(receipt);
  const dateStr = formatDateDMY(receipt.date, 'en');

  const collectedBy = (receipt.collectedByName || htName).trim();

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
    `Paid Amount: ৳${paidAmount.toLocaleString()}`,
    `Payment Method: ${receipt.paymentMethod}`,
    `Remaining Due: ৳${remainingDue.toLocaleString()}`,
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
  const totalPaid = Math.max(0, Math.round(Number(receipt.totalPaid) || 0));
  const discountApplied = Math.max(0, Math.round(Number(receipt.discountApplied) || 0));
  const payableAmount = Math.max(0, Math.round(Number(receipt.payableAmount) || 0));
  const cumulativeTotalPaid = Math.max(0, Math.round(Number(receipt.cumulativeTotalPaid) || 0));
  const totalPayable = Math.max(0, Math.round(Number(receipt.totalPayable) || 0));
  const remainingDue = resolveRemainingDueValue(receipt);

  const itemRowsHtml = items
    .map(
      (item, idx) => `
      <tr style="background:#ffffff;border-bottom:1px solid #e2e8f0;">
        <td style="padding:6px 8px;color:#475569;font-weight:600;width:36px;">${String(idx + 1).padStart(2, '0')}</td>
        <td style="padding:6px 8px;color:#0f172a;font-weight:700;">${escapeHtml(item.label)}</td>
        <td style="padding:6px 8px;color:#475569;">${escapeHtml(item.month || receipt.session)}</td>
        <td style="padding:6px 8px;text-align:right;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;">৳${Math.round(item.amount).toLocaleString()}</td>
      </tr>`
    )
    .join('');

  const discountRowHtml =
    discountApplied > 0
      ? `
      <tr style="background:#fffbeb;border-bottom:1px solid #fde68a;">
        <td colspan="3" style="padding:5px 8px;color:#92400e;font-weight:700;">
          Discount / Waiver${payableAmount > 0 ? ` (Payable: ৳${payableAmount.toLocaleString()})` : ''}
        </td>
        <td style="padding:5px 8px;text-align:right;color:#92400e;font-weight:800;font-variant-numeric:tabular-nums;">−৳${discountApplied.toLocaleString()}</td>
      </tr>`
      : '';

  const signatureHtml = settings.headteacherSignature
    ? `<img src="${escapeHtml(settings.headteacherSignature)}" alt="Headteacher Signature" style="height:30px;max-width:130px;object-fit:contain;margin:0 auto 3px auto;display:block;" />`
    : `<div style="font-family:Georgia,serif;font-style:italic;font-size:14px;color:#0B3B8C;font-weight:700;margin-bottom:4px;line-height:1.2;">${htName}</div>`;

  return `
    <div style="border:2px solid #0B3B8C;border-radius:10px;padding:12px 16px;background:#ffffff;box-sizing:border-box;">
      <!-- Top Codes & Copy Strip -->
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;font-weight:700;color:#334155;margin-bottom:6px;">
        <span>School Code: ${schoolCode}</span>
        <span style="display:inline-block;padding:2px 10px;border-radius:4px;background:${copyAccentBg};color:#ffffff;font-size:10px;font-weight:800;letter-spacing:0.6px;">${copyLabel}</span>
        <span>EMIS Code: ${emisCode}</span>
      </div>

      <!-- Institutional Header -->
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding-bottom:8px;border-bottom:2px solid #0B3B8C;margin-bottom:9px;">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <img
            src="${escapeHtml(schoolLogoUrl)}"
            alt="School Logo"
            style="width:44px;height:44px;border-radius:9999px;object-fit:cover;border:2px solid #d97706;flex-shrink:0;background:#ffffff;"
          />
          <div>
            <div style="font-size:16px;font-weight:800;color:#0B3B8C;line-height:1.15;">
              Council Collegiate School and College
            </div>
            <div style="font-size:10.5px;font-weight:600;color:#475569;margin-top:2px;">
              Council Bazar, Ranishankail, Thakurgaon | ESTD-2024
            </div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:11px;font-weight:800;color:#047857;letter-spacing:0.4px;">MONEY RECEIPT</div>
          <div style="font-size:11px;font-weight:800;color:#0f172a;margin-top:2px;font-variant-numeric:tabular-nums;">
            No: ${escapeHtml(receipt.receiptNo)}
          </div>
          <div style="font-size:10.5px;color:#475569;font-variant-numeric:tabular-nums;">
            Date: ${dateStr}
          </div>
        </div>
      </div>

      <!-- Student Details Grid -->
      <div style="display:grid;grid-template-columns:1.5fr 1fr 0.8fr 0.9fr;gap:8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:7px 10px;margin-bottom:9px;font-size:11px;">
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Student Name</div>
          <div style="font-size:12px;color:#0f172a;font-weight:800;">${escapeHtml(receipt.studentName)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Class &amp; Roll</div>
          <div style="font-size:11.5px;color:#0f172a;font-weight:700;font-variant-numeric:tabular-nums;">${escapeHtml(receipt.className)} · Roll ${escapeHtml(receipt.rollNumber || '—')}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Session</div>
          <div style="font-size:11.5px;color:#0f172a;font-weight:700;font-variant-numeric:tabular-nums;">${escapeHtml(receipt.session)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Payment Method</div>
          <div style="font-size:11.5px;color:#047857;font-weight:800;">${escapeHtml(receipt.paymentMethod)}</div>
        </div>
      </div>

      <!-- Itemized Fee Table -->
      <table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;font-size:11px;margin-bottom:9px;">
        <thead>
          <tr style="background:#0B3B8C;color:#ffffff;">
            <th style="padding:5px 8px;text-align:left;font-weight:700;width:36px;">SL</th>
            <th style="padding:5px 8px;text-align:left;font-weight:700;">Fee Type / Description</th>
            <th style="padding:5px 8px;text-align:left;font-weight:700;">Month / Session</th>
            <th style="padding:5px 8px;text-align:right;font-weight:700;">Amount (৳)</th>
          </tr>
        </thead>
        <tbody>
          ${itemRowsHtml}
          ${discountRowHtml}
        </tbody>
        <tfoot>
          <tr style="background:#ecfdf5;border-top:2px solid #10b981;">
            <td colspan="3" style="padding:6px 8px;font-weight:800;color:#065f46;">TOTAL PAID (THIS RECEIPT)</td>
            <td style="padding:6px 8px;text-align:right;font-size:13px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;">৳${totalPaid.toLocaleString()}</td>
          </tr>
        </tfoot>
      </table>

      <!-- Balance Summary Strip -->
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center;margin-bottom:8px;">
        <div style="border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;padding:5px 6px;">
          <div style="font-size:9.5px;color:#475569;font-weight:600;">Total Payable</div>
          <div style="font-size:12px;color:#0f172a;font-weight:800;font-variant-numeric:tabular-nums;">৳${totalPayable.toLocaleString()}</div>
        </div>
        <div style="border:1px solid #6ee7b7;border-radius:6px;background:#ecfdf5;padding:5px 6px;">
          <div style="font-size:9.5px;color:#065f46;font-weight:600;">Paid Now</div>
          <div style="font-size:12px;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;">৳${totalPaid.toLocaleString()}</div>
        </div>
        <div style="border:1px solid #93c5fd;border-radius:6px;background:#eff6ff;padding:5px 6px;">
          <div style="font-size:9.5px;color:#1e40af;font-weight:600;">Total Paid</div>
          <div style="font-size:12px;color:#0B3B8C;font-weight:800;font-variant-numeric:tabular-nums;">৳${cumulativeTotalPaid.toLocaleString()}</div>
        </div>
        <div style="border:1px solid ${remainingDue > 0 ? '#fda4af' : '#6ee7b7'};border-radius:6px;background:${remainingDue > 0 ? '#fff1f2' : '#ecfdf5'};padding:5px 6px;">
          <div style="font-size:9.5px;color:${remainingDue > 0 ? '#be123c' : '#047857'};font-weight:600;">Remaining Due</div>
          <div style="font-size:12px;color:${remainingDue > 0 ? '#be123c' : '#047857'};font-weight:800;font-variant-numeric:tabular-nums;">৳${remainingDue.toLocaleString()}</div>
        </div>
      </div>

      ${
        receipt.notes
          ? `<div style="font-size:10.5px;color:#475569;margin-bottom:6px;"><strong style="color:#0f172a;">Note:</strong> ${escapeHtml(receipt.notes)}</div>`
          : ''
      }

      <!-- Signatures Footer -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:36px;padding-top:16px;text-align:center;font-size:10.5px;">
        <div>
          <div style="font-weight:700;color:#0f172a;margin-bottom:4px;min-height:18px;">${collectedBy}</div>
          <div style="border-top:1px solid #64748b;padding-top:3px;color:#475569;font-weight:700;">Received By</div>
        </div>
        <div>
          <div style="min-height:18px;">${signatureHtml}</div>
          <div style="border-top:1px solid #0f172a;padding-top:3px;color:#0f172a;font-weight:800;">Headteacher: ${htName}</div>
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
  wrapper.style.color = '#0f172a';
  wrapper.style.padding = '18px 22px';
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
    <div style="display:flex;align-items:center;gap:10px;margin:14px 0;">
      <div style="flex:1;border-top:2px dashed #64748b;"></div>
      <div style="font-size:10px;font-weight:800;color:#475569;letter-spacing:0.8px;white-space:nowrap;">✂ CUT HERE — OFFICE COPY / STUDENT COPY ✂</div>
      <div style="flex:1;border-top:2px dashed #64748b;"></div>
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
    scale: 2,
    settleMs: 450,
    dialogTitle:
      language === 'bn'
        ? 'মানি রসিদ (অফিস কপি ও শিক্ষার্থী কপি)'
        : 'Money Receipt (Office Copy & Student Copy)',
  });
}
