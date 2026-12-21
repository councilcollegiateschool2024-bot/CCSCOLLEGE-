import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { tx, type AppLang } from '../lib/i18n';
import {
  buildMarksheetRecordFromLocalQuery,
  buildMarksheetVerifyUrl,
  renderMarksheetToPngDataUrl,
  type MarksheetVerifyQuery,
} from '../lib/marksheetImage';
import {
  getLocalProfileMediaSync,
  getLocalResultsSync,
  getLocalSchoolSettingsSync,
  getLocalSchoolSnapshotSync,
  getProfileMediaEntryForId,
} from '../lib/markSystemStorage';
import {
  formatDateDMY,
  formatOrdinalRank,
  normalizeOfficialSchoolAddress,
  resolveActiveMarksheetSubjects,
  resolveSchoolLogoUrl,
  sanitizeHeadteacherName,
  sanitizeHeadteacherNameBn,
} from '../lib/utils';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadMarksheetPdfFromElement,
} from '../lib/universalDownload';
import { buildMarksheetPrintUrl } from '../lib/printDocRoute';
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
  eiin: '',
  schoolCode: '491957',
  emisCode: '0070240143',
  academicSession: String(new Date().getFullYear()),
  defaultMonthlyFee: 500,
  defaultExamFee: 300,
  schoolLat: 25.885,
  schoolLng: 88.248,
  geofenceRadiusMeters: 100,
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
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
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
              eiin: '',
              schoolCode: String(d.schoolCode || '491957'),
              emisCode: String(d.emisCode || '0070240143'),
              establishedYear: String(d.establishedYear || '2024'),
              address: normalizeOfficialSchoolAddress(String(d.address || '')),
              schoolLogoUrl: resolveSchoolLogoUrl(String(d.schoolLogoUrl || '')),
              headteacherName: sanitizeHeadteacherName(String(d.headteacherName || '')),
              headteacherNameBn: sanitizeHeadteacherNameBn(String(d.headteacherNameBn || '')),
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

  const handleDownloadPdf = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!record || downloadingPdf) return;
    setDownloadingPdf(true);
    setActionMessage('');
    try {
      const externalPrintUrl = buildMarksheetPrintUrl(record, {
        studentId: record.studentId,
        exam: record.examName,
        year: record.session,
        rid: record.id,
      });
      const outcome = await downloadMarksheetPdfFromElement({
        element: sheetRef.current,
        studentName: record.studentName,
        roll: record.rollNumber,
        externalPrintUrl,
        fallbackImageBuilder: () => renderMarksheetToPngDataUrl(record, 'en'),
      });
      if (outcome !== 'cancelled') {
        setActionMessage(
          outcome === 'shared'
            ? tx(viewLang, 'Marksheet PDF saved & ready to open/share ✓', 'মার্কশিট PDF সংরক্ষিত হয়েছে ও খোলার জন্য প্রস্তুত ✓')
            : tx(viewLang, 'Marksheet PDF downloaded ✓', 'মার্কশিট PDF ডাউনলোড হয়েছে ✓')
        );
      }
    } catch (err) {
      console.error('Marksheet verify download error:', err);
      const exactMessage = err instanceof Error && err.message ? err.message : String(err || 'Unknown error');
      setActionMessage(`Download error: ${exactMessage}`);
    } finally {
      setDownloadingPdf(false);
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

  const { rows: resolvedSubjectRows, totalFullMarks } = useMemo(() => {
    if (!record) return { rows: [], totalFullMarks: 0 };
    let localMarkSystem: SchoolSettings['markSystem'] | undefined;
    try {
      localMarkSystem = getLocalSchoolSettingsSync()?.markSystem;
    } catch {
      localMarkSystem = undefined;
    }
    return resolveActiveMarksheetSubjects({
      className: record.className,
      subjects: record.subjects,
      markSystem: localMarkSystem,
    });
  }, [record]);

  const logoSrc = resolveSchoolLogoUrl(record?.schoolLogoUrl);
  const schoolCode = record?.schoolCode || '491957';
  const rawEmis = String(record?.emisCode || '').trim();
  const emisCode = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  const estdYear = record?.establishedYear || '2024';
  const sessionYear = String(record?.session || '2026').trim() || '2026';
  const examDisplayTitle = useMemo(() => {
    const raw = String(record?.examName || '').trim();
    const escapedYear = sessionYear.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cleaned = raw.replace(new RegExp(`\\s*${escapedYear}\\s*`, 'g'), ' ').replace(/\s+/g, ' ').trim();
    return cleaned || `Examination ${sessionYear}`;
  }, [record?.examName, sessionYear]);

  const resolvedStudentPhoto = useMemo(() => {
    if (!record) return '';
    const recAny = record as unknown as Record<string, unknown>;
    const direct = String(
      record.studentAvatarUrl ||
        recAny.photo ||
        recAny.photoUrl ||
        recAny.image ||
        recAny.avatar ||
        ''
    ).trim();
    if (direct) return direct;

    try {
      const snap = getLocalSchoolSnapshotSync();
      const matchedStudent = (snap?.students || []).find(
        (s) =>
          (record.studentId && s.id === record.studentId) ||
          (s.className.trim().toLowerCase() === record.className.trim().toLowerCase() &&
            String(s.rollNumber).trim() === String(record.rollNumber).trim())
      );
      if (matchedStudent?.photoDataUrl || matchedStudent?.avatarUrl) {
        return matchedStudent.photoDataUrl || matchedStudent.avatarUrl || '';
      }
      const mediaMap = getLocalProfileMediaSync();
      const recEntry = getProfileMediaEntryForId(mediaMap, record.studentId);
      if (recEntry?.photoDataUrl || recEntry?.avatarUrl) {
        return recEntry.photoDataUrl || recEntry.avatarUrl || '';
      }
      const stuEntry = getProfileMediaEntryForId(mediaMap, matchedStudent?.id);
      if (stuEntry?.photoDataUrl || stuEntry?.avatarUrl) {
        return stuEntry.photoDataUrl || stuEntry.avatarUrl || '';
      }
      const targetStudentId = matchedStudent?.id || record.studentId || '';
      const expectedStuUid = targetStudentId
        ? `usr_stu_${String(targetStudentId).replace(/[^a-zA-Z0-9_-]/g, '_')}`
        : '';
      const matchedUser = targetStudentId
        ? (snap?.users || []).find(
            (u) =>
              u.role === 'student' &&
              ((u.linkedStudentId && u.linkedStudentId === targetStudentId) ||
                (expectedStuUid && (u.uid === expectedStuUid || u.id === expectedStuUid)))
          )
        : undefined;
      if (matchedUser?.photoDataUrl || matchedUser?.avatarUrl) {
        return matchedUser.photoDataUrl || matchedUser.avatarUrl || '';
      }
      const usrEntry = getProfileMediaEntryForId(mediaMap, matchedUser?.uid);
      if (usrEntry?.photoDataUrl || usrEntry?.avatarUrl) {
        return usrEntry.photoDataUrl || usrEntry.avatarUrl || '';
      }
    } catch {
      // ignore local storage lookup issues
    }
    return '';
  }, [record]);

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
            disabled={downloadingPdf}
            onClick={(e) => void handleDownloadPdf(e)}
            className="flex-1 sm:flex-none min-h-[40px] px-4 rounded-xl bg-[#0B3B8C] hover:bg-[#082E6F] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Download className="w-4 h-4 shrink-0" />
            )}
            <span>
              {downloadingPdf
                ? tx(viewLang, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                : tx(viewLang, 'Download Marksheet (PDF)', 'মার্কশিট ডাউনলোড (PDF)')}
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

      {/* Horizontal scroll container on small phones so the full A4 replica preserves exact 794px official layout */}
      <div className="w-full overflow-x-auto pb-2 rounded-2xl">
        {/* Official Full-Page Marksheet Replica (Fixed 794px A4 Portrait + Formal 6-Column Layout) */}
        <div
          ref={sheetRef}
          data-verified-marksheet-root="true"
          data-marksheet-page="true"
          className="pdf-export-root pdf-crisp-print-root relative bg-[#FFFFFF] text-[#000000] w-[794px] min-w-[794px] mx-auto p-5 box-border shadow-xl"
          style={{
            WebkitFontSmoothing: 'antialiased',
            MozOsxFontSmoothing: 'grayscale',
            textRendering: 'geometricPrecision',
          }}
        >
          {/* Outer Navy & Inner Gold Frame */}
          <div className="relative border-[2.5px] border-[#1B365D] p-[3px] bg-[#FFFFFF]">
          <div
            data-keep-overflow-hidden="true"
            className="relative border border-[#C59B27] px-4 py-3.5 space-y-2.5 overflow-hidden bg-[#FFFFFF]"
          >
            {/* Subtle Centered Institutional Logo Watermark */}
            <img
              src={
                resolveSchoolLogoUrl(record.schoolLogoUrl) || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL
              }
              alt=""
              aria-hidden="true"
              data-pdf-logo="true"
              data-pdf-watermark="true"
              crossOrigin="anonymous"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
              }}
              style={{
                position: 'absolute',
                top: '54%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: '280px',
                height: '280px',
                objectFit: 'contain',
                opacity: 0.07,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            />

            {/* Subtle Diagonal Green "VERIFIED OFFICIAL COPY" Watermark Stamp */}
            <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden">
              <div className="-rotate-24 border-[4px] border-[#059669]/15 rounded-2xl px-8 py-4 text-center bg-[#ECFDF5]/10">
                <p className="text-3xl sm:text-4xl font-black tracking-[0.18em] text-[#059669]/15 leading-none">
                  VERIFIED OFFICIAL COPY
                </p>
                <p className="text-xs font-extrabold tracking-[0.22em] text-[#047857]/15 mt-1.5 uppercase">
                  COUNCIL COLLEGIATE SCHOOL AND COLLEGE
                </p>
                <p className="text-[10px] font-bold font-mono-num tracking-[0.14em] text-[#047857]/15 mt-1">
                  ID: {record.id}
                </p>
              </div>
            </div>

            {(() => {
              const isPassed = record.letterGrade !== 'F';
              const effectiveTotalMarks =
                totalFullMarks > 0 ? totalFullMarks : Math.max(0, Number(record.totalMarks || 0));
              const meritLabel = record.meritRank
                ? `${formatOrdinalRank(record.meritRank, 'en')}${
                    record.classTotalStudents ? ` (of ${record.classTotalStudents})` : ''
                  }`
                : '—';
              const compactRow = resolvedSubjectRows.length > 8;
              const ctDisplayName = record.classTeacherName || record.classTeacherNameBn || '';
              const htDisplayName = record.headteacherName || 'Md. Sohel Rana';
              const studentInfoRows: Array<{
                label: string;
                value: string;
                bold?: boolean;
                accent?: boolean;
              }> = [
                { label: 'Student Name', value: record.studentName || '—', bold: true },
                { label: "Father's Name", value: record.fatherName || '—' },
                { label: "Mother's Name", value: record.motherName || '—' },
                {
                  label: 'Class',
                  value: `${record.className} (${record.section || 'A'})`,
                  bold: true,
                },
                { label: 'Roll No.', value: String(record.rollNumber || '—'), bold: true },
                { label: 'Session', value: sessionYear },
                { label: 'Examination', value: examDisplayTitle, bold: true, accent: true },
                { label: 'Merit Position', value: meritLabel, bold: true, accent: true },
              ];

              return (
                <>
                  {/* 1. Official Top Header */}
                  <div className="relative z-20 pb-2.5 border-b-2 border-[#1B365D]">
                    <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[#000000] text-[11px]">
                      <span className="font-mono-num font-extrabold text-[#000000]">
                        School Code: {schoolCode}
                      </span>
                      <div
                        style={{
                          display: 'table',
                          height: '20px',
                          backgroundColor: '#ECFDF5',
                          border: '1px solid #047857',
                          borderRadius: '4px',
                        }}
                      >
                        <div
                          data-pdf-table-cell-badge="true"
                          style={{
                            display: 'table-cell',
                            verticalAlign: 'middle',
                            textAlign: 'center',
                            height: '20px',
                            lineHeight: 1.1,
                            paddingTop: '2px',
                            paddingBottom: '6px',
                            paddingLeft: '10px',
                            paddingRight: '10px',
                            color: '#047857',
                            fontSize: '9.5px',
                            fontWeight: 800,
                            letterSpacing: '0.06em',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <ShieldCheck
                            className="w-3 h-3"
                            style={{
                              display: 'inline-block',
                              verticalAlign: 'middle',
                              marginRight: '4px',
                              marginTop: '-2px',
                            }}
                          />
                          VERIFIED OFFICIAL COPY
                        </div>
                      </div>
                      <span className="font-mono-num font-extrabold text-[#000000]">
                        EMIS Code: {emisCode}
                      </span>
                    </div>

                    <div className="grid grid-cols-[68px_1fr_68px] items-center gap-2">
                      <div className="flex items-center justify-start">
                        <img
                          src={logoSrc || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL}
                          alt={record.schoolName || 'Council Collegiate School and College'}
                          data-pdf-logo="true"
                          crossOrigin="anonymous"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                          }}
                          className="w-[60px] h-[60px] object-contain shrink-0"
                        />
                      </div>

                      <div className="text-center min-w-0">
                        <h1 className="text-[19px] font-black text-[#1B365D] uppercase leading-tight tracking-wide">
                          {String(
                            record.schoolName || 'COUNCIL COLLEGIATE SCHOOL AND COLLEGE'
                          ).toUpperCase()}
                        </h1>
                        <p className="text-[11.5px] font-bold text-[#000000] mt-0.5 leading-snug">
                          Council Bazar, Ranishankail, Thakurgaon | ESTD-{estdYear}
                        </p>
                      </div>

                      <div aria-hidden="true" />
                    </div>

                    <div className="mt-2 text-center">
                      <div
                        style={{
                          display: 'table',
                          margin: '0 auto',
                          height: '30px',
                          backgroundColor: '#1B365D',
                          border: '1px solid #C59B27',
                          borderRadius: '4px',
                        }}
                      >
                        <div
                          data-pdf-table-cell-badge="true"
                          data-marksheet-transcript-badge="true"
                          style={{
                            display: 'table-cell',
                            verticalAlign: 'middle',
                            textAlign: 'center',
                            height: '30px',
                            lineHeight: 1.1,
                            paddingTop: '2px',
                            paddingBottom: '6px',
                            paddingLeft: '24px',
                            paddingRight: '24px',
                            color: '#FFFFFF',
                            fontSize: '12px',
                            fontWeight: 800,
                            letterSpacing: '0.14em',
                            textTransform: 'uppercase',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ACADEMIC TRANSCRIPT / PROGRESS REPORT
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 2. Student Information Grid (Borderless Colon-Aligned Table + Passport Photo) & Compact Grade Scale */}
                  <div className="relative z-20 grid grid-cols-[1fr_202px] gap-2.5 items-stretch">
                    <div className="bg-transparent border border-[#000000] rounded-md px-3 py-2 flex items-start justify-between gap-2.5">
                      <table
                        className="marksheet-info-table flex-1 min-w-0 border-collapse text-[11.5px]"
                        style={{ width: '100%', borderCollapse: 'collapse', border: 'none' }}
                      >
                        <tbody>
                          {studentInfoRows.map((row) => (
                            <tr key={row.label}>
                              <td
                                style={{
                                  width: '115px',
                                  minWidth: '115px',
                                  maxWidth: '115px',
                                  border: 'none',
                                  textAlign: 'left',
                                  verticalAlign: 'middle',
                                  paddingTop: '1px',
                                  paddingBottom: '3px',
                                  whiteSpace: 'nowrap',
                                  color: '#000000',
                                  fontWeight: 700,
                                }}
                              >
                                {row.label}
                              </td>
                              <td
                                className="marksheet-info-colon"
                                style={{
                                  width: '12px',
                                  minWidth: '12px',
                                  maxWidth: '12px',
                                  border: 'none',
                                  textAlign: 'center',
                                  verticalAlign: 'middle',
                                  paddingTop: '1px',
                                  paddingBottom: '3px',
                                  color: '#000000',
                                  fontWeight: 800,
                                }}
                              >
                                :
                              </td>
                              <td
                                style={{
                                  border: 'none',
                                  textAlign: 'left',
                                  verticalAlign: 'middle',
                                  paddingTop: '1px',
                                  paddingBottom: '3px',
                                  color: row.accent ? '#1B365D' : '#000000',
                                  fontWeight: row.bold ? 800 : 700,
                                  fontSize: row.label === 'Student Name' ? '12.5px' : '11.5px',
                                }}
                              >
                                {row.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {/* Passport Photo Box */}
                      <div
                        data-keep-overflow-hidden="true"
                        className="w-[74px] h-[90px] border-2 border-[#000000] rounded overflow-hidden bg-[#FFFFFF] flex items-center justify-center shrink-0 mt-0.5"
                      >
                        {resolvedStudentPhoto ? (
                          <img
                            src={resolvedStudentPhoto}
                            alt={record.studentName}
                            crossOrigin="anonymous"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-full h-full object-cover object-top"
                          />
                        ) : (
                          <div className="text-center text-[#000000] font-bold text-[9.5px] p-1 flex flex-col items-center justify-center">
                            <User className="w-5 h-5 mb-0.5" />
                            <span>PHOTO</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Compact Grading Scale */}
                    <div className="border border-[#000000] rounded-md overflow-hidden bg-[#FFFFFF] flex flex-col">
                      <div
                        style={{
                          display: 'table',
                          width: '100%',
                          height: '22px',
                          backgroundColor: '#1B365D',
                        }}
                      >
                        <div
                          data-pdf-table-cell-badge="true"
                          style={{
                            display: 'table-cell',
                            verticalAlign: 'middle',
                            textAlign: 'center',
                            height: '22px',
                            lineHeight: 1.1,
                            paddingTop: '2px',
                            paddingBottom: '6px',
                            color: '#FFFFFF',
                            fontSize: '10px',
                            fontWeight: 800,
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                          }}
                        >
                          Grading Scale
                        </div>
                      </div>
                      <table className="marksheet-grade-table w-full text-[10px] border-collapse flex-1">
                        <thead>
                          <tr className="bg-[#EFF6FF] text-[#000000] font-extrabold">
                            <th className="border border-[#000000] px-1 py-0.5 text-center">
                              Marks %
                            </th>
                            <th className="border border-[#000000] px-1 py-0.5 text-center">
                              Grade
                            </th>
                            <th className="border border-[#000000] px-1 py-0.5 text-center">
                              GP
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {gradeScaleRows.map((row, idx) => (
                            <tr
                              key={row.grade}
                              className={idx % 2 === 0 ? 'bg-[#FFFFFF]' : 'bg-[#F8FAFC]'}
                            >
                              <td className="border border-[#000000] px-1 py-0.5 text-center font-mono-num font-bold text-[#000000]">
                                {row.minPercent}-{row.maxPercent}
                              </td>
                              <td
                                className={`border border-[#000000] px-1 py-0.5 text-center font-extrabold ${
                                  row.grade === 'F' ? 'text-[#B91C1C]' : 'text-[#000000]'
                                }`}
                              >
                                {row.grade}
                              </td>
                              <td className="border border-[#000000] px-1 py-0.5 text-center font-mono-num font-extrabold text-[#000000]">
                                {row.gpa.toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 3. Formal 6-Column Marks Table (All Active Class Subjects | NO Written/Oral/Practical Columns) */}
                  <div className="relative z-20" style={{ position: 'relative', zIndex: 10 }}>
                    <table
                      className="marksheet-table w-full text-[12px] border-collapse border border-[#000000]"
                      style={{ backgroundColor: 'transparent' }}
                    >
                      <thead>
                        <tr className="bg-[#1B365D] text-[#FFFFFF] font-extrabold">
                          <th
                            className="border border-[#000000] px-2 text-center w-[44px]"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              backgroundColor: '#1B365D',
                              color: '#FFFFFF',
                            }}
                          >
                            SL
                          </th>
                          <th
                            className="marksheet-subject-cell border border-[#000000] px-3 text-left"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'left',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              backgroundColor: '#1B365D',
                              color: '#FFFFFF',
                            }}
                          >
                            Subject Name
                          </th>
                          <th
                            className="border border-[#000000] px-2 text-center w-[90px]"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              backgroundColor: '#1B365D',
                              color: '#FFFFFF',
                            }}
                          >
                            Full Marks
                          </th>
                          <th
                            className="border border-[#000000] px-2 text-center w-[112px]"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              backgroundColor: '#1B365D',
                              color: '#FFFFFF',
                            }}
                          >
                            Obtained Marks
                          </th>
                          <th
                            className="border border-[#000000] px-2 text-center w-[94px]"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              backgroundColor: '#1B365D',
                              color: '#FFFFFF',
                            }}
                          >
                            Letter Grade
                          </th>
                          <th
                            className="border border-[#000000] px-2 text-center w-[94px]"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              backgroundColor: '#1B365D',
                              color: '#FFFFFF',
                            }}
                          >
                            Grade Point
                          </th>
                        </tr>
                      </thead>
                      <tbody style={{ backgroundColor: 'transparent' }}>
                        {resolvedSubjectRows.map((sub, idx) => (
                          <tr
                            key={`${sub.subjectCode}-${sub.subject}-${idx}`}
                            style={{ backgroundColor: 'transparent' }}
                          >
                            <td
                              className={`border border-[#000000] px-2 ${
                                compactRow ? 'py-1' : 'py-1.5'
                              } text-center font-mono-num font-bold text-[#000000]`}
                              style={{ backgroundColor: 'transparent' }}
                            >
                              {idx + 1}
                            </td>
                            <td
                              className={`marksheet-subject-cell border border-[#000000] px-3 ${
                                compactRow ? 'py-1' : 'py-1.5'
                              } text-left font-bold text-[#000000]`}
                              style={{ textAlign: 'left', backgroundColor: 'transparent' }}
                            >
                              {sub.subject}
                            </td>
                            <td
                              className={`border border-[#000000] px-2 ${
                                compactRow ? 'py-1' : 'py-1.5'
                              } text-center font-mono-num font-bold text-[#000000]`}
                              style={{ backgroundColor: 'transparent' }}
                            >
                              {sub.fullMarks}
                            </td>
                            <td
                              className={`border border-[#000000] px-2 ${
                                compactRow ? 'py-1' : 'py-1.5'
                              } text-center font-mono-num font-extrabold text-[#000000]`}
                              style={{ backgroundColor: 'transparent' }}
                            >
                              {sub.isAttempted && sub.obtainedMarks !== null
                                ? sub.obtainedMarks
                                : '—'}
                            </td>
                            <td
                              className={`border border-[#000000] px-2 ${
                                compactRow ? 'py-1' : 'py-1.5'
                              } text-center font-extrabold ${
                                !sub.isAttempted
                                  ? 'text-[#000000]'
                                  : sub.grade === 'F'
                                    ? 'text-[#B91C1C]'
                                    : 'text-[#047857]'
                              }`}
                              style={{ backgroundColor: 'transparent' }}
                            >
                              {sub.isAttempted ? sub.grade : '—'}
                            </td>
                            <td
                              className={`border border-[#000000] px-2 ${
                                compactRow ? 'py-1' : 'py-1.5'
                              } text-center font-mono-num font-extrabold text-[#000000]`}
                              style={{ backgroundColor: 'transparent' }}
                            >
                              {sub.isAttempted && sub.gpa !== null ? sub.gpa.toFixed(2) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr
                          className="font-extrabold text-[#000000]"
                          style={{ backgroundColor: 'rgba(239, 246, 255, 0.72)' }}
                        >
                          <td
                            colSpan={2}
                            className="marksheet-subject-cell border border-[#000000] px-3 py-1.5 text-left text-[#000000]"
                            style={{ textAlign: 'left' }}
                          >
                            Grand Total
                          </td>
                          <td className="border border-[#000000] px-2 py-1.5 text-center font-mono-num text-[#000000]">
                            {effectiveTotalMarks}
                          </td>
                          <td className="border border-[#000000] px-2 py-1.5 text-center font-mono-num text-[#000000]">
                            {record.obtainedTotal}
                          </td>
                          <td
                            className={`border border-[#000000] px-2 py-1.5 text-center ${
                              isPassed ? 'text-[#047857]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {record.letterGrade}
                          </td>
                          <td className="border border-[#000000] px-2 py-1.5 text-center font-mono-num text-[#000000]">
                            {Number(record.gpa || 0).toFixed(2)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* 4. Academic Result Summary Strip */}
                  <div className="relative z-20 grid grid-cols-5 border border-[#000000] rounded-md overflow-hidden bg-[#F8FAFC] divide-x divide-[#000000] text-center">
                    <div className="px-2 pt-1.5 pb-2">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                        Total Marks
                      </span>
                      <span className="block text-[13px] font-black font-mono-num text-[#000000] mt-0.5 leading-tight">
                        {record.obtainedTotal} / {effectiveTotalMarks}
                      </span>
                    </div>
                    <div className="px-2 pt-1.5 pb-2">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                        GPA
                      </span>
                      <span className="block text-[13px] font-black font-mono-num text-[#1B365D] mt-0.5 leading-tight">
                        {Number(record.gpa || 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="px-2 pt-1.5 pb-2">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                        Final Grade
                      </span>
                      <span
                        className={`block text-[13px] font-black mt-0.5 leading-tight ${
                          isPassed ? 'text-[#047857]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {record.letterGrade}
                      </span>
                    </div>
                    <div className="px-2 pt-1.5 pb-2">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                        Result Status
                      </span>
                      <span
                        className={`block text-[12px] font-black tracking-wide mt-0.5 leading-tight ${
                          isPassed ? 'text-[#047857]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {isPassed ? 'PASSED' : 'FAILED'}
                      </span>
                    </div>
                    <div className="px-2 pt-1.5 pb-2">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                        Merit Position
                      </span>
                      <span className="block text-[12.5px] font-black font-mono-num text-[#1B365D] mt-0.5 leading-tight">
                        {meritLabel}
                      </span>
                    </div>
                  </div>

                  {/* 5. Footer: Class Teacher Signature (Left) — Verified QR Seal (Center) — Headteacher Signature (Right) */}
                  <div className="relative z-20 pt-3 grid grid-cols-[1fr_176px_1fr] items-end gap-3 text-xs border-t border-[#000000] mt-1">
                    {/* Left: Class Teacher Signature */}
                    <div className="flex flex-col items-start text-center">
                      <div className="w-48 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                        {record.classTeacherSignature ? (
                          <img
                            src={record.classTeacherSignature}
                            alt="Class Teacher Signature"
                            crossOrigin="anonymous"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="max-h-9 object-contain"
                          />
                        ) : ctDisplayName ? (
                          <span className="italic text-[#1B365D] text-xs font-bold">
                            {ctDisplayName}
                          </span>
                        ) : null}
                      </div>
                      <div className="w-48 text-center mt-1">
                        {ctDisplayName && (
                          <p className="font-extrabold text-[#000000] text-[11.5px] leading-tight">
                            {ctDisplayName}
                          </p>
                        )}
                        <p className="font-bold text-[#000000] text-[10.5px]">Class Teacher</p>
                      </div>
                    </div>

                    {/* Center: Authentic Verified QR Seal */}
                    <div className="flex justify-center">
                      <div className="flex flex-col items-center text-center bg-[#ECFDF5] border border-[#047857] rounded-lg px-3 py-1.5">
                        <div
                          style={{
                            display: 'table',
                            height: '20px',
                            backgroundColor: '#D1FAE5',
                            borderRadius: '4px',
                            marginBottom: '4px',
                          }}
                        >
                          <div
                            data-pdf-table-cell-badge="true"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '20px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              paddingLeft: '8px',
                              paddingRight: '8px',
                              color: '#047857',
                              fontSize: '9px',
                              fontWeight: 800,
                              letterSpacing: '0.04em',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <ShieldCheck
                              className="w-3 h-3"
                              style={{
                                display: 'inline-block',
                                verticalAlign: 'middle',
                                marginRight: '3px',
                                marginTop: '-2px',
                              }}
                            />
                            VERIFIED OFFICIAL COPY
                          </div>
                        </div>
                        {qrDataUrl && (
                          <img
                            src={qrDataUrl}
                            alt="Verified Marksheet QR Code"
                            className="w-[66px] h-[66px] rounded border border-[#000000] bg-[#FFFFFF] p-0.5"
                          />
                        )}
                        <p className="text-[9px] font-mono-num font-bold text-[#000000] mt-1 leading-tight">
                          {record.issuedAt ? `${formatDateDMY(record.issuedAt, 'en')} · ` : ''}
                          ID: {record.id.slice(0, 14)}
                        </p>
                      </div>
                    </div>

                    {/* Right: Headteacher Signature */}
                    <div className="flex flex-col items-end text-center">
                      <div className="w-56 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                        {record.headteacherSignature ? (
                          <img
                            src={record.headteacherSignature}
                            alt="Headteacher Signature"
                            crossOrigin="anonymous"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="max-h-9 object-contain"
                          />
                        ) : (
                          <span className="italic text-[#1B365D] text-xs font-bold">
                            {htDisplayName}
                          </span>
                        )}
                      </div>
                      <div className="w-56 text-center mt-1">
                        <p className="font-extrabold text-[#000000] text-[11.5px] leading-tight">
                          {htDisplayName}
                        </p>
                        <p className="font-bold text-[#000000] text-[10px] leading-tight mt-0.5">
                          Headteacher, Council Collegiate School and College
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-screen w-full bg-[#F1F5F9] overflow-x-clip py-4 px-2 sm:px-4 pb-28">
        {content}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0F172A]/90 overflow-y-auto touch-pan-y [-webkit-overflow-scrolling:touch] overscroll-y-contain flex items-start justify-center p-2 sm:p-5 pb-[120px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-[920px] my-2 sm:my-4">{content}</div>
    </div>
  );
};
