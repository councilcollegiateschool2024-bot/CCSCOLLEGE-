import React from 'react';
import { createRoot } from 'react-dom/client';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { PrintableMarksheetSheet } from '../components/PrintableMarksheetSheet';
import type { MarkSystemConfig, MarksheetVerificationRecord } from '../types';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadPDF,
  encodeCrispPdfCanvasImage,
  enhanceCrispPrintContrastForHtml2Canvas,
  getHighDpiPdfScale,
  injectPdfExportBaselineFix,
  sanitizeClonedDocumentStylesForHtml2Canvas,
  sanitizeDownloadFilename,
  sanitizeImagesForPDF,
  sanitizeUnsupportedCssColorsForHtml2Canvas,
  waitForDomPaint,
} from './universalDownload';
import { resolveSchoolLogoUrl } from './utils';

export interface GenerateBulkMarksheetsPdfParams {
  records: MarksheetVerificationRecord[];
  filename: string;
  markSystem?: Partial<MarkSystemConfig>;
  schoolLogoFallback?: string;
  onProgress?: (current: number, total: number) => void;
}

const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1123;
const PDF_MARGIN_MM = 2;

function addSingleStudentCanvasToPdf(
  pdf: jsPDF,
  canvas: HTMLCanvasElement,
  isFirstPage: boolean,
  totalPages: number
): void {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const usableW = Math.max(10, pageWidth - PDF_MARGIN_MM * 2);
  const usableH = Math.max(10, pageHeight - PDF_MARGIN_MM * 2);

  if (!isFirstPage) {
    pdf.addPage();
  }

  // Prefer lossless PNG; only fall back to 0.98 JPEG if individual page PNG is huge in very large bulk exports
  const maxPngChars = totalPages > 25 ? 2_800_000 : 7_500_000;
  const encoded = encodeCrispPdfCanvasImage(canvas, { maxPngChars });
  const aspectHeight = (canvas.height * usableW) / Math.max(1, canvas.width);

  let renderW = usableW;
  let renderH = aspectHeight;
  let offsetX = PDF_MARGIN_MM;
  let offsetY = PDF_MARGIN_MM;

  if (renderH > usableH) {
    renderH = usableH;
    renderW = (canvas.width * renderH) / Math.max(1, canvas.height);
    offsetX = (pageWidth - renderW) / 2;
  } else if (renderH < usableH) {
    offsetY = PDF_MARGIN_MM;
  }

  pdf.addImage(encoded.dataUrl, encoded.format, offsetX, offsetY, renderW, renderH);
}

/**
 * Generates an All-Class Bulk MarkSheets PDF by rendering and capturing ONE student's
 * A4 MarkSheet at a time inside a fixed 794px x 1123px visible-to-renderer container
 * (position: fixed; left: 0; top: 0; z-index: -1; opacity: 1; background: #ffffff;).
 *
 * Iterates cleanly through EVERY student (0 .. records.length - 1) without slicing or
 * mounting one giant tall DOM container, keeping mobile browser canvas memory flat
 * so all students in a class (15, 40, 80+) are included in the final downloaded PDF.
 */
export async function generateBulkMarksheetsSequentialPdf({
  records,
  filename,
  markSystem,
  schoolLogoFallback,
  onProgress,
}: GenerateBulkMarksheetsPdfParams): Promise<{ totalPages: number; filename: string }> {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('No student marksheets are available to export.');
  }

  const safeBase = sanitizeDownloadFilename(filename, 'All_Class_Marksheets.pdf');
  const safeFilename = safeBase.toLowerCase().endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  const resolvedLogoFallback =
    schoolLogoFallback || resolveSchoolLogoUrl('') || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;

  const host = document.createElement('div');
  host.setAttribute('data-bulk-marksheet-capture-host', 'true');
  host.style.position = 'fixed';
  host.style.left = '0';
  host.style.top = '0';
  host.style.width = `${A4_WIDTH_PX}px`;
  host.style.minWidth = `${A4_WIDTH_PX}px`;
  host.style.maxWidth = `${A4_WIDTH_PX}px`;
  host.style.minHeight = `${A4_MIN_HEIGHT_PX}px`;
  host.style.background = '#ffffff';
  host.style.color = '#000000';
  host.style.opacity = '1';
  host.style.visibility = 'visible';
  host.style.display = 'block';
  host.style.boxSizing = 'border-box';
  host.style.overflow = 'visible';
  host.style.zIndex = '-1';
  host.style.pointerEvents = 'none';

  document.body.appendChild(host);
  const root = createRoot(host);
  const pdf = new jsPDF('p', 'mm', 'a4');
  const total = records.length;

  try {
    for (let i = 0; i < total; i += 1) {
      const record = records[i];
      onProgress?.(i + 1, total);

      // Render ONLY this single student's A4 MarkSheet and wait for QR code generation
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(finish, 2500);

        root.render(
          <PrintableMarksheetSheet
            key={`${record.id || record.studentId || 'stu'}-${i}`}
            record={record}
            markSystem={markSystem}
            peerRows={records}
            schoolLogoFallback={resolvedLogoFallback}
            pageNumber={i + 1}
            totalPages={total}
            onQrReady={finish}
          />
        );
      });

      // Let React commit the single page DOM node
      await waitForDomPaint(i === 0 ? 600 : 180);

      const pageEl =
        host.querySelector<HTMLElement>('[data-bulk-marksheet-page="true"]') ||
        (host.firstElementChild as HTMLElement | null) ||
        host;

      // Hide UI-only print elements & normalize badge vertical alignment for html2canvas
      pageEl
        .querySelectorAll<HTMLElement>('.no-print, [data-pdf-ignore="true"]')
        .forEach((node) => {
          node.style.display = 'none';
        });
      pageEl
        .querySelectorAll<HTMLElement>('[data-pdf-table-cell-badge="true"]')
        .forEach((badge) => {
          badge.style.display = 'table-cell';
          badge.style.verticalAlign = 'middle';
          badge.style.textAlign = 'center';
          badge.style.lineHeight = '1.1';
          badge.style.paddingTop = '2px';
          badge.style.paddingBottom = '7px';
        });
      pageEl
        .querySelectorAll<HTMLElement>(
          '[data-marksheet-transcript-badge="true"]:not([data-pdf-table-cell-badge="true"])'
        )
        .forEach((badge) => {
          badge.style.display = 'inline-block';
          badge.style.height = 'auto';
          badge.style.lineHeight = '1.15';
          badge.style.paddingTop = '2px';
          badge.style.paddingBottom = '7px';
        });

      // Inline/sanitize all images (logo, student photo, signatures, QR) & Tailwind v4 colors
      await sanitizeImagesForPDF(pageEl);
      sanitizeUnsupportedCssColorsForHtml2Canvas(document, pageEl);

      // Allow sanitized inline images & style updates one fresh paint frame before capture
      await waitForDomPaint(60);

      const captureHeight = Math.max(
        A4_MIN_HEIGHT_PX,
        Math.ceil(pageEl.getBoundingClientRect().height),
        pageEl.scrollHeight,
        pageEl.offsetHeight
      );

      pageEl.classList.add('pdf-crisp-print-root');

      const canvas = await html2canvas(pageEl, {
        scale: getHighDpiPdfScale(3),
        useCORS: true,
        allowTaint: false,
        logging: false,
        backgroundColor: '#ffffff',
        width: A4_WIDTH_PX,
        height: captureHeight,
        windowWidth: A4_WIDTH_PX,
        windowHeight: captureHeight,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        onclone: (clonedDoc, clonedHost) => {
          sanitizeClonedDocumentStylesForHtml2Canvas(clonedDoc);
          sanitizeUnsupportedCssColorsForHtml2Canvas(clonedDoc, clonedHost);
          injectPdfExportBaselineFix(clonedDoc);
          enhanceCrispPrintContrastForHtml2Canvas(clonedDoc, clonedHost);
        },
      });

      addSingleStudentCanvasToPdf(pdf, canvas, i === 0, total);

      // Immediately release canvas bitmap memory and temporary page DOM before moving to the next student
      canvas.width = 0;
      canvas.height = 0;
      root.render(null);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
    }

    // Ensure capture host is empty before building/saving the PDF blob
    root.render(null);

    await downloadPDF(pdf, safeFilename, {
      orientation: 'portrait',
      dialogTitle: 'Open or Save Marksheets PDF',
    });

    return { totalPages: total, filename: safeFilename };
  } finally {
    try {
      root.unmount();
    } catch {
      // Ignore unmount errors
    }
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
}
