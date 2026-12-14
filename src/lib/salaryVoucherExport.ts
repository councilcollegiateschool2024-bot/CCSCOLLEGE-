import { exportDocumentToPDF } from './universalDownload';
import { copyTextToClipboard } from './moneyReceiptExport';
import { formatDateDMY } from './utils';
import type { SchoolSettings } from '../types';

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
  cumulativeTotalPaid: number;
  remainingDue: number;
  advanceAmount?: number;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Bank';
  notes?: string;
  paidByName: string;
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
  const paidAmount = Math.max(0, Math.round(Number(voucher.paidAmount) || 0));
  const remainingDue = Math.max(0, Math.round(Number(voucher.remainingDue) || 0));
  const dateStr = formatDateDMY(voucher.date, 'en');
  const paidBy = (voucher.paidByName || htName).trim();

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
    `Paid Amount: ৳${paidAmount.toLocaleString()}`,
    `Payment Method: ${voucher.paymentMethod}`,
    `Remaining Due: ৳${remainingDue.toLocaleString()}`,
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
  const paidAmount = Math.max(0, Math.round(Number(voucher.paidAmount) || 0));
  const totalPayable = Math.max(0, Math.round(Number(voucher.totalPayable) || 0));
  const cumulativeTotalPaid = Math.max(0, Math.round(Number(voucher.cumulativeTotalPaid) || 0));
  const remainingDue = Math.max(0, Math.round(Number(voucher.remainingDue) || 0));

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
          <div style="font-size:11px;font-weight:800;color:#0B3B8C;letter-spacing:0.4px;">SALARY PAYMENT RECEIPT</div>
          <div style="font-size:11px;font-weight:800;color:#0f172a;margin-top:2px;font-variant-numeric:tabular-nums;">
            No: ${escapeHtml(voucher.voucherNo)}
          </div>
          <div style="font-size:10.5px;color:#475569;font-variant-numeric:tabular-nums;">
            Date: ${dateStr}
          </div>
        </div>
      </div>

      <!-- Teacher Details Grid -->
      <div style="display:grid;grid-template-columns:1.5fr 1fr 0.8fr 0.9fr;gap:8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:7px 10px;margin-bottom:9px;font-size:11px;">
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Teacher Name</div>
          <div style="font-size:12px;color:#0f172a;font-weight:800;">${escapeHtml(voucher.staffName)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Designation</div>
          <div style="font-size:11.5px;color:#0f172a;font-weight:700;">${escapeHtml(voucher.designation || 'Teacher')}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Year</div>
          <div style="font-size:11.5px;color:#0f172a;font-weight:700;font-variant-numeric:tabular-nums;">${escapeHtml(voucher.session)}</div>
        </div>
        <div>
          <div style="font-size:9.5px;color:#64748b;font-weight:600;">Payment Method</div>
          <div style="font-size:11.5px;color:#047857;font-weight:800;">${escapeHtml(voucher.paymentMethod)}</div>
        </div>
      </div>

      <!-- Itemized Salary Table -->
      <table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;font-size:11px;margin-bottom:9px;">
        <thead>
          <tr style="background:#0B3B8C;color:#ffffff;">
            <th style="padding:5px 8px;text-align:left;font-weight:700;width:36px;">SL</th>
            <th style="padding:5px 8px;text-align:left;font-weight:700;">Payment Type / Purpose</th>
            <th style="padding:5px 8px;text-align:left;font-weight:700;">Salary Month / Session</th>
            <th style="padding:5px 8px;text-align:right;font-weight:700;">Amount (৳)</th>
          </tr>
        </thead>
        <tbody>
          <tr style="background:#ffffff;border-bottom:1px solid #e2e8f0;">
            <td style="padding:6px 8px;color:#475569;font-weight:600;width:36px;">01</td>
            <td style="padding:6px 8px;color:#0f172a;font-weight:700;">${escapeHtml(voucher.paymentType)}</td>
            <td style="padding:6px 8px;color:#475569;">${escapeHtml(voucher.month || voucher.session)}</td>
            <td style="padding:6px 8px;text-align:right;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;">৳${paidAmount.toLocaleString()}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr style="background:#ecfdf5;border-top:2px solid #10b981;">
            <td colspan="3" style="padding:6px 8px;font-weight:800;color:#065f46;">TOTAL PAID (THIS RECEIPT)</td>
            <td style="padding:6px 8px;text-align:right;font-size:13px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;">৳${paidAmount.toLocaleString()}</td>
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
          <div style="font-size:12px;color:#047857;font-weight:800;font-variant-numeric:tabular-nums;">৳${paidAmount.toLocaleString()}</div>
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
        voucher.notes
          ? `<div style="font-size:10.5px;color:#475569;margin-bottom:6px;"><strong style="color:#0f172a;">Note:</strong> ${escapeHtml(voucher.notes)}</div>`
          : ''
      }

      <!-- Signatures Footer -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:36px;padding-top:16px;text-align:center;font-size:10.5px;">
        <div>
          <div style="font-weight:700;color:#0f172a;margin-bottom:4px;min-height:18px;">${escapeHtml(voucher.staffName)}</div>
          <div style="border-top:1px solid #64748b;padding-top:3px;color:#475569;font-weight:700;">Received By Teacher</div>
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
  wrapper.style.color = '#0f172a';
  wrapper.style.padding = '18px 22px';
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
    <div style="display:flex;align-items:center;gap:10px;margin:14px 0;">
      <div style="flex:1;border-top:2px dashed #64748b;"></div>
      <div style="font-size:10px;font-weight:800;color:#475569;letter-spacing:0.8px;white-space:nowrap;">✂ CUT HERE — OFFICE COPY / TEACHER COPY ✂</div>
      <div style="flex:1;border-top:2px dashed #64748b;"></div>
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
    scale: 2,
    settleMs: 450,
    dialogTitle:
      language === 'bn'
        ? 'শিক্ষক বেতন রসিদ (অফিস কপি ও শিক্ষক কপি)'
        : 'Teacher Salary Payment Receipt (Office Copy & Teacher Copy)',
  });
}
