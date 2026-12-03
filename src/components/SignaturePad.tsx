import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine, Upload } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';

interface SignaturePadProps {
  value?: string;
  onChange: (dataUrl: string) => void;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({ value, onChange }) => {
  const { language } = useSchool();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#0B3B8C';
  }, []);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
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
    onChange(canvas.toDataURL('image/png'));
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange('');
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result.length > 110000) {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = 360;
          c.height = 120;
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, 360, 120);
            onChange(c.toDataURL('image/png'));
          }
        };
        img.src = result;
      } else {
        onChange(result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl border border-[#CED0D4] bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          width={480}
          height={140}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="w-full h-32 touch-none cursor-crosshair block"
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
              {tx(language, 'Saved Digital Signature Preview', 'সংরক্ষিত ডিজিটাল স্বাক্ষরের প্রিভিউ')}
            </p>
            <img
              src={value}
              alt={tx(language, 'Digital Signature', 'ডিজিটাল স্বাক্ষর')}
              className="h-12 max-w-[220px] object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[40px] px-3 rounded-lg bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Eraser className="w-4 h-4" />
            {tx(language, 'Clear', 'মুছুন')}
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <label className="min-h-[40px] px-3.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors">
          <Upload className="w-4 h-4" />
          {tx(language, 'Upload Signature Image', 'স্বাক্ষরের ছবি আপলোড করুন')}
          <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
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
