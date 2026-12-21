import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, ShieldCheck, User } from 'lucide-react';
import type { MarkSystemConfig, MarksheetVerificationRecord } from '../types';
import { buildMarksheetVerifyUrl } from '../lib/marksheetImage';
import { getLocalSchoolSettingsSync } from '../lib/markSystemStorage';
import { FALLBACK_SCHOOL_LOGO_SVG_DATA_URL } from '../lib/universalDownload';
import {
  extractEducationYear,
  formatOrdinalRank,
  resolveActiveMarksheetSubjects,
  resolveSchoolLogoUrl,
} from '../lib/utils';

export interface MarksheetGradeScaleItem {
  grade: string;
  minPercent: number;
  gpa: number;
}

const DEFAULT_GRADE_SCALE: MarksheetGradeScaleItem[] = [
  { grade: 'A+', minPercent: 80, gpa: 5.0 },
  { grade: 'A', minPercent: 70, gpa: 4.0 },
  { grade: 'A-', minPercent: 60, gpa: 3.5 },
  { grade: 'B', minPercent: 50, gpa: 3.0 },
  { grade: 'C', minPercent: 40, gpa: 2.0 },
  { grade: 'D', minPercent: 33, gpa: 1.0 },
  { grade: 'F', minPercent: 0, gpa: 0.0 },
];

function isSafeImageSrc(src?: string | null): string {
  const s = String(src || '').trim();
  if (!s) return '';
  if (/^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,/i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  return '';
}

export interface PrintableMarksheetSheetProps {
  record: MarksheetVerificationRecord;
  gradeScale?: MarksheetGradeScaleItem[];
  markSystem?: Partial<MarkSystemConfig>;
  peerRows?: Array<{ subjects?: MarksheetVerificationRecord['subjects'] }>;
  schoolLogoFallback?: string;
  pageNumber?: number;
  totalPages?: number;
  onQrReady?: () => void;
}

/**
 * Clean Formal Institutional A4 Portrait Academic Transcript / Progress Report (`794px` width, 1 student per A4 page).
 * Displays all active class subjects (matching Tabulation-1 & Tabulation-2) in a formal 6-column table
 * (SL, Subject Name, Full Marks, Obtained Marks, Letter Grade, Grade Point) with strictly aligned colons
 * and html2canvas-safe table-cell vertical centering on all banners, headers, and badges.
 */
export const PrintableMarksheetSheet: React.FC<PrintableMarksheetSheetProps> = ({
  record,
  gradeScale,
  markSystem,
  peerRows,
  schoolLogoFallback,
  pageNumber,
  totalPages,
  onQrReady,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [logoBroken, setLogoBroken] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);
  const [ctSigBroken, setCtSigBroken] = useState(false);
  const [htSigBroken, setHtSigBroken] = useState(false);

  const sessionYear =
    extractEducationYear(record.session || record.examName) ||
    String(record.session || new Date().getFullYear());

  const escapedSession = sessionYear.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cleanExamName = String(record.examName || '')
    .replace(new RegExp(`\\s*${escapedSession}\\s*`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const examDisplayTitle = cleanExamName || `Examination ${sessionYear}`;

  const verifyUrl = useMemo(
    () =>
      buildMarksheetVerifyUrl({
        resultId: record.id,
        studentId: record.studentId,
        examName: record.examName,
        session: sessionYear,
      }),
    [record.examName, record.id, record.studentId, sessionYear]
  );

  const onQrReadyRef = useRef(onQrReady);
  onQrReadyRef.current = onQrReady;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(verifyUrl, {
      width: 150,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0B3B8C', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!active) return;
        setQrDataUrl(url);
        onQrReadyRef.current?.();
      })
      .catch(() => {
        if (!active) return;
        setQrDataUrl('');
        onQrReadyRef.current?.();
      });
    return () => {
      active = false;
    };
  }, [verifyUrl]);

  const gradeScaleRows = useMemo(() => {
    const raw =
      gradeScale && gradeScale.length > 0
        ? [...gradeScale].sort((a, b) => b.minPercent - a.minPercent)
        : DEFAULT_GRADE_SCALE;
    return raw.map((row, idx) => ({
      grade: row.grade,
      minPercent: row.minPercent,
      maxPercent: idx === 0 ? 100 : Math.max(row.minPercent, raw[idx - 1].minPercent - 1),
      gpa: row.gpa,
    }));
  }, [gradeScale]);

  const resolvedMarkSystem = useMemo(() => {
    if (markSystem) return markSystem;
    try {
      return getLocalSchoolSettingsSync()?.markSystem;
    } catch {
      return undefined;
    }
  }, [markSystem]);

  const { rows: resolvedSubjectRows, totalFullMarks } = useMemo(
    () =>
      resolveActiveMarksheetSubjects({
        className: record.className,
        examName: record.examName,
        subjects: record.subjects,
        markSystem: resolvedMarkSystem,
        peerRows,
      }),
    [peerRows, record.className, record.examName, record.subjects, resolvedMarkSystem]
  );

  const effectiveTotalMarks =
    totalFullMarks > 0 ? totalFullMarks : Math.max(0, Number(record.totalMarks || 0));

  const schoolCodeVal = String(record.schoolCode || '491957').trim() || '491957';
  const rawEmis = String(record.emisCode || '').trim();
  const emisCodeVal = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  const estdYearVal = String(record.establishedYear || '2024').trim() || '2024';

  const resolvedLogoSrc = !logoBroken
    ? resolveSchoolLogoUrl('') ||
      isSafeImageSrc(schoolLogoFallback) ||
      isSafeImageSrc(record.schoolLogoUrl) ||
      FALLBACK_SCHOOL_LOGO_SVG_DATA_URL
    : FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;

  const studentPhotoSrc = !photoBroken ? isSafeImageSrc(record.studentAvatarUrl) : '';
  const classTeacherSigSrc = !ctSigBroken ? isSafeImageSrc(record.classTeacherSignature) : '';
  const headteacherSigSrc = !htSigBroken ? isSafeImageSrc(record.headteacherSignature) : '';
  const classTeacherName = String(record.classTeacherName || '').trim();
  const headteacherName = 'Md. Sohel Rana';
  const isPassed = record.letterGrade !== 'F';
  const meritLabel = record.meritRank
    ? `${formatOrdinalRank(record.meritRank, 'en')}${
        record.classTotalStudents ? ` (of ${record.classTotalStudents})` : ''
      }`
    : '—';

  const compactRow = resolvedSubjectRows.length > 8;

  const studentInfoRows: Array<{ label: string; value: string; bold?: boolean; accent?: boolean }> = [
    { label: 'Student Name', value: record.studentName || '—', bold: true },
    { label: "Father's Name", value: record.fatherName || '—' },
    { label: "Mother's Name", value: record.motherName || '—' },
    { label: 'Class', value: `${record.className} (${record.section || 'A'})`, bold: true },
    { label: 'Roll No.', value: String(record.rollNumber || '—'), bold: true },
    { label: 'Session', value: sessionYear },
    { label: 'Examination', value: examDisplayTitle, bold: true, accent: true },
    { label: 'Merit Position', value: meritLabel, bold: true, accent: true },
  ];

  return (
    <article
      data-bulk-marksheet-page="true"
      data-marksheet-page="true"
      style={{
        WebkitFontSmoothing: 'antialiased',
        textRendering: 'geometricPrecision',
      }}
      className="pdf-export-root pdf-crisp-print-root bulk-marksheet-page pdf-print-page w-[794px] min-w-[794px] bg-[#FFFFFF] text-[#000000] p-5 box-border mx-auto shadow-md border border-[#E2E8F0] print:shadow-none print:border-none"
    >
      {/* Double Formal Institutional Border */}
      <div className="border-[2.5px] border-[#1B365D] p-[3px] bg-[#FFFFFF]">
        <div
          data-keep-overflow-hidden="true"
          className="relative overflow-hidden border border-[#C59B27] px-4 py-3.5 bg-[#FFFFFF]"
        >
          {/* Centered Official Institutional Logo Watermark */}
          <img
            src={resolvedLogoSrc}
            alt=""
            aria-hidden="true"
            data-pdf-logo="true"
            data-pdf-watermark="true"
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            onError={() => setLogoBroken(true)}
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

          <div className="relative z-10 space-y-2.5" style={{ position: 'relative', zIndex: 10 }}>
          {/* 1. Official Top Header */}
          <header className="pb-2.5 border-b-2 border-[#000000]">
            {/* Top Code Strip */}
            <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[#000000] text-[11.5px]">
              <span className="font-mono-num font-extrabold text-[#000000]">
                School Code: {schoolCodeVal}
              </span>
              <span className="font-mono-num font-extrabold text-[#000000]">
                EMIS Code: {emisCodeVal}
              </span>
            </div>

            {/* Logo Left + Centered School Name & Address + Balanced Right Spacer */}
            <div className="grid grid-cols-[68px_1fr_68px] items-center gap-2">
              <div className="flex items-center justify-start">
                <img
                  src={resolvedLogoSrc}
                  alt="Council Collegiate School and College"
                  data-pdf-logo="true"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoBroken(true)}
                  className="w-[60px] h-[60px] object-contain shrink-0"
                />
              </div>

              <div className="text-center min-w-0">
                <h1 className="text-[19px] font-black text-[#1B365D] uppercase leading-tight tracking-wide">
                  {String(record.schoolName || 'COUNCIL COLLEGIATE SCHOOL AND COLLEGE').toUpperCase()}
                </h1>
                <p className="text-[11.5px] font-bold text-[#000000] mt-0.5 leading-snug">
                  Council Bazar, Ranishankail, Thakurgaon | ESTD-{estdYearVal}
                </p>
              </div>

              <div aria-hidden="true" />
            </div>

            {/* Formal Title Banner — display: table-cell for dead-center vertical alignment in html2canvas */}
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
          </header>

          {/* 2. Student Information Grid (Borderless Colon-Aligned Table + Passport Photo) & Compact Grade Scale */}
          <section className="grid grid-cols-[1fr_202px] gap-2.5 items-stretch">
            {/* Student Info Card */}
            <div className="bg-[#FFFFFF] border border-[#000000] rounded-md px-3 py-2 flex items-start justify-between gap-2.5">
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
                          color: '#000000',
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

              {/* Passport Photo Frame (Top-Right of Student Info Box) */}
              <div
                data-keep-overflow-hidden="true"
                className="w-[74px] h-[90px] border-2 border-[#000000] rounded overflow-hidden bg-[#FFFFFF] flex items-center justify-center shrink-0 mt-0.5"
              >
                {studentPhotoSrc ? (
                  <img
                    src={studentPhotoSrc}
                    alt={record.studentName}
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer"
                    onError={() => setPhotoBroken(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="text-center text-[#000000] text-[9.5px] font-bold p-1 flex flex-col items-center justify-center">
                    <User className="w-5 h-5 mb-0.5" />
                    <span>PHOTO</span>
                  </div>
                )}
              </div>
            </div>

            {/* Compact Grading Scale Table */}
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
                    <th className="border border-[#000000] px-1 py-0.5 text-center">Marks %</th>
                    <th className="border border-[#000000] px-1 py-0.5 text-center">Grade</th>
                    <th className="border border-[#000000] px-1 py-0.5 text-center">GP</th>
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
          </section>

          {/* 3. Formal 6-Column Subject-Wise Marks Table (All Active Class Subjects | NO Written/Oral/Practical Split) */}
          <section className="w-full" style={{ position: 'relative', zIndex: 10 }}>
            <table
              className="marksheet-table w-full text-[12px] border-collapse border border-[#000000]"
              style={{ backgroundColor: 'transparent' }}
            >
              <thead>
                <tr className="bg-[#1B365D] text-[#FFFFFF] font-extrabold">
                  <th
                    className="border border-[#334155] px-2 text-center w-[44px]"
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
                    className="marksheet-subject-cell border border-[#334155] px-3 text-left"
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
                    className="border border-[#334155] px-2 text-center w-[90px]"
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
                    className="border border-[#334155] px-2 text-center w-[112px]"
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
                    className="border border-[#334155] px-2 text-center w-[94px]"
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
                    className="border border-[#334155] px-2 text-center w-[94px]"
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
                {resolvedSubjectRows.map((sub, i) => (
                  <tr
                    key={`${sub.subjectCode}-${sub.subject}-${i}`}
                    style={{ backgroundColor: 'transparent' }}
                  >
                    <td
                      className={`border border-[#000000] px-2 ${
                        compactRow ? 'py-1' : 'py-1.5'
                      } text-center font-mono-num font-bold text-[#000000]`}
                      style={{ backgroundColor: 'transparent' }}
                    >
                      {i + 1}
                    </td>
                    <td
                      className={`marksheet-subject-cell border border-[#000000] px-3 ${
                        compactRow ? 'py-1' : 'py-1.5'
                      } text-left font-extrabold text-[#000000]`}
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
                      } text-center font-mono-num font-extrabold ${
                        sub.isAttempted ? 'text-[#000000]' : 'text-[#334155]'
                      }`}
                      style={{ backgroundColor: 'transparent' }}
                    >
                      {sub.isAttempted && sub.obtainedMarks !== null ? sub.obtainedMarks : '—'}
                    </td>
                    <td
                      className={`border border-[#000000] px-2 ${
                        compactRow ? 'py-1' : 'py-1.5'
                      } text-center font-extrabold ${
                        !sub.isAttempted
                          ? 'text-[#334155]'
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
                      } text-center font-mono-num font-extrabold ${
                        sub.isAttempted ? 'text-[#000000]' : 'text-[#334155]'
                      }`}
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
                  style={{ backgroundColor: 'rgba(239, 246, 255, 0.55)' }}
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
          </section>

          {/* 4. Clean Academic Result Summary Strip */}
          <section className="grid grid-cols-5 border border-[#000000] rounded-md overflow-hidden bg-[#FFFFFF] divide-x divide-[#000000] text-center">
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
              <span className="block text-[13px] font-black font-mono-num text-[#000000] mt-0.5 leading-tight">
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
              <span className="block text-[12.5px] font-black font-mono-num text-[#000000] mt-0.5 leading-tight">
                {meritLabel}
              </span>
            </div>
          </section>

          {/* 5. Official Footer: Class Teacher Signature | Verification QR Code | Headteacher Signature */}
          <footer className="pt-3 grid grid-cols-[1fr_168px_1fr] items-end gap-3 text-xs border-t border-[#000000] mt-1">
            {/* Left: Class Teacher Signature */}
            <div className="flex flex-col items-start text-center">
              <div className="w-48 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                {classTeacherSigSrc ? (
                  <img
                    src={classTeacherSigSrc}
                    alt="Class Teacher Signature"
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer"
                    onError={() => setCtSigBroken(true)}
                    className="max-h-9 object-contain"
                  />
                ) : classTeacherName ? (
                  <span className="italic text-[#000000] text-xs font-bold">
                    {classTeacherName}
                  </span>
                ) : null}
              </div>
              <div className="w-48 text-center mt-1">
                {classTeacherName && (
                  <p className="font-extrabold text-[#000000] text-[12px] leading-tight">
                    {classTeacherName}
                  </p>
                )}
                <p className="font-bold text-[#000000] text-[11px]">Class Teacher</p>
              </div>
            </div>

            {/* Center: QR Verification Code */}
            <div className="flex justify-center">
              <div className="flex flex-col items-center text-center bg-[#FFFFFF] border border-[#000000] rounded-lg px-3 py-1.5">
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
                      color: '#065F46',
                      fontSize: '9.5px',
                      fontWeight: 800,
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
                    Scan to Verify
                  </div>
                </div>
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="MarkSheet Verification QR Code"
                    className="w-[68px] h-[68px] rounded border border-[#000000] bg-[#FFFFFF] p-0.5"
                  />
                ) : (
                  <div className="w-[68px] h-[68px] rounded border border-[#000000] bg-[#FFFFFF] flex items-center justify-center text-[#000000]">
                    <QrCode className="w-7 h-7" />
                  </div>
                )}
                <p className="text-[9.5px] font-bold font-mono-num text-[#000000] mt-1 leading-tight">
                  ID: {String(record.id || '').slice(0, 16)}
                </p>
              </div>
            </div>

            {/* Right: Headteacher Signature (Md. Sohel Rana) */}
            <div className="flex flex-col items-end text-center">
              <div className="w-56 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                {headteacherSigSrc ? (
                  <img
                    src={headteacherSigSrc}
                    alt="Headteacher Signature"
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer"
                    onError={() => setHtSigBroken(true)}
                    className="max-h-9 object-contain"
                  />
                ) : (
                  <span className="italic text-[#000000] text-xs font-bold">
                    {headteacherName}
                  </span>
                )}
              </div>
              <div className="w-56 text-center mt-1">
                <p className="font-extrabold text-[#000000] text-[12px] leading-tight">
                  {headteacherName}
                </p>
                <p className="font-bold text-[#000000] text-[10.5px] leading-tight mt-0.5">
                  Headteacher, Council Collegiate School and College
                </p>
              </div>
            </div>
          </footer>

          {pageNumber && totalPages && totalPages > 1 && (
            <div className="no-print text-right text-[10px] font-mono-num text-[#64748B] pt-0.5">
              Page {pageNumber} of {totalPages}
            </div>
          )}
          </div>
        </div>
      </div>
    </article>
  );
};
