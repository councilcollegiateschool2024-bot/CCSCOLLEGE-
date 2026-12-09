import React, { useState } from 'react';
import { Download, FileText, Loader2, Printer, Share2, X } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { downloadDataUrl } from '../lib/documentExport';
import {
  downloadPDF,
  openPdfPrintPreview,
  renderImageDataUrlToA4PdfBlob,
  shareUniversalFile,
} from '../lib/universalDownload';

interface UniversalDocumentPreviewModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  orientationBadge?: string;
  headerExtra?: React.ReactNode;
  imageDataUrl: string | null;
  filename: string;
  loading?: boolean;
  singlePdfActionOnly?: boolean;
  onDownloadPdf?: () => void | Promise<void>;
  downloadPdfLabel?: string;
  onPrint?: () => void;
  onClose: () => void;
}

export const UniversalDocumentPreviewModal: React.FC<UniversalDocumentPreviewModalProps> = ({
  open,
  title,
  subtitle,
  orientationBadge,
  headerExtra,
  imageDataUrl,
  filename,
  loading = false,
  singlePdfActionOnly = false,
  onDownloadPdf,
  downloadPdfLabel,
  onClose,
}) => {
  const { language, pushToast } = useSchool();
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);

  if (!open) return null;

  const isLandscape = /landscape/i.test(orientationBadge || '');
  const pdfFilename = filename.replace(/\.(png|jpe?g|webp|pdf)$/i, '') + '.pdf';
  const pngFilename = filename.replace(/\.(png|jpe?g|webp|pdf)$/i, '') + '.png';

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    if (onDownloadPdf) {
      setDownloadingPdf(true);
      try {
        await onDownloadPdf();
      } catch (err) {
        const msg =
          err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
        pushToast('error', `Download error: ${msg}`);
      } finally {
        setDownloadingPdf(false);
      }
      return;
    }
    if (!imageDataUrl) return;
    setDownloadingPdf(true);
    try {
      const outcome = await downloadPDF(
        {
          imageDataUrl,
          orientation: isLandscape ? 'landscape' : 'portrait',
        },
        pdfFilename,
        { dialogTitle: title || 'Open or Save PDF' }
      );
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(language, 'PDF ready to open or save!', 'PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!')
            : tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
      pushToast('error', `Download error: ${msg}`);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!imageDataUrl) return;
    try {
      await downloadDataUrl(imageDataUrl, pngFilename);
      pushToast(
        'success',
        tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
      );
    } catch {
      pushToast(
        'error',
        tx(language, 'Unable to download image right now.', 'ছবি ডাউনলোড করা যায়নি।')
      );
    }
  };

  const handleSharePdf = async () => {
    if (!imageDataUrl || sharingPdf) return;
    setSharingPdf(true);
    try {
      const pdfBlob = await renderImageDataUrlToA4PdfBlob(
        imageDataUrl,
        isLandscape ? 'landscape' : 'portrait'
      );
      const outcome = await shareUniversalFile({
        blob: pdfBlob,
        filename: pdfFilename,
        mimeType: 'application/pdf',
      });
      if (outcome === 'shared') {
        pushToast(
          'success',
          tx(language, 'File ready to share or save!', 'ফাইল শেয়ার বা সংরক্ষণের জন্য প্রস্তুত!')
        );
      } else if (outcome === 'downloaded') {
        pushToast(
          'success',
          tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
        );
      }
    } catch {
      pushToast(
        'error',
        tx(language, 'Unable to share file right now.', 'এই মুহূর্তে ফাইল শেয়ার করা যায়নি।')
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
                <span className="text-[11px] font-semibold text-[#0B3B8C]">
                  · {orientationBadge}
                </span>
              )}
            </div>
            {subtitle && <p className="text-xs text-[#65676B] truncate mt-0.5">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {headerExtra}
            {imageDataUrl && !loading && (
              <>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  {downloadingPdf
                    ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                    : downloadPdfLabel || tx(language, 'Download PDF', 'পিডিএফ ডাউনলোড')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openPdfPrintPreview({
                      title,
                      filename: pdfFilename,
                      orientation: isLandscape ? 'landscape' : 'portrait',
                      pageImages: [imageDataUrl],
                    })
                  }
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {tx(language, 'Save as PDF / Print', 'PDF সেভ / প্রিন্ট')}
                </button>
              </>
            )}
            {!singlePdfActionOnly && imageDataUrl && !loading && (
              <button
                type="button"
                disabled={sharingPdf}
                onClick={() => void handleSharePdf()}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
              >
                {sharingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                {sharingPdf
                  ? tx(language, 'Preparing...', 'প্রস্তুত হচ্ছে...')
                  : tx(language, 'Share / Save File', 'শেয়ার / সংরক্ষণ')}
              </button>
            )}
            {!singlePdfActionOnly && imageDataUrl && !loading && (
              <button
                type="button"
                onClick={() => void handleDownloadPng()}
                className="min-h-[40px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                {tx(language, 'Save PNG', 'PNG সংরক্ষণ')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] flex items-center justify-center text-[#050505]"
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
