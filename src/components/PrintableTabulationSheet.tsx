import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FALLBACK_SCHOOL_LOGO_SVG_DATA_URL } from '../lib/universalDownload';
import { compareMeritRanking, countFailedSubjects } from '../lib/utils';
import type { SubjectMark } from '../types';

export const TABULATION_ROWS_PER_PAGE = 10;

export interface TabulationRowData {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  examName: string;
  session?: string;
  subjects?: SubjectMark[];
  failedSubjectCount?: number;
  totalMarks: number;
  obtainedTotal: number;
  gpa: number;
  letterGrade: string;
}

export type RankedTabulationRow<T extends TabulationRowData = TabulationRowData> = T & {
  meritPosition: number;
  failedSubjectCount: number;
  passed: boolean;
};

export function formatEnglishOrdinal(rank: number): string {
  const n = Math.max(1, Math.floor(Number(rank) || 1));
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

/**
 * Re-export canonical Pass-First, Fail-Count-Based Merit Comparator:
 * 1) Failed Subject Count ascending (0 fails -> 1 fail -> 2 fails -> 3 fails...)
 * 2) Total Obtained Marks descending (highest to lowest within the same fail-count group)
 * 3) GPA descending, then previous Roll Number ascending
 */
export const compareTabulationMeritDesc = compareMeritRanking;

export function sortTabulationRowsDescending<T extends TabulationRowData>(
  rows: T[]
): Array<RankedTabulationRow<T>> {
  const withCounts = rows.map((row) => {
    const failedCount = countFailedSubjects(row);
    const passed =
      failedCount === 0 &&
      String(row.letterGrade || '').trim().toUpperCase() !== 'F' &&
      Number(row.gpa || 0) > 0;
    return {
      ...row,
      failedSubjectCount: failedCount,
      passed,
    };
  });

  const sorted = [...withCounts].sort(compareMeritRanking);
  return sorted.map((row, index) => ({
    ...row,
    meritPosition: index + 1,
  }));
}

export interface PrintableTabulationSheetProps {
  classNameLabel: string;
  examName: string;
  session: string;
  rows: TabulationRowData[];
  schoolCode?: string;
  emisCode?: string;
  schoolName?: string;
  address?: string;
  establishedYear?: string;
  schoolLogoUrl?: string;
  classTeacherName?: string;
  classTeacherSignature?: string;
  headteacherSignature?: string;
  paginateForPrint?: boolean;
  rowsPerPage?: number;
  onOpenStudentProfile?: (studentId: string) => void;
  onViewMarksheet?: (rowId: string) => void;
}

export const PrintableTabulationSheet: React.FC<PrintableTabulationSheetProps> = ({
  classNameLabel,
  examName,
  session,
  rows,
  schoolCode = '491957',
  emisCode = '0070240143',
  schoolName = 'Council Collegiate School and College',
  address = 'Council Bazar, Ranishankail, Thakurgaon',
  establishedYear = '2024',
  schoolLogoUrl,
  classTeacherName = '',
  classTeacherSignature = '',
  headteacherSignature = '',
  paginateForPrint = false,
  rowsPerPage = TABULATION_ROWS_PER_PAGE,
  onOpenStudentProfile,
  onViewMarksheet,
}) => {
  const rankedRows = sortTabulationRowsDescending(rows);

  const perPage = Math.max(1, Math.floor(rowsPerPage) || TABULATION_ROWS_PER_PAGE);
  const totalPages = Math.max(1, Math.ceil(rankedRows.length / perPage));
  const [activePageIndex, setActivePageIndex] = useState(0);

  // Reset to Page 1 whenever class, exam, session, or list size changes
  useEffect(() => {
    setActivePageIndex(0);
  }, [classNameLabel, examName, session, rankedRows.length]);

  const safeActivePageIndex = Math.min(activePageIndex, totalPages - 1);

  const pages: Array<{
    pageIndex: number;
    rows: Array<RankedTabulationRow<TabulationRowData>>;
  }> = [];

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
    pages.push({
      pageIndex,
      rows: rankedRows.slice(pageIndex * perPage, (pageIndex + 1) * perPage),
    });
  }

  const renderedPages = paginateForPrint ? pages : [pages[safeActivePageIndex]];

  const totalStudents = rankedRows.length;
  const passedCount = rankedRows.filter((r) => r.passed).length;
  const failedCount = totalStudents - passedCount;
  const passedTotals = rankedRows
    .filter((r) => r.passed)
    .map((r) => Number(r.obtainedTotal) || 0);
  const highestTotal =
    passedTotals.length > 0
      ? Math.max(...passedTotals)
      : totalStudents > 0
        ? Math.max(...rankedRows.map((r) => Number(r.obtainedTotal) || 0))
        : 0;

  const resolvedLogo = schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
  const resolvedSchoolCode = String(schoolCode || '491957').trim() || '491957';
  const resolvedEmisCode = String(emisCode || '0070240143').trim() || '0070240143';
  const resolvedSchoolName =
    String(schoolName || 'Council Collegiate School and College').trim() ||
    'Council Collegiate School and College';
  const resolvedAddress =
    String(address || 'Council Bazar, Ranishankail, Thakurgaon').trim() ||
    'Council Bazar, Ranishankail, Thakurgaon';
  const resolvedEstd = String(establishedYear || '2024').trim() || '2024';

  const startNum = totalStudents === 0 ? 0 : safeActivePageIndex * perPage + 1;
  const endNum = Math.min(totalStudents, (safeActivePageIndex + 1) * perPage);

  const renderPaginationBar = () => {
    if (paginateForPrint || totalPages <= 1) return null;
    return (
      <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white border border-[#E4E6EB] rounded-xl px-3 py-2.5 shadow-xs">
        <span className="text-xs font-semibold text-[#65676B] font-mono-num">
          Showing {startNum}&ndash;{endNum} of {totalStudents} students (Page{' '}
          {safeActivePageIndex + 1} of {totalPages})
        </span>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={safeActivePageIndex <= 0}
            onClick={() => setActivePageIndex((p) => Math.max(0, p - 1))}
            className="min-h-[34px] px-2.5 rounded-lg border border-[#CED0D4] bg-white hover:bg-[#F0F2F5] disabled:opacity-45 text-xs font-bold text-[#050505] inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>

          {Array.from({ length: totalPages }, (_, idx) => {
            const isCurrent = idx === safeActivePageIndex;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setActivePageIndex(idx)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-[#1877F2] text-white shadow-xs'
                    : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                }`}
              >
                Page {idx + 1}
              </button>
            );
          })}

          <button
            type="button"
            disabled={safeActivePageIndex >= totalPages - 1}
            onClick={() => setActivePageIndex((p) => Math.min(totalPages - 1, p + 1))}
            className="min-h-[34px] px-2.5 rounded-lg border border-[#CED0D4] bg-white hover:bg-[#F0F2F5] disabled:opacity-45 text-xs font-bold text-[#050505] inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className={paginateForPrint ? 'flex flex-col items-center gap-6 print:gap-0' : 'space-y-3'}>
      {renderPaginationBar()}

      {renderedPages.map(({ pageIndex, rows: pageRows }) => (
        <section
          key={`tabulation-page-${pageIndex + 1}`}
          data-tabulation-page="true"
          className={`tabulation-print-page bg-white text-[#0f172a] border border-slate-300 shadow-sm print:border-none print:shadow-none flex flex-col justify-between ${
            paginateForPrint
              ? 'w-[1122px] min-w-[1122px] max-w-[1122px] h-[794px] min-h-[794px] px-8 py-6'
              : 'w-full min-w-[580px] px-4 sm:px-6 py-5 rounded-xl'
          }`}
        >
          <div>
            {/* Top Institutional Header (Included on Every Page) */}
            <div className="border-b-2 border-[#0f172a] pb-2.5 mb-3">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#1e293b] mb-1 font-mono-num">
                <span>School Code: {resolvedSchoolCode}</span>
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10.5px] font-extrabold text-[#0f172a]">
                  Page {pageIndex + 1} of {totalPages}
                </span>
                <span>EMIS Code: {resolvedEmisCode}</span>
              </div>

              <div className="flex items-center justify-center gap-3 text-center">
                <img
                  src={resolvedLogo}
                  alt="School Logo"
                  className="w-11 h-11 rounded-full object-cover border border-slate-300 shrink-0 bg-white"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                  }}
                />
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#0f172a] leading-tight uppercase">
                    {resolvedSchoolName}
                  </h2>
                  <p className="text-xs font-semibold text-[#334155] mt-0.5">
                    {resolvedAddress} | ESTD-{resolvedEstd}
                  </p>
                  <div className="mt-1 inline-flex items-center gap-2 px-3 py-0.5 rounded bg-[#0f172a] text-white text-[10.5px] font-extrabold tracking-wider uppercase">
                    Tabulation Sheet (Merit Order)
                  </div>
                </div>
              </div>

              {/* Exam Metadata & Summary Strip */}
              <div className="mt-2.5 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold text-[#0f172a]">
                  <span>
                    <span className="text-slate-500 font-medium">Class:</span>{' '}
                    <strong>{classNameLabel}</strong>
                  </span>
                  <span>
                    <span className="text-slate-500 font-medium">Exam:</span>{' '}
                    <strong>{examName}</strong>
                  </span>
                  <span>
                    <span className="text-slate-500 font-medium">Session:</span>{' '}
                    <strong className="font-mono-num">{session}</strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold font-mono-num">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                    Students: {totalStudents}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Pass: {passedCount}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                    Fail: {failedCount}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                    Highest: {highestTotal}
                  </span>
                </div>
              </div>
            </div>

            {/* Clean 5-Column Tabulation Table (10 Students Per Page) */}
            <table className="w-full border-collapse border border-slate-400 text-[#0f172a]">
              <thead>
                <tr className="bg-slate-100 text-[#0f172a]">
                  <th className="border border-slate-400 px-3 py-2 text-center font-extrabold text-xs whitespace-nowrap w-[110px]">
                    Merit
                  </th>
                  <th className="border border-slate-400 px-3 py-2 text-center font-extrabold text-xs whitespace-nowrap w-[95px]">
                    Roll
                  </th>
                  <th className="border border-slate-400 px-4 py-2 text-left font-extrabold text-xs">
                    Student Name
                  </th>
                  <th className="border border-slate-400 px-3 py-2 text-center font-extrabold text-xs whitespace-nowrap w-[160px]">
                    Total Marks
                  </th>
                  <th className="border border-slate-400 px-3 py-2 text-center font-extrabold text-xs whitespace-nowrap w-[155px]">
                    GPA &amp; Grade
                  </th>
                  {onViewMarksheet && !paginateForPrint && (
                    <th className="no-print border border-slate-400 px-3 py-2 text-center font-extrabold text-xs whitespace-nowrap w-[95px]">
                      View
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => {
                  const meritLabel = formatEnglishOrdinal(row.meritPosition);
                  const meritBadgeClass =
                    row.passed && row.meritPosition === 1
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : row.passed && row.meritPosition === 2
                        ? 'bg-slate-200 text-slate-900 border-slate-300'
                        : row.passed && row.meritPosition === 3
                          ? 'bg-orange-100 text-orange-900 border-orange-300'
                          : row.passed
                            ? 'bg-blue-50 text-[#1877F2] border-blue-200'
                            : 'bg-rose-50 text-[#E41E3F] border-rose-200';

                  return (
                    <tr
                      key={row.id || `${row.studentId}-${row.rollNumber}`}
                      className="even:bg-slate-50/70 hover:bg-blue-50/40"
                    >
                      <td className="border border-slate-300 px-3 py-2 text-center font-mono-num font-extrabold whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-xs font-extrabold ${meritBadgeClass}`}
                        >
                          {meritLabel}
                        </span>
                      </td>

                      <td className="border border-slate-300 px-3 py-2 text-center font-mono-num font-bold text-xs sm:text-sm whitespace-nowrap">
                        {row.rollNumber}
                      </td>

                      <td className="border border-slate-300 px-4 py-2 font-bold text-xs sm:text-sm text-[#0f172a]">
                        {onOpenStudentProfile && !paginateForPrint ? (
                          <button
                            type="button"
                            onClick={() => onOpenStudentProfile(row.studentId)}
                            className="text-left font-bold text-[#0f172a] hover:text-[#1877F2] hover:underline cursor-pointer"
                          >
                            {row.studentName}
                          </button>
                        ) : (
                          <span>{row.studentName}</span>
                        )}
                      </td>

                      <td className="border border-slate-300 px-3 py-2 text-center font-mono-num font-extrabold text-xs sm:text-sm whitespace-nowrap">
                        {row.obtainedTotal}
                        <span className="text-[11px] font-semibold text-slate-500">
                          {' '}
                          / {row.totalMarks}
                        </span>
                      </td>

                      <td className="border border-slate-300 px-3 py-2 text-center font-mono-num whitespace-nowrap">
                        <span className="font-bold text-xs sm:text-sm text-[#0f172a]">
                          {Number(row.gpa || 0).toFixed(2)}
                        </span>{' '}
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-extrabold ${
                            row.passed
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-[#E41E3F]'
                          }`}
                        >
                          {row.letterGrade}
                        </span>
                      </td>

                      {onViewMarksheet && !paginateForPrint && (
                        <td className="no-print border border-slate-300 px-3 py-1.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewMarksheet(row.id)}
                            className="min-h-[30px] px-3 rounded-lg bg-[#E7F3FF] text-[#1877F2] text-xs font-bold hover:bg-[#D8EAFF] cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Bottom Signature Block (Included on Every Single A4 Landscape Page) */}
          <div className="mt-6 pt-3 flex items-end justify-between gap-8 px-6 break-inside-avoid">
            {/* Class Teacher Signature */}
            <div className="w-56 text-center">
              <div className="h-9 flex items-end justify-center mb-1">
                {classTeacherSignature ? (
                  <img
                    src={classTeacherSignature}
                    alt="Class Teacher Signature"
                    className="max-h-9 max-w-[160px] object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-slate-800 pt-1">
                <p className="text-xs font-extrabold text-[#0f172a]">Class Teacher</p>
                {classTeacherName ? (
                  <p className="text-[11px] font-semibold text-slate-600">{classTeacherName}</p>
                ) : null}
              </div>
            </div>

            {/* Page Indicator Caption */}
            <div className="text-center text-[10px] text-slate-500 pb-1">
              <p className="font-semibold">
                Page {pageIndex + 1} of {totalPages}
              </p>
              <p className="mt-0.5">
                {resolvedSchoolName} &middot; {classNameLabel}
              </p>
            </div>

            {/* Headteacher Signature */}
            <div className="w-64 text-center">
              <div className="h-9 flex items-end justify-center mb-1">
                {headteacherSignature ? (
                  <img
                    src={headteacherSignature}
                    alt="Headteacher Signature"
                    className="max-h-9 max-w-[160px] object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-slate-800 pt-1">
                <p className="text-xs font-extrabold text-[#0f172a]">
                  Md. Sohel Rana &mdash; Headteacher
                </p>
                <p className="text-[10px] font-semibold text-slate-600">{resolvedSchoolName}</p>
              </div>
            </div>
          </div>
        </section>
      ))}

      {renderPaginationBar()}
    </div>
  );
};
