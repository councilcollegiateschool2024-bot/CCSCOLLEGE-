import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import html2canvas from 'html2canvas';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Share2,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { fmtDigits, localizeClassName, tx, type AppLang } from '../lib/i18n';
import { createA4PdfBlobFromJpegDataUrl } from '../lib/admissionFormPdf';
import {
  buildMarksheetRecordFromLocalQuery,
  buildMarksheetVerifyUrl,
  downloadMarksheetPng,
  renderMarksheetToPngDataUrl,
  type MarksheetVerifyQuery,
} from '../lib/marksheetImage';
import {
  getLocalResultsSync,
  getLocalSchoolSettingsSync,
  getLocalSchoolSnapshotSync,
} from '../lib/markSystemStorage';
import {
  formatDateDMY,
  formatOrdinalRank,
  formatSubjectLabel,
  localizeExamName,
  resolveOfficialSubject,
  resolveSchoolLogoUrl,
  stripRangpurFromAddress,
} from '../lib/utils';
import { downloadUniversalBlob, shareUniversalFile } from '../lib/universalDownload';
import {
  DEFAULT_GRADE_SCALE,
  type MarksheetVerificationRecord,
  type SchoolSettings,
} from '../types';

const FALLBACK_SCHOOL_SETTINGS: SchoolSettings = {
  schoolName: 'Council Collegiate School and College',
  schoolNameBn: 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
  establishedYear: '2024',
  address: 'Council Bazar, Ranishankail, Thakurgaon',
  eiin: '108452',
  schoolCode: '491957',
  emisCode: '0070240143',
  academicSession: String(new Date().getFullYear()),
  defaultMonthlyFee: 500,
  defaultExamFee: 300,
  schoolLat: 25.885,
  schoolLng: 88.248,
  geofenceRadiusMeters: 250,
  attendanceStartTime: '08:00',
  standardOutTime: '14:00',
  lateThresholdTime: '08:30',
  attendanceCutoffTime: '10:00',
  attendanceCutoffEnabled: true,
  overtimeEnabled: false,
  language: 'en',
  headteacherName: '',
  headteacherNameBn: '',
  headteacherSignature: '',
  schoolLogoUrl: '',
  smsProvider: '',
  smsSenderId: 'CCS&C',
  smsApiUrl: '',
  smsAutoAttendance: false,
  smsAutoFees: false,
  smsAutoNotice: false,
  schoolId: 'ccs_main',
};

interface MarksheetVerifyViewProps {
  resultId?: string;
  verifyQuery?: MarksheetVerifyQuery | null;
  initialRecord?: MarksheetVerificationRecord | null;
  language?: AppLang;
  isStandalone?: boolean;
  onClose?: () => void;
}

const INVALID_QR_MESSAGE = 'Invalid MarkSheet QR Code / মার্কশিটটি পাওয়া যায়নি';

function sanitizeColorPropsForHtml2Canvas(clonedDoc: Document, rootEl: HTMLElement): void {
  clonedDoc.documentElement.style.color = '#050505';
  clonedDoc.documentElement.style.backgroundColor = '#FFFFFF';
  clonedDoc.body.style.color = '#050505';
  clonedDoc.body.style.backgroundColor = '#FFFFFF';

  const win = clonedDoc.defaultView;
  if (!win) return;
  const nodes: HTMLElement[] = [rootEl, ...Array.from(rootEl.querySelectorAll<HTMLElement>('*'))];
  for (const el of nodes) {
    const cs = win.getComputedStyle(el);
    if (cs.color && /oklch|oklab|color-mix/i.test(cs.color)) {
      el.style.color = '#050505';
    }
    if (cs.backgroundColor && /oklch|oklab|color-mix/i.test(cs.backgroundColor)) {
      el.style.backgroundColor = 'transparent';
    }
    if (cs.borderColor && /oklch|oklab|color-mix/i.test(cs.borderColor)) {
      el.style.borderColor = '#CBD5E1';
    }
    if (cs.boxShadow && /oklch|oklab|color-mix/i.test(cs.boxShadow)) {
      el.style.boxShadow = 'none';
    }
  }
}

function triggerBlobDownload(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  return downloadUniversalBlob(blob, filename, blob.type || 'application/pdf');
}

export const MarksheetVerifyView: React.FC<MarksheetVerifyViewProps> = ({
  resultId = '',
  verifyQuery = null,
  initialRecord = null,
  language = 'en',
  isStandalone = false,
  onClose,
}) => {
  const [viewLang, setViewLang] = useState<AppLang>(language);
  const [record, setRecord] = useState<MarksheetVerificationRecord | null>(initialRecord);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(!initialRecord);
  const [error, setError] = useState<string>('');
  const [downloadingPng, setDownloadingPng] = useState<boolean>(false);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [sharingPdf, setSharingPdf] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<string>('');

  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setViewLang(language);
  }, [language]);

  useEffect(() => {
    if (isStandalone || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isStandalone, onClose]);

  const effectiveQuery = useMemo<MarksheetVerifyQuery>(() => {
    return {
      resultId: (verifyQuery?.resultId || resultId || '').trim() || undefined,
      studentId: (verifyQuery?.studentId || '').trim() || undefined,
      exam: (verifyQuery?.exam || '').trim() || undefined,
      year: (verifyQuery?.year || '').trim() || undefined,
    };
  }, [resultId, verifyQuery?.exam, verifyQuery?.resultId, verifyQuery?.studentId, verifyQuery?.year]);

  useEffect(() => {
    let active = true;

    const loadRecord = async () => {
      if (initialRecord) {
        setRecord(initialRecord);
        setError('');
        setLoading(false);
        return;
      }

      const hasValidId = Boolean(
        effectiveQuery.resultId && /^[a-zA-Z0-9_-]{1,128}$/.test(effectiveQuery.resultId)
      );
      const hasValidStudent = Boolean(
        effectiveQuery.studentId && /^[a-zA-Z0-9_-]{1,128}$/.test(effectiveQuery.studentId)
      );

      if (!hasValidId && !hasValidStudent) {
        setRecord(null);
        setError(INVALID_QR_MESSAGE);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      setRecord(null);

      // Tier 1: Server-side verified marksheet endpoint (query params or exact result ID)
      try {
        const apiUrl = hasValidStudent
          ? `/api/marksheets/verify?${new URLSearchParams({
              verify_marksheet: effectiveQuery.studentId || '',
              ...(effectiveQuery.exam ? { exam: effectiveQuery.exam } : {}),
              ...(effectiveQuery.year ? { year: effectiveQuery.year } : {}),
              ...(hasValidId && effectiveQuery.resultId ? { rid: effectiveQuery.resultId } : {}),
            }).toString()}`
          : `/api/marksheets/verify/${encodeURIComponent(effectiveQuery.resultId || '')}`;

        const res = await fetch(apiUrl);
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

      // Tier 2: Firestore public marksheet snapshot by exact result ID
      if (hasValidId && effectiveQuery.resultId) {
        try {
          const snap = await getDoc(doc(db, 'marksheetSnapshots', effectiveQuery.resultId));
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
              emisCode: String(d.emisCode || '0070240143'),
              establishedYear: String(d.establishedYear || '2024'),
              address:
                stripRangpurFromAddress(String(d.address || '')) ||
                'Council Bazar, Ranishankail, Thakurgaon',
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
          // Fallback to local device cache
        }
      }

      // Tier 3: Unified local storage cache fallback (works seamlessly on same device / offline)
      try {
        const localResults = getLocalResultsSync();
        const snap = getLocalSchoolSnapshotSync();
        const combinedResults =
          localResults.length > 0 ? localResults : snap?.results || [];
        const localStudents = snap?.students || [];
        const localStaff = snap?.staff || [];
        const localUsers = snap?.users || [];
        const localSettings: SchoolSettings = {
          ...FALLBACK_SCHOOL_SETTINGS,
          ...(getLocalSchoolSettingsSync() || {}),
        };

        const localMatch = buildMarksheetRecordFromLocalQuery(
          effectiveQuery,
          combinedResults,
          localStudents,
          localSettings,
          localStaff,
          localUsers
        );
        if (active && localMatch) {
          setRecord(localMatch);
          setLoading(false);
          return;
        }
      } catch {
        // Not available locally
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
  }, [effectiveQuery, initialRecord]);

  // Generate verification QR code displayed inside the official marksheet replica
  useEffect(() => {
    if (!record) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    const verifyUrl = buildMarksheetVerifyUrl({
      resultId: record.id,
      studentId: record.studentId,
      examName: record.examName,
      session: record.session,
    });
    QRCode.toDataURL(verifyUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [record]);

  const safeFilenameBase = useMemo(() => {
    if (!record) return 'Verified_Marksheet';
    return `${record.studentName}_${record.className}_Roll_${record.rollNumber}_Verified_Marksheet`.replace(
      /[^a-zA-Z0-9_-]+/g,
      '_'
    );
  }, [record]);

  const captureOfficialSheetCanvas = async (): Promise<HTMLCanvasElement> => {
    const el = sheetRef.current;
    if (!el) throw new Error('Marksheet preview not ready');
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => undefined);
    }
    return html2canvas(el, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#FFFFFF',
      logging: false,
      windowWidth: Math.max(el.scrollWidth, 860),
      onclone: (clonedDoc) => {
        const clonedTarget = clonedDoc.querySelector<HTMLElement>('[data-verified-marksheet-root="true"]');
        if (clonedTarget) {
          sanitizeColorPropsForHtml2Canvas(clonedDoc, clonedTarget);
        }
      },
    });
  };

  const handleDownloadPng = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!record || downloadingPng) return;
    setDownloadingPng(true);
    setActionMessage('');
    try {
      let pngUrl = '';
      try {
        const canvas = await captureOfficialSheetCanvas();
        pngUrl = canvas.toDataURL('image/png');
      } catch {
        pngUrl = await renderMarksheetToPngDataUrl(record, viewLang);
      }
      const outcome = await downloadMarksheetPng(pngUrl, `${safeFilenameBase}.png`);
      if (outcome !== 'cancelled') {
        setActionMessage(
          tx(viewLang, 'Verified Marksheet PNG downloaded ✓', 'যাচাইকৃত মার্কশিটের ছবি (PNG) ডাউনলোড হয়েছে ✓')
        );
      }
    } catch {
      setActionMessage(
        tx(viewLang, 'Unable to export PNG right now.', 'এই মুহূর্তে PNG ডাউনলোড করা যায়নি।')
      );
    } finally {
      setDownloadingPng(false);
    }
  };

  const buildOfficialA4PdfBlob = async (): Promise<Blob> => {
    if (!record) throw new Error('Marksheet not ready');
    let sourceCanvas: HTMLCanvasElement;
    try {
      sourceCanvas = await captureOfficialSheetCanvas();
    } catch {
      const fallbackPng = await renderMarksheetToPngDataUrl(record, viewLang);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Fallback image load failed'));
        i.src = fallbackPng;
      });
      sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = img.width;
      sourceCanvas.height = img.height;
      const fCtx = sourceCanvas.getContext('2d');
      if (!fCtx) throw new Error('Canvas unavailable');
      fCtx.drawImage(img, 0, 0);
    }

    // Composite onto crisp A4 Portrait canvas (1240 x 1754 px @ ~150 DPI)
    const a4W = 1240;
    const a4H = 1754;
    const margin = 36;
    const a4Canvas = document.createElement('canvas');
    a4Canvas.width = a4W;
    a4Canvas.height = a4H;
    const ctx = a4Canvas.getContext('2d');
    if (!ctx) throw new Error('A4 canvas unavailable');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, a4W, a4H);

    const availW = a4W - margin * 2;
    const availH = a4H - margin * 2;
    const ratio = Math.min(availW / sourceCanvas.width, availH / sourceCanvas.height);
    const drawW = Math.round(sourceCanvas.width * ratio);
    const drawH = Math.round(sourceCanvas.height * ratio);
    const offsetX = Math.round((a4W - drawW) / 2);
    const offsetY = Math.round((a4H - drawH) / 2);

    ctx.drawImage(sourceCanvas, offsetX, offsetY, drawW, drawH);
    const jpegDataUrl = a4Canvas.toDataURL('image/jpeg', 0.95);
    return createA4PdfBlobFromJpegDataUrl(jpegDataUrl, a4W, a4H);
  };

  const handleDownloadPdf = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!record || downloadingPdf) return;
    setDownloadingPdf(true);
    setActionMessage('');
    try {
      const pdfBlob = await buildOfficialA4PdfBlob();
      const outcome = await triggerBlobDownload(pdfBlob, `${safeFilenameBase}_A4.pdf`);
      if (outcome !== 'cancelled') {
        setActionMessage(
          tx(viewLang, 'Verified A4 PDF downloaded ✓', 'যাচাইকৃত A4 PDF ডাউনলোড হয়েছে ✓')
        );
      }
    } catch {
      setActionMessage(
        tx(viewLang, 'Unable to generate A4 PDF right now.', 'এই মুহূর্তে A4 PDF তৈরি করা যায়নি।')
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleSharePdf = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!record || sharingPdf) return;
    setSharingPdf(true);
    setActionMessage('');
    try {
      const pdfBlob = await buildOfficialA4PdfBlob();
      const outcome = await shareUniversalFile({
        blob: pdfBlob,
        filename: `${safeFilenameBase}_A4.pdf`,
        mimeType: 'application/pdf',
      });
      if (outcome === 'shared') {
        setActionMessage(
          tx(viewLang, 'Verified PDF ready to share / open ✓', 'যাচাইকৃত PDF শেয়ার / খোলার জন্য প্রস্তুত ✓')
        );
      } else if (outcome === 'downloaded') {
        setActionMessage(
          tx(viewLang, 'Verified A4 PDF saved to Downloads ✓', 'যাচাইকৃত A4 PDF ডাউনলোড ফোল্ডারে সংরক্ষিত হয়েছে ✓')
        );
      }
    } catch {
      setActionMessage(
        tx(viewLang, 'Unable to share A4 PDF right now.', 'এই মুহূর্তে A4 PDF শেয়ার করা যায়নি।')
      );
    } finally {
      setSharingPdf(false);
    }
  };

  const gradeScaleRows = useMemo(() => {
    const sorted = [...DEFAULT_GRADE_SCALE].sort((a, b) => b.minPercent - a.minPercent);
    return sorted.map((row, idx) => ({
      grade: row.grade,
      minPercent: row.minPercent,
      maxPercent: idx === 0 ? 100 : Math.max(row.minPercent, sorted[idx - 1].minPercent - 1),
      gpa: row.gpa,
    }));
  }, []);

  const enrichedSubjects = useMemo(() => {
    if (!record) return [];
    return (record.subjects || []).map((sub) => {
      const official = resolveOfficialSubject(sub.subject, sub.subjectCode);
      const fullMarks = Number(sub.fullMarks) || 100;
      const passMarks =
        sub.passMarks !== undefined ? Number(sub.passMarks) : Math.round((fullMarks * 33) / 100);
      const writtenFull = sub.writtenFull ?? fullMarks;
      const oralFull = sub.oralFull ?? 0;
      const practicalFull = sub.practicalFull ?? 0;
      return {
        ...sub,
        subjectCode: sub.subjectCode || official.code,
        subject: official.name,
        fullMarks,
        passMarks,
        writtenFull,
        oralFull,
        practicalFull,
      };
    });
  }, [record]);

  const showWrittenCol = enrichedSubjects.some((s) => s.writtenFull > 0 && (s.oralFull > 0 || s.practicalFull > 0));
  const showOralCol = enrichedSubjects.some((s) => s.oralFull > 0);
  const showPracticalCol = enrichedSubjects.some((s) => s.practicalFull > 0);

  const logoSrc = resolveSchoolLogoUrl(record?.schoolLogoUrl);
  const cleanAddress =
    stripRangpurFromAddress(record?.address) || 'Council Bazar, Ranishankail, Thakurgaon';
  const schoolCode = record?.schoolCode || '491957';
  const emisCode = record?.emisCode || '0070240143';
  const estdYear = record?.establishedYear || '2024';

  const content = loading ? (
    <div
      className="flex flex-col items-center justify-center gap-3 p-12"
      onClick={(e) => e.stopPropagation()}
    >
      <Loader2
        className={`w-10 h-10 animate-spin ${isStandalone ? 'text-[#0B3B8C]' : 'text-white'}`}
        aria-label="Loading verified marksheet"
      />
      <p className={`text-sm font-bold ${isStandalone ? 'text-[#334155]' : 'text-white'}`}>
        {tx(viewLang, 'Verifying Official Marksheet...', 'অফিসিয়াল নম্বরপত্র যাচাই করা হচ্ছে...')}
      </p>
    </div>
  ) : error || !record ? (
    <div
      className="bg-[#FFFFFF] rounded-2xl border border-[#FECDD3] px-6 py-7 text-center shadow-lg max-w-md mx-4"
      onClick={(e) => e.stopPropagation()}
    >
      <AlertTriangle className="w-10 h-10 text-[#E41E3F] mx-auto mb-3" />
      <p className="text-sm sm:text-base font-bold text-[#0F172A] leading-relaxed">
        {INVALID_QR_MESSAGE}
      </p>
      {onClose && !isStandalone && (
        <button
          type="button"
          onClick={onClose}
          className="mt-4 min-h-[40px] px-5 rounded-xl bg-[#0B3B8C] text-white text-xs font-bold"
        >
          {tx(viewLang, 'Close', 'বন্ধ করুন')}
        </button>
      )}
    </div>
  ) : (
    <div
      className="w-full max-w-[900px] mx-auto space-y-3"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Action & Verification Toolbar */}
      <div className="no-print bg-[#FFFFFF] rounded-2xl border border-[#CBD5E1] shadow-md px-3.5 py-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#ECFDF5] border border-[#10B981] text-[#047857] text-xs font-extrabold tracking-wide">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            VERIFIED OFFICIAL COPY
          </span>
          <div className="inline-flex rounded-lg bg-[#F1F5F9] p-0.5 border border-[#CBD5E1]">
            <button
              type="button"
              onClick={() => setViewLang('en')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                viewLang === 'en' ? 'bg-[#0B3B8C] text-white' : 'text-[#475569]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setViewLang('bn')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                viewLang === 'bn' ? 'bg-[#0B3B8C] text-white' : 'text-[#475569]'
              }`}
            >
              বাংলা
            </button>
          </div>
          {onClose && !isStandalone && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="sm:hidden w-9 h-9 rounded-lg bg-[#F1F5F9] text-[#0F172A] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloadingPng}
            onClick={(e) => void handleDownloadPng(e)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-[#047857] hover:bg-[#065F46] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            {downloadingPng ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <ImageIcon className="w-4 h-4 shrink-0" />
            )}
            <span>
              {downloadingPng
                ? tx(viewLang, 'Capturing PNG...', 'PNG তৈরি হচ্ছে...')
                : tx(viewLang, 'Download Marksheet Image (PNG)', 'মার্কশিট ছবি ডাউনলোড (PNG)')}
            </span>
          </button>

          <button
            type="button"
            disabled={downloadingPdf}
            onClick={(e) => void handleDownloadPdf(e)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-[#0B3B8C] hover:bg-[#082E6F] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <FileText className="w-4 h-4 shrink-0" />
            )}
            <span>
              {downloadingPdf
                ? tx(viewLang, 'Building PDF...', 'PDF তৈরি হচ্ছে...')
                : tx(viewLang, 'Download PDF (A4)', 'PDF ডাউনলোড (A4)')}
            </span>
          </button>

          <button
            type="button"
            disabled={sharingPdf || downloadingPdf}
            onClick={(e) => void handleSharePdf(e)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            {sharingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Share2 className="w-4 h-4 shrink-0" />
            )}
            <span>
              {sharingPdf
                ? tx(viewLang, 'Preparing...', 'প্রস্তুত হচ্ছে...')
                : tx(viewLang, 'Share / Open PDF', 'PDF শেয়ার / খুলুন')}
            </span>
          </button>

          {onClose && !isStandalone && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="hidden sm:inline-flex w-10 h-10 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {actionMessage && (
        <div className="no-print bg-[#ECFDF5] border border-[#10B981] text-[#065F46] rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {/* Horizontal scroll container on small phones so the full A4 replica preserves exact official layout */}
      <div className="overflow-x-auto pb-2 rounded-2xl">
        {/* Official Full-Page Marksheet Replica (Strict Hex Colors for 100% Crisp html2canvas Capture) */}
        <div
          ref={sheetRef}
          data-verified-marksheet-root="true"
          className="relative bg-[#FFFFFF] text-[#050505] min-w-[760px] max-w-[880px] mx-auto p-3 sm:p-4 shadow-xl border-2 border-[#0B3B8C]"
        >
          {/* Inner Gold/Navy Frame */}
          <div className="relative border border-[#D4A017] p-5 sm:p-6 space-y-5 overflow-hidden bg-[#FFFFFF]">
            {/* Subtle Diagonal Green "VERIFIED OFFICIAL COPY" Watermark Stamp */}
            <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden">
              <div className="-rotate-24 border-[5px] border-[#059669]/25 rounded-2xl px-8 py-4 text-center bg-[#ECFDF5]/20">
                <p className="text-3xl sm:text-4xl font-black tracking-[0.18em] text-[#059669]/25 leading-none">
                  VERIFIED OFFICIAL COPY
                </p>
                <p className="text-xs font-extrabold tracking-[0.22em] text-[#047857]/25 mt-1.5 uppercase">
                  COUNCIL COLLEGIATE SCHOOL AND COLLEGE
                </p>
                <p className="text-[10px] font-bold font-mono-num tracking-[0.14em] text-[#047857]/25 mt-1">
                  ID: {record.id}
                </p>
              </div>
            </div>

            {/* Header Block */}
            <div className="relative z-20 border-b-2 border-[#0B3B8C] pb-4">
              {/* Top Green Official Verification Strip */}
              <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#E2E8F0] text-[11px]">
                <span className="font-mono-num font-bold text-[#0B3B8C]">
                  School Code: {schoolCode} | EMIS Code: {emisCode}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#ECFDF5] border border-[#10B981] text-[#047857] text-[10px] font-extrabold tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  VERIFIED OFFICIAL COPY
                </span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-[72px] h-[72px] rounded-full bg-[#FFFFFF] p-0.5 border-2 border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                    <img
                      src={logoSrc}
                      alt={record.schoolName || 'Council Collegiate School and College'}
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-contain"
                    />
                  </span>
                  <div className="min-w-0">
                    <h1 className="text-lg sm:text-xl font-extrabold text-[#0B3B8C] leading-tight">
                      {viewLang === 'bn'
                        ? record.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
                        : record.schoolName || 'Council Collegiate School and College'}
                    </h1>
                    <p className="text-xs font-semibold text-[#334155] leading-snug mt-0.5">
                      {viewLang === 'bn'
                        ? record.schoolName || 'Council Collegiate School and College'
                        : record.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'}
                    </p>
                    <p className="text-[11px] font-medium text-[#475569] leading-snug mt-0.5">
                      {cleanAddress} · ESTD-{estdYear}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="inline-block px-3 py-1 rounded bg-[#0B3B8C] text-[#FFFFFF] text-xs font-extrabold tracking-wide">
                    {tx(viewLang, 'ACADEMIC TRANSCRIPT', 'একাডেমিক ট্রান্সক্রিপ্ট')}
                  </span>
                  <p className="text-xs font-extrabold text-[#050505] mt-1.5">
                    {localizeExamName(record.examName, viewLang)}
                  </p>
                  <p className="text-[11px] font-mono-num font-semibold text-[#475569]">
                    {tx(viewLang, 'Session:', 'শিক্ষাবর্ষ:')}{' '}
                    {fmtDigits(record.session || '2026', viewLang)}
                  </p>
                </div>
              </div>
            </div>

            {/* Student Information (Left, Bilingual + Photo) + Official Grading Scale Table (Right) */}
            <div className="relative z-20 grid grid-cols-12 gap-4 items-stretch">
              <div className="col-span-8 flex items-start justify-between gap-4 bg-[#F8FAFC] border border-[#CBD5E1] p-4 rounded-xl">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs flex-1 min-w-0">
                  <div className="col-span-2">
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, "Student's Name (English / বাংলা)", 'শিক্ষার্থীর নাম (বাংলা / English)')}
                    </span>
                    <p className="font-extrabold text-[#050505] text-sm leading-snug">
                      {record.studentName || '—'}
                    </p>
                    {record.studentNameBn && (
                      <p className="font-bold text-[#1E293B] text-xs leading-snug">
                        {record.studentNameBn}
                      </p>
                    )}
                  </div>

                  <div>
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, "Father's Name", 'পিতার নাম')}
                    </span>
                    <p className="font-bold text-[#050505] leading-snug">
                      {record.fatherName || record.fatherNameBn || '—'}
                    </p>
                    {record.fatherName && record.fatherNameBn && (
                      <p className="text-[11px] font-medium text-[#475569]">
                        {record.fatherNameBn}
                      </p>
                    )}
                  </div>

                  <div>
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, "Mother's Name", 'মাতার নাম')}
                    </span>
                    <p className="font-bold text-[#050505] leading-snug">
                      {record.motherName || record.motherNameBn || '—'}
                    </p>
                    {record.motherName && record.motherNameBn && (
                      <p className="text-[11px] font-medium text-[#475569]">
                        {record.motherNameBn}
                      </p>
                    )}
                  </div>

                  <div>
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, 'Class & Section', 'শ্রেণি ও শাখা')}
                    </span>
                    <p className="font-extrabold text-[#050505]">
                      {localizeClassName(record.className, viewLang)} ({record.section || 'A'})
                    </p>
                  </div>

                  <div>
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, 'Roll Number', 'রোল নম্বর')}
                    </span>
                    <p className="font-extrabold font-mono-num text-[#0B3B8C]">
                      {fmtDigits(record.rollNumber || '—', viewLang)}
                    </p>
                  </div>

                  <div>
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, 'Final Result (GPA)', 'চূড়ান্ত ফলাফল (জিপিএ)')}
                    </span>
                    <p
                      className={`font-extrabold font-mono-num ${
                        record.letterGrade === 'F' ? 'text-[#E41E3F]' : 'text-[#047857]'
                      }`}
                    >
                      {tx(viewLang, 'GPA', 'জিপিএ')}{' '}
                      {fmtDigits(Number(record.gpa || 0).toFixed(2), viewLang)} ({record.letterGrade})
                    </p>
                  </div>

                  <div>
                    <span className="text-[#64748B] text-[11px] block">
                      {tx(viewLang, 'Merit Position', 'মেধাক্রম')}
                    </span>
                    <p className="font-extrabold font-mono-num text-[#0B3B8C]">
                      {record.meritRank
                        ? `${formatOrdinalRank(record.meritRank, viewLang)}${
                            record.classTotalStudents
                              ? ` (${tx(viewLang, 'of', 'মোট')} ${fmtDigits(record.classTotalStudents, viewLang)})`
                              : ''
                          }`
                        : '—'}
                    </p>
                  </div>
                </div>

                {/* Passport-Style Student Photo Frame */}
                <div className="w-[88px] h-[108px] rounded-lg border-2 border-[#0B3B8C] bg-[#FFFFFF] p-0.5 overflow-hidden shrink-0 flex items-center justify-center">
                  {record.studentAvatarUrl ? (
                    <img
                      src={record.studentAvatarUrl}
                      alt={record.studentName}
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top rounded-[4px]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-[4px] bg-[#F1F5F9] flex flex-col items-center justify-center text-[#94A3B8]">
                      <User className="w-7 h-7" />
                      <span className="text-[9px] font-bold uppercase tracking-wide mt-0.5">
                        {tx(viewLang, 'Photo', 'ছবি')}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Official Grading Scale Table */}
              <div className="col-span-4 rounded-xl border border-[#0B3B8C] overflow-hidden bg-[#FFFFFF] flex flex-col">
                <div className="bg-[#0B3B8C] text-[#FFFFFF] text-[11px] font-extrabold tracking-wide text-center py-1.5">
                  {tx(viewLang, 'GRADING SCALE', 'গ্রেডিং স্কেল')}
                </div>
                <table className="w-full text-[11px] border-collapse flex-1">
                  <thead>
                    <tr className="bg-[#EFF6FF] text-[#0B3B8C] font-bold">
                      <th className="border-b border-r border-[#CBD5E1] py-1 px-1.5 text-center">
                        {tx(viewLang, 'Grade', 'গ্রেড')}
                      </th>
                      <th className="border-b border-r border-[#CBD5E1] py-1 px-1.5 text-center">
                        {tx(viewLang, 'Marks %', 'নম্বর %')}
                      </th>
                      <th className="border-b border-[#CBD5E1] py-1 px-1.5 text-center">
                        {tx(viewLang, 'GPA', 'জিপিএ')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {gradeScaleRows.map((row, idx) => (
                      <tr key={row.grade} className={idx % 2 === 0 ? 'bg-[#FFFFFF]' : 'bg-[#F8FAFC]'}>
                        <td
                          className={`border-b border-r border-[#E2E8F0] py-0.5 px-1.5 text-center font-bold ${
                            row.grade === 'F' ? 'text-[#E41E3F]' : 'text-[#050505]'
                          }`}
                        >
                          {row.grade}
                        </td>
                        <td className="border-b border-r border-[#E2E8F0] py-0.5 px-1.5 text-center font-mono-num text-[#334155]">
                          {fmtDigits(row.minPercent, viewLang)}–{fmtDigits(row.maxPercent, viewLang)}%
                        </td>
                        <td className="border-b border-[#E2E8F0] py-0.5 px-1.5 text-center font-mono-num font-bold text-[#0B3B8C]">
                          {fmtDigits(row.gpa.toFixed(2), viewLang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Subject-wise Marks Table */}
            <div className="relative z-20">
              <table className="w-full text-xs border-collapse border border-[#94A3B8]">
                <thead>
                  <tr className="bg-[#EFF6FF] text-[#0B3B8C] text-left font-extrabold">
                    <th className="border border-[#94A3B8] px-3 py-2">
                      {tx(viewLang, 'Subject (Code & Name)', 'বিষয় (কোড ও নাম)')}
                    </th>
                    <th className="border border-[#94A3B8] px-2 py-2 text-center">
                      {tx(viewLang, 'Full', 'পূর্ণমান')}
                    </th>
                    <th className="border border-[#94A3B8] px-2 py-2 text-center">
                      {tx(viewLang, 'Pass', 'পাশ')}
                    </th>
                    {showWrittenCol && (
                      <th className="border border-[#94A3B8] px-2 py-2 text-center">
                        {tx(viewLang, 'Written', 'লিখিত')}
                      </th>
                    )}
                    {showOralCol && (
                      <th className="border border-[#94A3B8] px-2 py-2 text-center">
                        {tx(viewLang, 'Oral', 'মৌখিক')}
                      </th>
                    )}
                    {showPracticalCol && (
                      <th className="border border-[#94A3B8] px-2 py-2 text-center">
                        {tx(viewLang, 'Practical', 'ব্যবহারিক')}
                      </th>
                    )}
                    <th className="border border-[#94A3B8] px-2 py-2 text-center">
                      {tx(viewLang, 'Obtained', 'প্রাপ্ত')}
                    </th>
                    <th className="border border-[#94A3B8] px-2 py-2 text-center">
                      {tx(viewLang, 'Grade', 'গ্রেড')}
                    </th>
                    <th className="border border-[#94A3B8] px-2 py-2 text-center">
                      {tx(viewLang, 'GP', 'জিপি')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {enrichedSubjects.map((sub, idx) => (
                    <tr key={idx} className={idx % 2 === 0 ? 'bg-[#FFFFFF]' : 'bg-[#F8FAFC]'}>
                      <td className="border border-[#CBD5E1] px-3 py-2 font-bold text-[#050505]">
                        {formatSubjectLabel(sub.subject, sub.subjectCode)}
                      </td>
                      <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#334155]">
                        {fmtDigits(sub.fullMarks, viewLang)}
                      </td>
                      <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#334155]">
                        {fmtDigits(sub.passMarks, viewLang)}
                      </td>
                      {showWrittenCol && (
                        <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#050505]">
                          {sub.writtenFull > 0
                            ? `${fmtDigits(sub.writtenMarks ?? sub.obtainedMarks, viewLang)}/${fmtDigits(sub.writtenFull, viewLang)}`
                            : '—'}
                        </td>
                      )}
                      {showOralCol && (
                        <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#050505]">
                          {sub.oralFull > 0
                            ? `${fmtDigits(sub.oralMarks ?? 0, viewLang)}/${fmtDigits(sub.oralFull, viewLang)}`
                            : '—'}
                        </td>
                      )}
                      {showPracticalCol && (
                        <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#050505]">
                          {sub.practicalFull > 0
                            ? `${fmtDigits(sub.practicalMarks ?? 0, viewLang)}/${fmtDigits(sub.practicalFull, viewLang)}`
                            : '—'}
                        </td>
                      )}
                      <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num font-extrabold text-[#050505]">
                        {fmtDigits(sub.obtainedMarks, viewLang)}
                      </td>
                      <td
                        className={`border border-[#CBD5E1] px-2 py-2 text-center font-extrabold ${
                          sub.grade === 'F' ? 'text-[#E41E3F]' : 'text-[#047857]'
                        }`}
                      >
                        {sub.grade}
                      </td>
                      <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num font-bold text-[#0B3B8C]">
                        {fmtDigits(Number(sub.gpa || 0).toFixed(2), viewLang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#EFF6FF] font-extrabold text-[#050505]">
                    <td className="border border-[#94A3B8] px-3 py-2.5">
                      {tx(viewLang, 'Grand Total', 'সর্বমোট')}
                    </td>
                    <td className="border border-[#94A3B8] px-2 py-2.5 text-center font-mono-num">
                      {fmtDigits(record.totalMarks, viewLang)}
                    </td>
                    <td className="border border-[#94A3B8] px-2 py-2.5 text-center">—</td>
                    {showWrittenCol && (
                      <td className="border border-[#94A3B8] px-2 py-2.5 text-center">—</td>
                    )}
                    {showOralCol && (
                      <td className="border border-[#94A3B8] px-2 py-2.5 text-center">—</td>
                    )}
                    {showPracticalCol && (
                      <td className="border border-[#94A3B8] px-2 py-2.5 text-center">—</td>
                    )}
                    <td className="border border-[#94A3B8] px-2 py-2.5 text-center font-mono-num text-[#0B3B8C]">
                      {fmtDigits(record.obtainedTotal, viewLang)}
                    </td>
                    <td
                      className={`border border-[#94A3B8] px-2 py-2.5 text-center ${
                        record.letterGrade === 'F' ? 'text-[#E41E3F]' : 'text-[#047857]'
                      }`}
                    >
                      {record.letterGrade}
                    </td>
                    <td className="border border-[#94A3B8] px-2 py-2.5 text-center font-mono-num text-[#0B3B8C]">
                      {fmtDigits(Number(record.gpa || 0).toFixed(2), viewLang)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Footer: Class Teacher Signature (Left) — Verified QR Seal (Center) — Headteacher Signature (Right) */}
            <div className="relative z-20 pt-5 grid grid-cols-3 items-end gap-4 text-xs border-t border-[#CBD5E1]">
              {/* Left: Class Teacher Signature */}
              <div className="flex flex-col items-start text-center">
                <div className="w-44 border-b border-[#050505] h-11 flex items-end justify-center pb-1">
                  {record.classTeacherSignature ? (
                    <img
                      src={record.classTeacherSignature}
                      alt="Class Teacher Signature"
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      className="max-h-10 object-contain"
                    />
                  ) : record.classTeacherName || record.classTeacherNameBn ? (
                    <span className="italic text-[#0B3B8C] text-xs font-semibold">
                      {viewLang === 'bn'
                        ? record.classTeacherNameBn || record.classTeacherName
                        : record.classTeacherName || record.classTeacherNameBn}
                    </span>
                  ) : null}
                </div>
                <div className="w-44 text-center mt-1">
                  {(record.classTeacherName || record.classTeacherNameBn) && (
                    <p className="font-bold text-[#050505] leading-tight">
                      {viewLang === 'bn'
                        ? record.classTeacherNameBn || record.classTeacherName
                        : record.classTeacherName || record.classTeacherNameBn}
                    </p>
                  )}
                  <p className="font-semibold text-[#475569]">
                    {tx(viewLang, 'Class Teacher', 'শ্রেণি শিক্ষক')}
                  </p>
                </div>
              </div>

              {/* Center: Authentic Verified QR Seal */}
              <div className="flex justify-center">
                <div className="flex flex-col items-center text-center bg-[#ECFDF5] border border-[#10B981] rounded-xl px-3.5 py-2">
                  <span className="inline-flex items-center gap-1 text-[#047857] text-[10px] font-extrabold tracking-wide mb-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    VERIFIED OFFICIAL COPY
                  </span>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="Verified Marksheet QR Code"
                      className="w-[74px] h-[74px] rounded border border-[#CBD5E1] bg-[#FFFFFF] p-0.5"
                    />
                  )}
                  <p className="text-[9px] font-mono-num font-semibold text-[#065F46] mt-1">
                    {record.issuedAt ? `${formatDateDMY(record.issuedAt, viewLang)} · ` : ''}
                    ID: {record.id.slice(0, 14)}
                  </p>
                </div>
              </div>

              {/* Right: Headteacher Signature */}
              <div className="flex flex-col items-end text-center">
                <div className="w-44 border-b border-[#050505] h-11 flex items-end justify-center pb-1">
                  {record.headteacherSignature ? (
                    <img
                      src={record.headteacherSignature}
                      alt="Headteacher Signature"
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      className="max-h-10 object-contain"
                    />
                  ) : (
                    <span className="italic text-[#0B3B8C] text-xs font-semibold">
                      {viewLang === 'bn'
                        ? record.headteacherNameBn || record.headteacherName || 'প্রধান শিক্ষক'
                        : record.headteacherName || record.headteacherNameBn || 'Headteacher'}
                    </span>
                  )}
                </div>
                <div className="w-44 text-center mt-1">
                  <p className="font-bold text-[#050505] leading-tight">
                    {viewLang === 'bn'
                      ? record.headteacherNameBn || record.headteacherName || 'প্রধান শিক্ষক'
                      : record.headteacherName || record.headteacherNameBn || 'Headteacher'}
                  </p>
                  <p className="font-semibold text-[#475569]">
                    {tx(viewLang, 'Headteacher', 'প্রধান শিক্ষক')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-screen w-full bg-[#F1F5F9] overflow-y-auto [-webkit-overflow-scrolling:touch] py-4 px-2 sm:px-4 pb-[96px]">
        {content}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0F172A]/90 overflow-y-auto [-webkit-overflow-scrolling:touch] overscroll-y-contain flex items-start justify-center p-2 sm:p-5 pb-[120px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-[920px] my-2 sm:my-4">{content}</div>
    </div>
  );
};
