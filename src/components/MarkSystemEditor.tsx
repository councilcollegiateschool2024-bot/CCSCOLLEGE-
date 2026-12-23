import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  RotateCcw,
  Save,
  Sliders,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { type AppLang, fmtDigits, localizeClassName, tx } from '../lib/i18n';
import {
  buildMainExaminationOptions,
  extractEducationYear,
  makeExamSubjectKey,
  normalizeMarkSystemConfig,
  resolveExamSubjectRule,
} from '../lib/utils';
import {
  CLASS_LIST,
  type ClassSubjectMarkRule,
  type ExamSubjectMarkOverride,
  type GradeBandRule,
  type MarkSystemConfig,
} from '../types';

interface MarkSystemEditorProps {
  initialClass?: string;
  compact?: boolean;
}

function getRowValidation(
  rule: ClassSubjectMarkRule,
  lang: AppLang
): {
  breakdownSum: number;
  isBreakdownMismatch: boolean;
  isPassInvalid: boolean;
  errorMessage: string | null;
} {
  const fullMarks = Number(rule.fullMarks) || 0;
  const writtenMarks = Number(rule.writtenMarks) || 0;
  const oralMarks = Number(rule.oralMarks) || 0;
  const practicalMarks = Number(rule.practicalMarks) || 0;
  const passMarks = Number(rule.passMarks) || 0;
  const breakdownSum = writtenMarks + oralMarks + practicalMarks;
  const isBreakdownMismatch = breakdownSum !== fullMarks;
  const isPassInvalid = passMarks < 0 || passMarks > fullMarks;

  if (fullMarks < 1) {
    return {
      breakdownSum,
      isBreakdownMismatch: true,
      isPassInvalid,
      errorMessage: tx(lang, 'Full Marks must be at least 1.', 'পূর্ণমান অন্তত ১ হতে হবে।'),
    };
  }
  if (isBreakdownMismatch) {
    return {
      breakdownSum,
      isBreakdownMismatch: true,
      isPassInvalid,
      errorMessage: tx(
        lang,
        `Written (${writtenMarks}) + Oral (${oralMarks}) + Practical (${practicalMarks}) = ${breakdownSum}, must equal Full Marks (${fullMarks}).`,
        `লিখিত (${fmtDigits(writtenMarks, 'bn')}) + মৌখিক (${fmtDigits(oralMarks, 'bn')}) + ব্যবহারিক (${fmtDigits(practicalMarks, 'bn')}) = ${fmtDigits(breakdownSum, 'bn')}, পূর্ণমান (${fmtDigits(fullMarks, 'bn')})-এর সমান হতে হবে।`
      ),
    };
  }
  if (isPassInvalid) {
    return {
      breakdownSum,
      isBreakdownMismatch: false,
      isPassInvalid: true,
      errorMessage: tx(
        lang,
        `Pass Mark (${passMarks}) must be between 0 and Full Marks (${fullMarks}).`,
        `পাস নম্বর (${fmtDigits(passMarks, 'bn')}) ০ থেকে পূর্ণমান (${fmtDigits(fullMarks, 'bn')})-এর মধ্যে হতে হবে।`
      ),
    };
  }
  return {
    breakdownSum,
    isBreakdownMismatch: false,
    isPassInvalid: false,
    errorMessage: null,
  };
}

function areRulesEqual(a?: ClassSubjectMarkRule, b?: ClassSubjectMarkRule): boolean {
  if (!a || !b) return false;
  return (
    a.enabled === b.enabled &&
    a.code === b.code &&
    a.name === b.name &&
    a.fullMarks === b.fullMarks &&
    a.writtenMarks === b.writtenMarks &&
    a.oralMarks === b.oralMarks &&
    a.practicalMarks === b.practicalMarks &&
    a.passMarks === b.passMarks
  );
}

export const MarkSystemEditor: React.FC<MarkSystemEditorProps> = ({
  initialClass,
  compact = false,
}) => {
  const {
    effectiveRole,
    language,
    settings,
    markSystem,
    saveMarkSystem,
    saveSubjectMarkRule,
    saveExamSubjectMarkRule,
    pushToast,
  } = useSchool();

  // Strictly Headteacher & Admin only
  const canEdit = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  const defaultEducationYear = useMemo(
    () => extractEducationYear(settings.academicSession),
    [settings.academicSession]
  );

  const yearOptions = useMemo(() => {
    const base = Number(defaultEducationYear) || 2026;
    return [String(base - 1), String(base), String(base + 1), String(base + 2)];
  }, [defaultEducationYear]);

  const [educationYear, setEducationYear] = useState<string>(defaultEducationYear);
  const [selectedExamScope, setSelectedExamScope] = useState<string>('default');
  const [selectedClass, setSelectedClass] = useState<string>(
    initialClass && CLASS_LIST.includes(initialClass as (typeof CLASS_LIST)[number])
      ? initialClass
      : CLASS_LIST[0]
  );

  useEffect(() => {
    setEducationYear(defaultEducationYear);
  }, [defaultEducationYear]);

  const mainExamOptions = useMemo(
    () => buildMainExaminationOptions(educationYear, language),
    [educationYear, language]
  );

  const selectedExamOption = useMemo(
    () => mainExamOptions.find((ex) => ex.key === selectedExamScope) || null,
    [mainExamOptions, selectedExamScope]
  );

  const selectedExamName = selectedExamOption ? selectedExamOption.value : '';
  const isExamOverrideMode = Boolean(selectedExamName);

  const [draft, setDraft] = useState<MarkSystemConfig>(() =>
    normalizeMarkSystemConfig(markSystem)
  );
  const [examDrafts, setExamDrafts] = useState<Record<string, ClassSubjectMarkRule>>({});
  const [dirtyRows, setDirtyRows] = useState<Record<string, boolean>>({});
  const [gradeScaleDirty, setGradeScaleDirty] = useState(false);
  const [savingRowKey, setSavingRowKey] = useState<string | null>(null);
  const [savedBadges, setSavedBadges] = useState<Record<string, boolean>>({});
  const [showGradeScale, setShowGradeScale] = useState(false);
  const [savingAll, setSavingAll] = useState(false);

  useEffect(() => {
    const normalized = normalizeMarkSystemConfig(markSystem);
    setDraft((prev) => {
      const nextClasses: Record<string, ClassSubjectMarkRule[]> = {};
      for (const cls of CLASS_LIST) {
        const persistedRules = normalized.classes[cls] || [];
        const prevRules = prev.classes[cls] || [];
        nextClasses[cls] = persistedRules.map((pRule) => {
          const rowKey = `default::${cls}::${pRule.name}`;
          if (dirtyRows[rowKey]) {
            const draftMatch = prevRules.find((r) => r.name === pRule.name);
            return draftMatch || pRule;
          }
          return pRule;
        });
      }
      return {
        ...normalized,
        gradeScale: gradeScaleDirty ? prev.gradeScale : normalized.gradeScale,
        classes: nextClasses,
      };
    });
  }, [dirtyRows, gradeScaleDirty, markSystem]);

  // Displayed rules for the current (selectedExamScope, selectedClass)
  const persistedClassRules = useMemo<Array<ClassSubjectMarkRule & { hasExamOverride?: boolean }>>(
    () => {
      const baseList = markSystem.classes[selectedClass] || [];
      if (!isExamOverrideMode) return baseList;
      return baseList.map((baseRule) =>
        resolveExamSubjectRule(markSystem, selectedExamName, selectedClass, baseRule.name)
      );
    },
    [isExamOverrideMode, markSystem, selectedClass, selectedExamName]
  );

  const classRules = useMemo<Array<ClassSubjectMarkRule & { hasExamOverride?: boolean }>>(() => {
    if (!isExamOverrideMode) {
      return draft.classes[selectedClass] || [];
    }
    return persistedClassRules.map((persisted) => {
      const key = makeExamSubjectKey(selectedExamName, selectedClass, persisted.name);
      const localDraft = examDrafts[key];
      if (localDraft) {
        return { ...localDraft, hasExamOverride: persisted.hasExamOverride };
      }
      return persisted;
    });
  }, [draft.classes, examDrafts, isExamOverrideMode, persistedClassRules, selectedClass, selectedExamName]);

  const activeCount = useMemo(
    () => classRules.filter((r) => r.enabled).length,
    [classRules]
  );

  const totalClassMarks = useMemo(
    () =>
      classRules
        .filter((r) => r.enabled)
        .reduce((sum, r) => sum + (Number(r.fullMarks) || 0), 0),
    [classRules]
  );

  const classMismatchCount = useMemo(
    () => classRules.filter((r) => getRowValidation(r, language).errorMessage !== null).length,
    [classRules, language]
  );

  const customOverrideCount = useMemo(
    () =>
      isExamOverrideMode ? persistedClassRules.filter((r) => r.hasExamOverride).length : 0,
    [isExamOverrideMode, persistedClassRules]
  );

  const getRowKey = (subjectName: string) =>
    isExamOverrideMode
      ? makeExamSubjectKey(selectedExamName, selectedClass, subjectName)
      : `default::${selectedClass}::${subjectName}`;

  const updateSubjectRule = (
    subjectName: string,
    updater: (prev: ClassSubjectMarkRule) => ClassSubjectMarkRule
  ) => {
    if (!canEdit) return;
    const rowKey = getRowKey(subjectName);
    setDirtyRows((prev) => ({ ...prev, [rowKey]: true }));
    setSavedBadges((prev) => {
      if (!prev[rowKey]) return prev;
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });

    if (isExamOverrideMode) {
      setExamDrafts((prev) => {
        const current =
          prev[rowKey] ||
          persistedClassRules.find((r) => r.name === subjectName) ||
          (draft.classes[selectedClass] || []).find((r) => r.name === subjectName);
        if (!current) return prev;
        return {
          ...prev,
          [rowKey]: updater(current),
        };
      });
    } else {
      setDraft((prev) => ({
        ...prev,
        classes: {
          ...prev.classes,
          [selectedClass]: (prev.classes[selectedClass] || []).map((rule) =>
            rule.name === subjectName ? updater(rule) : rule
          ),
        },
      }));
    }
  };

  const updateGradeBand = (index: number, patch: Partial<GradeBandRule>) => {
    if (!canEdit) return;
    setGradeScaleDirty(true);
    setDraft((prev) => ({
      ...prev,
      gradeScale: prev.gradeScale.map((band, idx) =>
        idx === index ? { ...band, ...patch } : band
      ),
    }));
  };

  const handleSaveSingleSubject = async (rule: ClassSubjectMarkRule) => {
    if (!canEdit) return;
    const validation = getRowValidation(rule, language);
    if (validation.errorMessage) {
      pushToast('error', `${rule.code} - ${rule.name}: ${validation.errorMessage}`);
      return;
    }

    const rowKey = getRowKey(rule.name);
    setSavingRowKey(rowKey);
    try {
      if (isExamOverrideMode) {
        await saveExamSubjectMarkRule({
          examName: selectedExamName,
          className: selectedClass,
          subjectName: rule.name,
          fullMarks: rule.fullMarks,
          passMarks: rule.passMarks,
          writtenMarks: rule.writtenMarks,
          oralMarks: rule.oralMarks,
          practicalMarks: rule.practicalMarks,
        });
        setExamDrafts((prev) => {
          const next = { ...prev };
          delete next[rowKey];
          return next;
        });
      } else {
        await saveSubjectMarkRule(selectedClass, {
          ...rule,
          code: rule.code.trim() || rule.code,
        });
      }
      setDirtyRows((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      });
      setSavedBadges((prev) => ({ ...prev, [rowKey]: true }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, `Failed to save ${rule.name}`, `${rule.name} সংরক্ষণ করা যায়নি`)
      );
    } finally {
      setSavingRowKey(null);
    }
  };

  const handleResetExamOverride = async (subjectName: string) => {
    if (!canEdit || !isExamOverrideMode) return;
    const rowKey = makeExamSubjectKey(selectedExamName, selectedClass, subjectName);
    setSavingRowKey(rowKey);
    try {
      const normalized = normalizeMarkSystemConfig(markSystem);
      const nextOverrides = { ...(normalized.examOverrides || {}) };
      delete nextOverrides[rowKey];
      await saveMarkSystem(
        {
          ...normalized,
          examOverrides: nextOverrides,
        },
        {
          toastMessage: `${selectedExamName} · Class ${selectedClass} · ${subjectName} reset to base class marks`,
        }
      );
      setExamDrafts((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      });
      setDirtyRows((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to reset subject override', 'রিসেট করা যায়নি')
      );
    } finally {
      setSavingRowKey(null);
    }
  };

  const handleSaveAll = async () => {
    if (!canEdit) return;

    if (isExamOverrideMode) {
      for (const rule of classRules) {
        const v = getRowValidation(rule, language);
        if (v.errorMessage) {
          pushToast(
            'error',
            `${localizeClassName(selectedClass, language)} · ${rule.code} - ${rule.name}: ${v.errorMessage}`
          );
          return;
        }
      }

      setSavingAll(true);
      try {
        const normalized = normalizeMarkSystemConfig(markSystem);
        const nextOverrides: Record<string, ExamSubjectMarkOverride> = {
          ...(normalized.examOverrides || {}),
        };
        const nowIso = new Date().toISOString();
        const savedKeys: Record<string, boolean> = {};
        for (const rule of classRules) {
          const key = makeExamSubjectKey(selectedExamName, selectedClass, rule.name);
          nextOverrides[key] = {
            fullMarks: rule.fullMarks,
            passMarks: rule.passMarks,
            writtenMarks: rule.writtenMarks,
            oralMarks: rule.oralMarks,
            practicalMarks: rule.practicalMarks,
            updatedAt: nowIso,
          };
          savedKeys[key] = true;
        }

        await saveMarkSystem(
          {
            ...normalized,
            examOverrides: nextOverrides,
          },
          {
            toastMessage: `${selectedExamName} · Class ${selectedClass} marks saved permanently`,
          }
        );

        setExamDrafts((prev) => {
          const next = { ...prev };
          for (const k of Object.keys(savedKeys)) delete next[k];
          return next;
        });
        setDirtyRows((prev) => {
          const next = { ...prev };
          for (const k of Object.keys(savedKeys)) delete next[k];
          return next;
        });
        setSavedBadges((prev) => ({ ...prev, ...savedKeys }));
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to save exam mark settings');
      } finally {
        setSavingAll(false);
      }
      return;
    }

    // Default Class Mark System save all
    for (const cls of CLASS_LIST) {
      const rules = draft.classes[cls] || [];
      for (const rule of rules) {
        const v = getRowValidation(rule, language);
        if (v.errorMessage) {
          setSelectedClass(cls);
          pushToast(
            'error',
            `${localizeClassName(cls, language)} · ${rule.code} - ${rule.name}: ${v.errorMessage}`
          );
          return;
        }
      }
    }

    setSavingAll(true);
    try {
      await saveMarkSystem(draft, {
        toastMessage: 'All classes & subjects Mark System saved permanently',
      });
      setDirtyRows({});
      setGradeScaleDirty(false);
      const allSaved: Record<string, boolean> = {};
      for (const rule of classRules) {
        allSaved[`default::${selectedClass}::${rule.name}`] = true;
      }
      setSavedBadges((prev) => ({ ...prev, ...allSaved }));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to save mark system');
    } finally {
      setSavingAll(false);
    }
  };

  if (!canEdit) {
    return (
      <div className="bg-white rounded-2xl p-5 text-sm text-[#65676B]">
        {tx(
          language,
          'Only the Headteacher or Admin can edit Exam & Results Mark System settings.',
          'শুধুমাত্র প্রধান শিক্ষক বা অ্যাডমিন পরীক্ষার নম্বর পদ্ধতি পরিবর্তন করতে পারবেন।'
        )}
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? 'space-y-3'
          : 'bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-5 space-y-4'
      }
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#1877F2]" />
            {tx(
              language,
              'Exam & Results Mark System Configuration',
              'পরীক্ষা ও ফলাফল নম্বর পদ্ধতি সেটিংস'
            )}
          </h3>
          <p className="text-xs text-[#65676B] mt-0.5">
            {tx(
              language,
              'Configure Total Marks, Written, Oral, Practical, and Pass Mark per Exam, Class, and Subject for all Main Examinations. These values appear read-only on the Mark Entry screen.',
              'সকল মূল পরীক্ষার (১ম সাময়িক, ২য় সাময়িক, প্রাক-নির্বাচনী, বার্ষিক) জন্য পরীক্ষা, শ্রেণি ও বিষয়ভিত্তিক পূর্ণমান, লিখিত, মৌখিক, ব্যবহারিক এবং পাশ নম্বর এখান থেকে নির্ধারণ করুন। এগুলো নম্বর এন্ট্রি পেজে শুধু পাঠযোগ্য (Read-Only) হিসেবে দেখাবে।'
            )}
          </p>
        </div>
        {markSystem.updatedAt && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {tx(language, 'Saved permanently', 'স্থায়ীভাবে সংরক্ষিত')}
          </span>
        )}
      </div>

      {/* Examination Scope & Education Year Selector (Main Examinations per Exam/Class/Subject) */}
      <div className="rounded-xl bg-[#F7FAFF] border border-[#1877F2]/25 p-3 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
          <div className="sm:col-span-2">
            <label className="block text-xs font-extrabold text-[#050505] mb-1">
              {tx(language, 'Examination Scope', 'পরীক্ষা নির্বাচন করুন')}
            </label>
            <select
              value={selectedExamScope}
              onChange={(e) => setSelectedExamScope(e.target.value)}
              aria-label={tx(language, 'Examination Scope', 'পরীক্ষা নির্বাচন করুন')}
              className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-xs sm:text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              <option value="default">
                {tx(
                  language,
                  'Default Class Mark System (Base for All Main Exams)',
                  'ডিফল্ট শ্রেণি নম্বর পদ্ধতি (সকল মূল পরীক্ষার ভিত্তি)'
                )}
              </option>
              {mainExamOptions.map((ex) => (
                <option key={ex.key} value={ex.key}>
                  {ex.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-extrabold text-[#050505] mb-1">
              {tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
            </label>
            <select
              value={educationYear}
              onChange={(e) => setEducationYear(e.target.value)}
              aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
              className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-xs sm:text-sm font-extrabold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {fmtDigits(yr, language)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex items-start gap-1.5 text-[11px] text-[#65676B]">
          <Info className="w-3.5 h-3.5 text-[#1877F2] shrink-0 mt-0.5" />
          <span>
            {tx(
              language,
              'Note: Tutorial Examination Total & Pass Marks are set directly with an Exam Date on the Mark Entry screen by Teachers or Headteacher. All 4 Main Examinations are strictly controlled here.',
              'দ্রষ্টব্য: টিউটোরিয়াল পরীক্ষার পূর্ণমান ও পাশ নম্বর শিক্ষক বা প্রধান শিক্ষক সরাসরি নম্বর এন্ট্রি পেজে পরীক্ষার তারিখসহ নির্ধারণ করেন। বাকি ৪টি মূল পরীক্ষার নম্বর এখান থেকেই নিয়ন্ত্রিত হয়।'
            )}
          </span>
        </div>
      </div>

      {/* 7-Class Selector */}
      <div className="flex flex-wrap gap-1.5">
        {CLASS_LIST.map((cls) => {
          const rules = draft.classes[cls] || [];
          const count = rules.filter((r) => r.enabled).length;
          const hasErr = !isExamOverrideMode
            ? rules.some((r) => getRowValidation(r, language).errorMessage !== null)
            : false;
          const active = selectedClass === cls;
          return (
            <button
              key={cls}
              type="button"
              onClick={() => setSelectedClass(cls)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                active
                  ? 'bg-[#1877F2] text-white'
                  : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
              }`}
            >
              <span>
                {localizeClassName(cls, language)} ({fmtDigits(count, language)})
              </span>
              {hasErr && (
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${active ? 'text-amber-200' : 'text-[#E41E3F]'}`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Summary bar */}
      <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs">
        <span className="font-bold text-[#050505]">
          {isExamOverrideMode && selectedExamOption && (
            <span className="text-[#1877F2] mr-1.5">{selectedExamOption.label} ·</span>
          )}
          {tx(language, `Class ${selectedClass}:`, `${localizeClassName(selectedClass, 'bn')} শ্রেণি:`)}{' '}
          <span className="text-[#1877F2]">
            {tx(
              language,
              `${activeCount} of ${classRules.length}`,
              `${fmtDigits(classRules.length, 'bn')}টির মধ্যে ${fmtDigits(activeCount, 'bn')}টি`
            )}
          </span>{' '}
          {tx(language, 'official subjects enabled', 'অফিসিয়াল বিষয় সক্রিয়')}
          {isExamOverrideMode && (
            <span className="ml-2 text-emerald-700">
              ·{' '}
              {tx(
                language,
                `${customOverrideCount} exam-specific`,
                `${fmtDigits(customOverrideCount, 'bn')}টি কাস্টম সেট`
              )}
            </span>
          )}
        </span>
        <div className="flex items-center gap-3 flex-wrap">
          {classMismatchCount > 0 && (
            <span className="inline-flex items-center gap-1 font-bold text-[#E41E3F]">
              <AlertTriangle className="w-3.5 h-3.5" />
              {tx(
                language,
                `${classMismatchCount} subject${classMismatchCount > 1 ? 's' : ''} need breakdown fix`,
                `${fmtDigits(classMismatchCount, 'bn')}টি বিষয়ের নম্বর বণ্টন সংশোধন প্রয়োজন`
              )}
            </span>
          )}
          <span className="text-[#65676B]">
            {tx(language, 'Combined Active Marks:', 'মোট সক্রিয় নম্বর:')}{' '}
            <strong className="font-mono-num text-[#050505]">
              {fmtDigits(totalClassMarks, language)}
            </strong>
          </span>
        </div>
      </div>

      {/* Desktop Table View (md and up) */}
      <div className="hidden md:block overflow-x-auto border border-[#E4E6EB] rounded-xl bg-white">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#F0F2F5] text-left font-bold text-[#65676B] border-b border-[#E4E6EB]">
              {!isExamOverrideMode && (
                <th className="px-2 py-2.5 text-center w-11">{tx(language, 'Active', 'সক্রিয়')}</th>
              )}
              <th className="px-2 py-2.5 w-18">{tx(language, 'Code', 'কোড')}</th>
              <th className="px-2.5 py-2.5 min-w-[165px]">
                {tx(language, 'Official Subject', 'অফিসিয়াল বিষয়')}
              </th>
              <th className="px-1.5 py-2.5 text-center w-20">
                {tx(language, 'Full Marks', 'পূর্ণমান')}
              </th>
              <th className="px-1.5 py-2.5 text-center w-20">
                {tx(language, 'Written Mark', 'লিখিত')}
              </th>
              <th className="px-1.5 py-2.5 text-center w-20">
                {tx(language, 'Oral Mark', 'মৌখিক')}
              </th>
              <th className="px-1.5 py-2.5 text-center w-20">
                {tx(language, 'Practical Marks', 'ব্যবহারিক')}
              </th>
              <th className="px-1.5 py-2.5 text-center w-20">
                {tx(language, 'Pass Mark', 'পাস নম্বর')}
              </th>
              <th className="px-2 py-2.5 text-center w-32">
                {tx(language, 'Save', 'সংরক্ষণ')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E6EB]">
            {classRules.map((rule) => {
              const rowKey = getRowKey(rule.name);
              const persisted = persistedClassRules.find((r) => r.name === rule.name);
              const isDirty = Boolean(dirtyRows[rowKey]) || !areRulesEqual(rule, persisted);
              const isSavingThis = savingRowKey === rowKey;
              const isJustSaved = Boolean(savedBadges[rowKey]) && !isDirty;
              const validation = getRowValidation(rule, language);
              const hasError = validation.errorMessage !== null;

              return (
                <React.Fragment key={rule.name}>
                  <tr
                    className={
                      hasError
                        ? 'bg-red-50/40'
                        : rule.enabled
                          ? 'bg-white'
                          : 'bg-[#FAFBFD] opacity-70'
                    }
                  >
                    {!isExamOverrideMode && (
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            updateSubjectRule(rule.name, (prev) => ({
                              ...prev,
                              enabled: !prev.enabled,
                            }))
                          }
                          className={`w-6 h-6 rounded-md inline-flex items-center justify-center border transition-colors ${
                            rule.enabled
                              ? 'bg-[#1877F2] border-[#1877F2] text-white'
                              : 'bg-white border-[#CED0D4] text-transparent'
                          }`}
                          aria-label={`Toggle ${rule.name}`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                    <td className="px-1.5 py-2">
                      {isExamOverrideMode ? (
                        <span className="inline-block w-14 text-center font-mono-num font-bold text-[#65676B]">
                          {fmtDigits(rule.code, language)}
                        </span>
                      ) : (
                        <input
                          type="text"
                          value={rule.code}
                          maxLength={8}
                          aria-label={`${rule.name} Subject Code`}
                          onChange={(e) =>
                            updateSubjectRule(rule.name, (prev) => ({
                              ...prev,
                              code: e.target.value.replace(/[^\dA-Za-z-]/g, '').slice(0, 8),
                            }))
                          }
                          className="w-15 h-8 px-1.5 rounded-lg bg-[#F0F2F5] font-mono-num font-bold text-[#050505] text-center"
                        />
                      )}
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="font-bold text-[#050505] leading-tight flex items-center gap-1.5 flex-wrap">
                        <span>
                          {rule.code} - {rule.name}
                        </span>
                        {isExamOverrideMode && rule.hasExamOverride && (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            {tx(language, 'Custom', 'কাস্টম')}
                          </span>
                        )}
                      </div>
                      {rule.isReligion && (
                        <span className="inline-block mt-0.5 text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                          {tx(language, 'Religion (Selectable per student)', 'ধর্ম (শিক্ষার্থী অনুযায়ী)')}
                        </span>
                      )}
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <input
                        type="number"
                        min={1}
                        max={500}
                        aria-label={`${rule.name} Full Marks`}
                        value={rule.fullMarks}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                          updateSubjectRule(rule.name, (prev) => ({
                            ...prev,
                            fullMarks: val,
                          }));
                        }}
                        className={`w-16 h-8 px-1.5 rounded-lg font-mono-num font-bold text-center text-[#050505] border ${
                          validation.isBreakdownMismatch
                            ? 'bg-red-50 border-[#E41E3F]'
                            : 'bg-[#F0F2F5] border-transparent'
                        }`}
                      />
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${rule.name} Written Mark`}
                        value={rule.writtenMarks}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                          updateSubjectRule(rule.name, (prev) => ({
                            ...prev,
                            writtenMarks: val,
                          }));
                        }}
                        className={`w-16 h-8 px-1.5 rounded-lg font-mono-num text-center text-[#050505] border ${
                          validation.isBreakdownMismatch
                            ? 'bg-red-50 border-[#E41E3F]'
                            : 'bg-[#F0F2F5] border-transparent'
                        }`}
                      />
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${rule.name} Oral Mark`}
                        value={rule.oralMarks}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                          updateSubjectRule(rule.name, (prev) => ({
                            ...prev,
                            oralMarks: val,
                          }));
                        }}
                        className={`w-16 h-8 px-1.5 rounded-lg font-mono-num text-center text-[#050505] border ${
                          validation.isBreakdownMismatch
                            ? 'bg-red-50 border-[#E41E3F]'
                            : 'bg-[#F0F2F5] border-transparent'
                        }`}
                      />
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${rule.name} Practical Marks`}
                        value={rule.practicalMarks}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                          updateSubjectRule(rule.name, (prev) => ({
                            ...prev,
                            practicalMarks: val,
                          }));
                        }}
                        className={`w-16 h-8 px-1.5 rounded-lg font-mono-num text-center text-[#050505] border ${
                          validation.isBreakdownMismatch
                            ? 'bg-red-50 border-[#E41E3F]'
                            : 'bg-[#F0F2F5] border-transparent'
                        }`}
                      />
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${rule.name} Pass Mark`}
                        value={rule.passMarks}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                          updateSubjectRule(rule.name, (prev) => ({
                            ...prev,
                            passMarks: val,
                          }));
                        }}
                        className={`w-16 h-8 px-1.5 rounded-lg font-mono-num font-semibold text-center text-[#050505] border ${
                          validation.isPassInvalid
                            ? 'bg-red-50 border-[#E41E3F]'
                            : 'bg-[#F0F2F5] border-transparent'
                        }`}
                      />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isSavingThis || savingAll || hasError}
                            onClick={() => handleSaveSingleSubject(rule)}
                            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                              hasError
                                ? 'bg-[#E4E6EB] text-[#65676B] cursor-not-allowed'
                                : isDirty
                                  ? 'bg-[#1877F2] hover:bg-[#166FE5] text-white'
                                  : 'bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2]'
                            }`}
                          >
                            <Save className="w-3 h-3" />
                            {isSavingThis
                              ? tx(language, 'Saving...', 'সংরক্ষণ...')
                              : tx(language, 'Save', 'সংরক্ষণ')}
                          </button>
                          {isExamOverrideMode && rule.hasExamOverride && (
                            <button
                              type="button"
                              disabled={isSavingThis || savingAll}
                              onClick={() => void handleResetExamOverride(rule.name)}
                              title={tx(language, 'Reset to base class rule', 'ডিফল্ট শ্রেণি নিয়মে ফিরুন')}
                              className="w-7 h-8 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#65676B] inline-flex items-center justify-center"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {isJustSaved && (
                          <span className="text-[10px] font-bold text-emerald-700 leading-none">
                            {tx(language, 'Saved ✓', 'সংরক্ষিত ✓')}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                  {hasError && (
                    <tr className="bg-red-50/70">
                      <td colSpan={isExamOverrideMode ? 8 : 9} className="px-3 py-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-semibold text-[#E41E3F]">
                          <span className="inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            {validation.errorMessage}
                          </span>
                          {validation.isBreakdownMismatch && validation.breakdownSum > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateSubjectRule(rule.name, (prev) => ({
                                  ...prev,
                                  fullMarks: validation.breakdownSum,
                                  passMarks: Math.min(prev.passMarks, validation.breakdownSum),
                                }))
                              }
                              className="px-2 py-0.5 rounded bg-white border border-red-200 text-[#050505] hover:bg-red-100 text-[10px] font-bold"
                            >
                              {tx(
                                language,
                                `Set Full = ${validation.breakdownSum}`,
                                `পূর্ণমান = ${fmtDigits(validation.breakdownSum, 'bn')} নির্ধারণ করুন`
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View (< md) */}
      <div className="md:hidden space-y-2.5">
        {classRules.map((rule) => {
          const rowKey = getRowKey(rule.name);
          const persisted = persistedClassRules.find((r) => r.name === rule.name);
          const isDirty = Boolean(dirtyRows[rowKey]) || !areRulesEqual(rule, persisted);
          const isSavingThis = savingRowKey === rowKey;
          const isJustSaved = Boolean(savedBadges[rowKey]) && !isDirty;
          const validation = getRowValidation(rule, language);
          const hasError = validation.errorMessage !== null;

          return (
            <div
              key={rule.name}
              className={`rounded-xl border p-3 space-y-2.5 ${
                hasError
                  ? 'border-[#E41E3F] bg-red-50/30'
                  : rule.enabled
                    ? 'border-[#E4E6EB] bg-white'
                    : 'border-[#E4E6EB] bg-[#FAFBFD] opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {!isExamOverrideMode && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSubjectRule(rule.name, (prev) => ({
                          ...prev,
                          enabled: !prev.enabled,
                        }))
                      }
                      className={`w-6 h-6 rounded-md inline-flex items-center justify-center border shrink-0 transition-colors ${
                        rule.enabled
                          ? 'bg-[#1877F2] border-[#1877F2] text-white'
                          : 'bg-white border-[#CED0D4] text-transparent'
                      }`}
                      aria-label={`Toggle ${rule.name}`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#050505] truncate flex items-center gap-1.5">
                      <span className="truncate">
                        {rule.code} - {rule.name}
                      </span>
                      {isExamOverrideMode && rule.hasExamOverride && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                          {tx(language, 'Custom', 'কাস্টম')}
                        </span>
                      )}
                    </div>
                    {rule.isReligion && (
                      <span className="inline-block text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                        {tx(language, 'Religion (Selectable per student)', 'ধর্ম (শিক্ষার্থী অনুযায়ী)')}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isJustSaved && (
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      {tx(language, 'Saved ✓', 'সংরক্ষিত ✓')}
                    </span>
                  )}
                  {!isExamOverrideMode ? (
                    <input
                      type="text"
                      value={rule.code}
                      maxLength={8}
                      aria-label={`${rule.name} Code`}
                      onChange={(e) =>
                        updateSubjectRule(rule.name, (prev) => ({
                          ...prev,
                          code: e.target.value.replace(/[^\dA-Za-z-]/g, '').slice(0, 8),
                        }))
                      }
                      className="w-14 h-7 px-1.5 rounded-lg bg-[#F0F2F5] font-mono-num text-xs font-bold text-[#050505] text-center"
                    />
                  ) : (
                    rule.hasExamOverride && (
                      <button
                        type="button"
                        disabled={isSavingThis || savingAll}
                        onClick={() => void handleResetExamOverride(rule.name)}
                        title={tx(language, 'Reset to base class rule', 'ডিফল্ট শ্রেণি নিয়মে ফিরুন')}
                        className="w-7 h-7 rounded-lg bg-[#F0F2F5] text-[#65676B] inline-flex items-center justify-center"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                    {tx(language, 'Full Marks', 'পূর্ণমান')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={rule.fullMarks}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                      updateSubjectRule(rule.name, (prev) => ({ ...prev, fullMarks: val }));
                    }}
                    className={`w-full h-9 px-2 rounded-lg font-mono-num text-xs font-bold text-center border ${
                      validation.isBreakdownMismatch
                        ? 'bg-red-50 border-[#E41E3F]'
                        : 'bg-[#F0F2F5] border-transparent'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                    {tx(language, 'Written Mark', 'লিখিত')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={rule.writtenMarks}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                      updateSubjectRule(rule.name, (prev) => ({ ...prev, writtenMarks: val }));
                    }}
                    className={`w-full h-9 px-2 rounded-lg font-mono-num text-xs text-center border ${
                      validation.isBreakdownMismatch
                        ? 'bg-red-50 border-[#E41E3F]'
                        : 'bg-[#F0F2F5] border-transparent'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                    {tx(language, 'Oral Mark', 'মৌখিক')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={rule.oralMarks}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                      updateSubjectRule(rule.name, (prev) => ({ ...prev, oralMarks: val }));
                    }}
                    className={`w-full h-9 px-2 rounded-lg font-mono-num text-xs text-center border ${
                      validation.isBreakdownMismatch
                        ? 'bg-red-50 border-[#E41E3F]'
                        : 'bg-[#F0F2F5] border-transparent'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                    {tx(language, 'Practical Marks', 'ব্যবহারিক')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={rule.practicalMarks}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                      updateSubjectRule(rule.name, (prev) => ({ ...prev, practicalMarks: val }));
                    }}
                    className={`w-full h-9 px-2 rounded-lg font-mono-num text-xs text-center border ${
                      validation.isBreakdownMismatch
                        ? 'bg-red-50 border-[#E41E3F]'
                        : 'bg-[#F0F2F5] border-transparent'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-[#65676B] mb-0.5">
                    {tx(language, 'Pass Mark', 'পাস নম্বর')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={rule.passMarks}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                      updateSubjectRule(rule.name, (prev) => ({ ...prev, passMarks: val }));
                    }}
                    className={`w-full h-9 px-2 rounded-lg font-mono-num text-xs font-semibold text-center border ${
                      validation.isPassInvalid
                        ? 'bg-red-50 border-[#E41E3F]'
                        : 'bg-[#F0F2F5] border-transparent'
                    }`}
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    disabled={isSavingThis || savingAll || hasError}
                    onClick={() => handleSaveSingleSubject(rule)}
                    className={`w-full h-9 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                      hasError
                        ? 'bg-[#E4E6EB] text-[#65676B] cursor-not-allowed'
                        : isDirty
                          ? 'bg-[#1877F2] hover:bg-[#166FE5] text-white'
                          : 'bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2]'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    {isSavingThis
                      ? tx(language, 'Saving...', 'সংরক্ষণ...')
                      : tx(language, 'Save', 'সংরক্ষণ')}
                  </button>
                </div>
              </div>

              {hasError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap text-[11px] font-semibold text-[#E41E3F]">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {validation.errorMessage}
                  </span>
                  {validation.isBreakdownMismatch && validation.breakdownSum > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSubjectRule(rule.name, (prev) => ({
                          ...prev,
                          fullMarks: validation.breakdownSum,
                          passMarks: Math.min(prev.passMarks, validation.breakdownSum),
                        }))
                      }
                      className="px-2 py-0.5 rounded bg-white border border-red-200 text-[#050505] text-[10px] font-bold"
                    >
                      {tx(
                        language,
                        `Set Full = ${validation.breakdownSum}`,
                        `পূর্ণমান = ${fmtDigits(validation.breakdownSum, 'bn')}`
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Collapsible Grade Distribution Editor (Default Mode) */}
      {!isExamOverrideMode && (
        <div className="border border-[#E4E6EB] rounded-xl bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGradeScale((p) => !p)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#050505] hover:bg-[#F7F8FA]"
          >
            <span className="flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-600" />
              {tx(language, 'Grade Distribution & GPA Cutoffs', 'গ্রেড ও জিপিএ বণ্টন')} (
              {fmtDigits(draft.gradeScale.length, language)} {tx(language, 'grades', 'গ্রেড')})
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#65676B] transition-transform ${
                showGradeScale ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showGradeScale && (
            <div className="p-3 border-t border-[#E4E6EB] bg-[#FAFBFD] grid grid-cols-2 sm:grid-cols-4 gap-2">
              {draft.gradeScale.map((band, idx) => (
                <div
                  key={`${band.grade}-${idx}`}
                  className="rounded-lg bg-white border border-[#E4E6EB] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#1877F2]">{band.grade}</span>
                    <span className="text-[10px] text-[#65676B]">
                      {tx(language, 'Grade', 'গ্রেড')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="text-[10px] text-[#65676B]">
                        {tx(language, 'Min %', 'সর্বনিম্ন %')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={band.minPercent}
                        onChange={(e) =>
                          updateGradeBand(idx, {
                            minPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full h-8 px-1.5 rounded bg-[#F0F2F5] text-xs font-mono-num font-bold text-center"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#65676B]">
                        {tx(language, 'GPA', 'জিপিএ')}
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={5}
                        value={band.gpa}
                        onChange={(e) =>
                          updateGradeBand(idx, {
                            gpa: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full h-8 px-1.5 rounded bg-[#F0F2F5] text-xs font-mono-num font-bold text-center"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Save All CTA */}
      <button
        type="button"
        disabled={savingAll || savingRowKey !== null}
        onClick={handleSaveAll}
        className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
      >
        <Save className="w-4 h-4" />
        {savingAll
          ? tx(language, 'Saving Mark System Rules...', 'নম্বর পদ্ধতি সংরক্ষণ হচ্ছে...')
          : isExamOverrideMode && selectedExamOption
            ? tx(
                language,
                `Save All Subjects for ${selectedExamOption.label} (Class ${selectedClass})`,
                `${selectedExamOption.label} (${localizeClassName(selectedClass, 'bn')} শ্রেণি) — সব বিষয় সংরক্ষণ করুন`
              )
            : tx(language, 'Save All', 'সব সংরক্ষণ করুন')}
      </button>
    </div>
  );
};
