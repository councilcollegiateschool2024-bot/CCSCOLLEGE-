import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FALLBACK_SCHOOL_LOGO_SVG_DATA_URL } from '../lib/universalDownload';
import {
  calculateOverallResult,
  compareMeritRanking,
  countAttemptedSubjects,
  countFailedSubjects,
  countPassedSubjects,
  getTabulationSubjectColumnsForClass,
  isAttemptedSubjectMark,
  isSubjectFailed,
  normalizeSubjectKey,
} from '../lib/utils';
import type { SubjectMark, TabulationSubjectColumn } from '../types';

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
  passedSubjectCount?: number;
  totalMarks: number;
  obtainedTotal: number;
  gpa: number;
  letterGrade: string;
}

export type RankedTabulationRow<T extends TabulationRowData = TabulationRowData> = T & {
  meritPosition: number | null;
  attemptedCount: number;
  passedSubjectCount: number;
  failedSubjectCount: number;
  missedConductedExam: boolean;
  passed: boolean;
};

type SubjectComponentKey = 'written' | 'oral' | 'practical' | 'total';

interface SubjectSubColumnDef {
  key: SubjectComponentKey;
  label: string;
}

interface ResolvedGroupedSubjectColumn extends TabulationSubjectColumn {
  hasBreakdown: boolean;
  subColumns: SubjectSubColumnDef[];
  activeComponentCount: number;
  soleComponentKey: 'written' | 'oral' | 'practical' | null;
}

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
 * Resolves dynamic subject columns strictly from each subject's configured mark distribution:
 * - If a subject has 2+ active mark divisions (e.g. Written + Oral, Written + Practical, or
 *   Written + Oral + Practical), render grouped sub-columns for ONLY those configured components + Tot.
 * - If a subject has NO mark divisions (single combined mark only — 0 or 1 active component),
 *   render ONLY a single standard column directly under the subject name (no sub-columns).
 */
function buildSubjectSubColumns(col: TabulationSubjectColumn): ResolvedGroupedSubjectColumn {
  const wFull = Math.max(0, Number(col.writtenFull) || 0);
  const oFull = Math.max(0, Number(col.oralFull) || 0);
  const pFull = Math.max(0, Number(col.practicalFull) || 0);

  const componentCols: SubjectSubColumnDef[] = [];
  if (wFull > 0) componentCols.push({ key: 'written', label: 'Wr' });
  if (oFull > 0) componentCols.push({ key: 'oral', label: 'Oral' });
  if (pFull > 0) componentCols.push({ key: 'practical', label: 'Prac' });

  if (componentCols.length >= 2) {
    return {
      ...col,
      hasBreakdown: true,
      subColumns: [...componentCols, { key: 'total', label: 'Tot' }],
      activeComponentCount: componentCols.length,
      soleComponentKey: null,
    };
  }

  const soleComponentKey =
    componentCols.length === 1
      ? (componentCols[0].key as 'written' | 'oral' | 'practical')
      : null;

  return {
    ...col,
    hasBreakdown: false,
    subColumns: [{ key: 'total', label: '' }],
    activeComponentCount: componentCols.length,
    soleComponentKey,
  };
}

/**
 * Extracts exact component mark or Subject Total for a student's subject entry.
 * Strict Blank Cell Rule: returns "" whenever the student was absent/unattempted or
 * no mark was entered for that component (never outputs 0, 00, -, N/A, or AB).
 */
function resolveTabulationCellText(
  sub: SubjectMark | undefined,
  col: ResolvedGroupedSubjectColumn,
  subColKey: SubjectComponentKey
): string {
  if (!sub || !isAttemptedSubjectMark(sub)) return '';

  const rawW = sub.writtenMarks !== undefined && sub.writtenMarks !== null ? Number(sub.writtenMarks) : NaN;
  const rawO = sub.oralMarks !== undefined && sub.oralMarks !== null ? Number(sub.oralMarks) : NaN;
  const rawP = sub.practicalMarks !== undefined && sub.practicalMarks !== null ? Number(sub.practicalMarks) : NaN;

  const validW = Number.isFinite(rawW) && rawW > 0 ? rawW : null;
  const validO = Number.isFinite(rawO) && rawO > 0 ? rawO : null;
  const validP = Number.isFinite(rawP) && rawP > 0 ? rawP : null;

  const componentSum = (validW || 0) + (validO || 0) + (validP || 0);
  const rawObtained = Number(sub.obtainedMarks);
  const validObtained = Number.isFinite(rawObtained) && rawObtained > 0 ? rawObtained : null;

  const computedTotal =
    componentSum > 0
      ? Math.min(Math.max(1, Number(sub.fullMarks) || col.fullMarks || 100), componentSum)
      : validObtained;

  if (subColKey === 'total') {
    return computedTotal !== null ? String(computedTotal) : '';
  }

  if (subColKey === 'written') {
    if (validW !== null) return String(validW);
    // Legacy single-component record where obtainedMarks holds the sole Written score
    if (col.soleComponentKey === 'written' && componentSum === 0 && validObtained !== null) {
      return String(validObtained);
    }
    return '';
  }

  if (subColKey === 'oral') {
    if (validO !== null) return String(validO);
    if (col.soleComponentKey === 'oral' && componentSum === 0 && validObtained !== null) {
      return String(validObtained);
    }
    return '';
  }

  if (subColKey === 'practical') {
    if (validP !== null) return String(validP);
    if (col.soleComponentKey === 'practical' && componentSum === 0 && validObtained !== null) {
      return String(validObtained);
    }
    return '';
  }

  return '';
}

/**
 * Re-export canonical Pass-First, Fail-Count & Pass-Count Merit Comparator:
 * 1) Failed Subject Count ascending (0 fails -> 1 fail -> 2 fails...)
 * 2) Passed Subject Count descending
 * 3) Total Obtained Marks descending (highest to lowest)
 * 4) GPA descending, then Roll Number ascending
 */
export const compareTabulationMeritDesc = compareMeritRanking;

export function sortTabulationRowsDescending<T extends TabulationRowData>(
  rows: T[]
): Array<RankedTabulationRow<T>> {
  const enriched = rows.map((row) => {
    const hasSubjectList = Array.isArray(row.subjects) && row.subjects.length > 0;
    const attemptedSubjects = hasSubjectList
      ? (row.subjects || [])
          .filter(isAttemptedSubjectMark)
          .map((sub) => {
            // Recompute each subject's obtainedMarks accurately from entered component marks when present
            const w = Math.max(0, Number(sub.writtenMarks ?? 0) || 0);
            const o = Math.max(0, Number(sub.oralMarks ?? 0) || 0);
            const p = Math.max(0, Number(sub.practicalMarks ?? 0) || 0);
            const sum = w + o + p;
            const full = Math.max(1, Number(sub.fullMarks) || 100);
            if (sum > 0 && sum !== Number(sub.obtainedMarks)) {
              return { ...sub, obtainedMarks: Math.min(full, sum) };
            }
            return sub;
          })
      : [];

    // Recompute totals/GPA/grade strictly from attempted subjects whenever subject data is present
    const recalculated = hasSubjectList ? calculateOverallResult(attemptedSubjects) : null;
    const obtainedTotal = recalculated ? recalculated.obtainedTotal : Number(row.obtainedTotal) || 0;
    const totalMarks = recalculated ? recalculated.totalMarks : Number(row.totalMarks) || 0;
    const gpa = recalculated ? recalculated.gpa : Number(row.gpa) || 0;
    const letterGrade = recalculated
      ? recalculated.letterGrade
      : String(row.letterGrade || 'F').trim();

    const attemptedCount = hasSubjectList
      ? countAttemptedSubjects({ subjects: attemptedSubjects })
      : totalMarks > 0 || obtainedTotal > 0
        ? Math.max(1, Number(row.passedSubjectCount || 0) + Number(row.failedSubjectCount || 0))
        : 0;
    const failedCount = hasSubjectList
      ? countFailedSubjects({ subjects: attemptedSubjects })
      : countFailedSubjects(row);
    const passedSubjectCount = hasSubjectList
      ? countPassedSubjects({ subjects: attemptedSubjects })
      : Math.max(0, attemptedCount - failedCount);

    const passed =
      attemptedCount > 0 &&
      failedCount === 0 &&
      String(letterGrade || '').trim().toUpperCase() !== 'F' &&
      Number(gpa || 0) > 0;

    return {
      ...row,
      ...(hasSubjectList ? { subjects: attemptedSubjects } : {}),
      obtainedTotal,
      totalMarks,
      gpa,
      letterGrade,
      attemptedCount,
      passedSubjectCount,
      failedSubjectCount: failedCount,
      passed,
    };
  });

  // Determine the maximum number of subjects actually conducted/attempted by students in this class exam
  const maxAttemptedInClass = enriched.reduce(
    (max, item) => (item.attemptedCount > max ? item.attemptedCount : max),
    0
  );

  const sorted = [...enriched].sort(compareMeritRanking);

  let nextMeritRank = 1;
  return sorted.map((row) => {
    const missedConductedExam =
      maxAttemptedInClass > 0 && row.attemptedCount < maxAttemptedInClass;
    const eligibleForMerit = row.passed && !missedConductedExam;
    const meritPosition = eligibleForMerit ? nextMeritRank++ : null;

    return {
      ...row,
      missedConductedExam,
      meritPosition,
    };
  });
}

export interface PrintableTabulationSheetProps {
  classNameLabel: string;
  examName: string;
  session: string;
  rows: TabulationRowData[];
  subjectColumns?: TabulationSubjectColumn[];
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
  subjectColumns,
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
  const rankedRows = useMemo(() => sortTabulationRowsDescending(rows), [rows]);

  const resolvedColumns = useMemo<ResolvedGroupedSubjectColumn[]>(() => {
    let baseCols: TabulationSubjectColumn[];

    if (Array.isArray(subjectColumns) && subjectColumns.length > 0) {
      const colMap = new Map<string, TabulationSubjectColumn>();
      const order: string[] = [];
      for (const col of subjectColumns) {
        const key = col.key || normalizeSubjectKey(col.name, col.code);
        if (!key || colMap.has(key)) continue;
        colMap.set(key, { ...col, key });
        order.push(key);
      }
      // Enrich component splits & merge any extra recorded subject from student rows
      for (const row of rankedRows) {
        for (const sub of row.subjects || []) {
          if (!isAttemptedSubjectMark(sub)) continue;
          const key = normalizeSubjectKey(sub.subject, sub.subjectCode);
          if (!key) continue;
          const subWFull = Math.max(0, Number(sub.writtenFull) || 0);
          const subOFull = Math.max(0, Number(sub.oralFull) || 0);
          const subPFull = Math.max(0, Number(sub.practicalFull) || 0);
          const subWMark = Math.max(0, Number(sub.writtenMarks) || 0);
          const subOMark = Math.max(0, Number(sub.oralMarks) || 0);
          const subPMark = Math.max(0, Number(sub.practicalMarks) || 0);

          const existing = colMap.get(key);
          if (!existing) {
            const fullMarks = Math.max(1, Number(sub.fullMarks) || 100);
            const wF = subWFull > 0 ? subWFull : subWMark > 0 ? fullMarks : 0;
            const oF = subOFull > 0 ? subOFull : subOMark > 0 ? fullMarks : 0;
            const pF = subPFull > 0 ? subPFull : subPMark > 0 ? fullMarks : 0;
            colMap.set(key, {
              key,
              code: String(sub.subjectCode || '').trim(),
              name: String(sub.subject || '').trim(),
              fullMarks,
              writtenFull: wF === 0 && oF === 0 && pF === 0 ? fullMarks : wF,
              oralFull: oF,
              practicalFull: pF,
            });
            order.push(key);
          } else {
            // Only infer component splits from student rows when the column had NO configured split at all;
            // never override or add unconfigured components onto a configured class subject.
            const existingHasConfiguredSplit =
              (Number(existing.writtenFull) || 0) > 0 ||
              (Number(existing.oralFull) || 0) > 0 ||
              (Number(existing.practicalFull) || 0) > 0;
            if (!existingHasConfiguredSplit) {
              if (subWFull > 0 || subWMark > 0) {
                existing.writtenFull = subWFull > 0 ? subWFull : existing.fullMarks;
              }
              if (subOFull > 0 || subOMark > 0) {
                existing.oralFull = subOFull > 0 ? subOFull : existing.fullMarks;
              }
              if (subPFull > 0 || subPMark > 0) {
                existing.practicalFull = subPFull > 0 ? subPFull : existing.fullMarks;
              }
            }
          }
        }
      }
      baseCols = order.map((k) => colMap.get(k)!);
    } else {
      baseCols = getTabulationSubjectColumnsForClass(classNameLabel, undefined, rankedRows);
    }

    return baseCols.map(buildSubjectSubColumns);
  }, [classNameLabel, rankedRows, subjectColumns]);

  const hasAnyBreakdown = useMemo(
    () => resolvedColumns.some((c) => c.hasBreakdown),
    [resolvedColumns]
  );

  const totalSubColCount = useMemo(
    () => resolvedColumns.reduce((sum, c) => sum + c.subColumns.length, 0),
    [resolvedColumns]
  );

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
  const isDenseLayout = totalSubColCount >= 16;
  const headerRowSpan = hasAnyBreakdown ? 2 : 1;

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
              ? 'w-[1122px] min-w-[1122px] max-w-[1122px] h-[794px] min-h-[794px] px-4 py-4'
              : isDenseLayout
                ? 'w-full min-w-[1120px] px-3 sm:px-4 py-4 rounded-xl'
                : 'w-full min-w-[920px] px-4 py-4 rounded-xl'
          }`}
        >
          <div>
            {/* Top Institutional Header (Included on Every A4 Landscape Page) */}
            <div className="border-b-2 border-[#0f172a] pb-2 mb-2">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-[#1e293b] mb-0.5 font-mono-num">
                <span>School Code: {resolvedSchoolCode}</span>
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-[#0f172a]">
                  Page {pageIndex + 1} of {totalPages}
                </span>
                <span>EMIS Code: {resolvedEmisCode}</span>
              </div>

              <div className="flex items-center justify-center gap-2.5 text-center">
                <img
                  src={resolvedLogo}
                  alt="School Logo"
                  className="w-10 h-10 rounded-full object-cover border border-slate-300 shrink-0 bg-white"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                  }}
                />
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#0f172a] leading-tight uppercase">
                    {resolvedSchoolName}
                  </h2>
                  <p className="text-[11px] font-semibold text-[#334155] mt-0.5">
                    {resolvedAddress} | ESTD-{resolvedEstd}
                  </p>
                  <div className="mt-1 inline-flex items-center gap-2 px-2.5 py-0.5 rounded bg-[#0f172a] text-white text-[9.5px] font-extrabold tracking-wider uppercase">
                    Tabulation Sheet (Merit Order)
                  </div>
                </div>
              </div>

              {/* Exam Metadata & Summary Strip */}
              <div className="mt-1.5 pt-1.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-semibold text-[#0f172a]">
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
                  <span>
                    <span className="text-slate-500 font-medium">Subjects:</span>{' '}
                    <strong className="font-mono-num">{resolvedColumns.length}</strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold font-mono-num">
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

            {/* Full Class-Specific Dynamic Subject Tabulation Table (10 Students Per Page) */}
            <table className="w-full table-fixed border-collapse border border-slate-500 text-[#0f172a]">
              <thead>
                {/* Row 1: Top Headers (Split subjects span their active sub-columns; single-mark subjects occupy 1 standard column) */}
                <tr className="bg-slate-100 text-[#0f172a]">
                  <th
                    rowSpan={headerRowSpan}
                    className={`border border-slate-400 border-r-slate-500 px-1 py-1.5 text-center font-extrabold leading-tight ${
                      isDenseLayout ? 'text-[9px] w-[40px]' : 'text-[10px] w-[46px]'
                    }`}
                  >
                    Merit
                  </th>
                  <th
                    rowSpan={headerRowSpan}
                    className={`border border-slate-400 border-r-slate-500 px-0.5 py-1.5 text-center font-extrabold leading-tight ${
                      isDenseLayout ? 'text-[9px] w-[32px]' : 'text-[10px] w-[36px]'
                    }`}
                  >
                    Roll
                  </th>
                  <th
                    rowSpan={headerRowSpan}
                    className={`border border-slate-400 border-r-slate-500 px-1.5 py-1.5 text-left font-extrabold leading-tight ${
                      isDenseLayout ? 'text-[9.5px] w-[124px]' : 'text-[10px] w-[144px]'
                    }`}
                  >
                    Student Name
                  </th>
                  {resolvedColumns.map((col) =>
                    col.hasBreakdown ? (
                      <th
                        key={col.key}
                        colSpan={col.subColumns.length}
                        className={`border border-slate-400 border-r-slate-500 px-0.5 py-1 text-center font-extrabold align-middle break-words ${
                          isDenseLayout
                            ? 'text-[8.5px] leading-[1.1]'
                            : 'text-[9.5px] leading-[1.15]'
                        }`}
                      >
                        {col.name}
                      </th>
                    ) : (
                      <th
                        key={col.key}
                        rowSpan={headerRowSpan}
                        className={`border border-slate-400 border-r-slate-500 px-1 py-1.5 text-center font-extrabold align-middle break-words ${
                          isDenseLayout
                            ? 'text-[8.5px] leading-[1.15]'
                            : 'text-[9.5px] leading-[1.15]'
                        } ${
                          totalSubColCount >= 12 && col.name.length >= 18 ? 'w-[74px]' : ''
                        }`}
                      >
                        {col.name}
                      </th>
                    )
                  )}
                  <th
                    rowSpan={headerRowSpan}
                    className={`border border-slate-400 border-r-slate-500 px-0.5 py-1.5 text-center font-extrabold leading-tight ${
                      isDenseLayout ? 'text-[8.5px] w-[48px]' : 'text-[9.5px] w-[56px]'
                    }`}
                  >
                    Grand Total
                  </th>
                  <th
                    rowSpan={headerRowSpan}
                    className={`border border-slate-400 px-0.5 py-1.5 text-center font-extrabold leading-tight ${
                      isDenseLayout ? 'text-[8.5px] w-[36px]' : 'text-[9.5px] w-[42px]'
                    }`}
                  >
                    GPA
                  </th>
                  <th
                    rowSpan={headerRowSpan}
                    className={`border border-slate-400 px-0.5 py-1.5 text-center font-extrabold leading-tight ${
                      isDenseLayout ? 'text-[8.5px] w-[36px]' : 'text-[9.5px] w-[42px]'
                    }`}
                  >
                    Grade
                  </th>
                  {onViewMarksheet && !paginateForPrint && (
                    <th
                      rowSpan={headerRowSpan}
                      className="no-print border border-slate-400 px-1 py-1.5 text-center font-extrabold text-[9.5px] leading-tight w-[48px]"
                    >
                      View
                    </th>
                  )}
                </tr>

                {/* Row 2: Rendered ONLY when at least one subject has configured mark divisions (Wr / Oral / Prac / Tot) */}
                {hasAnyBreakdown && (
                  <tr className="bg-slate-50 text-[#1e293b]">
                    {resolvedColumns
                      .filter((col) => col.hasBreakdown)
                      .map((col) =>
                        col.subColumns.map((subCol, subIdx) => {
                          const isLastInGroup = subIdx === col.subColumns.length - 1;
                          const isTotalCol = subCol.key === 'total';
                          return (
                            <th
                              key={`${col.key}-${subCol.key}`}
                              className={`border border-slate-400 px-0.5 py-0.5 text-center leading-none whitespace-nowrap ${
                                isLastInGroup ? 'border-r-slate-500' : ''
                              } ${
                                isTotalCol
                                  ? 'bg-slate-200/75 font-extrabold text-[#0f172a]'
                                  : 'font-bold text-slate-600'
                              } ${isDenseLayout ? 'text-[7.5px]' : 'text-[8.5px]'}`}
                            >
                              {subCol.label}
                            </th>
                          );
                        })
                      )}
                  </tr>
                )}
              </thead>

              <tbody>
                {pageRows.map((row) => {
                  // Index this student's attempted subject marks by canonical subject key
                  const markByColKey = new Map<string, SubjectMark>();
                  for (const sub of row.subjects || []) {
                    if (!isAttemptedSubjectMark(sub)) continue;
                    const key = normalizeSubjectKey(sub.subject, sub.subjectCode);
                    if (key) markByColKey.set(key, sub);
                  }

                  const meritLabel =
                    row.meritPosition !== null ? formatEnglishOrdinal(row.meritPosition) : '';
                  const meritBadgeClass =
                    row.meritPosition === 1
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : row.meritPosition === 2
                        ? 'bg-slate-200 text-slate-900 border-slate-300'
                        : row.meritPosition === 3
                          ? 'bg-orange-100 text-orange-900 border-orange-300'
                          : 'bg-blue-50 text-[#1877F2] border-blue-200';

                  return (
                    <tr
                      key={row.id || `${row.studentId}-${row.rollNumber}`}
                      className="even:bg-slate-50/60 hover:bg-blue-50/40"
                    >
                      <td className="border border-slate-300 border-r-slate-500 px-0.5 py-1.5 text-center font-mono-num font-extrabold whitespace-nowrap">
                        {meritLabel ? (
                          <span
                            className={`inline-block px-1 py-0.5 rounded border font-extrabold leading-none ${
                              isDenseLayout ? 'text-[9px]' : 'text-[10px]'
                            } ${meritBadgeClass}`}
                          >
                            {meritLabel}
                          </span>
                        ) : (
                          ''
                        )}
                      </td>

                      <td
                        className={`border border-slate-300 border-r-slate-500 px-0.5 py-1.5 text-center font-mono-num font-bold whitespace-nowrap ${
                          isDenseLayout ? 'text-[9.5px]' : 'text-[10.5px]'
                        }`}
                      >
                        {row.rollNumber}
                      </td>

                      <td
                        className={`border border-slate-300 border-r-slate-500 px-1.5 py-1.5 font-bold leading-tight text-[#0f172a] break-words ${
                          isDenseLayout ? 'text-[9.5px]' : 'text-[10.5px]'
                        }`}
                      >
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

                      {resolvedColumns.map((col) => {
                        const sub = markByColKey.get(col.key);
                        const attempted = Boolean(sub && isAttemptedSubjectMark(sub));
                        const failedSub = attempted && sub ? isSubjectFailed(sub) : false;

                        if (!col.hasBreakdown) {
                          const cellText = attempted
                            ? resolveTabulationCellText(sub, col, 'total')
                            : '';
                          return (
                            <td
                              key={col.key}
                              className={`border border-slate-300 border-r-slate-500 px-0.5 py-1.5 text-center font-mono-num whitespace-nowrap ${
                                isDenseLayout ? 'text-[10px]' : 'text-[10.5px]'
                              } ${
                                cellText === ''
                                  ? ''
                                  : failedSub
                                    ? 'text-[#E41E3F] font-extrabold bg-rose-50/70'
                                    : 'text-[#0f172a] font-bold'
                              }`}
                            >
                              {cellText}
                            </td>
                          );
                        }

                        return col.subColumns.map((subCol, subIdx) => {
                          const isLastInGroup = subIdx === col.subColumns.length - 1;
                          const isTotalCol = subCol.key === 'total';
                          const cellText = attempted
                            ? resolveTabulationCellText(sub, col, subCol.key)
                            : '';

                          return (
                            <td
                              key={`${col.key}-${subCol.key}`}
                              className={`border border-slate-300 px-0.5 py-1.5 text-center font-mono-num whitespace-nowrap ${
                                isLastInGroup ? 'border-r-slate-500' : ''
                              } ${isDenseLayout ? 'text-[9.5px]' : 'text-[10.5px]'} ${
                                cellText === ''
                                  ? ''
                                  : isTotalCol
                                    ? failedSub
                                      ? 'text-[#E41E3F] font-extrabold bg-rose-50/70'
                                      : 'text-[#0f172a] font-extrabold bg-slate-100/75'
                                    : failedSub
                                      ? 'text-[#E41E3F] font-semibold'
                                      : 'text-[#1e293b] font-medium'
                              }`}
                            >
                              {cellText}
                            </td>
                          );
                        });
                      })}

                      <td
                        className={`border border-slate-300 border-r-slate-500 px-0.5 py-1.5 text-center font-mono-num font-extrabold whitespace-nowrap ${
                          isDenseLayout ? 'text-[9.5px]' : 'text-[10.5px]'
                        }`}
                      >
                        {row.attemptedCount > 0 ? (
                          <>
                            <span>{row.obtainedTotal}</span>
                            {row.totalMarks > 0 && (
                              <span className="block text-[8px] font-semibold text-slate-500 leading-none mt-0.5">
                                /{row.totalMarks}
                              </span>
                            )}
                          </>
                        ) : (
                          ''
                        )}
                      </td>

                      <td
                        className={`border border-slate-300 px-0.5 py-1.5 text-center font-mono-num font-bold whitespace-nowrap ${
                          isDenseLayout ? 'text-[9.5px]' : 'text-[10.5px]'
                        }`}
                      >
                        {row.attemptedCount > 0 ? Number(row.gpa || 0).toFixed(2) : ''}
                      </td>

                      <td className="border border-slate-300 px-0.5 py-1.5 text-center font-mono-num whitespace-nowrap">
                        {row.attemptedCount > 0 ? (
                          <span
                            className={`inline-block px-1 py-0.5 rounded font-extrabold leading-none ${
                              isDenseLayout ? 'text-[9px]' : 'text-[10px]'
                            } ${
                              row.passed
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-[#E41E3F]'
                            }`}
                          >
                            {row.letterGrade}
                          </span>
                        ) : (
                          ''
                        )}
                      </td>

                      {onViewMarksheet && !paginateForPrint && (
                        <td className="no-print border border-slate-300 px-1 py-1 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewMarksheet(row.id)}
                            className="min-h-[26px] px-1.5 rounded-md bg-[#E7F3FF] text-[#1877F2] text-[10px] font-bold hover:bg-[#D8EAFF] cursor-pointer"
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
          <div className="mt-3 pt-2 flex items-end justify-between gap-8 px-6 break-inside-avoid">
            {/* Class Teacher Signature */}
            <div className="w-56 text-center">
              <div className="h-8 flex items-end justify-center mb-1">
                {classTeacherSignature ? (
                  <img
                    src={classTeacherSignature}
                    alt="Class Teacher Signature"
                    className="max-h-8 max-w-[150px] object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-slate-800 pt-1">
                <p className="text-[11px] font-extrabold text-[#0f172a]">Class Teacher</p>
                {classTeacherName ? (
                  <p className="text-[10px] font-semibold text-slate-600">{classTeacherName}</p>
                ) : null}
              </div>
            </div>

            {/* Page Indicator Caption */}
            <div className="text-center text-[9.5px] text-slate-500 pb-0.5">
              <p className="font-semibold">
                Page {pageIndex + 1} of {totalPages}
              </p>
              <p className="mt-0.5">
                {resolvedSchoolName} &middot; Class {classNameLabel}
              </p>
            </div>

            {/* Headteacher Signature */}
            <div className="w-64 text-center">
              <div className="h-8 flex items-end justify-center mb-1">
                {headteacherSignature ? (
                  <img
                    src={headteacherSignature}
                    alt="Headteacher Signature"
                    className="max-h-8 max-w-[150px] object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-slate-800 pt-1">
                <p className="text-[11px] font-extrabold text-[#0f172a]">
                  Md. Sohel Rana &mdash; Headteacher
                </p>
                <p className="text-[9.5px] font-semibold text-slate-600">{resolvedSchoolName}</p>
              </div>
            </div>
          </div>
        </section>
      ))}

      {renderPaginationBar()}
    </div>
  );
};
