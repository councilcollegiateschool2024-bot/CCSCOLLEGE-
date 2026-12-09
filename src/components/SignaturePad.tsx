import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eraser, Loader2, PenLine, Upload } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { optimizeSignatureImageFile } from '../lib/utils';

interface SignaturePadProps {
  value?: string;
  onChange: (dataUrl: string) => void;
}

const EXPORT_MAX_WIDTH = 400;
const EXPORT_MAX_HEIGHT = 150;

export const SignaturePad: React.FC<SignaturePadProps> = ({ value, onChange }) => {
  const { language, pushToast } = useSchool();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#0B3B8C';
  }, []);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const exportDrawnCanvasAsCrispPng = (sourceCanvas: HTMLCanvasElement): string => {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = EXPORT_MAX_WIDTH;
    outCanvas.height = EXPORT_MAX_HEIGHT;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return sourceCanvas.toDataURL('image/png');
    outCtx.clearRect(0, 0, EXPORT_MAX_WIDTH, EXPORT_MAX_HEIGHT);
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(sourceCanvas, 0, 0, EXPORT_MAX_WIDTH, EXPORT_MAX_HEIGHT);
    return outCanvas.toDataURL('image/png');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setErrorMessage('');
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Some older WebViews throw on setPointerCapture
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#0B3B8C';
    const { x, y } = getPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setDrawing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawing) return;
    setDrawing(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pngDataUrl = exportDrawnCanvasAsCrispPng(canvas);
    onChange(pngDataUrl);
    setStatusMessage(
      tx(
        language,
        'Signature captured! Click Save Changes to persist permanently.',
        'স্বাক্ষর ধারণ করা হয়েছে! স্থায়ীভাবে সংরক্ষণ করতে "পরিবর্তন সংরক্ষণ" বাটনে ক্লিক করুন।'
      )
    );
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setStatusMessage('');
    setErrorMessage('');
    onChange('');
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMessage('');
    setStatusMessage('');
    setUploading(true);
    try {
      const optimizedPng = await optimizeSignatureImageFile(file);
      onChange(optimizedPng);
      // Clear drawn pad so preview clearly reflects uploaded image
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      const msg = tx(
        language,
        'Signature image ready! Save profile to apply permanently.',
        'স্বাক্ষরের ছবি প্রস্তুত! স্থায়ীভাবে যুক্ত করতে প্রোফাইল সংরক্ষণ করুন।'
      );
      setStatusMessage(msg);
      pushToast('success', msg);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : tx(
              language,
              'Could not process signature image. Please select a PNG or JPG image.',
              'স্বাক্ষরের ছবি প্রক্রিয়া করা যায়নি। অনুগ্রহ করে PNG বা JPG ছবি নির্বাচন করুন।'
            );
      setErrorMessage(msg);
      pushToast('error', msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl border border-[#CED0D4] bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          width={EXPORT_MAX_WIDTH}
          height={EXPORT_MAX_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="w-full h-32 touch-none cursor-crosshair block bg-white"
        />
        <div className="absolute bottom-2 left-3 pointer-events-none flex items-center gap-1.5 text-xs text-[#65676B]">
          <PenLine className="w-3.5 h-3.5" />
          <span>{tx(language, 'Draw your signature here', 'এখানে আপনার স্বাক্ষর আঁকুন')}</span>
        </div>
      </div>

      {value && (
        <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#65676B] mb-1">
              {tx(language, 'Digital Signature Preview', 'ডিজিটাল স্বাক্ষরের প্রিভিউ')}
            </p>
            <img
              src={value}
              alt={tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
              className="h-12 max-w-[240px] object-contain bg-white rounded border border-slate-200 px-2 py-0.5"
              referrerPolicy="no-referrer"
            />
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[40px] px-3 rounded-lg bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Eraser className="w-4 h-4" />
            {tx(language, 'Clear', 'মুছুন')}
          </button>
        </div>
      )}

      {statusMessage && (
        <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </p>
      )}
      {errorMessage && (
        <p className="text-xs font-semibold text-rose-600">{errorMessage}</p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <label
          className={`min-h-[40px] px-3.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            uploading ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
          }`}
        >
          {uploading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Upload className="w-4 h-4" />
          )}
          {uploading
            ? tx(language, 'Uploading...', 'আপলোড হচ্ছে...')
            : tx(language, 'Upload Signature Image', 'স্বাক্ষরের ছবি আপলোড করুন')}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={(e) => void handleUpload(e)}
            className="sr-only"
          />
        </label>
        <button
          type="button"
          onClick={handleClear}
          className="min-h-[40px] px-3.5 rounded-lg bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          <Eraser className="w-4 h-4" />
          {tx(language, 'Reset Pad', 'প্যাড রিসেট')}
        </button>
      </div>
    </div>
  );
};
