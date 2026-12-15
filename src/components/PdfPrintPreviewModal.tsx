import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Image as ImageIcon, X } from 'lucide-react';
import {
  downloadUniversalDataUrl,
  isAndroidWebView,
  isCapacitorNative,
  subscribePdfPrintPreview,
  type PdfPrintPreviewPayload,
} from '../lib/universalDownload';
import { restoreBodyScroll } from '../lib/scrollRecovery';

/**
 * Global Full-Screen "Open or Save PDF" Modal (MarkSheet, Certificate, Admission Form, Routine, etc.).
 *
 * Inside Android WebView APKs (`com.ccscollege.app`), `window.print()`, `jsPDF.save()`,
 * and `<a download>` on `blob:`/`data:` URLs are silently ignored by WebView.
 * This modal replaces those broken controls with exactly TWO working actions:
 * 1. Primary: `<a href="https://...?directPdf=..." target="_blank" rel="noopener noreferrer">`
 *    ("Open in Browser to Save PDF") — hands off directly to native Chrome Browser.
 * 2. Secondary: "Save Image" + real HTML `<img>` elements (`pointer-events: auto`,
 *    `-webkit-touch-callout: default`, `user-select: auto`) so Android users can also
 *    long-press the document image directly inside the app and tap "Download image" to Gallery.
 */
export const PdfPrintPreviewModal: React.FC = () => {
  const [payload, setPayload] = useState<PdfPrintPreviewPayload | null>(null);
  const [saveImageHint, setSaveImageHint] = useState(false);
  const firstImageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    return subscribePdfPrintPreview((next) => {
      setSaveImageHint(false);
      setPayload(next);
    });
  }, []);

  useEffect(() => {
    if (!payload) {
      document.body.classList.remove('pdf-print-preview-active', 'pdf-print-landscape');
      restoreBodyScroll();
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
      restoreBodyScroll();
    };
  }, [payload]);

  if (!payload || payload.pageImages.length === 0) return null;

  const isLandscape = payload.orientation === 'landscape';
  const safeExternalUrl =
    payload.externalPrintUrl && /^https?:\/\//i.test(payload.externalPrintUrl)
      ? payload.externalPrintUrl
      : undefined;
  const safeDirectPdfUrl =
    payload.directPdfUrl && /^https?:\/\//i.test(payload.directPdfUrl)
      ? payload.directPdfUrl
      : undefined;
  const browserPdfUrl = safeExternalUrl || safeDirectPdfUrl;
  const imageFilename =
    (payload.filename || 'document').replace(/\.(pdf|png|jpe?g|webp)$/i, '') + '.png';

  const handleSaveImage = async () => {
    const firstImg = payload.pageImages[0];
    if (!firstImg) return;

    const inWebView = isCapacitorNative() || isAndroidWebView();
    if (!inWebView) {
      try {
        await downloadUniversalDataUrl(firstImg, imageFilename, 'image/png');
      } catch {
        // Fall through to long-press hint below
      }
    }

    setSaveImageHint(true);
    try {
      firstImageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // Ignore scroll failure
    }
  };

  const modalContent = (
    <div
      id="pdf-print-preview-root"
      role="dialog"
      aria-modal="true"
      aria-label={payload.title || 'Open or Save Document PDF'}
      className="fixed inset-0 z-[1200] bg-slate-900/95 flex flex-col overflow-x-hidden overflow-y-auto touch-pan-y"
    >
      {/* Top Action Bar: Primary "Open in Browser to Save PDF" + Secondary "Save Image" + Close */}
      <div className="no-print shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 py-3 flex items-center justify-between gap-2.5 flex-wrap shadow-sm">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
              {payload.title || 'Document Ready'}
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-extrabold uppercase tracking-wide shrink-0">
              A4 {isLandscape ? 'Landscape' : 'Portrait'}
            </span>
          </div>
          <p className="text-[11px] text-[#65676B] mt-0.5 leading-snug">
            {browserPdfUrl ? (
              <>
                Tap <strong className="text-[#050505]">Open in Browser to Save PDF</strong> for Chrome PDF save/print, or{' '}
                <strong className="text-[#050505]">long-press the image below</strong> to save to Gallery.
              </>
            ) : (
              <>
                <strong className="text-[#050505]">Long-press (press &amp; hold)</strong> the document image below and tap{' '}
                <strong className="text-[#050505]">Download image</strong> to save to your Gallery.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {browserPdfUrl && (
            <a
              href={browserPdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm no-underline whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              Open in Browser to Save PDF
            </a>
          )}

          <button
            type="button"
            onClick={() => void handleSaveImage()}
            className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            Save Image
          </button>

          <button
            type="button"
            onClick={() => setPayload(null)}
            className="min-h-[42px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1"
            aria-label="Close Preview"
          >
            <X className="w-4 h-4" />
            Close
          </button>
        </div>
      </div>

      {/* Scrollable A4 Document Stage — Real HTML <img> elements for native Android long-press "Download image" */}
      <div className="pdf-print-scroll-stage flex-1 min-h-0 overflow-y-auto overflow-x-auto touch-pan-y [-webkit-overflow-scrolling:touch] p-3 sm:p-6 pb-[110px] flex flex-col items-center gap-4 bg-slate-800/85">
        <div
          className={`no-print w-full max-w-[794px] rounded-xl border px-3.5 py-2.5 text-xs font-semibold text-center transition-colors ${
            saveImageHint
              ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-sm'
              : 'bg-amber-50/95 border-amber-300 text-amber-950'
          }`}
        >
          {saveImageHint ? (
            <>
              <strong>Save to Gallery:</strong> Press and hold (long-press) the document image directly below, then tap{' '}
              <strong>&ldquo;Download image&rdquo;</strong> to save it straight to your phone&apos;s Gallery.
            </>
          ) : (
            <>
              <strong>Save as Photo / Image:</strong> Press &amp; hold (long-press) the document image below and tap{' '}
              <strong>Download image</strong> to save directly to your Gallery without leaving the app.
            </>
          )}
        </div>

        {payload.pageImages.map((imgSrc, idx) => (
          <div
            key={idx}
            className={`pdf-print-page bg-white shadow-2xl rounded-lg overflow-hidden ${
              isLandscape ? 'w-full max-w-[1100px]' : 'w-full max-w-[794px]'
            }`}
          >
            <img
              ref={idx === 0 ? firstImageRef : undefined}
              src={imgSrc}
              alt={`${payload.title} - Page ${idx + 1}`}
              draggable
              className="w-full h-auto block pointer-events-auto select-auto [-webkit-touch-callout:default] [-webkit-user-select:auto]"
            />
          </div>
        ))}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
