import React, { useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertCircle, Download, FileText, Loader2, Printer } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { db } from '../lib/firebase';
import {
  decodePrintPayloadFromUrlParam,
  type ParsedPrintDocRoute,
} from '../lib/printDocRoute';
import {
  renderAdmitCardToPngDataUrl,
  renderFeeReceiptToPngDataUrl,
  renderLandscapeCertificateAssets,
  type AdmitCardRoutineRow,
} from '../lib/documentExport';
import {
  buildAdmissionPdfFilename,
  renderAdmissionFormA4,
  type AdmissionFormPdfInput,
} from '../lib/admissionFormPdf';
import {
  buildMasterRoutinePdfFilename,
  buildStudentsCopyPdfFilename,
  localizeDayName,
  renderStudentSingleClassRoutineA4Assets,
  renderUnifiedExamRoutineA4Assets,
} from '../lib/examRoutineUtils';
import { renderMarksheetToPngDataUrl } from '../lib/marksheetImage';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  sanitizeDownloadFilename,
} from '../lib/universalDownload';
import { resolveSchoolLogoUrl } from '../lib/utils';
import type { AppLang } from '../lib/i18n';
import type {
  CertificateRecord,
  FeeReceiptRecord,
  MarksheetVerificationRecord,
  MasterExamRoutineRecord,
  SchoolSettings,
  StudentRecord,
} from '../types';

const DEFAULT_PRINT_SETTINGS: SchoolSettings = {
  schoolName: 'Council Collegiate School and College',
  schoolNameBn: 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ',
  establishedYear: '2024',
  address: 'Council Bazar, Ranishankail, Thakurgaon',
  eiin: '',
  schoolCode: '491957',
  emisCode: '0070240143',
  academicSession: String(new Date().getFullYear()),
  defaultMonthlyFee: 1500,
  defaultExamFee: 600,
  schoolLat: 25.8856,
  schoolLng: 88.2672,
  geofenceRadiusMeters: 1000,
  attendanceStartTime: '08:00',
  standardOutTime: '14:00',
  lateThresholdTime: '08:30',
  attendanceCutoffTime: '10:30',
  attendanceCutoffEnabled: true,
  overtimeEnabled: false,
  language: 'en',
  headteacherName: 'Md. Sohel Rana',
  headteacherNameBn: 'মোঃ সোহেল রানা',
  headteacherSignature: '',
  schoolLogoUrl: '',
  smsProvider: 'SMSGat',
  smsSenderId: 'CCS&C',
  smsApiUrl: '',
  smsAutoAttendance: false,
  smsAutoFees: false,
  smsAutoNotice: false,
  schoolId: 'ccs_main',
};

function mergeSettings(raw?: Partial<SchoolSettings> | null): SchoolSettings {
  return {
    ...DEFAULT_PRINT_SETTINGS,
    ...(raw && typeof raw === 'object' ? raw : {}),
  };
}

function isSafeRenderedImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value.trim())
  );
}

interface ResolvedPrintDocState {
  title: string;
  filename: string;
  orientation: 'portrait' | 'landscape';
  pageImages: string[];
  directServerPdfUrl?: string;
}

interface StandalonePrintDocViewProps {
  route: ParsedPrintDocRoute;
}

export const StandalonePrintDocView: React.FC<StandalonePrintDocViewProps> = ({ route }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [docState, setDocState] = useState<ResolvedPrintDocState | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const autoPrintTriggeredRef = useRef(false);

  useEffect(() => {
    let active = true;

    const resolveDocument = async () => {
      setLoading(true);
      setError('');
      const logoUrl = resolveSchoolLogoUrl('') || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;

      try {
        // 1. Server-hosted high-res snapshot handoff (?printDoc=snapshot&tok=...)
        if (route.type === 'snapshot') {
          if (!route.tok || !/^[a-f0-9]{32}$/.test(route.tok)) {
            throw new Error('Invalid or missing document print link.');
          }
          const resp = await fetch(`/api/print-handoff/${encodeURIComponent(route.tok)}`, {
            cache: 'no-store',
          });
          if (!resp.ok) {
            throw new Error('This temporary print link has expired. Please reopen the document from the app.');
          }
          const payload = (await resp.json()) as {
            ok?: boolean;
            handoff?: {
              title?: string;
              filename?: string;
              orientation?: 'portrait' | 'landscape';
              pageImages?: unknown[];
              hasPdf?: boolean;
            };
          };
          const h = payload?.handoff;
          const safePages = Array.isArray(h?.pageImages)
            ? h.pageImages.filter(isSafeRenderedImageDataUrl)
            : [];
          if (!h || safePages.length === 0) {
            throw new Error('No printable document pages were found for this link.');
          }
          if (!active) return;
          setDocState({
            title: String(h.title || 'Official Document'),
            filename: sanitizeDownloadFilename(String(h.filename || 'document.pdf'), 'document.pdf'),
            orientation: h.orientation === 'landscape' ? 'landscape' : 'portrait',
            pageImages: safePages,
            directServerPdfUrl: h.hasPdf
              ? `/api/print-handoff/${encodeURIComponent(route.tok)}/pdf`
              : undefined,
          });
          return;
        }

        const decoded = decodePrintPayloadFromUrlParam<Record<string, unknown>>(route.encodedData);

        // 2. MarkSheet (?printDoc=marksheet&studentId=...&exam=...&year=...&rid=...&d=...)
        if (route.type === 'marksheet') {
          let record: MarksheetVerificationRecord | null =
            decoded && decoded.record && typeof decoded.record === 'object'
              ? (decoded.record as MarksheetVerificationRecord)
              : null;

          // Attempt to enrich with full photo & headteacher signature from public verification API or Firestore snapshot
          const hasStudent = Boolean(route.studentId && /^[a-zA-Z0-9_-]{1,128}$/.test(route.studentId));
          const hasRid = Boolean(route.rid && /^[a-zA-Z0-9_-]{1,128}$/.test(route.rid));

          if (hasStudent || hasRid) {
            try {
              const apiUrl = hasStudent
                ? `/api/marksheets/verify?${new URLSearchParams({
                    verify_marksheet: route.studentId || '',
                    ...(route.exam ? { exam: route.exam } : {}),
                    ...(route.year ? { year: route.year } : {}),
                    ...(hasRid && route.rid ? { rid: route.rid } : {}),
                  }).toString()}`
                : `/api/marksheets/verify/${encodeURIComponent(route.rid || '')}`;
              const resp = await fetch(apiUrl);
              if (resp.ok) {
                const json = (await resp.json()) as { marksheet?: MarksheetVerificationRecord };
                if (json?.marksheet) {
                  record = record ? { ...record, ...json.marksheet } : json.marksheet;
                }
              }
            } catch {
              // Static host (GitHub Pages) or offline — continue to Firestore/local fallback
            }
          }

          const snapshotLookupId =
            hasRid && route.rid
              ? route.rid
              : hasStudent && route.id && /^[a-zA-Z0-9_-]{1,128}$/.test(route.id)
                ? route.id
                : '';

          if (snapshotLookupId && (!record || !record.studentAvatarUrl)) {
            try {
              const snap = await getDoc(doc(db, 'marksheetSnapshots', snapshotLookupId));
              if (snap.exists()) {
                const d = snap.data() as Record<string, unknown>;
                const hydrated: MarksheetVerificationRecord = {
                  ...(record || {}),
                  id: snap.id,
                  schoolId: String(d.schoolId || record?.schoolId || 'ccs-school-app-v2'),
                  examName: String(d.examName || record?.examName || ''),
                  session: String(d.session || record?.session || '2026'),
                  className: String(d.className || record?.className || ''),
                  studentId: String(d.studentId || record?.studentId || ''),
                  studentName: String(d.studentName || record?.studentName || ''),
                  studentNameBn: String(d.studentNameBn || record?.studentNameBn || ''),
                  fatherName: String(d.fatherName || record?.fatherName || ''),
                  fatherNameBn: String(d.fatherNameBn || record?.fatherNameBn || ''),
                  motherName: String(d.motherName || record?.motherName || ''),
                  motherNameBn: String(d.motherNameBn || record?.motherNameBn || ''),
                  rollNumber: String(d.rollNumber || record?.rollNumber || ''),
                  section: String(d.section || record?.section || 'A'),
                  studentAvatarUrl: String(d.studentAvatarUrl || record?.studentAvatarUrl || ''),
                  subjects: Array.isArray(d.subjects)
                    ? d.subjects
                    : Array.isArray(record?.subjects)
                      ? record.subjects
                      : [],
                  totalMarks: Number(d.totalMarks ?? record?.totalMarks ?? 0),
                  obtainedTotal: Number(d.obtainedTotal ?? record?.obtainedTotal ?? 0),
                  gpa: Number(d.gpa ?? record?.gpa ?? 0),
                  letterGrade: String(d.letterGrade || record?.letterGrade || 'F'),
                  meritRank:
                    typeof d.meritRank === 'number' ? d.meritRank : record?.meritRank,
                  classTotalStudents:
                    typeof d.classTotalStudents === 'number'
                      ? d.classTotalStudents
                      : record?.classTotalStudents,
                  schoolName: String(
                    d.schoolName || record?.schoolName || 'Council Collegiate School and College'
                  ),
                  schoolNameBn: String(
                    d.schoolNameBn || record?.schoolNameBn || 'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজ'
                  ),
                  eiin: '',
                  schoolCode: String(d.schoolCode || record?.schoolCode || '491957'),
                  emisCode: String(d.emisCode || record?.emisCode || '0070240143'),
                  establishedYear: String(d.establishedYear || record?.establishedYear || '2024'),
                  address: String(
                    d.address || record?.address || 'Council Bazar, Ranishankail, Thakurgaon'
                  ),
                  schoolLogoUrl: String(d.schoolLogoUrl || record?.schoolLogoUrl || ''),
                  classTeacherName: String(d.classTeacherName || record?.classTeacherName || ''),
                  headteacherName: String(
                    d.headteacherName || record?.headteacherName || 'Md. Sohel Rana'
                  ),
                  headteacherNameBn: String(
                    d.headteacherNameBn || record?.headteacherNameBn || 'মোঃ সোহেল রানা'
                  ),
                  headteacherSignature: String(
                    d.headteacherSignature || record?.headteacherSignature || ''
                  ),
                };
                record = hydrated;
              }
            } catch {
              // Ignore Firestore offline/permission errors; encoded URL payload is still valid
            }
          }

          if (!record) {
            throw new Error('MarkSheet data was not found for this print link.');
          }

          const renderedPng = await renderMarksheetToPngDataUrl(record, 'en');
          if (!isSafeRenderedImageDataUrl(renderedPng)) {
            throw new Error('Failed to render MarkSheet document.');
          }
          const safeRoll = sanitizeDownloadFilename(record.rollNumber || 'Roll', 'Roll');
          const safeStudent = sanitizeDownloadFilename(record.studentName || 'Student', 'Student');
          if (!active) return;
          setDocState({
            title: `MarkSheet — ${record.studentName || 'Student'}`,
            filename: `Marksheet_${safeRoll}_${safeStudent}.pdf`,
            orientation: 'portrait',
            pageImages: [renderedPng],
          });
          return;
        }

        // 3. Certificate (?directPdf=certificate&id=...&certId=...&d=...)
        if (route.type === 'certificate') {
          let cert: CertificateRecord | null =
            decoded && decoded.cert && typeof decoded.cert === 'object'
              ? (decoded.cert as CertificateRecord)
              : null;
          const certDocId = route.certId || route.id;
          if (!cert && certDocId && /^[a-zA-Z0-9_-]{1,128}$/.test(certDocId)) {
            try {
              const snap = await getDoc(doc(db, 'certificates', certDocId));
              if (snap.exists()) {
                cert = { id: snap.id, ...(snap.data() as Omit<CertificateRecord, 'id'>) };
              }
            } catch {
              // Ignore if not authenticated in external browser; ?d= payload handles unauthenticated prints
            }
          }
          if (!cert || !cert.studentName) {
            throw new Error('Certificate details were missing from this print link.');
          }
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const rendered = await renderLandscapeCertificateAssets({
            cert,
            settings,
            schoolLogoUrl: logoUrl,
          });
          if (!isSafeRenderedImageDataUrl(rendered.pngDataUrl)) {
            throw new Error('Failed to render Certificate document.');
          }
          const safeSlug = sanitizeDownloadFilename(
            `${cert.certificateNo || 'Certificate'}_${cert.studentName}`,
            'Certificate'
          );
          if (!active) return;
          setDocState({
            title: `Certificate — ${cert.studentName}`,
            filename: `${safeSlug}.pdf`,
            orientation: 'landscape',
            pageImages: [rendered.pngDataUrl],
          });
          return;
        }

        // 4. Admission Form (?directPdf=admission&id=...&d=...)
        if (route.type === 'admission') {
          let input: AdmissionFormPdfInput | null =
            decoded && decoded.input && typeof decoded.input === 'object'
              ? (decoded.input as AdmissionFormPdfInput)
              : null;
          if (!input && route.id && /^[a-zA-Z0-9_-]{1,128}$/.test(route.id)) {
            try {
              const snap = await getDoc(doc(db, 'admissions', route.id));
              if (snap.exists()) {
                input = { id: snap.id, ...(snap.data() as Omit<AdmissionFormPdfInput, 'id'>) };
              }
            } catch {
              // Ignore if not authenticated in external browser; ?d= payload handles unauthenticated prints
            }
          }
          if (!input || !input.applicantName) {
            throw new Error('Admission Form details were missing from this print link.');
          }
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const rendered = await renderAdmissionFormA4(input, settings);
          if (!isSafeRenderedImageDataUrl(rendered.pngDataUrl)) {
            throw new Error('Failed to render Admission Form.');
          }
          if (!active) return;
          setDocState({
            title: `Admission Form — ${input.applicantName}`,
            filename: buildAdmissionPdfFilename(input.applicantName),
            orientation: 'portrait',
            pageImages: [rendered.pngDataUrl],
          });
          return;
        }

        // 5. Exam Routine (?printDoc=routine&id=...&copy=master|student&d=...)
        if (route.type === 'routine') {
          const sheet =
            decoded && decoded.sheet && typeof decoded.sheet === 'object'
              ? (decoded.sheet as MasterExamRoutineRecord)
              : null;
          if (!sheet || !sheet.examName) {
            throw new Error('Exam Routine details were missing from this print link.');
          }
          const copyType =
            decoded?.copyType === 'student' || route.copy === 'student' ? 'student' : 'master';
          const className = String(decoded?.className || 'Play').trim() || 'Play';
          const lang: AppLang = decoded?.language === 'bn' || route.lang === 'bn' ? 'bn' : 'en';
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );

          const assets =
            copyType === 'student'
              ? await renderStudentSingleClassRoutineA4Assets({
                  sheet,
                  className,
                  settings,
                  schoolLogoUrl: logoUrl,
                  language: lang,
                })
              : await renderUnifiedExamRoutineA4Assets({
                  sheet,
                  settings,
                  schoolLogoUrl: logoUrl,
                  language: lang,
                  copyType: 'teachers',
                });

          if (!assets || !isSafeRenderedImageDataUrl(assets.pngDataUrl)) {
            throw new Error('Failed to render Exam Routine.');
          }
          if (!active) return;
          setDocState({
            title:
              copyType === 'student'
                ? `Exam Routine (${className}) — ${sheet.examName}`
                : `Master Exam Routine — ${sheet.examName}`,
            filename:
              copyType === 'student'
                ? buildStudentsCopyPdfFilename(className, sheet.examName)
                : buildMasterRoutinePdfFilename(sheet.examName),
            orientation: copyType === 'student' ? 'portrait' : 'landscape',
            pageImages: [assets.pngDataUrl],
          });
          return;
        }

        // 6. Admit Card (?printDoc=admit_card&studentId=...&d=...)
        if (route.type === 'admit_card') {
          const student =
            decoded && decoded.student && typeof decoded.student === 'object'
              ? (decoded.student as StudentRecord)
              : null;
          if (!student || !student.fullName) {
            throw new Error('Admit Card details were missing from this print link.');
          }
          const examName = String(decoded?.examName || route.exam || 'Examination');
          const routineRows = Array.isArray(decoded?.routineRows)
            ? (decoded.routineRows as AdmitCardRoutineRow[])
            : [];
          const lang: AppLang = decoded?.language === 'bn' || route.lang === 'bn' ? 'bn' : 'en';
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const pngDataUrl = await renderAdmitCardToPngDataUrl({
            student,
            examName,
            routineRows,
            settings,
            schoolLogoUrl: logoUrl,
            language: lang,
            localizeDayNameFn: localizeDayName,
          });
          if (!isSafeRenderedImageDataUrl(pngDataUrl)) {
            throw new Error('Failed to render Admit Card.');
          }
          const safeSlug = sanitizeDownloadFilename(
            `Admit_Card_${student.rollNumber || 'Roll'}_${student.fullName}`,
            'Admit_Card'
          );
          if (!active) return;
          setDocState({
            title: `Admit Card — ${student.fullName}`,
            filename: `${safeSlug}.pdf`,
            orientation: 'portrait',
            pageImages: [pngDataUrl],
          });
          return;
        }

        // 7. Fee Receipt (?printDoc=receipt&id=...&d=...)
        if (route.type === 'receipt') {
          const receipt =
            decoded && decoded.receipt && typeof decoded.receipt === 'object'
              ? (decoded.receipt as FeeReceiptRecord)
              : null;
          if (!receipt || !receipt.studentName) {
            throw new Error('Fee Receipt details were missing from this print link.');
          }
          const lang: AppLang = decoded?.language === 'bn' || route.lang === 'bn' ? 'bn' : 'en';
          const settings = mergeSettings(
            decoded?.settings as Partial<SchoolSettings> | undefined
          );
          const pngDataUrl = await renderFeeReceiptToPngDataUrl({
            receipt,
            settings,
            schoolLogoUrl: logoUrl,
            language: lang,
            localizedFeeType: String(decoded?.localizedFeeType || receipt.feeType || 'Tuition Fee'),
            localizedPaymentMethod: String(
              decoded?.localizedPaymentMethod || receipt.paymentMethod || 'Cash'
            ),
          });
          if (!isSafeRenderedImageDataUrl(pngDataUrl)) {
            throw new Error('Failed to render Fee Receipt.');
          }
          const safeSlug = sanitizeDownloadFilename(
            `Fee_Receipt_${receipt.receiptNo || receipt.studentName}`,
            'Fee_Receipt'
          );
          if (!active) return;
          setDocState({
            title: `Fee Receipt — ${receipt.receiptNo || receipt.studentName}`,
            filename: `${safeSlug}.pdf`,
            orientation: 'portrait',
            pageImages: [pngDataUrl],
          });
          return;
        }

        throw new Error('Unsupported document type.');
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to prepare this document for printing.'
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void resolveDocument();
    return () => {
      active = false;
    };
  }, [route]);

  // Apply clean full-screen print isolation classes & trigger automatic window.print() once ready
  useEffect(() => {
    if (!docState || docState.pageImages.length === 0) return;

    const prevTitle = document.title;
    const cleanTitle = docState.filename.replace(/\.pdf$/i, '') || docState.title;
    try {
      document.title = cleanTitle;
    } catch {
      // Ignore read-only title
    }

    document.body.classList.add('pdf-print-preview-active');
    if (docState.orientation === 'landscape') {
      document.body.classList.add('pdf-print-landscape');
    } else {
      document.body.classList.remove('pdf-print-landscape');
    }

    let timer: number | null = null;
    if (route.autoprint && !autoPrintTriggeredRef.current) {
      autoPrintTriggeredRef.current = true;
      timer = window.setTimeout(() => {
        try {
          window.print();
        } catch {
          // User can tap the floating "Save as PDF / Print" button manually
        }
      }, 500);
    }

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.body.classList.remove('pdf-print-preview-active', 'pdf-print-landscape');
      try {
        document.title = prevTitle;
      } catch {
        // Ignore restore failure
      }
    };
  }, [docState, route.autoprint]);

  const handleManualPrint = () => {
    try {
      window.print();
    } catch {
      // Ignored if host blocks print
    }
  };

  const handleDirectChromePdfDownload = async () => {
    if (!docState || downloadingPdf) return;
    if (docState.directServerPdfUrl) {
      const a = document.createElement('a');
      a.href = docState.directServerPdfUrl;
      a.download = docState.filename;
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => {
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 1500);
      return;
    }

    setDownloadingPdf(true);
    try {
      const orient = docState.orientation === 'landscape' ? 'l' : 'p';
      const pdf = new jsPDF(orient, 'mm', 'a4');
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      for (let i = 0; i < docState.pageImages.length; i += 1) {
        const src = docState.pageImages[i];
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Unable to load rendered page image.'));
          el.src = src;
        });
        if (i > 0) pdf.addPage();
        const srcW = Math.max(1, img.naturalWidth || img.width || 1240);
        const srcH = Math.max(1, img.naturalHeight || img.height || 1754);
        let drawW = pageW;
        let drawH = (srcH * drawW) / srcW;
        let offsetX = 0;
        let offsetY = 0;
        if (drawH > pageH) {
          drawH = pageH;
          drawW = (srcW * drawH) / srcH;
          offsetX = (pageW - drawW) / 2;
        } else {
          offsetY = (pageH - drawH) / 2;
        }
        const fmt = src.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
        pdf.addImage(src, fmt, offsetX, offsetY, drawW, drawH);
      }

      pdf.save(docState.filename);
    } catch {
      // Fallback to native browser Save as PDF print dialog
      handleManualPrint();
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen w-full bg-white flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="w-9 h-9 animate-spin text-[#1877F2]" />
        <p className="text-sm font-bold text-[#050505]">Preparing Official A4 Document...</p>
        <p className="text-xs text-[#65676B]">
          Council Collegiate School and College
        </p>
      </div>
    );
  }

  if (error || !docState) {
    return (
      <div className="min-h-screen w-full bg-[#F0F2F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-md p-6 text-center space-y-3 border border-slate-200">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-extrabold text-[#050505]">Document Print Link Unavailable</h1>
          <p className="text-xs text-[#65676B] leading-relaxed">
            {error || 'Please open the document again from the Council Collegiate School portal.'}
          </p>
        </div>
      </div>
    );
  }

  const isLandscape = docState.orientation === 'landscape';

  return (
    <div
      id="pdf-print-preview-root"
      className="min-h-screen w-full bg-white flex flex-col"
    >
      {/* Prominent Floating Action Bar (Automatically hidden during window.print() via .no-print) */}
      <header className="no-print sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-6 py-3 shadow-sm">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2.5 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <FileText className="w-4 h-4 text-[#1877F2] shrink-0" />
              <h1 className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                {docState.title}
              </h1>
              <span className="px-2 py-0.5 rounded bg-[#E7F3FF] text-[#1877F2] text-[10px] font-extrabold uppercase tracking-wide shrink-0">
                A4 {isLandscape ? 'Landscape' : 'Portrait'}
              </span>
            </div>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              Tap <strong className="text-[#050505]">Download / Print PDF</strong> to save as PDF in your browser, or press &amp; hold the document image below to save it to your Gallery.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleManualPrint}
              className="min-h-[42px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Printer className="w-4 h-4" />
              Download / Print PDF
            </button>

            {docState.directServerPdfUrl ? (
              <a
                href={docState.directServerPdfUrl}
                download={docState.filename}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm no-underline"
              >
                <Download className="w-4 h-4" />
                Save PDF File
              </a>
            ) : (
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDirectChromePdfDownload()}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-sm"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {downloadingPdf ? 'Saving...' : 'Save PDF File'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Clean Full-Screen White A4 Document Stage */}
      <main className="pdf-print-scroll-stage flex-1 w-full bg-white py-4 px-2 sm:p-6 flex flex-col items-center gap-4">
        {docState.pageImages.map((imgSrc, idx) => (
          <div
            key={idx}
            className={`pdf-print-page bg-white border border-slate-200 shadow-md ${
              isLandscape ? 'w-full max-w-[1122px]' : 'w-full max-w-[794px]'
            }`}
          >
            <img
              src={imgSrc}
              alt={`${docState.title} - Page ${idx + 1}`}
              draggable
              className="w-full h-auto block pointer-events-auto select-auto [-webkit-touch-callout:default] [-webkit-user-select:auto]"
            />
          </div>
        ))}
      </main>
    </div>
  );
};
