import React, { useRef, useState } from 'react';
import { ExternalLink, FileText, Image as ImageIcon, Loader2, X } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { downloadDataUrl } from '../lib/documentExport';
import {
  downloadPDF,
  isAndroidWebView,
  isCapacitorNative,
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
  externalPrintUrl?: string;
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
  externalPrintUrl,
  onDownloadPdf,
  downloadPdfLabel,
  onClose,
}) => {
  const { language, pushToast } = useSchool();
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [saveImageHint, setSaveImageHint] = useState(false);
  const previewImgRef = useRef<HTMLImageElement | null>(null);

  if (!open) return null;

  const isLandscape = /landscape/i.test(orientationBadge || '');
  const pdfFilename = filename.replace(/\.(png|jpe?g|webp|pdf)$/i, '') + '.pdf';
  const pngFilename = filename.replace(/\.(png|jpe?g|webp|pdf)$/i, '') + '.png';
  const safeExternalUrl =
    externalPrintUrl && /^https?:\/\//i.test(externalPrintUrl) ? externalPrintUrl : undefined;

  const handleFallbackDownloadPdf = async () => {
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
        {
          dialogTitle: title || 'Open or Save PDF',
          externalPrintUrl: safeExternalUrl,
        }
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

  const handleSaveImage = async () => {
    if (!imageDataUrl) return;
    const inWebView = isCapacitorNative() || isAndroidWebView();
    if (!inWebView) {
      try {
        await downloadDataUrl(imageDataUrl, pngFilename);
        pushToast(
          'success',
          tx(language, 'Image downloaded successfully!', 'ছবি সফলভাবে ডাউনলোড হয়েছে!')
        );
      } catch {
        // Fallback to long-press hint below
      }
    } else {
      pushToast(
        'info',
        tx(
          language,
          'Press & hold the document image below and tap "Download image" to save to Gallery.',
          'নিচের ডকুমেন্ট ছবিটি চেপে ধরে (Long-press) "Download image" চাপুন গ্যালারিতে সেভ করতে।'
        )
      );
    }

    setSaveImageHint(true);
    try {
      previewImgRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // Ignore scroll failure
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
        {/* Modal Header: Single Primary "Open in Browser to Save PDF" + Secondary "Save Image" + Close */}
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
                {safeExternalUrl ? (
                  <a
                    href={safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0 no-underline"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    {tx(
                      language,
                      'Open in Browser to Save PDF',
                      'ব্রাউজারে খুলে PDF সেভ করুন'
                    )}
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => void handleFallbackDownloadPdf()}
                    className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                  >
                    {downloadingPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                    {downloadingPdf
                      ? tx(language, 'Preparing PDF...', 'PDF তৈরি হচ্ছে...')
                      : downloadPdfLabel || tx(language, 'Open in Browser to Save PDF', 'ব্রাউজারে খুলে PDF সেভ করুন')}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleSaveImage()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                >
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  {tx(language, 'Save Image', 'ছবি সেভ করুন')}
                </button>
              </>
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

        {/* Rendered Document Stage — Real HTML <img> so Android users can long-press & tap "Download image" */}
        <div className="flex-1 min-h-0 overflow-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain bg-slate-100 p-4 sm:p-6 pb-12 flex flex-col items-center justify-start gap-3 min-h-[340px] rounded-b-2xl">
          {loading ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2.5 text-slate-600 py-12">
              <Loader2 className="w-8 h-8 animate-spin text-[#0B3B8C]" />
              <p className="text-xs font-bold">
                {tx(language, 'Rendering official document preview...', 'অফিসিয়াল ডকুমেন্ট প্রিভিউ তৈরি হচ্ছে...')}
              </p>
            </div>
          ) : imageDataUrl ? (
            <>
              <p
                className={`text-xs font-semibold rounded-xl px-3.5 py-2 text-center border transition-colors ${
                  saveImageHint
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                {tx(
                  language,
                  'Save as Photo / Image: Long-press (press & hold) the document image below and tap "Download image" to save directly to your Gallery.',
                  'ছবি হিসেবে সেভ করুন: নিচের ডকুমেন্ট ছবিটি চেপে ধরে (Long-press) "Download image" চাপুন সরাসরি গ্যালারিতে সেভ করতে।'
                )}
              </p>
              <img
                ref={previewImgRef}
                src={imageDataUrl}
                alt={title}
                draggable
                className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-lg bg-white border border-slate-200 pointer-events-auto select-auto [-webkit-touch-callout:default] [-webkit-user-select:auto]"
              />
            </>
          ) : (
            <p className="text-xs font-semibold text-[#65676B] my-auto">
              {tx(language, 'Unable to render document preview.', 'ডকুমেন্ট প্রিভিউ তৈরি করা যায়নি।')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
