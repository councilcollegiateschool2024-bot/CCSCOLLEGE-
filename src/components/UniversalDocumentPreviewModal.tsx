import React, { useState } from 'react';
import { Download, Loader2, Printer, Share2, X } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { downloadDataUrl } from '../lib/documentExport';
import {
  renderImageDataUrlToA4PdfBlob,
  shareUniversalFile,
} from '../lib/universalDownload';

interface UniversalDocumentPreviewModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  orientationBadge?: string;
  imageDataUrl: string | null;
  filename: string;
  loading?: boolean;
  onDownloadPdf?: () => void;
  downloadPdfLabel?: string;
  onPrint?: () => void;
  onClose: () => void;
}

export const UniversalDocumentPreviewModal: React.FC<UniversalDocumentPreviewModalProps> = ({
  open,
  title,
  subtitle,
  orientationBadge,
  imageDataUrl,
  filename,
  loading = false,
  onDownloadPdf,
  downloadPdfLabel,
  onPrint,
  onClose,
}) => {
  const { language, pushToast } = useSchool();
  const [sharingPdf, setSharingPdf] = useState(false);

  if (!open) return null;

  const handleDownload = () => {
    if (!imageDataUrl) return;
    downloadDataUrl(imageDataUrl, filename);
    pushToast(
      'success',
      tx(language, 'Document downloaded successfully', 'ডকুমেন্ট সফলভাবে ডাউনলোড হয়েছে')
    );
  };

  const handleSharePdf = async () => {
    if (!imageDataUrl || sharingPdf) return;
    setSharingPdf(true);
    try {
      const isLandscape = /landscape/i.test(orientationBadge || '');
      const pdfBlob = await renderImageDataUrlToA4PdfBlob(
        imageDataUrl,
        isLandscape ? 'landscape' : 'portrait'
      );
      const pdfFilename = filename.replace(/\.(png|jpe?g|webp)$/i, '') + '.pdf';
      const outcome = await shareUniversalFile({
        blob: pdfBlob,
        filename: pdfFilename,
        mimeType: 'application/pdf',
      });
      if (outcome === 'shared') {
        pushToast(
          'success',
          tx(language, 'PDF ready to share or open ✓', 'PDF শেয়ার বা খোলার জন্য প্রস্তুত ✓')
        );
      } else if (outcome === 'downloaded') {
        pushToast(
          'success',
          tx(language, 'PDF saved to Downloads ✓', 'PDF ডাউনলোড ফোল্ডারে সংরক্ষিত হয়েছে ✓')
        );
      }
    } catch {
      pushToast(
        'error',
        tx(language, 'Unable to share PDF right now.', 'এই মুহূর্তে PDF শেয়ার করা যায়নি।')
      );
    } finally {
      setSharingPdf(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white rounded-2xl max-w-5xl w-full max-h-[92dvh] flex flex-col shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {title}
              </h3>
              {orientationBadge && (
                <span className="px-2 py-0.5 rounded-md bg-[#E7F3FF] text-[#0B3B8C] text-[10px] font-extrabold uppercase tracking-wide">
                  {orientationBadge}
                </span>
              )}
            </div>
            {subtitle && <p className="text-xs text-[#65676B] truncate mt-0.5">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {onDownloadPdf && imageDataUrl && !loading && (
              <button
                type="button"
                onClick={onDownloadPdf}
                className="min-h-[36px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadPdfLabel || tx(language, 'Download A4 PDF', 'A4 PDF ডাউনলোড')}
              </button>
            )}
            {imageDataUrl && !loading && (
              <button
                type="button"
                disabled={sharingPdf}
                onClick={() => void handleSharePdf()}
                className="min-h-[36px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                {sharingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                {sharingPdf
                  ? tx(language, 'Preparing...', 'প্রস্তুত হচ্ছে...')
                  : tx(language, 'Share / Open PDF', 'PDF শেয়ার / খুলুন')}
              </button>
            )}
            {imageDataUrl && !loading && (
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                {onDownloadPdf
                  ? tx(language, 'Save PNG', 'ছবি (PNG)')
                  : tx(language, 'Download', 'ডাউনলোড')}
              </button>
            )}
            {onPrint && !loading && (
              <button
                type="button"
                onClick={onPrint}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                {tx(language, 'Print', 'প্রিন্ট')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
              aria-label={tx(language, 'Close preview', 'প্রিভিউ বন্ধ করুন')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Rendered Document Canvas */}
        <div className="flex-1 min-h-0 overflow-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain bg-slate-100 p-4 sm:p-6 pb-12 flex items-center justify-center min-h-[340px] rounded-b-2xl">
          {loading ? (
            <div className="flex flex-col items-center gap-2.5 text-slate-600 py-12">
              <Loader2 className="w-8 h-8 animate-spin text-[#0B3B8C]" />
              <p className="text-xs font-bold">
                {tx(language, 'Rendering official document preview...', 'অফিসিয়াল ডকুমেন্ট প্রিভিউ তৈরি হচ্ছে...')}
              </p>
            </div>
          ) : imageDataUrl ? (
            <img
              src={imageDataUrl}
              alt={title}
              className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-lg bg-white border border-slate-200"
            />
          ) : (
            <p className="text-xs font-semibold text-[#65676B]">
              {tx(language, 'Unable to render document preview.', 'ডকুমেন্ট প্রিভিউ তৈরি করা যায়নি।')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
