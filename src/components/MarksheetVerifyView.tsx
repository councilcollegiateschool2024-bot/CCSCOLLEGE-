import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle, Download, Loader2, X } from 'lucide-react';
import { db } from '../lib/firebase';
import type { AppLang } from '../lib/i18n';
import {
  downloadMarksheetPng,
  renderMarksheetToPngDataUrl,
} from '../lib/marksheetImage';
import { resolveSchoolLogoUrl } from '../lib/utils';
import type { MarksheetVerificationRecord } from '../types';

interface MarksheetVerifyViewProps {
  resultId: string;
  initialRecord?: MarksheetVerificationRecord | null;
  language?: AppLang;
  isStandalone?: boolean;
  onClose?: () => void;
}

const INVALID_QR_MESSAGE = 'Invalid MarkSheet QR Code / মার্কশিটটি পাওয়া যায়নি';

export const MarksheetVerifyView: React.FC<MarksheetVerifyViewProps> = ({
  resultId,
  initialRecord = null,
  language = 'en',
  isStandalone = false,
  onClose,
}) => {
  const [record, setRecord] = useState<MarksheetVerificationRecord | null>(initialRecord);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(!initialRecord);
  const [rendering, setRendering] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    if (isStandalone || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isStandalone, onClose]);

  useEffect(() => {
    let active = true;
    const trimmedId = String(resultId || '').trim();

    const loadRecord = async () => {
      if (initialRecord) {
        setRecord(initialRecord);
        setError('');
        setLoading(false);
        return;
      }

      if (!trimmedId || !/^[a-zA-Z0-9_-]{1,128}$/.test(trimmedId)) {
        setRecord(null);
        setImageUrl('');
        setError(INVALID_QR_MESSAGE);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      setRecord(null);
      setImageUrl('');

      try {
        // Tier 1: Server-side verified marksheet endpoint
        const res = await fetch(`/api/marksheets/verify/${encodeURIComponent(trimmedId)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            marksheet?: MarksheetVerificationRecord;
          };
          if (active && data?.marksheet) {
            setRecord(data.marksheet);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fallback to Firestore public snapshot
      }

      try {
        // Tier 2: Firestore public marksheet snapshot by exact result ID
        const snap = await getDoc(doc(db, 'marksheetSnapshots', trimmedId));
        if (active && snap.exists()) {
          const d = snap.data() as Record<string, unknown>;
          setRecord({
            id: snap.id,
            examName: String(d.examName || ''),
            session: String(d.session || '2026'),
            className: String(d.className || ''),
            studentId: String(d.studentId || ''),
            studentName: String(d.studentName || ''),
            studentNameBn: String(d.studentNameBn || ''),
            fatherName: String(d.fatherName || ''),
            fatherNameBn: String(d.fatherNameBn || ''),
            motherName: String(d.motherName || ''),
            motherNameBn: String(d.motherNameBn || ''),
            rollNumber: String(d.rollNumber || ''),
            section: String(d.section || 'A'),
            studentAvatarUrl: String(d.studentAvatarUrl || ''),
            subjects: Array.isArray(d.subjects) ? d.subjects : [],
            totalMarks: Number(d.totalMarks || 0),
            obtainedTotal: Number(d.obtainedTotal || 0),
            gpa: Number(d.gpa || 0),
            letterGrade: String(d.letterGrade || 'F'),
            meritRank: typeof d.meritRank === 'number' ? d.meritRank : undefined,
            classTotalStudents:
              typeof d.classTotalStudents === 'number' ? d.classTotalStudents : undefined,
            schoolName: String(d.schoolName || 'Council Collegiate School and College'),
            schoolNameBn: String(d.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'),
            eiin: String(d.eiin || '108452'),
            schoolCode: String(d.schoolCode || '491957'),
            emisCode: String(d.emisCode || '00702040143'),
            establishedYear: String(d.establishedYear || '2024'),
            address: String(d.address || ''),
            schoolLogoUrl: resolveSchoolLogoUrl(String(d.schoolLogoUrl || '')),
            headteacherName: String(d.headteacherName || ''),
            headteacherNameBn: String(d.headteacherNameBn || ''),
            headteacherSignature: String(d.headteacherSignature || ''),
            classTeacherName: String(d.classTeacherName || ''),
            classTeacherNameBn: String(d.classTeacherNameBn || ''),
            classTeacherSignature: String(d.classTeacherSignature || ''),
            issuedAt: String(d.issuedAt || ''),
            schoolId: String(d.schoolId || 'ccs_main'),
          });
          setLoading(false);
          return;
        }
      } catch {
        // Not found in Firestore either
      }

      if (active) {
        setError(INVALID_QR_MESSAGE);
        setLoading(false);
      }
    };

    void loadRecord();
    return () => {
      active = false;
    };
  }, [initialRecord, resultId]);

  useEffect(() => {
    if (!record) return;
    let active = true;
    setRendering(true);
    renderMarksheetToPngDataUrl(record, language)
      .then((url) => {
        if (active) {
          setImageUrl(url);
          setRendering(false);
        }
      })
      .catch(() => {
        if (active) {
          setRendering(false);
          setError(INVALID_QR_MESSAGE);
        }
      });
    return () => {
      active = false;
    };
  }, [language, record]);

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!imageUrl || !record) return;
    const safeName = `${record.studentName}_${record.className}_Roll_${record.rollNumber}_MarkSheet`
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    downloadMarksheetPng(imageUrl, `${safeName}.png`);
  };

  const body = loading || rendering ? (
    <div className="flex items-center justify-center p-12">
      <Loader2
        className={`w-10 h-10 animate-spin ${isStandalone ? 'text-slate-600' : 'text-white'}`}
        aria-label="Loading"
      />
    </div>
  ) : error ? (
    <div
      className="bg-white rounded-2xl border border-rose-200 px-6 py-7 text-center shadow-lg max-w-md mx-4"
      onClick={(e) => e.stopPropagation()}
    >
      <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
      <p className="text-sm sm:text-base font-bold text-slate-900 leading-relaxed">
        {INVALID_QR_MESSAGE}
      </p>
    </div>
  ) : imageUrl ? (
    <img
      src={imageUrl}
      alt={
        record
          ? `${record.studentName} MarkSheet`
          : 'Official MarkSheet'
      }
      onClick={(e) => e.stopPropagation()}
      className="block w-full max-w-[920px] h-auto max-h-none mx-auto bg-white shadow-2xl select-auto"
    />
  ) : null;

  if (isStandalone) {
    return (
      <div className="min-h-screen w-full bg-[#F1F5F9] flex items-center justify-center p-0 sm:p-4">
        {body}

        {imageUrl && (
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download MarkSheet Image"
            title="Download MarkSheet Image"
            className="no-print fixed bottom-4 right-4 z-50 w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-900 text-white shadow-lg flex items-center justify-center transition-colors"
          >
            <Download className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/95 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain flex items-start sm:items-center justify-center p-1 sm:p-4 pb-[120px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-[920px] my-auto flex items-center justify-center">
        {body}
      </div>

      {onClose && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close"
          title="Close"
          className="no-print fixed top-3 right-3 z-[110] w-10 h-10 rounded-full bg-slate-900/85 hover:bg-slate-800 text-white border border-white/15 shadow-lg flex items-center justify-center transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      )}

      {imageUrl && (
        <button
          type="button"
          onClick={handleDownload}
          aria-label="Download MarkSheet Image"
          title="Download MarkSheet Image"
          className="no-print fixed bottom-4 right-4 z-[110] w-10 h-10 rounded-full bg-slate-900/85 hover:bg-slate-800 text-white border border-white/15 shadow-lg flex items-center justify-center transition-colors"
        >
          <Download className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
