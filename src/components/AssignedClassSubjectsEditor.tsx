import React, { useMemo } from 'react';
import { BookOpen, GraduationCap, Plus, X } from 'lucide-react';
import {
  CLASS_LIST,
  type MarkSystemConfig,
  type TeacherClassSubjectAssignment,
} from '../types';
import { getClassSubjectChoices } from '../lib/examRoutineUtils';
import { localizeClassName, tx, type AppLang } from '../lib/i18n';

export const MAX_CLASS_SUBJECT_ASSIGNMENTS = 40;

/**
 * Clean, filter, and deduplicate class-subject pairs while preserving order.
 */
export function sanitizeClassSubjectAssignments(
  raw: TeacherClassSubjectAssignment[] | null | undefined
): TeacherClassSubjectAssignment[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TeacherClassSubjectAssignment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const className = String(item.className || '').trim().slice(0, 40);
    const subjectName = String(item.subjectName || '').trim().slice(0, 80);
    if (!className || !subjectName) continue;
    const key = `${className.toLowerCase()}::${subjectName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ className, subjectName });
    if (out.length >= MAX_CLASS_SUBJECT_ASSIGNMENTS) break;
  }
  return out;
}

/**
 * Derive deduplicated assignedClasses (ordered by CLASS_LIST) and subjects
 * from structured class-subject assignments for full backward compatibility.
 */
export function deriveClassesAndSubjects(
  assignments: TeacherClassSubjectAssignment[]
): { assignedClasses: string[]; subjects: string[] } {
  const clean = sanitizeClassSubjectAssignments(assignments);
  const classSet = new Set<string>();
  const subjectSet = new Set<string>();
  for (const item of clean) {
    classSet.add(item.className);
    subjectSet.add(item.subjectName);
  }
  const assignedClasses = Array.from(classSet)
    .sort((a, b) => {
      const ia = CLASS_LIST.indexOf(a as (typeof CLASS_LIST)[number]);
      const ib = CLASS_LIST.indexOf(b as (typeof CLASS_LIST)[number]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    })
    .slice(0, 15);
  const subjects = Array.from(subjectSet).slice(0, 20);
  return { assignedClasses, subjects };
}

/**
 * Group structured assignments by class name in official CLASS_LIST order.
 * Example: [{ className: 'Three', subjects: ['English', 'Science'] }, { className: 'Four', subjects: ['English'] }]
 */
export function groupClassSubjectAssignments(
  assignments: TeacherClassSubjectAssignment[] | null | undefined
): Array<{ className: string; subjects: string[] }> {
  const clean = sanitizeClassSubjectAssignments(assignments);
  const map = new Map<string, string[]>();
  for (const { className, subjectName } of clean) {
    const existing = map.get(className);
    if (existing) {
      if (!existing.some((s) => s.toLowerCase() === subjectName.toLowerCase())) {
        existing.push(subjectName);
      }
    } else {
      map.set(className, [subjectName]);
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => {
      const ia = CLASS_LIST.indexOf(a as (typeof CLASS_LIST)[number]);
      const ib = CLASS_LIST.indexOf(b as (typeof CLASS_LIST)[number]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    })
    .map(([className, subjects]) => ({ className, subjects }));
}

/**
 * Resolve initial editable rows from structured assignments (always guaranteeing
 * at least one blank row so the user sees Class + Subject dropdowns immediately).
 */
export function hydrateClassSubjectRows(
  primary?: TeacherClassSubjectAssignment[] | null,
  fallback?: TeacherClassSubjectAssignment[] | null
): TeacherClassSubjectAssignment[] {
  const fromPrimary = sanitizeClassSubjectAssignments(primary);
  if (fromPrimary.length > 0) return fromPrimary;
  const fromFallback = sanitizeClassSubjectAssignments(fallback);
  if (fromFallback.length > 0) return fromFallback;
  return [{ className: '', subjectName: '' }];
}

interface AssignedClassSubjectsEditorProps {
  rows: TeacherClassSubjectAssignment[];
  onChange: (next: TeacherClassSubjectAssignment[]) => void;
  markSystem: MarkSystemConfig;
  language: AppLang;
  compact?: boolean;
}

export const AssignedClassSubjectsEditor: React.FC<AssignedClassSubjectsEditorProps> = ({
  rows,
  onChange,
  markSystem,
  language,
  compact = false,
}) => {
  const safeRows: TeacherClassSubjectAssignment[] =
    rows.length > 0 ? rows : [{ className: '', subjectName: '' }];

  const groupedPreview = useMemo(() => groupClassSubjectAssignments(safeRows), [safeRows]);

  const handleClassChange = (index: number, nextClass: string) => {
    const nextRows = safeRows.map((row, idx) => {
      if (idx !== index) return row;
      if (!nextClass) return { className: '', subjectName: '' };
      const available = getClassSubjectChoices(markSystem, nextClass).map((s) => s.name);
      const keepSubject =
        row.subjectName &&
        available.some((name) => name.toLowerCase() === row.subjectName.toLowerCase());
      return {
        className: nextClass,
        subjectName: keepSubject ? row.subjectName : '',
      };
    });
    onChange(nextRows);
  };

  const handleSubjectChange = (index: number, nextSubject: string) => {
    const nextRows = safeRows.map((row, idx) =>
      idx === index ? { ...row, subjectName: nextSubject } : row
    );
    onChange(nextRows);
  };

  const handleAddRow = () => {
    if (safeRows.length >= MAX_CLASS_SUBJECT_ASSIGNMENTS) return;
    onChange([...safeRows, { className: '', subjectName: '' }]);
  };

  const handleRemoveRow = (index: number) => {
    if (safeRows.length <= 1) {
      onChange([{ className: '', subjectName: '' }]);
      return;
    }
    onChange(safeRows.filter((_, idx) => idx !== index));
  };

  const inputHeight = compact ? 'h-10' : 'h-11';

  return (
    <div className="rounded-xl border border-[#E4E6EB] bg-[#F7F8FA] p-3 sm:p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="text-xs font-bold text-[#050505] flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
          <span>
            {tx(language, 'Assigned Classes & Subjects', 'দায়িত্বপ্রাপ্ত শ্রেণি ও বিষয়সমূহ')}
          </span>
        </label>
        <button
          type="button"
          onClick={handleAddRow}
          disabled={safeRows.length >= MAX_CLASS_SUBJECT_ASSIGNMENTS}
          className="min-h-[32px] px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] disabled:opacity-50 text-[#1877F2] text-xs font-bold inline-flex items-center gap-1 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{tx(language, 'Add Class / Subject', 'শ্রেণি ও বিষয় যোগ করুন')}</span>
        </button>
      </div>

      <div className="space-y-2">
        {safeRows.map((row, idx) => {
          const subjectChoices = row.className
            ? getClassSubjectChoices(markSystem, row.className)
            : [];
          const hasCustomSavedSubject =
            Boolean(row.subjectName) &&
            !subjectChoices.some(
              (s) => s.name.toLowerCase() === row.subjectName.toLowerCase()
            );

          return (
            <div
              key={idx}
              className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto] gap-2 items-center bg-white rounded-xl border border-[#E4E6EB] p-2"
            >
              <select
                value={row.className}
                onChange={(e) => handleClassChange(idx, e.target.value)}
                aria-label={tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                className={`w-full ${inputHeight} px-3 rounded-lg bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]`}
              >
                <option value="">
                  {tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                </option>
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {tx(
                      language,
                      `Class ${cls}`,
                      `শ্রেণি: ${localizeClassName(cls, 'bn')}`
                    )}
                  </option>
                ))}
              </select>

              <select
                value={row.subjectName}
                onChange={(e) => handleSubjectChange(idx, e.target.value)}
                disabled={!row.className}
                aria-label={tx(language, 'Select Subject', 'বিষয় নির্বাচন করুন')}
                className={`w-full ${inputHeight} px-3 rounded-lg bg-[#F0F2F5] text-sm font-medium text-[#050505] disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#1877F2]`}
              >
                <option value="">
                  {row.className
                    ? tx(language, 'Select Subject', 'বিষয় নির্বাচন করুন')
                    : tx(language, 'Select class first', 'আগে শ্রেণি নির্বাচন করুন')}
                </option>
                {hasCustomSavedSubject && (
                  <option value={row.subjectName}>{row.subjectName}</option>
                )}
                {subjectChoices.map((sub) => (
                  <option key={`${row.className}_${sub.code}_${sub.name}`} value={sub.name}>
                    {sub.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handleRemoveRow(idx)}
                disabled={safeRows.length === 1 && !row.className && !row.subjectName}
                title={tx(language, 'Remove row', 'সারি মুছুন')}
                aria-label={tx(language, 'Remove row', 'সারি মুছুন')}
                className="h-9 w-9 rounded-lg bg-rose-50 hover:bg-rose-100 disabled:opacity-35 disabled:hover:bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 justify-self-end sm:justify-self-auto transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      {groupedPreview.length > 0 && (
        <div className="pt-1 flex flex-wrap gap-1.5">
          {groupedPreview.map((group) => (
            <span
              key={group.className}
              className="inline-flex items-center gap-1 text-[11px] bg-white border border-[#D8DADF] text-[#050505] px-2.5 py-1 rounded-lg"
            >
              <GraduationCap className="w-3 h-3 text-[#1877F2] shrink-0" />
              <strong className="font-bold">
                {tx(
                  language,
                  `Class ${group.className}:`,
                  `${localizeClassName(group.className, 'bn')}:`
                )}
              </strong>
              <span className="text-[#4B4F56] font-medium">{group.subjects.join(', ')}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

interface AssignedClassSubjectsDisplayProps {
  assignments?: TeacherClassSubjectAssignment[] | null;
  fallbackClasses?: string[];
  fallbackSubjects?: string[];
  language: AppLang;
  emptyText?: string;
}

export const AssignedClassSubjectsDisplay: React.FC<AssignedClassSubjectsDisplayProps> = ({
  assignments,
  fallbackClasses = [],
  fallbackSubjects = [],
  language,
  emptyText = '—',
}) => {
  const grouped = useMemo(() => groupClassSubjectAssignments(assignments), [assignments]);

  if (grouped.length > 0) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {grouped.map((group) => (
          <div
            key={group.className}
            className="inline-flex items-center flex-wrap gap-x-1 gap-y-0.5 text-xs bg-[#E7F3FF]/70 border border-[#1877F2]/20 text-[#050505] px-2.5 py-1 rounded-lg"
          >
            <span className="font-extrabold text-[#1877F2]">
              {tx(
                language,
                `Class ${group.className}:`,
                `${localizeClassName(group.className, 'bn')}:`
              )}
            </span>
            <span className="font-semibold text-[#050505]">{group.subjects.join(', ')}</span>
          </div>
        ))}
      </div>
    );
  }

  const hasFallback = fallbackClasses.length > 0 || fallbackSubjects.length > 0;
  if (!hasFallback) {
    return <span className="text-[#65676B] font-semibold">{emptyText}</span>;
  }

  return (
    <div className="space-y-1 text-xs font-bold text-[#050505]">
      {fallbackClasses.length > 0 && (
        <p>
          <span className="text-[#65676B] font-semibold">
            {tx(language, 'Classes:', 'শ্রেণি:')}{' '}
          </span>
          {fallbackClasses.map((c) => localizeClassName(c, language)).join(', ')}
        </p>
      )}
      {fallbackSubjects.length > 0 && (
        <p>
          <span className="text-[#65676B] font-semibold">
            {tx(language, 'Subjects:', 'বিষয়:')}{' '}
          </span>
          {fallbackSubjects.join(', ')}
        </p>
      )}
    </div>
  );
};
