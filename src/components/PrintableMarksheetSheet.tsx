import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, ShieldCheck, User } from 'lucide-react';
import type { MarksheetVerificationRecord } from '../types';
import { buildMarksheetVerifyUrl } from '../lib/marksheetImage';
import { FALLBACK_SCHOOL_LOGO_SVG_DATA_URL } from '../lib/universalDownload';
import {
  extractEducationYear,
  formatOrdinalRank,
  formatSubjectLabel,
  resolveOfficialSubject,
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
  schoolLogoFallback?: string;
  pageNumber?: number;
  totalPages?: number;
  onQrReady?: () => void;
}

/**
 * Clean English Institutional A4 MarkSheet Page (`794px` width, 1 student per A4 page).
 * Used for both Single Student and All-Class Bulk MarkSheet PDF exports.
 * Every `<img>` (logo, student photo, signatures, QR) is sanitized with safe fallbacks
 * so missing or broken images never crash rendering or printing.
 */
export const PrintableMarksheetSheet: React.FC<PrintableMarksheetSheetProps> = ({
  record,
  gradeScale,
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
  const examDisplayTitle = cleanExamName ? `${cleanExamName} ${sessionYear}` : sessionYear;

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

  const enrichedSubjects = useMemo(() => {
    return (Array.isArray(record.subjects) ? record.subjects : []).map((sub) => {
      const official = resolveOfficialSubject(sub.subject, sub.subjectCode);
      const writtenFull = Number(sub.writtenFull ?? sub.fullMarks ?? 0);
      const oralFull = Number(sub.oralFull ?? 0);
      const practicalFull = Number(sub.practicalFull ?? 0);
      const fullMarks = Number(sub.fullMarks || 100);
      const passMarks = Number(sub.passMarks ?? Math.round((fullMarks * 33) / 100));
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
  }, [record.subjects]);

  const showWrittenCol = enrichedSubjects.some((s) => s.writtenFull > 0);
  const showOralCol = enrichedSubjects.some((s) => s.oralFull > 0);
  const showPracticalCol = enrichedSubjects.some((s) => s.practicalFull > 0);

  const schoolCodeVal = String(record.schoolCode || '491957').trim() || '491957';
  const rawEmis = String(record.emisCode || '').trim();
  const emisCodeVal = !rawEmis || rawEmis === '00702040143' ? '0070240143' : rawEmis;
  const estdYearVal = String(record.establishedYear || '2024').trim() || '2024';

  const resolvedLogoSrc = !logoBroken
    ? isSafeImageSrc(record.schoolLogoUrl) ||
      isSafeImageSrc(schoolLogoFallback) ||
      resolveSchoolLogoUrl('') ||
      FALLBACK_SCHOOL_LOGO_SVG_DATA_URL
    : FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;

  const studentPhotoSrc = !photoBroken ? isSafeImageSrc(record.studentAvatarUrl) : '';
  const classTeacherSigSrc = !ctSigBroken ? isSafeImageSrc(record.classTeacherSignature) : '';
  const headteacherSigSrc = !htSigBroken ? isSafeImageSrc(record.headteacherSignature) : '';
  const classTeacherName = String(record.classTeacherName || '').trim();
  const headteacherName = 'Md. Sohel Rana';

  return (
    <article
      data-bulk-marksheet-page="true"
      className="bulk-marksheet-page pdf-print-page w-[794px] min-w-[794px] bg-[#FFFFFF] text-[#050505] p-7 box-border mx-auto shadow-md border border-[#E2E8F0] print:shadow-none print:border-none"
    >
      <div className="border-2 border-[#0B3B8C] rounded-xl p-5 space-y-4 bg-[#FFFFFF]">
        {/* 1. Official English Header: Top Code Strip + Centered School Logo & Identity */}
        <header className="border-b-2 border-[#1E3A8A] pb-3">
          <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#E2E8F0] text-[11px]">
            <span className="font-mono-num font-bold text-[#0B3B8C]">
              School Code: {schoolCodeVal}
            </span>
            <span className="font-mono-num font-bold text-[#0B3B8C]">
              EMIS Code: {emisCodeVal}
            </span>
          </div>

          <div className="flex flex-col items-center text-center gap-1.5">
            <img
              src={resolvedLogoSrc}
              alt="Council Collegiate School and College"
              data-pdf-logo="true"
              crossOrigin="anonymous"
              referrerPolicy="no-referrer"
              onError={() => setLogoBroken(true)}
              className="w-14 h-14 object-contain shrink-0"
            />
            <h1 className="text-[20px] font-extrabold text-[#172554] leading-tight tracking-tight">
              {record.schoolName || 'Council Collegiate School and College'}
            </h1>
            <p className="text-[11px] font-semibold text-[#374151] leading-snug">
              Council Bazar, Ranishankail, Thakurgaon | ESTD-{estdYearVal}
            </p>
            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              <span className="inline-block leading-none py-1.5 px-3 bg-[#1E3A8A] text-[#FFFFFF] text-[10px] font-bold tracking-wider uppercase rounded">
                ACADEMIC TRANSCRIPT
              </span>
              <span className="text-xs font-extrabold text-[#0B3B8C]">{examDisplayTitle}</span>
              <span className="text-[11px] font-semibold text-[#4B5563] font-mono-num">
                Session: {sessionYear}
              </span>
            </div>
          </div>
        </header>

        {/* 2. Student Information Block + Passport Photo with Fallback Placeholder */}
        <section className="flex justify-between items-center bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg p-3.5">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs flex-1 min-w-0">
            <div className="col-span-2">
              <span className="text-[10px] text-[#6B7280] block">Student&apos;s Name</span>
              <span className="font-bold text-[#111827] text-[13px]">
                {record.studentName || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#6B7280] block">Father&apos;s Name</span>
              <span className="font-semibold text-[#1F2937]">{record.fatherName || '—'}</span>
            </div>
            <div>
              <span className="text-[10px] text-[#6B7280] block">Mother&apos;s Name</span>
              <span className="font-semibold text-[#1F2937]">{record.motherName || '—'}</span>
            </div>
            <div>
              <span className="text-[10px] text-[#6B7280] block">Class &amp; Section</span>
              <span className="font-semibold text-[#1F2937]">
                {record.className} ({record.section || 'A'})
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#6B7280] block">Roll Number</span>
              <span className="font-bold font-mono-num text-[#111827]">
                {record.rollNumber || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#6B7280] block">Final Result (GPA)</span>
              <span
                className={`font-bold font-mono-num ${
                  record.letterGrade === 'F' ? 'text-[#E41E3F]' : 'text-[#1E3A8A]'
                }`}
              >
                GPA {Number(record.gpa || 0).toFixed(2)} ({record.letterGrade || 'F'})
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#6B7280] block">Merit Position</span>
              <span className="font-semibold font-mono-num text-[#1F2937]">
                {record.meritRank
                  ? `${formatOrdinalRank(record.meritRank, 'en')}${
                      record.classTotalStudents ? ` (of ${record.classTotalStudents})` : ''
                    }`
                  : '—'}
              </span>
            </div>
            {classTeacherName && (
              <div className="col-span-2">
                <span className="text-[10px] text-[#6B7280] block">Class Teacher</span>
                <span className="font-semibold text-[#1F2937]">{classTeacherName}</span>
              </div>
            )}
          </div>

          <div
            data-keep-overflow-hidden="true"
            className="w-[82px] h-[98px] border border-[#CBD5E1] rounded-md overflow-hidden bg-[#FFFFFF] flex items-center justify-center shrink-0 ml-4"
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
              <div className="text-center text-[#9CA3AF] text-[9px] p-1 flex flex-col items-center justify-center">
                <User className="w-5 h-5 mb-0.5" />
                <span>PHOTO</span>
              </div>
            )}
          </div>
        </section>

        {/* 3. Compact Horizontal Grading Scale Above Marks Table */}
        <section className="border border-[#CBD5E1] rounded-lg overflow-hidden bg-[#FFFFFF]">
          <div className="bg-[#1E3A8A] text-[#FFFFFF] px-3 py-1 text-[10px] font-bold tracking-wider uppercase flex items-center justify-between">
            <span>Grading Scale</span>
            <span className="font-normal opacity-90">Grade · Marks % · GPA</span>
          </div>
          <div className="grid grid-cols-7 divide-x divide-[#CBD5E1] text-center bg-[#F8FAFC]">
            {gradeScaleRows.map((row) => (
              <div key={row.grade} className="py-1.5 px-1">
                <div
                  className={`text-[11px] font-extrabold leading-tight ${
                    row.grade === 'F' ? 'text-[#DC2626]' : 'text-[#0B3B8C]'
                  }`}
                >
                  {row.grade}
                </div>
                <div className="text-[9px] font-mono-num text-[#374151] leading-tight mt-0.5">
                  {row.minPercent}-{row.maxPercent}%
                </div>
                <div className="text-[9px] font-mono-num font-bold text-[#111827] leading-tight">
                  {row.gpa.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Subject-Wise Marks Table */}
        <section className="w-full">
          <table className="w-full text-xs border-collapse border border-[#94A3B8]">
            <thead>
              <tr className="bg-[#EFF6FF] text-[#0B3B8C] text-left font-extrabold">
                <th className="border border-[#94A3B8] px-3 py-2">Subject (Code &amp; Name)</th>
                <th className="border border-[#94A3B8] px-2 py-2 text-center">Full</th>
                <th className="border border-[#94A3B8] px-2 py-2 text-center">Pass</th>
                {showWrittenCol && (
                  <th className="border border-[#94A3B8] px-2 py-2 text-center">Written</th>
                )}
                {showOralCol && (
                  <th className="border border-[#94A3B8] px-2 py-2 text-center">Oral</th>
                )}
                {showPracticalCol && (
                  <th className="border border-[#94A3B8] px-2 py-2 text-center">Practical</th>
                )}
                <th className="border border-[#94A3B8] px-2 py-2 text-center">Obtained</th>
                <th className="border border-[#94A3B8] px-2 py-2 text-center">Grade</th>
                <th className="border border-[#94A3B8] px-2 py-2 text-center">GP</th>
              </tr>
            </thead>
            <tbody>
              {enrichedSubjects.map((sub, i) => (
                <tr key={`${sub.subjectCode}-${i}`} className={i % 2 === 0 ? 'bg-[#FFFFFF]' : 'bg-[#F8FAFC]'}>
                  <td className="border border-[#CBD5E1] px-3 py-2 font-semibold text-[#050505]">
                    {formatSubjectLabel(sub.subject, sub.subjectCode)}
                  </td>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#334155]">
                    {sub.fullMarks}
                  </td>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#334155]">
                    {sub.passMarks}
                  </td>
                  {showWrittenCol && (
                    <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#050505]">
                      {sub.writtenFull > 0
                        ? `${sub.writtenMarks ?? sub.obtainedMarks}/${sub.writtenFull}`
                        : '—'}
                    </td>
                  )}
                  {showOralCol && (
                    <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#050505]">
                      {sub.oralFull > 0 ? `${sub.oralMarks ?? 0}/${sub.oralFull}` : '—'}
                    </td>
                  )}
                  {showPracticalCol && (
                    <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num text-[#050505]">
                      {sub.practicalFull > 0
                        ? `${sub.practicalMarks ?? 0}/${sub.practicalFull}`
                        : '—'}
                    </td>
                  )}
                  <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num font-bold text-[#050505]">
                    {sub.obtainedMarks}
                  </td>
                  <td
                    className={`border border-[#CBD5E1] px-2 py-2 text-center font-bold ${
                      sub.grade === 'F' ? 'text-[#E41E3F]' : 'text-[#047857]'
                    }`}
                  >
                    {sub.grade}
                  </td>
                  <td className="border border-[#CBD5E1] px-2 py-2 text-center font-mono-num font-semibold text-[#0B3B8C]">
                    {Number(sub.gpa || 0).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#EFF6FF] font-extrabold text-[#050505]">
                <td className="border border-[#94A3B8] px-3 py-2">Grand Total</td>
                <td className="border border-[#94A3B8] px-2 py-2 text-center font-mono-num">
                  {record.totalMarks}
                </td>
                <td className="border border-[#94A3B8] px-2 py-2 text-center">—</td>
                {showWrittenCol && (
                  <td className="border border-[#94A3B8] px-2 py-2 text-center">—</td>
                )}
                {showOralCol && (
                  <td className="border border-[#94A3B8] px-2 py-2 text-center">—</td>
                )}
                {showPracticalCol && (
                  <td className="border border-[#94A3B8] px-2 py-2 text-center">—</td>
                )}
                <td className="border border-[#94A3B8] px-2 py-2 text-center font-mono-num text-[#0B3B8C]">
                  {record.obtainedTotal}
                </td>
                <td
                  className={`border border-[#94A3B8] px-2 py-2 text-center ${
                    record.letterGrade === 'F' ? 'text-[#E41E3F]' : 'text-[#047857]'
                  }`}
                >
                  {record.letterGrade}
                </td>
                <td className="border border-[#94A3B8] px-2 py-2 text-center font-mono-num text-[#0B3B8C]">
                  {Number(record.gpa || 0).toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </section>

        {/* 5. Footer: Class Teacher Signature | Verification QR Code | Headteacher Signature (Md. Sohel Rana) */}
        <footer className="pt-5 grid grid-cols-3 items-end gap-4 text-xs border-t border-[#E2E8F0] mt-3">
          {/* Left: Class Teacher Signature */}
          <div className="flex flex-col items-start text-center">
            <div className="w-44 border-b border-[#050505] h-11 flex items-end justify-center pb-1">
              {classTeacherSigSrc ? (
                <img
                  src={classTeacherSigSrc}
                  alt="Class Teacher Signature"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  onError={() => setCtSigBroken(true)}
                  className="max-h-10 object-contain"
                />
              ) : classTeacherName ? (
                <span className="italic text-[#0B3B8C] text-xs">{classTeacherName}</span>
              ) : null}
            </div>
            <div className="w-44 text-center mt-1">
              {classTeacherName && (
                <p className="font-bold text-[#050505] leading-tight">{classTeacherName}</p>
              )}
              <p className="font-semibold text-[#65676B]">Class Teacher</p>
            </div>
          </div>

          {/* Center: QR Verification Code */}
          <div className="flex justify-center">
            <div className="flex flex-col items-center text-center bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-4 py-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#065F46] text-[10px] font-extrabold mb-1.5">
                <ShieldCheck className="w-3 h-3" />
                Scan to Verify
              </span>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="MarkSheet Verification QR Code"
                  className="w-20 h-20 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1"
                />
              ) : (
                <div className="w-20 h-20 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] flex items-center justify-center text-[#94A3B8]">
                  <QrCode className="w-8 h-8" />
                </div>
              )}
              <p className="text-[10px] font-mono-num text-[#65676B] mt-1">
                ID: {String(record.id || '').slice(0, 18)}
              </p>
            </div>
          </div>

          {/* Right: Headteacher Signature (Md. Sohel Rana) */}
          <div className="flex flex-col items-end text-center">
            <div className="w-44 border-b border-[#050505] h-11 flex items-end justify-center pb-1">
              {headteacherSigSrc ? (
                <img
                  src={headteacherSigSrc}
                  alt="Headteacher Signature"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  onError={() => setHtSigBroken(true)}
                  className="max-h-10 object-contain"
                />
              ) : (
                <span className="italic text-[#0B3B8C]">{headteacherName}</span>
              )}
            </div>
            <div className="w-44 text-center mt-1">
              <p className="font-bold text-[#050505] leading-tight">{headteacherName}</p>
              <p className="font-semibold text-[#65676B]">Headteacher</p>
            </div>
          </div>
        </footer>

        {pageNumber && totalPages && totalPages > 1 && (
          <div className="no-print text-right text-[10px] font-mono-num text-[#64748B] pt-1">
            Page {pageNumber} of {totalPages}
          </div>
        )}
      </div>
    </article>
  );
};
