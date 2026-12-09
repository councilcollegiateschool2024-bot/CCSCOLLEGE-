import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, X } from 'lucide-react';
import {
  downloadUniversalBlob,
  subscribePdfPrintPreview,
  type PdfPrintPreviewPayload,
} from '../lib/universalDownload';

/**
 * Global Full-Screen Print / Save-as-PDF Preview Modal.
 *
 * Automatically opens inside already-installed Android APKs / Android WebViews
 * (which often lack native Capacitor Filesystem/Share plugins or restrict silent
 * background file downloads) AND can be triggered on-demand from any preview modal.
 *
 * Clicking "Save as PDF / Print" invokes `window.print()`, opening Android's
 * built-in "Save as PDF" system dialog in every installed APK with zero reinstall.
 */
export const PdfPrintPreviewModal: React.FC = () => {
  const [payload, setPayload] = useState<PdfPrintPreviewPayload | null>(null);

  useEffect(() => {
    return subscribePdfPrintPreview((next) => {
      setPayload(next);
    });
  }, []);

  useEffect(() => {
    if (!payload) {
      document.body.classList.remove('pdf-print-preview-active', 'pdf-print-landscape');
      return;
    }
    document.body.classList.add('pdf-print-preview-active');
    if (payload.orientation === 'landscape') {
      document.body.classList.add('pdf-print-landscape');
    } else {
      document.body.classList.remove('pdf-print-landscape');
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPayload(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('pdf-print-preview-active', 'pdf-print-landscape');
    };
  }, [payload]);

  if (!payload || payload.pageImages.length === 0) return null;

  const isLandscape = payload.orientation === 'landscape';

  const handlePrintOrSavePdf = () => {
    const prevTitle = document.title;
    const cleanTitle = payload.filename.replace(/\.pdf$/i, '') || payload.title;
    try {
      document.title = cleanTitle;
    } catch {
      // Ignore read-only document title
    }
    window.print();
    window.setTimeout(() => {
      try {
        document.title = prevTitle;
      } catch {
        // Ignore restore failure
      }
    }, 1500);
  };

  const handleDirectRetryDownload = async () => {
    if (!payload.pdfBlob) return;
    try {
      await downloadUniversalBlob(payload.pdfBlob, payload.filename, 'application/pdf');
    } catch {
      // User can always use the Save as PDF / Print button
    }
  };

  const modalContent = (
    <div
      id="pdf-print-preview-root"
      role="dialog"
      aria-modal="true"
      aria-label="Print or Save as PDF Preview"
      className="fixed inset-0 z-[1200] bg-slate-900/95 flex flex-col overflow-hidden"
    >
      {/* Top Action Bar (Automatically hidden during window.print() via .no-print) */}
      <div className="no-print shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 py-3 flex items-center justify-between gap-2 flex-wrap shadow-sm">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
              {payload.title}
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-extrabold uppercase tracking-wide shrink-0">
              A4 {isLandscape ? 'Landscape' : 'Portrait'}
            </span>
          </div>
          <p className="text-[11px] text-[#65676B] truncate mt-0.5">
            Tap <strong className="text-[#050505]">Save as PDF / Print</strong> below to save directly on your device ({payload.filename})
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handlePrintOrSavePdf}
            className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Printer className="w-4 h-4" />
            Save as PDF / Print
          </button>

          {payload.pdfBlob && (
            <button
              type="button"
              onClick={() => void handleDirectRetryDownload()}
              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
          )}

          <button
            type="button"
            onClick={() => setPayload(null)}
            className="min-h-[40px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1"
            aria-label="Close Print Preview"
          >
            <X className="w-4 h-4" />
            Close
          </button>
        </div>
      </div>

      {/* Scrollable A4 Document Stage (Prints cleanly 1:1 on window.print()) */}
      <div className="pdf-print-scroll-stage flex-1 overflow-auto p-3 sm:p-6 flex flex-col items-center gap-4 bg-slate-800/80">
        {payload.pageImages.map((imgSrc, idx) => (
          <div
            key={idx}
            className={`pdf-print-page bg-white shadow-2xl rounded-lg overflow-hidden ${
              isLandscape ? 'w-full max-w-[1100px]' : 'w-full max-w-[794px]'
            }`}
          >
            <img
              src={imgSrc}
              alt={`${payload.title} - Page ${idx + 1}`}
              className="w-full h-auto block select-none"
            />
          </div>
        ))}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
