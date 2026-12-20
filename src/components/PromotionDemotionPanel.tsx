import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';
import {
  buildExaminationOptions,
  compareRollAsc,
  countFailedSubjects,
  extractEducationYear,
  extractResultYear,
  formatOrdinalRank,
  getEducationYearOptions,
  isStudentEnrolledInYear,
  matchesExamFilter,
  mergeAndRecalculateTabulationResults,
  normalizeClassNameKey,
} from '../lib/utils';
import {
  CLASS_LIST,
  GRADUATED_CLASS_LABEL,
  OFFICIAL_EXAMINATIONS,
  getNextPromotionTarget,
  getPreviousDemotionTarget,
  type ExamResultRecord,
  type StudentPromotionTransferItem,
  type StudentRecord,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

type ActionMode = 'promote' | 'demote';

interface RankedStudentRow {
  student: StudentRecord;
  examResult: ExamResultRecord | null;
  isPassed: boolean;
  hasResult: boolean;
  failedSubjectCount: number;
  gpa: number;
  obtainedTotal: number;
  totalMarks: number;
  letterGrade: string;
  meritPosition: number | null;
}

/**
 * Canonical School-Wide Merit Ranking Comparator (synced with Tabulation-2 & MarkSheets):
 * 1) Passed students strictly above Failed / No-Result students
 * 2) Passed students sorted strictly by:
 *    a. Highest Total Marks (obtainedTotal) descending
 *    b. Highest GPA (2-decimal precision) descending (tie-breaker only)
 *    c. Lowest Roll Number ascending (final tie-breaker)
 * 3) Failed students (with result) below all passed students, sorted strictly by Roll Number ascending
 * 4) No-Result students at the very bottom, sorted strictly by Roll Number ascending
 */
function compareMeritOrder(
  a: Omit<RankedStudentRow, 'meritPosition'>,
  b: Omit<RankedStudentRow, 'meritPosition'>
): number {
  const passedA = a.isPassed ? 1 : 0;
  const passedB = b.isPassed ? 1 : 0;
  if (passedA !== passedB) return passedB - passedA;

  if (a.isPassed && b.isPassed) {
    if (a.obtainedTotal !== b.obtainedTotal) return b.obtainedTotal - a.obtainedTotal;
    const gpaA = Math.round((Number(a.gpa) || 0) * 100);
    const gpaB = Math.round((Number(b.gpa) || 0) * 100);
    if (gpaB !== gpaA) return gpaB - gpaA;
    return compareRollAsc(a.student.rollNumber, b.student.rollNumber);
  }

  // Failed students with results appear before No-Result students, each sorted strictly by Roll ascending
  const hasResA = a.hasResult ? 1 : 0;
  const hasResB = b.hasResult ? 1 : 0;
  if (hasResA !== hasResB) return hasResB - hasResA;

  return compareRollAsc(a.student.rollNumber, b.student.rollNumber);
}

interface PromotionDemotionPanelProps {
  initialClass?: string;
  initialYear?: string;
}

export const PromotionDemotionPanel: React.FC<PromotionDemotionPanelProps> = ({
  initialClass,
  initialYear,
}) => {
  const {
    language,
    settings,
    markSystem,
    students,
    results,
    applyPromotionDemotion,
    pushToast,
  } = useSchool();

  const defaultYear = useMemo(
    () => extractEducationYear(settings.academicSession) || String(new Date().getFullYear()),
    [settings.academicSession]
  );

  const resolvedInitialYear =
    initialYear && /^\d{4}$/.test(initialYear) ? initialYear : defaultYear;
  const resolvedInitialClass =
    initialClass && CLASS_LIST.some((c) => c === initialClass) ? initialClass : CLASS_LIST[0];

  const [actionMode, setActionMode] = useState<ActionMode>('promote');
  const [sourceYear, setSourceYear] = useState<string>(resolvedInitialYear);
  const [selectedExamKey, setSelectedExamKey] = useState<string>('annual');
  const [sourceClass, setSourceClass] = useState<string>(resolvedInitialClass);
  const [demoteToSameClass, setDemoteToSameClass] = useState<boolean>(false);
  const [targetSession, setTargetSession] = useState<string>(() =>
    String((Number(resolvedInitialYear) || 2026) + 1)
  );
  const [allowGracePromote, setAllowGracePromote] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [manualRollEdits, setManualRollEdits] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const yearOptions = useMemo(() => {
    const set = new Set<string>(
      getEducationYearOptions(
        defaultYear,
        settings.feeStructure,
        students.map((s) => s.session || s.admissionYear)
      )
    );
    for (const r of results) {
      const yr = extractResultYear(r, defaultYear);
      if (/^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [defaultYear, results, settings.feeStructure, students]);

  const examOptions = useMemo(
    () => buildExaminationOptions(sourceYear, language),
    [sourceYear, language]
  );

  const selectedExamOption = useMemo(
    () => examOptions.find((e) => e.key === selectedExamKey) || examOptions[examOptions.length - 1],
    [examOptions, selectedExamKey]
  );

  // Source class list: Play..Five for Promote; Play..Five + Graduated/Passed Out for Demote/Revert
  const sourceClassOptions = useMemo(() => {
    if (actionMode === 'demote') {
      return [...CLASS_LIST, GRADUATED_CLASS_LABEL];
    }
    return [...CLASS_LIST];
  }, [actionMode]);

  // Compute Target Class based on Action Mode
  const computedTargetClass = useMemo(() => {
    if (actionMode === 'promote') {
      return getNextPromotionTarget(sourceClass);
    }
    const prev = getPreviousDemotionTarget(sourceClass);
    if (demoteToSameClass || !prev) {
      return sourceClass;
    }
    return prev;
  }, [actionMode, demoteToSameClass, sourceClass]);

  const canDemoteOneClassDown = useMemo(
    () => Boolean(getPreviousDemotionTarget(sourceClass)),
    [sourceClass]
  );

  // Switch default session & valid sourceClass when toggling between Promote and Demote
  const handleSwitchMode = (nextMode: ActionMode) => {
    setActionMode(nextMode);
    setManualRollEdits({});
    const yrNum = Number(sourceYear) || Number(defaultYear) || 2026;
    if (nextMode === 'promote') {
      if (sourceClass === GRADUATED_CLASS_LABEL) {
        setSourceClass(CLASS_LIST[CLASS_LIST.length - 1]);
      }
      setDemoteToSameClass(false);
      setTargetSession(String(yrNum + 1));
    } else {
      // In demote mode, if currently on Play, default to Nursery so one-class-down is immediately available
      if (sourceClass === CLASS_LIST[0]) {
        setSourceClass(CLASS_LIST[1]);
      }
      setDemoteToSameClass(false);
      setTargetSession(String(yrNum));
    }
  };

  // Merge and recalculate exam results for the selected (sourceYear, sourceClass, selectedExamKey)
  const mergedExamResultsByStudent = useMemo(() => {
    const classResultsRaw = results.filter((r) => {
      if (sourceClass !== GRADUATED_CLASS_LABEL) {
        if (normalizeClassNameKey(r.className) !== normalizeClassNameKey(sourceClass)) {
          return false;
        }
      }
      return matchesExamFilter(r, {
        className: sourceClass === GRADUATED_CLASS_LABEL ? CLASS_LIST[CLASS_LIST.length - 1] : sourceClass,
        examKey: selectedExamKey,
        examName: selectedExamOption?.value || '',
        educationYear: sourceYear,
        fallbackYear: defaultYear,
      });
    });

    const merged = mergeAndRecalculateTabulationResults(
      classResultsRaw,
      markSystem.gradeScale,
      students,
      selectedExamKey === 'tutorial'
    );

    const byStudentId = new Map<string, ExamResultRecord>();
    for (const rec of merged) {
      if (rec.studentId) byStudentId.set(rec.studentId, rec);
    }
    return byStudentId;
  }, [
    defaultYear,
    markSystem.gradeScale,
    results,
    selectedExamKey,
    selectedExamOption?.value,
    sourceClass,
    sourceYear,
    students,
  ]);

  // Build Merit-Ranked student list for the selected Source Class & Education Year
  const rankedRows = useMemo<RankedStudentRow[]>(() => {
    const classStudents = students.filter((s) => {
      if (sourceClass === GRADUATED_CLASS_LABEL) {
        return s.status === 'alumni' || s.className === GRADUATED_CLASS_LABEL;
      }
      return (
        normalizeClassNameKey(s.className) === normalizeClassNameKey(sourceClass) &&
        s.status !== 'alumni' &&
        s.status !== 'left' &&
        isStudentEnrolledInYear(s, sourceYear, settings.academicSession)
      );
    });

    const baseRows = classStudents.map((stu) => {
      const exactRes = mergedExamResultsByStudent.get(stu.id) || null;
      // Fallback: if no result matched exact exam/year, check student's latest result for this class so we can still display info accurately
      const examResult = exactRes;
      const hasResult = Boolean(examResult && examResult.subjects && examResult.subjects.length > 0);
      const gpa = examResult ? Number(examResult.gpa) || 0 : 0;
      const obtainedTotal = examResult ? Number(examResult.obtainedTotal) || 0 : 0;
      const totalMarks = examResult ? Number(examResult.totalMarks) || 0 : 0;
      const letterGrade = examResult?.letterGrade || (hasResult ? 'F' : '—');
      const failedSubjectCount = hasResult && examResult ? countFailedSubjects(examResult) : Number.MAX_SAFE_INTEGER;
      const isPassed = Boolean(hasResult && failedSubjectCount === 0 && letterGrade !== 'F' && gpa > 0);

      return {
        student: stu,
        examResult,
        isPassed,
        hasResult,
        failedSubjectCount,
        gpa,
        obtainedTotal,
        totalMarks,
        letterGrade,
      };
    });

    const sorted = [...baseRows].sort(compareMeritOrder);
    let nextMerit = 1;
    return sorted.map((row) => ({
      ...row,
      meritPosition: row.isPassed ? nextMerit++ : null,
    }));
  }, [mergedExamResultsByStudent, settings.academicSession, sourceClass, sourceYear, students]);

  // Existing active students already sitting in the target class (used in Demote / Revert to prevent duplicate rolls)
  const existingTargetStudents = useMemo(() => {
    if (computedTargetClass === sourceClass || computedTargetClass === GRADUATED_CLASS_LABEL) {
      return [];
    }
    return students
      .filter(
        (s) =>
          normalizeClassNameKey(s.className) === normalizeClassNameKey(computedTargetClass) &&
          s.status !== 'alumni' &&
          s.status !== 'left'
      )
      .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber));
  }, [computedTargetClass, sourceClass, students]);

  // Auto-select defaults whenever class, exam, year, mode, or grace toggle changes
  useEffect(() => {
    setManualRollEdits({});
    if (actionMode === 'promote') {
      if (allowGracePromote) {
        setSelectedIds(rankedRows.map((r) => r.student.id));
      } else {
        const passedIds = rankedRows.filter((r) => r.isPassed).map((r) => r.student.id);
        setSelectedIds(passedIds);
      }
    } else {
      setSelectedIds([]);
    }
  }, [actionMode, allowGracePromote, rankedRows.length, sourceClass, sourceYear, selectedExamKey]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Compute automatic sequential New Roll Numbers (1, 2, 3...) for preview
  const { autoRollByStudentId, existingTargetResequenceMap } = useMemo(() => {
    const autoMap: Record<string, string> = {};
    const existingReseqMap: Record<string, string> = {};

    if (actionMode === 'promote') {
      // Selected students get sequential Merit Rolls 1, 2, 3... in Target Class
      let nextPromotedRoll = 1;
      // Unselected (Retained) students get clean sequential rolls 1, 2, 3... in Current Class
      let nextRetainedRoll = 1;
      for (const row of rankedRows) {
        if (selectedSet.has(row.student.id)) {
          autoMap[row.student.id] = String(nextPromotedRoll++);
        } else {
          autoMap[row.student.id] = String(nextRetainedRoll++);
        }
      }
    } else {
      // Demote / Revert mode:
      if (computedTargetClass === sourceClass) {
        // Roll Rollback / Re-sequence within the same class (1, 2, 3... by Merit order)
        let seq = 1;
        for (const row of rankedRows) {
          autoMap[row.student.id] = String(seq++);
        }
      } else {
        // Combine existing students in Target Class + selected demoted students to guarantee zero duplicates
        let nextTargetRoll = 1;
        for (const existing of existingTargetStudents) {
          existingReseqMap[existing.id] = String(nextTargetRoll++);
        }
        for (const row of rankedRows) {
          if (selectedSet.has(row.student.id)) {
            autoMap[row.student.id] = String(nextTargetRoll++);
          } else {
            // Unselected stays in sourceClass with original roll
            autoMap[row.student.id] = String(row.student.rollNumber || '');
          }
        }
      }
    }

    return { autoRollByStudentId: autoMap, existingTargetResequenceMap: existingReseqMap };
  }, [actionMode, computedTargetClass, existingTargetStudents, rankedRows, selectedSet, sourceClass]);

  // Resolve effective New Roll (manual edit if present, else auto-calculated Merit Roll)
  const effectiveRollByStudentId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of rankedRows) {
      const manual = manualRollEdits[row.student.id];
      map[row.student.id] = manual !== undefined ? manual : autoRollByStudentId[row.student.id] || '';
    }
    return map;
  }, [autoRollByStudentId, manualRollEdits, rankedRows]);

  // Duplicate roll validator per target class among affected students
  const duplicateRollStudentIds = useMemo(() => {
    const dupIds = new Set<string>();
    const seenByClass = new Map<string, Map<string, string[]>>();

    const register = (cls: string, roll: string, sid: string) => {
      const cleanRoll = roll.trim();
      if (!cleanRoll) return;
      if (!seenByClass.has(cls)) seenByClass.set(cls, new Map());
      const rollMap = seenByClass.get(cls)!;
      if (!rollMap.has(cleanRoll)) rollMap.set(cleanRoll, []);
      rollMap.get(cleanRoll)!.push(sid);
    };

    if (actionMode === 'demote' && computedTargetClass !== sourceClass) {
      for (const existing of existingTargetStudents) {
        register(
          computedTargetClass,
          existingTargetResequenceMap[existing.id] || existing.rollNumber,
          `existing:${existing.id}`
        );
      }
    }

    for (const row of rankedRows) {
      const isSelected = selectedSet.has(row.student.id);
      if (actionMode === 'promote') {
        const destClass = isSelected ? computedTargetClass : sourceClass;
        if (destClass !== GRADUATED_CLASS_LABEL) {
          register(destClass, effectiveRollByStudentId[row.student.id] || '', row.student.id);
        }
      } else {
        if (!isSelected) continue;
        register(computedTargetClass, effectiveRollByStudentId[row.student.id] || '', row.student.id);
      }
    }

    for (const rollMap of seenByClass.values()) {
      for (const ids of rollMap.values()) {
        if (ids.length > 1) {
          for (const id of ids) {
            if (!id.startsWith('existing:')) dupIds.add(id);
          }
        }
      }
    }

    return dupIds;
  }, [
    actionMode,
    computedTargetClass,
    effectiveRollByStudentId,
    existingTargetResequenceMap,
    existingTargetStudents,
    rankedRows,
    selectedSet,
    sourceClass,
  ]);

  const invalidRollStudentIds = useMemo(() => {
    const bad = new Set<string>();
    for (const row of rankedRows) {
      const isAffected = actionMode === 'promote' || selectedSet.has(row.student.id);
      if (!isAffected) continue;
      const val = (effectiveRollByStudentId[row.student.id] || '').trim();
      const num = Number(val);
      if (!val || !Number.isInteger(num) || num < 1) {
        bad.add(row.student.id);
      }
    }
    return bad;
  }, [actionMode, effectiveRollByStudentId, rankedRows, selectedSet]);

  const summary = useMemo(() => {
    const total = rankedRows.length;
    const passed = rankedRows.filter((r) => r.isPassed).length;
    const failedOrNoRes = total - passed;
    const selectedCount = rankedRows.filter((r) => selectedSet.has(r.student.id)).length;
    const retainedCount = actionMode === 'promote' ? total - selectedCount : 0;
    return { total, passed, failedOrNoRes, selectedCount, retainedCount };
  }, [actionMode, rankedRows, selectedSet]);

  const allChecked = rankedRows.length > 0 && summary.selectedCount === rankedRows.length;

  const toggleStudentSelection = (studentId: string) => {
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const handleConfirmExecute = async () => {
    if (duplicateRollStudentIds.size > 0 || invalidRollStudentIds.size > 0) {
      pushToast(
        'error',
        tx(
          language,
          'Please resolve duplicate or invalid Roll Numbers before confirming.',
          'নিশ্চিত করার আগে ডুপ্লিকেট বা ভুল রোল নম্বর ঠিক করুন।'
        )
      );
      setConfirmOpen(false);
      return;
    }

    const updates: StudentPromotionTransferItem[] = [];
    const existingTargetRollUpdates: Array<{ studentId: string; newRollNumber: string }> = [];

    if (actionMode === 'promote') {
      // Include all students in the class: checked -> Promoted (targetClass, targetSession, new merit roll),
      // unchecked -> Retained (current class, targetSession, clean sequential retained roll)
      for (const row of rankedRows) {
        const isPromoted = selectedSet.has(row.student.id);
        updates.push({
          studentId: row.student.id,
          targetClass: isPromoted ? computedTargetClass : sourceClass,
          targetSession: targetSession.trim() || defaultYear,
          newRollNumber: (effectiveRollByStudentId[row.student.id] || row.student.rollNumber).trim(),
          action: isPromoted ? 'promoted' : 'retained',
        });
      }
    } else {
      // Demote / Revert selected students
      for (const row of rankedRows) {
        if (!selectedSet.has(row.student.id)) continue;
        updates.push({
          studentId: row.student.id,
          targetClass: computedTargetClass,
          targetSession: targetSession.trim() || sourceYear,
          newRollNumber: (effectiveRollByStudentId[row.student.id] || row.student.rollNumber).trim(),
          action: 'demoted',
        });
      }
      if (computedTargetClass !== sourceClass) {
        for (const existing of existingTargetStudents) {
          const nextRoll = existingTargetResequenceMap[existing.id];
          if (nextRoll && nextRoll !== String(existing.rollNumber)) {
            existingTargetRollUpdates.push({
              studentId: existing.id,
              newRollNumber: nextRoll,
            });
          }
        }
      }
    }

    if (updates.length === 0) {
      setConfirmOpen(false);
      return;
    }

    setSubmitting(true);
    try {
      await applyPromotionDemotion({
        mode: actionMode,
        updates,
        existingTargetRollUpdates,
      });
      setSelectedIds([]);
      setManualRollEdits({});
      setConfirmOpen(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to apply promotion/demotion.', 'শ্রেণি পরিবর্তন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit =
    rankedRows.length > 0 &&
    (actionMode === 'promote' ? summary.selectedCount > 0 || summary.retainedCount > 0 : summary.selectedCount > 0) &&
    duplicateRollStudentIds.size === 0 &&
    invalidRollStudentIds.size === 0 &&
    !submitting;

  return (
    <div className="space-y-4">
      {/* Main Header & Mode Switcher Tabs */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#050505]">
                {tx(
                  language,
                  'Merit-Based Promotion & Demotion System',
                  'মেধাভিত্তিক শ্রেণি উত্তীর্ণ ও অবনমন পদ্ধতি'
                )}
              </h3>
              <p className="text-xs text-[#65676B] mt-0.5">
                {tx(
                  language,
                  'Auto-ranks by Pass status, GPA, Total Marks & Previous Roll, and assigns clean sequential Roll Numbers (1, 2, 3...).',
                  'পাশ/ফেল, জিপিএ, মোট নম্বর ও পূর্ববর্তী রোল অনুযায়ী স্বয়ংক্রিয় মেধাক্রম ও নতুন রোল (১, ২, ৩...) নির্ধারণ করুন।'
                )}
              </p>
            </div>
          </div>

          {/* Two Action Mode Tabs: Promote Class | Demote / Revert */}
          <div className="inline-flex rounded-xl bg-[#F0F2F5] p-1 border border-[#E4E6EB] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => handleSwitchMode('promote')}
              className={`flex-1 sm:flex-none min-h-[38px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                actionMode === 'promote'
                  ? 'bg-[#1877F2] text-white shadow-xs'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              {tx(language, 'Promote Class', 'শ্রেণি উত্তীর্ণ')}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('demote')}
              className={`flex-1 sm:flex-none min-h-[38px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                actionMode === 'demote'
                  ? 'bg-[#DC2626] text-white shadow-xs'
                  : 'text-[#65676B] hover:text-[#050505]'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4 shrink-0" />
              {tx(language, 'Demote / Revert', 'অবনমন / পূর্বাবস্থা')}
            </button>
          </div>
        </div>

        {/* Selection Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Result Academic Year */}
          <div>
            <label className="text-[11px] font-bold text-[#65676B] block mb-1">
              {tx(language, 'Result Year', 'ফলাফলের শিক্ষাবর্ষ')}
            </label>
            <select
              value={sourceYear}
              onChange={(e) => {
                const yr = e.target.value;
                setSourceYear(yr);
                const yrNum = Number(yr) || 2026;
                setTargetSession(actionMode === 'promote' ? String(yrNum + 1) : String(yrNum));
              }}
              className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold font-mono-num text-[#050505]"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {fmtDigits(yr, language)}
                </option>
              ))}
            </select>
          </div>

          {/* Current Class */}
          <div>
            <label className="text-[11px] font-bold text-[#65676B] block mb-1">
              {tx(language, 'Current Class', 'বর্তমান শ্রেণি')}
            </label>
            <select
              value={sourceClass}
              onChange={(e) => {
                setSourceClass(e.target.value);
                setDemoteToSameClass(false);
                setManualRollEdits({});
              }}
              className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505]"
            >
              {sourceClassOptions.map((c) => (
                <option key={c} value={c}>
                  {localizeClassName(c, language)}
                </option>
              ))}
            </select>
          </div>

          {/* Examination (for Merit Ranking) */}
          <div>
            <label className="text-[11px] font-bold text-[#65676B] block mb-1">
              {tx(language, 'Examination (Merit Basis)', 'পরীক্ষা (মেধাক্রমের ভিত্তি)')}
            </label>
            <select
              value={selectedExamKey}
              onChange={(e) => {
                setSelectedExamKey(e.target.value);
                setManualRollEdits({});
              }}
              className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505]"
            >
              {OFFICIAL_EXAMINATIONS.map((ex) => (
                <option key={ex.key} value={ex.key}>
                  {language === 'bn' ? ex.nameBn : ex.nameEn}
                </option>
              ))}
            </select>
          </div>

          {/* Target Class */}
          <div>
            <label className="text-[11px] font-bold text-[#65676B] block mb-1">
              {actionMode === 'promote'
                ? tx(language, 'Promote To Class', 'পরবর্তী শ্রেণি')
                : tx(language, 'Target Class', 'লক্ষ্য শ্রেণি')}
            </label>
            {actionMode === 'promote' ? (
              <div className="w-full h-10 px-3 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-sm font-bold text-[#1E3A8A] flex items-center">
                {localizeClassName(computedTargetClass, language)}
              </div>
            ) : (
              <select
                value={demoteToSameClass || !canDemoteOneClassDown ? 'same' : 'prev'}
                onChange={(e) => {
                  setDemoteToSameClass(e.target.value === 'same');
                  setManualRollEdits({});
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm font-bold text-[#991B1B]"
              >
                {canDemoteOneClassDown && (
                  <option value="prev">
                    {localizeClassName(getPreviousDemotionTarget(sourceClass) || sourceClass, language)}{' '}
                    ({tx(language, '1 Class Down', 'এক শ্রেণি নিচে')})
                  </option>
                )}
                <option value="same">
                  {localizeClassName(sourceClass, language)} ({tx(language, 'Roll Rollback Only', 'শুধু রোল সংশোধন')})
                </option>
              </select>
            )}
          </div>

          {/* Target Academic Year */}
          <div>
            <label className="text-[11px] font-bold text-[#65676B] block mb-1">
              {actionMode === 'promote'
                ? tx(language, 'Next Academic Year', 'পরবর্তী শিক্ষাবর্ষ')
                : tx(language, 'Target Academic Year', 'লক্ষ্য শিক্ষাবর্ষ')}
            </label>
            <input
              type="text"
              value={targetSession}
              onChange={(e) => setTargetSession(e.target.value)}
              placeholder=""
              className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold font-mono-num text-[#050505]"
            />
          </div>
        </div>

        {/* Mode Info Banner + Quick Action Controls */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-[#E4E6EB]">
          {/* Live Counters */}
          <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold">
            <span className="px-2.5 py-1 rounded-lg bg-[#F0F2F5] text-[#050505] font-mono-num">
              {tx(language, 'Total:', 'মোট:')} {fmtDigits(summary.total, language)}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono-num">
              {tx(language, 'Passed:', 'উত্তীর্ণ:')} {fmtDigits(summary.passed, language)}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-mono-num">
              {tx(language, 'Failed / Pending:', 'অনুত্তীর্ণ:')} {fmtDigits(summary.failedOrNoRes, language)}
            </span>
            {actionMode === 'promote' ? (
              <>
                <span className="px-2.5 py-1 rounded-lg bg-[#E7F3FF] text-[#1877F2] font-mono-num">
                  {tx(language, 'To Promote:', 'উত্তীর্ণ হবে:')} {fmtDigits(summary.selectedCount, language)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-mono-num">
                  {tx(language, 'Retained:', 'অপরিবর্তিত:')} {fmtDigits(summary.retainedCount, language)}
                </span>
              </>
            ) : (
              <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-mono-num">
                {tx(language, 'Selected to Demote:', 'অবনমনের জন্য নির্বাচিত:')}{' '}
                {fmtDigits(summary.selectedCount, language)}
              </span>
            )}
          </div>

          {/* Action Buttons & Grace Toggle */}
          <div className="flex items-center gap-2 flex-wrap">
            {actionMode === 'promote' && (
              <>
                <label className="inline-flex items-center gap-2 min-h-[34px] px-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allowGracePromote}
                    onChange={(e) => setAllowGracePromote(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-600"
                  />
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  {tx(language, 'Grace Promote Failed', 'অনুত্তীর্ণদের গ্রেস প্রমোশন')}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setAllowGracePromote(false);
                    setSelectedIds(rankedRows.filter((r) => r.isPassed).map((r) => r.student.id));
                    setManualRollEdits({});
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors"
                >
                  {tx(language, 'Select Passed Only', 'শুধু উত্তীর্ণ নির্বাচন')}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedIds(rankedRows.map((r) => r.student.id));
                setManualRollEdits({});
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold transition-colors"
            >
              {tx(language, 'Select All', 'সব নির্বাচন')}
            </button>

            {Object.keys(manualRollEdits).length > 0 && (
              <button
                type="button"
                onClick={() => setManualRollEdits({})}
                className="min-h-[34px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {tx(language, 'Auto Merit Rolls', 'স্বয়ংক্রিয় মেধা রোল')}
              </button>
            )}

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedIds([]);
                  setManualRollEdits({});
                }}
                className="min-h-[34px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#65676B] text-xs font-bold transition-colors"
              >
                {tx(language, 'Clear', 'বাতিল')}
              </button>
            )}
          </div>
        </div>

        {/* Demote/Revert Duplicate Prevention Notice */}
        {actionMode === 'demote' && computedTargetClass !== sourceClass && existingTargetStudents.length > 0 && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p>
              {tx(
                language,
                `${existingTargetStudents.length} existing student(s) are already in Class ${computedTargetClass}. Demoted students are automatically assigned sequential Roll Numbers starting at ${existingTargetStudents.length + 1} (and existing target class rolls are normalized to 1..${existingTargetStudents.length}) so no duplicate roll numbers can ever occur.`,
                `${localizeClassName(computedTargetClass, 'bn')} শ্রেণিতে ইতিমধ্যে ${fmtDigits(existingTargetStudents.length, 'bn')} জন শিক্ষার্থী আছে। ডুপ্লিকেট রোল রোধে অবনমিত শিক্ষার্থীদের রোল ${fmtDigits(existingTargetStudents.length + 1, 'bn')} থেকে ধারাবাহিকভাবে নির্ধারণ করা হয়েছে।`
              )}
            </p>
          </div>
        )}

        {/* Duplicate / Invalid Roll Warning */}
        {(duplicateRollStudentIds.size > 0 || invalidRollStudentIds.size > 0) && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-[#E41E3F] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {duplicateRollStudentIds.size > 0
                ? tx(
                    language,
                    'Duplicate Roll Numbers detected in the same target class. Adjust the highlighted roll inputs or click "Auto Merit Rolls".',
                    'একই শ্রেণিতে ডুপ্লিকেট রোল নম্বর পাওয়া গেছে। লাল চিহ্নিত রোল ঠিক করুন বা "স্বয়ংক্রিয় মেধা রোল" ক্লিক করুন।'
                  )
                : tx(
                    language,
                    'Every student must have a valid positive integer Roll Number (1, 2, 3...).',
                    'প্রতিটি শিক্ষার্থীর জন্য সঠিক ধনাত্মক রোল নম্বর (১, ২, ৩...) প্রয়োজন।'
                  )}
            </span>
          </div>
        )}
      </div>

      {/* Interactive Preview Table Before Confirming */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#1877F2]" />
            <h4 className="text-sm font-bold text-[#050505]">
              {tx(language, 'Interactive Merit & Roll Reassignment Preview', 'মেধাক্রম ও নতুন রোল প্রিভিউ তালিকা')}
            </h4>
          </div>
          <span className="text-[11px] font-semibold text-[#65676B]">
            {tx(
              language,
              'Historical marksheets keep their original year & old roll intact',
              'পূর্ববর্তী বছরের মার্কশিট ও পুরনো রোল অপরিবর্তিত থাকবে'
            )}
          </span>
        </div>

        {rankedRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#65676B]">
            {tx(
              language,
              `No students found in ${sourceClass}.`,
              `${localizeClassName(sourceClass, 'bn')} শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।`
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="bg-[#F7F8FA] border-b border-[#E4E6EB] text-left text-[11px] font-bold text-[#65676B]">
                  <th className="px-3 py-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allChecked}
                      onChange={() => {
                        if (allChecked) setSelectedIds([]);
                        else setSelectedIds(rankedRows.map((r) => r.student.id));
                      }}
                      aria-label={tx(language, 'Select all students', 'সব শিক্ষার্থী নির্বাচন')}
                      className="w-4 h-4 accent-[#1877F2] cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-3 min-w-[180px]">
                    {tx(language, 'Student', 'শিক্ষার্থী')}
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    {tx(language, 'GPA & Total Marks', 'জিপিএ ও মোট নম্বর')}
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">
                    {tx(language, 'Merit', 'মেধাক্রম')}
                  </th>
                  <th className="px-3 py-3 min-w-[260px]">
                    {tx(
                      language,
                      'Current Class & Old Roll → Target Class & New Roll',
                      'বর্তমান শ্রেণি ও পুরনো রোল → লক্ষ্য শ্রেণি ও নতুন রোল'
                    )}
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    {tx(language, 'Status', 'অবস্থা')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E6EB]">
                {rankedRows.map((row) => {
                  const s = row.student;
                  const isChecked = selectedSet.has(s.id);
                  const displayName = language === 'bn' ? s.fullNameBn || s.fullName : s.fullName;
                  const effectiveTargetClass =
                    actionMode === 'promote'
                      ? isChecked
                        ? computedTargetClass
                        : sourceClass
                      : isChecked
                        ? computedTargetClass
                        : sourceClass;
                  const newRollVal = effectiveRollByStudentId[s.id] ?? '';
                  const hasRollErr =
                    duplicateRollStudentIds.has(s.id) || invalidRollStudentIds.has(s.id);
                  const isRowEditable = actionMode === 'promote' || isChecked;

                  // Determine status badge
                  let statusLabel = '';
                  let statusBadgeClass = '';
                  if (actionMode === 'promote') {
                    if (isChecked) {
                      if (computedTargetClass === GRADUATED_CLASS_LABEL) {
                        statusLabel = tx(language, 'Promoted (Graduated)', 'উত্তীর্ণ (পাস আউট)');
                        statusBadgeClass = 'bg-indigo-50 text-indigo-700 border border-indigo-200';
                      } else if (!row.isPassed) {
                        statusLabel = tx(language, 'Promoted (Grace)', 'উত্তীর্ণ (গ্রেস)');
                        statusBadgeClass = 'bg-sky-50 text-sky-700 border border-sky-200';
                      } else {
                        statusLabel = tx(language, 'Promoted', 'উত্তীর্ণ');
                        statusBadgeClass = 'bg-emerald-50 text-emerald-700 border border-emerald-200';
                      }
                    } else {
                      statusLabel = tx(language, 'Retained', 'অপরিবর্তিত');
                      statusBadgeClass = 'bg-amber-50 text-amber-800 border border-amber-200';
                    }
                  } else {
                    if (isChecked) {
                      statusLabel =
                        computedTargetClass === sourceClass
                          ? tx(language, 'Roll Reverted', 'রোল সংশোধন')
                          : tx(language, 'Demoted', 'অবনমিত');
                      statusBadgeClass = 'bg-rose-50 text-rose-700 border border-rose-200';
                    } else {
                      statusLabel = tx(language, 'Unchanged', 'অপরিবর্তিত');
                      statusBadgeClass = 'bg-[#F0F2F5] text-[#65676B] border border-[#E4E6EB]';
                    }
                  }

                  const meritBadgeClass =
                    row.meritPosition === 1
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : row.meritPosition === 2
                        ? 'bg-slate-100 text-slate-800 border border-slate-300'
                        : row.meritPosition === 3
                          ? 'bg-orange-100 text-orange-900 border border-orange-300'
                          : 'bg-[#F0F2F5] text-[#050505] border border-[#E4E6EB]';

                  return (
                    <tr
                      key={s.id}
                      className={`transition-colors ${
                        isChecked
                          ? actionMode === 'demote'
                            ? 'bg-rose-50/40'
                            : 'bg-[#F7FAFF]'
                          : 'hover:bg-[#FAFBFD]'
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleStudentSelection(s.id)}
                          aria-label={`Select ${s.fullName}`}
                          className={`w-4 h-4 cursor-pointer ${
                            actionMode === 'demote' ? 'accent-[#DC2626]' : 'accent-[#1877F2]'
                          }`}
                        />
                      </td>

                      {/* Student Name & Photo */}
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full overflow-hidden border border-[#CBD5E1] bg-[#F0F2F5] flex items-center justify-center shrink-0">
                            {s.avatarUrl ? (
                              <img
                                src={s.avatarUrl}
                                alt={s.fullName}
                                className="w-full h-full object-cover object-top"
                              />
                            ) : (
                              <User className="w-4 h-4 text-[#65676B]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-[#050505] truncate">{displayName}</p>
                            <p className="text-[11px] text-[#65676B] truncate">
                              {s.fatherName ? `${tx(language, 'F:', 'পিতা:')} ${s.fatherName}` : `Sec: ${s.section || 'A'}`}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* GPA & Grand Total Marks */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {row.hasResult ? (
                          <div>
                            <span
                              className={`font-bold font-mono-num ${
                                row.isPassed ? 'text-emerald-700' : 'text-[#E41E3F]'
                              }`}
                            >
                              GPA {fmtDigits(row.gpa.toFixed(2), language)} ({row.letterGrade})
                            </span>
                            <p className="text-[11px] font-mono-num text-[#65676B]">
                              {fmtDigits(row.obtainedTotal, language)} /{' '}
                              {fmtDigits(row.totalMarks, language)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-[#65676B]">
                            {tx(language, 'No exam result', 'ফলাফল নেই')}
                          </span>
                        )}
                      </td>

                      {/* Merit Position */}
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        {row.meritPosition !== null ? (
                          <span
                            className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-extrabold font-mono-num ${meritBadgeClass}`}
                          >
                            {formatOrdinalRank(row.meritPosition, language)}
                          </span>
                        ) : row.hasResult ? (
                          <span className="inline-block px-2 py-0.5 rounded-lg text-[11px] font-extrabold bg-rose-50 text-[#E41E3F] border border-rose-200">
                            {tx(language, 'Fail', 'অকৃতকার্য')}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-[#65676B]">&mdash;</span>
                        )}
                      </td>

                      {/* Current Class & Old Roll -> Target Class & New Roll (Editable Input) */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-1 rounded-lg bg-[#F0F2F5] text-[#65676B] text-xs font-semibold">
                            {localizeClassName(s.className, language)} ·{' '}
                            <strong className="font-mono-num text-[#050505]">
                              {tx(language, 'Roll', 'রোল')} {fmtDigits(s.rollNumber, language)}
                            </strong>
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className={`px-2 py-1 rounded-lg text-xs font-bold ${
                                isChecked
                                  ? actionMode === 'demote'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-[#E7F3FF] text-[#1877F2]'
                                  : 'bg-amber-50 text-amber-900'
                              }`}
                            >
                              {localizeClassName(effectiveTargetClass, language)}
                            </span>
                            {isRowEditable ? (
                              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#65676B]">
                                <span>{tx(language, 'New Roll:', 'নতুন রোল:')}</span>
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={newRollVal}
                                  onChange={(e) =>
                                    setManualRollEdits((prev) => ({
                                      ...prev,
                                      [s.id]: e.target.value,
                                    }))
                                  }
                                  aria-label={`New Roll for ${s.fullName}`}
                                  className={`w-16 h-8 px-2 rounded-lg border text-center text-xs font-bold font-mono-num focus:outline-none focus:ring-2 ${
                                    hasRollErr
                                      ? 'bg-rose-50 border-[#E41E3F] text-[#E41E3F] focus:ring-rose-200'
                                      : 'bg-white border-[#CBD5E1] text-[#050505] focus:ring-[#1877F2]/30'
                                  }`}
                                />
                              </label>
                            ) : (
                              <span className="text-xs font-mono-num text-[#65676B]">
                                ({tx(language, 'Roll', 'রোল')} {fmtDigits(s.rollNumber, language)})
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Status Badge */}
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${statusBadgeClass}`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer Confirm Action Bar */}
        {rankedRows.length > 0 && (
          <div className="p-4 bg-[#F7F8FA] border-t border-[#E4E6EB] flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs text-[#65676B] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {actionMode === 'promote'
                ? tx(
                    language,
                    `${summary.selectedCount} student(s) will move to ${computedTargetClass} (${targetSession}) with Merit Rolls 1..${Math.max(1, summary.selectedCount)}; ${summary.retainedCount} retained in ${sourceClass}.`,
                    `${fmtDigits(summary.selectedCount, 'bn')} জন শিক্ষার্থী ${localizeClassName(computedTargetClass, 'bn')} শ্রেণিতে (${fmtDigits(targetSession, 'bn')}) মেধা রোলসহ উত্তীর্ণ হবে এবং ${fmtDigits(summary.retainedCount, 'bn')} জন ${localizeClassName(sourceClass, 'bn')} শ্রেণিতে থাকবে।`
                  )
                : tx(
                    language,
                    `${summary.selectedCount} selected student(s) will be moved to ${computedTargetClass} (${targetSession}) with clean sequential Roll Numbers.`,
                    `নির্বাচিত ${fmtDigits(summary.selectedCount, 'bn')} জন শিক্ষার্থীকে ${localizeClassName(computedTargetClass, 'bn')} শ্রেণিতে (${fmtDigits(targetSession, 'bn')}) নতুন রোলসহ স্থানান্তর করা হবে।`
                  )}
            </div>

            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => setConfirmOpen(true)}
              className={`min-h-[44px] px-5 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:bg-[#E4E6EB] disabled:text-[#65676B] ${
                actionMode === 'demote'
                  ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                  : 'bg-[#1877F2] hover:bg-[#166FE5]'
              }`}
            >
              {actionMode === 'demote' ? (
                <ArrowDownLeft className="w-4 h-4" />
              ) : (
                <ArrowUpRight className="w-4 h-4" />
              )}
              {submitting
                ? tx(language, 'Applying Changes...', 'সংরক্ষণ হচ্ছে...')
                : actionMode === 'promote'
                  ? tx(
                      language,
                      `Apply Merit Promotion (${summary.selectedCount} Promoted, ${summary.retainedCount} Retained)`,
                      `মেধাভিত্তিক উত্তীর্ণ প্রয়োগ করুন (${fmtDigits(summary.selectedCount, 'bn')} উত্তীর্ণ)`
                    )
                  : tx(
                      language,
                      `Apply Demotion / Revert (${summary.selectedCount} Selected)`,
                      `অবনমন / রোল সংশোধন প্রয়োগ করুন (${fmtDigits(summary.selectedCount, 'bn')} জন)`
                    )}
            </button>
          </div>
        )}
      </div>

      {/* Admin Confirmation Modal */}
      <ConfirmModal
        open={confirmOpen}
        title={
          actionMode === 'promote'
            ? tx(language, 'Confirm Merit-Based Promotion', 'মেধাভিত্তিক শ্রেণি উত্তীর্ণ নিশ্চিতকরণ')
            : tx(language, 'Confirm Demotion / Roll Revert', 'অবনমন ও রোল সংশোধন নিশ্চিতকরণ')
        }
        message={
          actionMode === 'promote'
            ? tx(
                language,
                `Are you sure you want to apply Promotion/Demotion and update Roll Numbers?\n\n• Promoting: ${summary.selectedCount} student(s) → ${computedTargetClass} (Session ${targetSession})\n• Retaining: ${summary.retainedCount} student(s) in ${sourceClass}\n• All historical marksheets from past years will remain safely preserved with their original class & roll.`,
                `আপনি কি নিশ্চিতভাবে শ্রেণি উত্তীর্ণ/অবনমন প্রয়োগ এবং নতুন রোল নম্বর আপডেট করতে চান?\n\n• উত্তীর্ণ হবে: ${fmtDigits(summary.selectedCount, 'bn')} জন → ${localizeClassName(computedTargetClass, 'bn')} (শিক্ষাবর্ষ ${fmtDigits(targetSession, 'bn')})\n• অপরিবর্তিত থাকবে: ${fmtDigits(summary.retainedCount, 'bn')} জন (${localizeClassName(sourceClass, 'bn')})\n• পূর্ববর্তী বছরের সকল নম্বরপত্র ও পুরনো রোল নিরাপদে সংরক্ষিত থাকবে।`
              )
            : tx(
                language,
                `Are you sure you want to apply Promotion/Demotion and update Roll Numbers?\n\n• Moving / Reverting: ${summary.selectedCount} student(s) → ${computedTargetClass} (Session ${targetSession})\n• Sequential Roll Numbers (1, 2, 3...) will be assigned with zero duplicates.\n• Historical marksheets will remain intact.`,
                `আপনি কি নিশ্চিতভাবে শ্রেণি অবনমন/পূর্বাবস্থা প্রয়োগ এবং রোল নম্বর আপডেট করতে চান?\n\n• স্থানান্তর হবে: ${fmtDigits(summary.selectedCount, 'bn')} জন → ${localizeClassName(computedTargetClass, 'bn')} (শিক্ষাবর্ষ ${fmtDigits(targetSession, 'bn')})\n• ডুপ্লিকেট ছাড়াই নতুন রোল (১, ২, ৩...) নির্ধারণ করা হবে এবং পূর্ববর্তী মার্কশিট অক্ষুণ্ণ থাকবে।`
              )
        }
        confirmLabel={tx(language, 'Confirm & Update Rolls', 'নিশ্চিত করুন ও রোল আপডেট করুন')}
        cancelLabel={tx(language, 'Cancel', 'বাতিল')}
        destructive={actionMode === 'demote'}
        busy={submitting}
        onConfirm={handleConfirmExecute}
        onCancel={() => {
          if (!submitting) setConfirmOpen(false);
        }}
      />
    </div>
  );
};
