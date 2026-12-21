import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FALLBACK_SCHOOL_LOGO_SVG_DATA_URL } from '../lib/universalDownload';
import {
  calculateOverallResult,
  compareStudentsByMerit,
  countAttemptedSubjects,
  countFailedSubjects,
  countPassedSubjects,
  getTabulationSubjectColumnsForClass,
  isAttemptedSubjectMark,
  isSubjectFailed,
  normalizeSubjectKey,
  normalizeSubjectMarkEntry,
  normalizeSubjectText,
  parseSafeMarkNumber,
  resolveOfficialSubject,
  scoreToGrade,
} from '../lib/utils';
import type { GradeBandRule, SubjectMark, TabulationSubjectColumn } from '../types';

/**
 * A4 Landscape (`297mm × 210mm`) printable pixel geometry at `1120px` capture width
 * (with `4mm` page margins => `289mm × 202mm` usable area => `1120px × 784px`).
 */
export const TABULATION_A4_LANDSCAPE_WIDTH_PX = 1120;
export const TABULATION_A4_LANDSCAPE_HEIGHT_PX = 784;
const TABULATION_PAGE_PADDING_Y_PX = 20; // 10px top + 10px bottom
const TABULATION_HEADER_HEIGHT_PX = 114; // Institutional header + metadata/summary strip
const TABULATION_FOOTER_HEIGHT_PX = 72; // Class Teacher + Page X of Y + Headteacher signatures
const TABULATION_SAFETY_BUFFER_PX = 6;
const TABULATION_BASE_ROW_HEIGHT_PX = 24; // Compact 24px single-line student row (3px top + 6px bottom padding)
const TABULATION_EXTRA_NAME_LINE_PX = 11; // Additional vertical height per wrapped name line

function estimateWrappedNameLines(name: string, maxCharsPerLine = 26): number {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  if (!clean || clean.length <= maxCharsPerLine) return 1;
  const words = clean.split(' ');
  let lines = 1;
  let currentLen = 0;
  for (const word of words) {
    if (word.length > maxCharsPerLine) {
      if (currentLen > 0) {
        lines += 1;
        currentLen = 0;
      }
      const chunks = Math.ceil(word.length / maxCharsPerLine);
      lines += Math.max(0, chunks - 1);
      currentLen = word.length % maxCharsPerLine || maxCharsPerLine;
      continue;
    }
    const nextLen = currentLen === 0 ? word.length : currentLen + 1 + word.length;
    if (nextLen > maxCharsPerLine) {
      lines += 1;
      currentLen = word.length;
    } else {
      currentLen = nextLen;
    }
  }
  return Math.max(1, lines);
}

export function estimateTabulationRowHeightPx(
  row: Pick<TabulationRowData, 'studentName'>,
  nameColWidthPx = 155
): number {
  const usableTextWidth = Math.max(80, nameColWidthPx - 10);
  const charsPerLine = Math.max(16, Math.floor(usableTextWidth / 5.5));
  const lines = estimateWrappedNameLines(row.studentName, charsPerLine);
  return TABULATION_BASE_ROW_HEIGHT_PX + (lines - 1) * TABULATION_EXTRA_NAME_LINE_PX;
}

export interface DynamicTabulationPackOptions {
  subjectColumns?: Array<{ name?: string; displayName?: string }>;
  sortMode?: 'roll' | 'merit';
  nameColWidthPx?: number;
  maxRowsOverride?: number;
}

/**
 * Dynamically packs student rows into A4 Landscape pages based on available printable
 * body height (`210mm` height minus margins, repeated institutional header, repeated `<thead>`,
 * and anchored bottom signature footer) rather than using a fixed 10-student cap.
 * Typically fits ~20–23 compact rows per A4 Landscape page and only spills onto Page 2
 * when Page 1 is genuinely full.
 */
export function packTabulationRowsIntoPages<T extends Pick<TabulationRowData, 'studentName'>>(
  rows: T[],
  options?: DynamicTabulationPackOptions
): Array<{ pageIndex: number; rows: T[] }> {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [{ pageIndex: 0, rows: [] }];
  }

  const maxOverride =
    options?.maxRowsOverride && options.maxRowsOverride > 0
      ? Math.floor(options.maxRowsOverride)
      : null;

  const hasLongSubjectHeader = (options?.subjectColumns || []).some((col) => {
    const label = String(col.displayName || col.name || '').trim();
    return label.length >= 13;
  });
  const theadHeightPx = hasLongSubjectHeader ? 56 : 50;
  const availableBodyHeightPx = Math.max(
    240,
    TABULATION_A4_LANDSCAPE_HEIGHT_PX -
      TABULATION_PAGE_PADDING_Y_PX -
      TABULATION_HEADER_HEIGHT_PX -
      theadHeightPx -
      TABULATION_FOOTER_HEIGHT_PX -
      TABULATION_SAFETY_BUFFER_PX
  );

  const nameColWidthPx = options?.nameColWidthPx ?? 155;
  const pages: Array<{ pageIndex: number; rows: T[] }> = [];
  let currentPageRows: T[] = [];
  let usedHeightPx = 0;

  for (const row of rows) {
    const rowHeightPx = estimateTabulationRowHeightPx(row, nameColWidthPx);
    const exceedsHeight =
      currentPageRows.length > 0 && usedHeightPx + rowHeightPx > availableBodyHeightPx;
    const exceedsOverride = maxOverride !== null && currentPageRows.length >= maxOverride;

    if (exceedsHeight || exceedsOverride) {
      pages.push({ pageIndex: pages.length, rows: currentPageRows });
      currentPageRows = [row];
      usedHeightPx = rowHeightPx;
    } else {
      currentPageRows.push(row);
      usedHeightPx += rowHeightPx;
    }
  }

  if (currentPageRows.length > 0) {
    pages.push({ pageIndex: pages.length, rows: currentPageRows });
  }

  return pages;
}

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
  displayName: string;
  sourceKeys: string[];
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

function isReligionSubjectColumn(col: {
  name?: string;
  code?: string;
  isReligion?: boolean;
}): boolean {
  if (col.isReligion) return true;
  const nameLower = String(col.name || '').trim().toLowerCase();
  const code = String(col.code || '').trim();
  return (
    code === '111' ||
    code === '112' ||
    code === '113' ||
    code === '114' ||
    nameLower.includes('islam') ||
    nameLower.includes('hindu') ||
    nameLower.includes('christian') ||
    nameLower.includes('buddhist') ||
    nameLower.includes('religion') ||
    nameLower.includes('moral education')
  );
}

function formatCompactTabulationHeader(name: string, isReligion?: boolean): string {
  if (isReligion) return 'Religion';
  const clean = String(name || '').trim();
  const lower = clean.toLowerCase();
  if (
    lower === 'bangladesh and global studies' ||
    lower === 'bangladesh & global studies' ||
    lower.includes('bangladesh and global') ||
    lower.includes('bangladesh & global')
  ) {
    return 'BGS';
  }
  if (
    lower.includes('islam') ||
    lower.includes('hindu') ||
    lower.includes('religion') ||
    lower.includes('moral education')
  ) {
    return 'Religion';
  }
  if (lower.includes('information and communication') || lower === 'ict') {
    return 'ICT';
  }
  if (lower === 'general knowledge') {
    return 'General Knowledge';
  }
  return clean;
}

/**
 * Combines separate religion subjects (e.g. Islam and Moral Education + Hindu Religion)
 * into a single Religion column so each student's respective religion mark displays in one slot.
 */
function mergeReligionColumns(
  cols: TabulationSubjectColumn[]
): Array<TabulationSubjectColumn & { sourceKeys: string[]; displayName: string }> {
  const result: Array<TabulationSubjectColumn & { sourceKeys: string[]; displayName: string }> = [];
  let combinedReligionCol:
    | (TabulationSubjectColumn & { sourceKeys: string[]; displayName: string })
    | null = null;

  const stripSubjectCodePrefix = (raw?: string | null): string =>
    normalizeSubjectText(String(raw || '').replace(/^\d{2,4}\s*[-–—:]\s*/, ''));

  const collectSourceKeys = (col: TabulationSubjectColumn): string[] => {
    const official = resolveOfficialSubject(col.name, col.code);
    const keys = [
      normalizeSubjectKey(col.name, col.code, col.key),
      col.key,
      normalizeSubjectText(official.name),
      normalizeSubjectText(col.name),
      stripSubjectCodePrefix(col.name),
    ].filter(Boolean);
    return Array.from(new Set(keys));
  };

  for (const col of cols) {
    const colKeys = collectSourceKeys(col);
    if (isReligionSubjectColumn(col)) {
      if (!combinedReligionCol) {
        combinedReligionCol = {
          ...col,
          key: '__combined_religion__',
          name: 'Religion',
          displayName: 'Religion',
          isReligion: true,
          sourceKeys: colKeys,
        };
        result.push(combinedReligionCol);
      } else {
        for (const k of colKeys) {
          if (!combinedReligionCol.sourceKeys.includes(k)) {
            combinedReligionCol.sourceKeys.push(k);
          }
        }
        if ((Number(col.writtenFull) || 0) > (Number(combinedReligionCol.writtenFull) || 0)) {
          combinedReligionCol.writtenFull = col.writtenFull;
        }
        if ((Number(col.oralFull) || 0) > (Number(combinedReligionCol.oralFull) || 0)) {
          combinedReligionCol.oralFull = col.oralFull;
        }
        if ((Number(col.practicalFull) || 0) > (Number(combinedReligionCol.practicalFull) || 0)) {
          combinedReligionCol.practicalFull = col.practicalFull;
        }
      }
    } else {
      result.push({
        ...col,
        displayName: formatCompactTabulationHeader(col.name, false),
        sourceKeys: colKeys,
      });
    }
  }

  return result;
}

/**
 * Resolves dynamic subject columns strictly from each subject's configured mark distribution:
 * - If a subject has 2+ active mark divisions (e.g. Written + Oral, Written + Practical, or
 *   Written + Oral + Practical), render grouped sub-columns for ONLY those configured components + Tot.
 * - If a subject has NO mark divisions (single combined mark only — 0 or 1 active component),
 *   render ONLY a single standard column directly under the subject name (no sub-columns).
 */
function buildSubjectSubColumns(
  col: TabulationSubjectColumn & { sourceKeys: string[]; displayName: string }
): ResolvedGroupedSubjectColumn {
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
 * Preserves explicit numeric `0` as a valid entered mark ("0") while returning ""
 * whenever the student was absent/unattempted or no mark was entered for that component.
 */
function resolveTabulationCellText(
  sub: SubjectMark | undefined,
  col: ResolvedGroupedSubjectColumn,
  subColKey: SubjectComponentKey
): string {
  if (!sub || !isAttemptedSubjectMark(sub)) return '';

  const validW = parseSafeMarkNumber(sub.writtenMarks);
  const validO = parseSafeMarkNumber(sub.oralMarks);
  const validP = parseSafeMarkNumber(sub.practicalMarks);
  const hasAnyComponent = validW !== null || validO !== null || validP !== null;

  const componentSum = (validW ?? 0) + (validO ?? 0) + (validP ?? 0);
  const validObtained = parseSafeMarkNumber(sub.obtainedMarks);
  const safeFull = Math.max(1, Number(sub.fullMarks) || col.fullMarks || 100);

  const computedTotal = hasAnyComponent
    ? componentSum > 0
      ? Math.min(safeFull, componentSum)
      : validObtained !== null && validObtained > 0
        ? Math.min(safeFull, validObtained)
        : 0
    : validObtained;

  if (subColKey === 'total') {
    return computedTotal !== null ? String(computedTotal) : '';
  }

  if (subColKey === 'written') {
    if (validW !== null) return String(validW);
    if (col.soleComponentKey === 'written' && !hasAnyComponent && validObtained !== null) {
      return String(validObtained);
    }
    return '';
  }

  if (subColKey === 'oral') {
    if (validO !== null) return String(validO);
    if (col.soleComponentKey === 'oral' && !hasAnyComponent && validObtained !== null) {
      return String(validObtained);
    }
    return '';
  }

  if (subColKey === 'practical') {
    if (validP !== null) return String(validP);
    if (col.soleComponentKey === 'practical' && !hasAnyComponent && validObtained !== null) {
      return String(validObtained);
    }
    return '';
  }

  return '';
}

/**
 * Re-export canonical Tabulation-2 Merit Comparator:
 * 1) Passed students ALWAYS before Failed students
 * 2) For BOTH Passed and Failed: Highest Total Marks desc -> Lowest Roll asc -> Highest GPA desc
 */
export const compareTabulationMeritDesc = compareStudentsByMerit;

function parseNumericRoll(roll?: string | number | null): number {
  const clean = String(roll ?? '').trim();
  if (!clean) return Number.MAX_SAFE_INTEGER;
  const match = clean.match(/\d+/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
}

export function compareTabulationRollAsc(a: TabulationRowData, b: TabulationRowData): number {
  const numA = parseNumericRoll(a.rollNumber);
  const numB = parseNumericRoll(b.rollNumber);
  if (numA !== numB) return numA - numB;
  const strCmp = String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), 'en', {
    numeric: true,
    sensitivity: 'base',
  });
  if (strCmp !== 0) return strCmp;
  return String(a.studentName || '').localeCompare(String(b.studentName || ''), 'en', {
    sensitivity: 'base',
  });
}

export function sortTabulationRowsDescending<T extends TabulationRowData>(
  rows: T[],
  gradeScale?: GradeBandRule[]
): Array<RankedTabulationRow<T>> {
  const enriched = rows.map((row) => {
    const hasSubjectList = Array.isArray(row.subjects) && row.subjects.length > 0;
    const attemptedSubjects = hasSubjectList
      ? (row.subjects || [])
          .filter(isAttemptedSubjectMark)
          .map((sub) => normalizeSubjectMarkEntry(sub, gradeScale))
      : [];

    // Recompute totals/GPA/grade strictly from attempted subjects whenever subject data is present
    const recalculated = hasSubjectList
      ? calculateOverallResult(attemptedSubjects, gradeScale)
      : null;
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

  const sorted = [...enriched].sort(compareStudentsByMerit);

  let nextMeritRank = 1;
  return sorted.map((row) => {
    const missedConductedExam =
      maxAttemptedInClass > 0 && row.attemptedCount < maxAttemptedInClass;
    const meritPosition = row.passed ? nextMeritRank++ : null;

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
  sortMode?: 'roll' | 'merit';
  gradeScale?: GradeBandRule[];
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
  sortMode = 'merit',
  gradeScale,
  paginateForPrint = false,
  rowsPerPage,
  onOpenStudentProfile,
  onViewMarksheet,
}) => {
  const meritRankedRows = useMemo(
    () => sortTabulationRowsDescending(rows, gradeScale),
    [gradeScale, rows]
  );
  const rankedRows = useMemo(
    () => (sortMode === 'roll' ? [...meritRankedRows].sort(compareTabulationRollAsc) : meritRankedRows),
    [meritRankedRows, sortMode]
  );

  const resolvedColumns = useMemo<ResolvedGroupedSubjectColumn[]>(() => {
    let baseCols: TabulationSubjectColumn[];

    if (Array.isArray(subjectColumns) && subjectColumns.length > 0) {
      const colMap = new Map<string, TabulationSubjectColumn>();
      const order: string[] = [];
      for (const col of subjectColumns) {
        const key = normalizeSubjectKey(col.name, col.code, col.key) || col.key;
        if (!key || colMap.has(key)) continue;
        colMap.set(key, { ...col, key });
        order.push(key);
      }
      // Enrich component splits & merge any extra recorded subject from student rows
      for (const row of rankedRows) {
        for (const sub of row.subjects || []) {
          if (!isAttemptedSubjectMark(sub)) continue;
          const official = resolveOfficialSubject(sub.subjectId || sub.subject, sub.subjectCode);
          const key = normalizeSubjectKey(
            sub.subject || official.name,
            sub.subjectCode || official.code,
            sub.subjectId
          );
          if (!key) continue;
          const subWFull = Math.max(0, Number(sub.writtenFull) || 0);
          const subOFull = Math.max(0, Number(sub.oralFull) || 0);
          const subPFull = Math.max(0, Number(sub.practicalFull) || 0);
          const subWMark = parseSafeMarkNumber(sub.writtenMarks);
          const subOMark = parseSafeMarkNumber(sub.oralMarks);
          const subPMark = parseSafeMarkNumber(sub.practicalMarks);

          const existing = colMap.get(key);
          if (!existing) {
            const fullMarks = Math.max(1, Number(sub.fullMarks) || 100);
            const wF = subWFull > 0 ? subWFull : subWMark !== null ? fullMarks : 0;
            const oF = subOFull > 0 ? subOFull : subOMark !== null ? fullMarks : 0;
            const pF = subPFull > 0 ? subPFull : subPMark !== null ? fullMarks : 0;
            colMap.set(key, {
              key,
              code: String(sub.subjectCode || official.code || '').trim(),
              name: String(official.name || sub.subject || '').trim(),
              fullMarks,
              writtenFull: wF === 0 && oF === 0 && pF === 0 ? fullMarks : wF,
              oralFull: oF,
              practicalFull: pF,
              ...(official.isReligion ? { isReligion: true } : {}),
            });
            order.push(key);
          } else {
            if (Number(sub.fullMarks) > 0 && existing.fullMarks !== Number(sub.fullMarks)) {
              existing.fullMarks = Number(sub.fullMarks);
            }
            // Only infer component splits from student rows when the column had NO configured split at all;
            // never override or add unconfigured components onto a configured class subject.
            const existingHasConfiguredSplit =
              (Number(existing.writtenFull) || 0) > 0 ||
              (Number(existing.oralFull) || 0) > 0 ||
              (Number(existing.practicalFull) || 0) > 0;
            if (!existingHasConfiguredSplit) {
              if (subWFull > 0 || subWMark !== null) {
                existing.writtenFull = subWFull > 0 ? subWFull : existing.fullMarks;
              }
              if (subOFull > 0 || subOMark !== null) {
                existing.oralFull = subOFull > 0 ? subOFull : existing.fullMarks;
              }
              if (subPFull > 0 || subPMark !== null) {
                existing.practicalFull = subPFull > 0 ? subPFull : existing.fullMarks;
              }
            }
          }
        }
      }
      baseCols = order.map((k) => colMap.get(k)!);
    } else {
      baseCols = getTabulationSubjectColumnsForClass(classNameLabel, undefined, rankedRows, examName);
    }

    return mergeReligionColumns(baseCols).map(buildSubjectSubColumns);
  }, [classNameLabel, examName, rankedRows, subjectColumns]);

  const activeClassFullMarks = useMemo(
    () =>
      resolvedColumns.reduce(
        (sum, col) => sum + Math.max(0, Number(col.fullMarks) || 0),
        0
      ),
    [resolvedColumns]
  );

  const totalSubColCount = useMemo(
    () => resolvedColumns.reduce((sum, c) => sum + c.subColumns.length, 0),
    [resolvedColumns]
  );

  const showMeritCol = sortMode === 'merit';

  const pages = useMemo(
    () =>
      packTabulationRowsIntoPages(rankedRows, {
        subjectColumns: resolvedColumns,
        sortMode,
        nameColWidthPx: showMeritCol ? 155 : 165,
        maxRowsOverride: rowsPerPage && rowsPerPage > 0 ? Math.floor(rowsPerPage) : undefined,
      }),
    [rankedRows, resolvedColumns, rowsPerPage, showMeritCol, sortMode]
  );

  const totalPages = Math.max(1, pages.length);
  const [activePageIndex, setActivePageIndex] = useState(0);

  // Reset to Page 1 whenever class, exam, session, mode, or list size changes
  useEffect(() => {
    setActivePageIndex(0);
  }, [classNameLabel, examName, session, rankedRows.length, sortMode]);

  const safeActivePageIndex = Math.min(activePageIndex, totalPages - 1);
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

  const priorRowsCount = pages
    .slice(0, safeActivePageIndex)
    .reduce((sum, p) => sum + p.rows.length, 0);
  const activePageRowCount = pages[safeActivePageIndex]?.rows.length || 0;
  const startNum = totalStudents === 0 ? 0 : priorRowsCount + 1;
  const endNum = totalStudents === 0 ? 0 : Math.min(totalStudents, priorRowsCount + activePageRowCount);
  const isDenseLayout = totalSubColCount >= 14;
  const isUltraDenseLayout = totalSubColCount >= 22;
  const showActionCol = Boolean(onViewMarksheet && !paginateForPrint);

  // Explicit proportional pixel widths across the 1120px A4 Landscape sheet (1096px inner table width)
  // Tabulation-1 (Roll Order): NO Merit column; freed 48px is redistributed evenly across Name, Summary, and Subject columns.
  // Tabulation-2 (Merit Order): Includes Merit column (Total, GPA, Grade, Merit).
  const PRINT_PAGE_WIDTH_PX = TABULATION_A4_LANDSCAPE_WIDTH_PX;
  const PRINT_INNER_WIDTH_PX = 1096;

  const colWidths = useMemo(() => {
    const rollW = paginateForPrint ? 36 : 42;
    const nameW = paginateForPrint
      ? showMeritCol
        ? 152
        : 164
      : showMeritCol
        ? 162
        : 170;
    const totalW = paginateForPrint
      ? showMeritCol
        ? 70
        : 74
      : 84;
    const gpaW = paginateForPrint
      ? showMeritCol
        ? 48
        : 54
      : 60;
    const gradeW = paginateForPrint
      ? showMeritCol
        ? 48
        : 54
      : 60;
    const meritW = showMeritCol ? (paginateForPrint ? 50 : 64) : 0;
    const viewW = showActionCol ? 56 : 0;

    const fixedSum = rollW + nameW + totalW + gpaW + gradeW + meritW + viewW;

    // Distribute middle space evenly across active subjects, scaling slightly for multi-component subjects
    const subjectWeights = resolvedColumns.map((col) => {
      if (!col.hasBreakdown || col.subColumns.length <= 1) return 1.0;
      if (col.subColumns.length === 2) return 1.25;
      if (col.subColumns.length === 3) return 1.5;
      return 1.85;
    });
    const totalWeight = Math.max(
      1,
      subjectWeights.reduce((acc, w) => acc + w, 0)
    );

    if (paginateForPrint) {
      const remaining = Math.max(totalSubColCount * 22, PRINT_INNER_WIDTH_PX - fixedSum);
      const subColPxList: number[] = [];
      let allocated = 0;

      resolvedColumns.forEach((col, idx) => {
        const subCount = Math.max(1, col.subColumns.length);
        const colTotalPx = (remaining * subjectWeights[idx]) / totalWeight;
        const baseSubPx = Math.max(22, Math.floor(colTotalPx / subCount));
        for (let s = 0; s < subCount; s += 1) {
          subColPxList.push(baseSubPx);
          allocated += baseSubPx;
        }
      });

      // Distribute any rounding remainder pixels evenly across subject sub-columns so total width === PRINT_INNER_WIDTH_PX
      let diff = Math.round(remaining - allocated);
      let cursor = 0;
      while (diff > 0 && subColPxList.length > 0) {
        subColPxList[cursor % subColPxList.length] += 1;
        diff -= 1;
        cursor += 1;
      }

      return {
        rollW,
        nameW,
        subColPxList,
        totalW,
        gpaW,
        gradeW,
        meritW,
        viewW,
        tableMinWidthPx: fixedSum + subColPxList.reduce((a, b) => a + b, 0),
      };
    }

    // On-screen mobile/desktop preview: comfortable readable width per subject/sub-column
    const subColPxList: number[] = [];
    resolvedColumns.forEach((col) => {
      const subCount = Math.max(1, col.subColumns.length);
      const perSub = col.hasBreakdown
        ? showMeritCol
          ? 38
          : 42
        : showMeritCol
          ? 84
          : 92;
      for (let s = 0; s < subCount; s += 1) {
        subColPxList.push(perSub);
      }
    });
    const subSum = subColPxList.reduce((a, b) => a + b, 0);
    const tableMinWidthPx = Math.max(980, fixedSum + subSum);

    return {
      rollW,
      nameW,
      subColPxList,
      totalW,
      gpaW,
      gradeW,
      meritW,
      viewW,
      tableMinWidthPx,
    };
  }, [paginateForPrint, resolvedColumns, showActionCol, showMeritCol, totalSubColCount]);

  // Exact sticky left pixel offsets for on-screen horizontal mobile scroll (disabled completely during PDF/print)
  const stickyRollLeft = 0;
  const stickyNameLeft = colWidths.rollW;

  const markFontSizePx = isUltraDenseLayout ? 8.5 : isDenseLayout ? 9 : 9.5;
  const headerFontSizePx = 8.5;
  const subHeaderFontSizePx = 8;
  const borderColorClass = paginateForPrint
    ? 'border border-[#334155]'
    : 'border-r border-b border-[#334155]';

  // Explicit inline cell style helpers so Tailwind v4 CSS variables or html2canvas bugs can NEVER drop borders, colors, or heights
  const strictBorder = '1px solid #334155';
  const groupThStyle = (extra?: React.CSSProperties): React.CSSProperties => ({
    border: strictBorder,
    backgroundColor: '#f1f5f9',
    color: '#0f172a',
    fontWeight: 700,
    fontSize: `${headerFontSizePx}px`,
    lineHeight: 1.15,
    padding: paginateForPrint ? '3px 2px 6px 2px' : '4px 3px',
    verticalAlign: 'middle',
    textAlign: 'center',
    whiteSpace: 'normal',
    wordBreak: 'break-word',
    overflowWrap: 'break-word',
    overflow: 'visible',
    maxHeight: 'none',
    height: '28px',
    minHeight: '28px',
    margin: 0,
    ...extra,
  });

  const subThStyle = (extra?: React.CSSProperties): React.CSSProperties => ({
    border: strictBorder,
    backgroundColor: '#f1f5f9',
    color: '#0f172a',
    fontWeight: 700,
    fontSize: `${subHeaderFontSizePx}px`,
    lineHeight: 1.15,
    padding: paginateForPrint ? '3px 2px 6px 2px' : '3px 2px',
    verticalAlign: 'middle',
    textAlign: 'center',
    whiteSpace: 'normal',
    wordBreak: 'break-word',
    overflowWrap: 'break-word',
    overflow: 'visible',
    maxHeight: 'none',
    height: '21px',
    minHeight: '21px',
    margin: 0,
    ...extra,
  });

  const bodyTdStyle = (extra?: React.CSSProperties): React.CSSProperties => ({
    border: strictBorder,
    padding: paginateForPrint ? '3px 2px 6px 2px' : '4px 3px',
    height: paginateForPrint ? '24px' : undefined,
    fontSize: `${markFontSizePx}px`,
    lineHeight: 1.15,
    verticalAlign: 'middle',
    textAlign: 'center',
    overflow: 'visible',
    maxHeight: 'none',
    margin: 0,
    ...extra,
  });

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
    <div className={paginateForPrint ? 'flex flex-col items-center gap-6 print:gap-0 bg-white' : 'space-y-3 w-full'}>
      {renderPaginationBar()}

      {renderedPages.map(({ pageIndex, rows: pageRows }) => (
        <section
          key={`tabulation-page-${pageIndex + 1}`}
          data-tabulation-page="true"
          style={
            paginateForPrint
              ? {
                  width: `${PRINT_PAGE_WIDTH_PX}px`,
                  minWidth: `${PRINT_PAGE_WIDTH_PX}px`,
                  maxWidth: `${PRINT_PAGE_WIDTH_PX}px`,
                  backgroundColor: '#ffffff',
                }
              : undefined
          }
          className={`tabulation-print-page bg-white text-[#0f172a] border border-[#cbd5e1] shadow-sm print:border-none print:shadow-none flex flex-col justify-between overflow-visible ${
            paginateForPrint
              ? 'pdf-export-root min-h-[784px] h-auto px-[12px] py-[10px] box-border'
              : 'w-full px-3 sm:px-4 py-4 rounded-xl box-border'
          }`}
        >
          <div className="overflow-visible">
            {/* Top Institutional Header (Repeated on Every A4 Landscape Page) */}
            <div className="border-b-2 border-[#1e293b] pb-1.5 mb-1.5 overflow-visible">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-[#1e293b] mb-0.5 font-mono-num leading-[1.2] gap-2 flex-wrap">
                <span>School Code: {resolvedSchoolCode}</span>
                <span
                  data-pdf-badge="true"
                  className="pdf-badge inline-block px-2.5 py-0.5 rounded bg-[#f1f5f9] border border-[#94a3b8] text-[10px] font-extrabold text-[#0f172a] leading-[1.15]"
                >
                  Page {pageIndex + 1} of {totalPages}
                </span>
                <span>EMIS Code: {resolvedEmisCode}</span>
              </div>

              <div className="flex items-center justify-center gap-3 text-center">
                <img
                  src={resolvedLogo}
                  alt="School Logo"
                  className="w-9 h-9 rounded-full object-cover border border-[#94a3b8] shrink-0 bg-white"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                  }}
                />
                <div className="min-w-0">
                  <h2 className="text-[15px] sm:text-[16px] font-extrabold tracking-tight text-[#0f172a] leading-[1.15] uppercase">
                    {resolvedSchoolName}
                  </h2>
                  <p className="text-[10px] font-semibold text-[#334155] leading-[1.15] mt-0.5">
                    {resolvedAddress} | ESTD-{resolvedEstd}
                  </p>
                  <div
                    data-pdf-badge="true"
                    className="pdf-badge mt-0.5 inline-block px-3 py-0.5 rounded-md bg-[#f8fafc] text-[#0f172a] border border-[#1e293b] text-[9.5px] font-extrabold tracking-wider uppercase leading-[1.15]"
                  >
                    {sortMode === 'roll'
                      ? 'TABULATION SHEET - 1 (ROLL ORDER)'
                      : 'TABULATION SHEET - 2 (MERIT ORDER)'}
                  </div>
                </div>
              </div>

              {/* Exam Metadata & Summary Strip */}
              <div className="mt-1.5 pt-1 border-t border-[#94a3b8] flex flex-wrap items-center justify-between gap-2 text-[10px] leading-[1.15]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-semibold text-[#0f172a]">
                  <span>
                    <span className="text-[#475569] font-medium">Class:</span>{' '}
                    <strong>{classNameLabel}</strong>
                  </span>
                  <span>
                    <span className="text-[#475569] font-medium">Exam:</span>{' '}
                    <strong>{examName}</strong>
                  </span>
                  <span>
                    <span className="text-[#475569] font-medium">Session:</span>{' '}
                    <strong className="font-mono-num">{session}</strong>
                  </span>
                  <span>
                    <span className="text-[#475569] font-medium">Subjects:</span>{' '}
                    <strong className="font-mono-num">{resolvedColumns.length}</strong>
                  </span>
                  {activeClassFullMarks > 0 && (
                    <span>
                      <span className="text-[#475569] font-medium">Full Marks:</span>{' '}
                      <strong className="font-mono-num">{activeClassFullMarks}</strong>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold font-mono-num leading-[1.15]">
                  <span
                    data-pdf-badge="true"
                    className="pdf-badge inline-block px-2 py-0.5 rounded bg-[#f1f5f9] text-[#1e293b] border border-[#94a3b8] leading-[1.15]"
                  >
                    Students: {totalStudents}
                  </span>
                  <span
                    data-pdf-badge="true"
                    className="pdf-badge inline-block px-2 py-0.5 rounded bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0] leading-[1.15]"
                  >
                    Pass: {passedCount}
                  </span>
                  <span
                    data-pdf-badge="true"
                    className="pdf-badge inline-block px-2 py-0.5 rounded bg-[#fff1f2] text-[#be123c] border border-[#fecdd3] leading-[1.15]"
                  >
                    Fail: {failedCount}
                  </span>
                  <span
                    data-pdf-badge="true"
                    className="pdf-badge inline-block px-2 py-0.5 rounded bg-[#fffbeb] text-[#92400e] border border-[#fde68a] leading-[1.15]"
                  >
                    Highest: {highestTotal}
                  </span>
                </div>
              </div>
            </div>

            {/* Mobile Horizontal Scroll Hint */}
            {!paginateForPrint && (
              <p className="no-print sm:hidden text-[11px] font-semibold text-[#475569] mb-1.5">
                Swipe left/right to view all {resolvedColumns.length} subjects (Roll &amp; Name stay pinned).
              </p>
            )}

            {/* Table Container: Smooth Horizontal Scroll on Mobile (Sticky Left Roll & Name); Flat Full-Width on PDF/Print */}
            <div
              style={{ overflow: paginateForPrint ? 'visible' : undefined }}
              className={
                paginateForPrint
                  ? 'w-full overflow-visible'
                  : 'overflow-x-auto w-full rounded-md border-t border-l border-[#334155] bg-white'
              }
            >
              <table
                style={{
                  tableLayout: 'fixed',
                  width: paginateForPrint ? `${PRINT_INNER_WIDTH_PX}px` : `${colWidths.tableMinWidthPx}px`,
                  minWidth: paginateForPrint ? `${PRINT_INNER_WIDTH_PX}px` : `${colWidths.tableMinWidthPx}px`,
                  borderCollapse: paginateForPrint ? 'collapse' : 'separate',
                  borderSpacing: 0,
                  border: paginateForPrint ? strictBorder : undefined,
                  overflow: 'visible',
                  margin: 0,
                }}
                className="text-[#0f172a]"
              >
                <colgroup>
                  <col style={{ width: `${colWidths.rollW}px` }} />
                  <col style={{ width: `${colWidths.nameW}px` }} />
                  {(() => {
                    let subColIdx = 0;
                    return resolvedColumns.map((col) =>
                      col.subColumns.map((subCol) => {
                        const w = colWidths.subColPxList[subColIdx] ?? 40;
                        subColIdx += 1;
                        return (
                          <col
                            key={`col-${col.key}-${subCol.key}`}
                            style={{ width: `${w}px` }}
                          />
                        );
                      })
                    );
                  })()}
                  <col style={{ width: `${colWidths.totalW}px` }} />
                  <col style={{ width: `${colWidths.gpaW}px` }} />
                  <col style={{ width: `${colWidths.gradeW}px` }} />
                  {showMeritCol && <col style={{ width: `${colWidths.meritW}px` }} />}
                  {showActionCol && <col style={{ width: `${colWidths.viewW}px` }} />}
                </colgroup>

                <thead
                  style={{
                    overflow: 'visible',
                    maxHeight: 'none',
                    margin: 0,
                    backgroundColor: '#f1f5f9',
                  }}
                >
                  {/* Row 1: Primary Column & Subject Group Headers (ZERO rowSpan & ZERO flex wrappers so html2canvas centers text cleanly) */}
                  <tr
                    style={{
                      backgroundColor: '#f1f5f9',
                      color: '#0f172a',
                      overflow: 'visible',
                      maxHeight: 'none',
                      margin: 0,
                    }}
                  >
                    <th
                      style={groupThStyle(
                        !paginateForPrint
                          ? { position: 'sticky', left: `${stickyRollLeft}px`, zIndex: 30 }
                          : undefined
                      )}
                    >
                      Roll
                    </th>
                    <th
                      className="student-name-cell"
                      style={groupThStyle({
                        textAlign: 'left',
                        paddingLeft: '6px',
                        paddingRight: '4px',
                        ...(!paginateForPrint
                          ? {
                              position: 'sticky',
                              left: `${stickyNameLeft}px`,
                              zIndex: 30,
                              boxShadow: '2px 0 5px -2px rgba(15, 23, 42, 0.18)',
                            }
                          : {}),
                      })}
                    >
                      Student Name
                    </th>
                    {resolvedColumns.map((col) => (
                      <th
                        key={col.key}
                        colSpan={col.subColumns.length}
                        style={groupThStyle()}
                      >
                        {col.hasBreakdown
                          ? `${col.displayName} (Full: ${col.fullMarks})`
                          : col.displayName}
                      </th>
                    ))}
                    <th style={groupThStyle({ width: `${colWidths.totalW}px`, minWidth: `${colWidths.totalW}px`, whiteSpace: 'nowrap' })}>Total</th>
                    <th style={groupThStyle({ width: `${colWidths.gpaW}px`, minWidth: `${colWidths.gpaW}px`, whiteSpace: 'nowrap' })}>GPA</th>
                    <th style={groupThStyle({ width: `${colWidths.gradeW}px`, minWidth: `${colWidths.gradeW}px`, whiteSpace: 'nowrap' })}>Grade</th>
                    {showMeritCol && (
                      <th style={groupThStyle({ width: `${colWidths.meritW}px`, minWidth: `${colWidths.meritW}px`, whiteSpace: 'nowrap' })}>Merit</th>
                    )}
                    {showActionCol && (
                      <th
                        className="no-print"
                        style={groupThStyle({ width: `${colWidths.viewW}px`, minWidth: `${colWidths.viewW}px`, whiteSpace: 'nowrap' })}
                      >
                        View
                      </th>
                    )}
                  </tr>

                  {/* Row 2: Explicit Sub-Headers for EVERY column */}
                  <tr
                    style={{
                      backgroundColor: '#f1f5f9',
                      color: '#0f172a',
                      overflow: 'visible',
                      maxHeight: 'none',
                      margin: 0,
                    }}
                  >
                    <th
                      style={subThStyle({
                        backgroundColor: '#f8fafc',
                        color: '#334155',
                        ...(!paginateForPrint
                          ? { position: 'sticky', left: `${stickyRollLeft}px`, zIndex: 30 }
                          : {}),
                      })}
                    >
                      No.
                    </th>
                    <th
                      className="student-name-cell"
                      style={subThStyle({
                        backgroundColor: '#f8fafc',
                        color: '#334155',
                        textAlign: 'left',
                        paddingLeft: '6px',
                        paddingRight: '4px',
                        ...(!paginateForPrint
                          ? {
                              position: 'sticky',
                              left: `${stickyNameLeft}px`,
                              zIndex: 30,
                              boxShadow: '2px 0 5px -2px rgba(15, 23, 42, 0.18)',
                            }
                          : {}),
                      })}
                    >
                      Full Name
                    </th>
                    {resolvedColumns.map((col) =>
                      col.hasBreakdown ? (
                        col.subColumns.map((subCol) => {
                          const isTotalCol = subCol.key === 'total';
                          return (
                            <th
                              key={`${col.key}-${subCol.key}`}
                              style={subThStyle({
                                backgroundColor: isTotalCol ? '#e2e8f0' : '#f1f5f9',
                                color: '#0f172a',
                              })}
                            >
                              {subCol.label}
                            </th>
                          );
                        })
                      ) : (
                        <th
                          key={`${col.key}-full`}
                          style={subThStyle({
                            backgroundColor: '#f8fafc',
                            color: '#334155',
                          })}
                        >
                          Full: {col.fullMarks}
                        </th>
                      )
                    )}
                    <th
                      style={subThStyle({
                        backgroundColor: '#e2e8f0',
                        color: '#0f172a',
                        width: `${colWidths.totalW}px`,
                        minWidth: `${colWidths.totalW}px`,
                        whiteSpace: 'nowrap',
                      })}
                    >
                      {activeClassFullMarks > 0 ? `Full: ${activeClassFullMarks}` : 'Marks'}
                    </th>
                    <th
                      style={subThStyle({
                        backgroundColor: '#f8fafc',
                        color: '#334155',
                        width: `${colWidths.gpaW}px`,
                        minWidth: `${colWidths.gpaW}px`,
                        whiteSpace: 'nowrap',
                      })}
                    >
                      5.00
                    </th>
                    <th
                      style={subThStyle({
                        backgroundColor: '#f8fafc',
                        color: '#334155',
                        width: `${colWidths.gradeW}px`,
                        minWidth: `${colWidths.gradeW}px`,
                        whiteSpace: 'nowrap',
                      })}
                    >
                      L.G.
                    </th>
                    {showMeritCol && (
                      <th
                        style={subThStyle({
                          backgroundColor: '#f8fafc',
                          color: '#334155',
                          width: `${colWidths.meritW}px`,
                          minWidth: `${colWidths.meritW}px`,
                          whiteSpace: 'nowrap',
                        })}
                      >
                        Pos.
                      </th>
                    )}
                    {showActionCol && (
                      <th
                        className="no-print"
                        style={subThStyle({
                          backgroundColor: '#f8fafc',
                          color: '#334155',
                          width: `${colWidths.viewW}px`,
                          minWidth: `${colWidths.viewW}px`,
                          whiteSpace: 'nowrap',
                        })}
                      >
                        Sheet
                      </th>
                    )}
                  </tr>
                </thead>

                <tbody>
                  {pageRows.map((row, rowIdx) => {
                    // Index this student's attempted subject marks by canonical subjectId/key + normalized name
                    const markByColKey = new Map<string, SubjectMark>();
                    let religionMarkFallback: SubjectMark | undefined;
                    for (const sub of row.subjects || []) {
                      if (!isAttemptedSubjectMark(sub)) continue;
                      const official = resolveOfficialSubject(sub.subjectId || sub.subject, sub.subjectCode);
                      const key = normalizeSubjectKey(
                        sub.subject || official.name,
                        sub.subjectCode || official.code,
                        sub.subjectId
                      );
                      if (key) markByColKey.set(key, sub);
                      if (sub.subjectId) markByColKey.set(sub.subjectId, sub);
                      const officialNorm = normalizeSubjectText(official.name);
                      if (officialNorm && !markByColKey.has(officialNorm)) {
                        markByColKey.set(officialNorm, sub);
                      }
                      const rawNorm = normalizeSubjectText(sub.subject);
                      if (rawNorm && !markByColKey.has(rawNorm)) {
                        markByColKey.set(rawNorm, sub);
                      }
                      const strippedNorm = normalizeSubjectText(
                        String(sub.subject || '').replace(/^\d{2,4}\s*[-–—:]\s*/, '')
                      );
                      if (strippedNorm && !markByColKey.has(strippedNorm)) {
                        markByColKey.set(strippedNorm, sub);
                      }
                      if (
                        !religionMarkFallback &&
                        isReligionSubjectColumn({
                          name: official.name || sub.subject,
                          code: sub.subjectCode || official.code,
                          isReligion: official.isReligion,
                        })
                      ) {
                        religionMarkFallback = sub;
                      }
                    }

                    const meritLabel =
                      row.meritPosition !== null ? formatEnglishOrdinal(row.meritPosition) : '';
                    const meritBadgeClass =
                      row.meritPosition === 1
                        ? 'bg-[#fef3c7] text-[#78350f] border-[#fcd34d]'
                        : row.meritPosition === 2
                          ? 'bg-[#e2e8f0] text-[#0f172a] border-[#94a3b8]'
                          : row.meritPosition === 3
                            ? 'bg-[#ffedd5] text-[#9a3412] border-[#fdba74]'
                            : 'bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe]';

                    const stickyBgHex = rowIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
                    const rowBgClass = rowIdx % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white';

                    const displayTotalDenominator =
                      activeClassFullMarks > 0 ? activeClassFullMarks : row.totalMarks;

                    return (
                      <tr
                        key={`${row.id || 'row'}-${row.studentId || row.rollNumber || 'stu'}-${rowIdx}`}
                        style={{
                          height: paginateForPrint ? '24px' : undefined,
                          pageBreakInside: 'avoid',
                          breakInside: 'avoid',
                          backgroundColor: stickyBgHex,
                          overflow: 'visible',
                        }}
                        className={`${rowBgClass} hover:bg-[#eff6ff] break-inside-avoid`}
                      >
                        <td
                          style={bodyTdStyle({
                            fontWeight: 700,
                            color: '#0f172a',
                            backgroundColor: stickyBgHex,
                            ...(!paginateForPrint
                              ? {
                                  position: 'sticky',
                                  left: `${stickyRollLeft}px`,
                                  zIndex: 20,
                                }
                              : {}),
                          })}
                          className="font-mono-num"
                        >
                          {row.rollNumber}
                        </td>

                        <td
                          className="student-name-cell"
                          style={bodyTdStyle({
                            textAlign: 'left',
                            paddingLeft: '6px',
                            paddingRight: '4px',
                            fontWeight: 700,
                            fontSize: '9.5px',
                            color: '#0f172a',
                            backgroundColor: stickyBgHex,
                            whiteSpace: 'normal',
                            wordBreak: 'break-word',
                            overflowWrap: 'break-word',
                            ...(!paginateForPrint
                              ? {
                                  position: 'sticky',
                                  left: `${stickyNameLeft}px`,
                                  zIndex: 20,
                                  boxShadow: '2px 0 5px -2px rgba(15, 23, 42, 0.16)',
                                }
                              : {}),
                          })}
                        >
                          {onOpenStudentProfile && !paginateForPrint ? (
                            <button
                              type="button"
                              onClick={() => onOpenStudentProfile(row.studentId)}
                              className="text-left font-bold text-[#0f172a] hover:text-[#1877F2] hover:underline cursor-pointer leading-[1.2] whitespace-normal break-words"
                            >
                              {row.studentName}
                            </button>
                          ) : (
                            <span>{row.studentName}</span>
                          )}
                        </td>

                        {resolvedColumns.map((col) => {
                          let sub: SubjectMark | undefined;
                          for (const srcKey of col.sourceKeys) {
                            const found = markByColKey.get(srcKey);
                            if (found) {
                              sub = found;
                              break;
                            }
                          }
                          if (!sub && col.isReligion) {
                            sub = religionMarkFallback;
                          }
                          const attempted = Boolean(sub && isAttemptedSubjectMark(sub));
                          const failedSub = attempted && sub ? isSubjectFailed(sub) : false;

                          if (!col.hasBreakdown) {
                            const cellText = attempted
                              ? resolveTabulationCellText(sub, col, 'total')
                              : '';
                            const resolvedCellFull = Math.max(
                              1,
                              parseSafeMarkNumber(sub?.fullMarks) ??
                                parseSafeMarkNumber(col.fullMarks) ??
                                100
                            );
                            const resolvedCellPass = parseSafeMarkNumber(sub?.passMarks) ?? undefined;
                            const scaledGradeInfo =
                              cellText !== ''
                                ? scoreToGrade(
                                    Number(cellText),
                                    resolvedCellFull,
                                    resolvedCellPass,
                                    gradeScale
                                  )
                                : null;
                            const subGrade = scaledGradeInfo ? scaledGradeInfo.grade : '';
                            const isGradeFail = failedSub || subGrade.toUpperCase() === 'F';

                            return (
                              <td
                                key={col.key}
                                style={bodyTdStyle({
                                  backgroundColor:
                                    cellText !== '' && isGradeFail ? '#fff1f2' : stickyBgHex,
                                  color:
                                    cellText !== '' && isGradeFail ? '#E41E3F' : '#0f172a',
                                  fontWeight: cellText !== '' ? 700 : 400,
                                  whiteSpace: 'nowrap',
                                })}
                                className="font-mono-num"
                              >
                                {cellText !== '' ? (
                                  <>
                                    <span>{cellText}</span>
                                    {subGrade ? (
                                      <span
                                        style={{
                                          fontSize: '8px',
                                          fontWeight: 700,
                                          color: isGradeFail ? '#E41E3F' : '#334155',
                                        }}
                                      >
                                        {` (${subGrade})`}
                                      </span>
                                    ) : null}
                                  </>
                                ) : (
                                  ''
                                )}
                              </td>
                            );
                          }

                          return col.subColumns.map((subCol) => {
                            const isTotalCol = subCol.key === 'total';
                            const cellText = attempted
                              ? resolveTabulationCellText(sub, col, subCol.key)
                              : '';

                            return (
                              <td
                                key={`${col.key}-${subCol.key}`}
                                style={bodyTdStyle({
                                  backgroundColor:
                                    cellText === ''
                                      ? stickyBgHex
                                      : isTotalCol
                                        ? failedSub
                                          ? '#fff1f2'
                                          : '#f1f5f9'
                                        : stickyBgHex,
                                  color:
                                    cellText === ''
                                      ? '#0f172a'
                                      : failedSub
                                        ? '#E41E3F'
                                        : isTotalCol
                                          ? '#0f172a'
                                          : '#1e293b',
                                  fontWeight:
                                    cellText === ''
                                      ? 400
                                      : isTotalCol
                                        ? 700
                                        : failedSub
                                          ? 600
                                          : 500,
                                })}
                                className="font-mono-num"
                              >
                                {cellText}
                              </td>
                            );
                          });
                        })}

                        <td
                          style={bodyTdStyle({
                            fontWeight: 700,
                            color: '#0f172a',
                            backgroundColor: stickyBgHex,
                            whiteSpace: 'nowrap',
                            width: `${colWidths.totalW}px`,
                            minWidth: `${colWidths.totalW}px`,
                          })}
                          className="font-mono-num"
                        >
                          {row.attemptedCount > 0 ? (
                            <>
                              <span>{row.obtainedTotal}</span>
                              {displayTotalDenominator > 0 && (
                                <span
                                  style={{
                                    fontWeight: 600,
                                    color: '#475569',
                                  }}
                                >
                                  /{displayTotalDenominator}
                                </span>
                              )}
                            </>
                          ) : (
                            ''
                          )}
                        </td>

                        <td
                          style={bodyTdStyle({
                            fontWeight: 700,
                            color: '#0f172a',
                            backgroundColor: stickyBgHex,
                            whiteSpace: 'nowrap',
                            width: `${colWidths.gpaW}px`,
                            minWidth: `${colWidths.gpaW}px`,
                          })}
                          className="font-mono-num"
                        >
                          {row.attemptedCount > 0 ? Number(row.gpa || 0).toFixed(2) : ''}
                        </td>

                        <td
                          style={bodyTdStyle({
                            fontWeight: 700,
                            backgroundColor: stickyBgHex,
                            whiteSpace: 'nowrap',
                            width: `${colWidths.gradeW}px`,
                            minWidth: `${colWidths.gradeW}px`,
                          })}
                          className="font-mono-num"
                        >
                          {row.attemptedCount > 0 ? (
                            <span
                              data-pdf-badge="true"
                              className="pdf-badge"
                              style={{
                                display: 'inline-block',
                                padding: paginateForPrint ? '1px 5px 5px 5px' : '1px 5px',
                                borderRadius: '3px',
                                fontWeight: 700,
                                fontSize: '9px',
                                lineHeight: 1.15,
                                backgroundColor: row.passed ? '#ecfdf5' : '#fff1f2',
                                color: row.passed ? '#047857' : '#E41E3F',
                              }}
                            >
                              {row.letterGrade}
                            </span>
                          ) : (
                            ''
                          )}
                        </td>

                        {showMeritCol && (
                          <td
                            style={bodyTdStyle({
                              fontWeight: 700,
                              backgroundColor: stickyBgHex,
                              whiteSpace: 'nowrap',
                              width: `${colWidths.meritW}px`,
                              minWidth: `${colWidths.meritW}px`,
                            })}
                            className="font-mono-num"
                          >
                            {meritLabel ? (
                              <span
                                data-pdf-badge="true"
                                className={`pdf-badge inline-block px-1.5 py-[1px] rounded border font-extrabold text-[8.5px] leading-[1.15] ${meritBadgeClass}`}
                              >
                                {meritLabel}
                              </span>
                            ) : row.attemptedCount > 0 && !row.passed ? (
                              <span style={{ color: '#E41E3F', fontWeight: 700 }}>Fail</span>
                            ) : (
                              <span style={{ color: '#64748b', fontWeight: 600 }}>&mdash;</span>
                            )}
                          </td>
                        )}

                        {showActionCol && (
                          <td
                            className={`no-print ${borderColorClass} px-1 py-1 text-center align-middle`}
                            style={bodyTdStyle({
                              backgroundColor: stickyBgHex,
                              width: `${colWidths.viewW}px`,
                              minWidth: `${colWidths.viewW}px`,
                            })}
                          >
                            <button
                              type="button"
                              onClick={() => onViewMarksheet?.(row.id)}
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
          </div>

          {/* Bottom Signature Block (Anchored Cleanly on Every Single A4 Landscape Page) */}
          <div className="mt-2 pt-1.5 flex items-end justify-between gap-6 px-4 sm:px-6 break-inside-avoid">
            {/* Class Teacher Signature */}
            <div className="w-48 sm:w-56 text-center">
              <div className="h-7 flex items-end justify-center mb-0.5">
                {classTeacherSignature ? (
                  <img
                    src={classTeacherSignature}
                    alt="Class Teacher Signature"
                    className="max-h-7 max-w-[140px] object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-[#1e293b] pt-1">
                <p className="text-[10px] font-extrabold text-[#0f172a] leading-tight">
                  Class Teacher
                </p>
                {classTeacherName ? (
                  <p className="text-[9px] font-semibold text-[#475569] leading-tight">
                    {classTeacherName}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Page Indicator Caption */}
            <div className="text-center text-[9.5px] text-[#475569] pb-0.5 leading-tight">
              <p className="font-semibold">
                Page {pageIndex + 1} of {totalPages}
              </p>
              <p className="mt-0.5">
                {resolvedSchoolName} &middot; Class {classNameLabel}
              </p>
            </div>

            {/* Headteacher Signature */}
            <div className="w-52 sm:w-64 text-center">
              <div className="h-7 flex items-end justify-center mb-0.5">
                {headteacherSignature ? (
                  <img
                    src={headteacherSignature}
                    alt="Headteacher Signature"
                    className="max-h-7 max-w-[140px] object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-[#1e293b] pt-1">
                <p className="text-[10px] font-extrabold text-[#0f172a] leading-tight">
                  Md. Sohel Rana &mdash; Headteacher
                </p>
                <p className="text-[9px] font-semibold text-[#475569] leading-tight">
                  {resolvedSchoolName}
                </p>
              </div>
            </div>
          </div>
        </section>
      ))}

      {renderPaginationBar()}
    </div>
  );
};
