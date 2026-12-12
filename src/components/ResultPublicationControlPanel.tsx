import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  EyeOff,
  Lock,
  Megaphone,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';
import {
  ALL_CLASSES_SCOPE,
  buildResultPublicationId,
  composeBangladeshPublishAtIso,
  formatCountdown,
  getCurrentBangladeshDateTime,
  normalizePublicationClassScope,
  normalizePublicationExamKey,
  resolveResultPublicationStatus,
} from '../lib/resultPublication';
import {
  buildExaminationOptions,
  extractEducationYear,
  extractResultYear,
  formatDateDMY,
  formatTime12h,
  getEducationYearOptions,
  localizeExamName,
  normalizeExamKey,
} from '../lib/utils';
import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  type ResultPublicationRule,
} from '../types';

interface ResultPublicationControlPanelProps {
  initialYear?: string;
}

export const ResultPublicationControlPanel: React.FC<ResultPublicationControlPanelProps> = ({
  initialYear,
}) => {
  const {
    effectiveRole,
    currentProfile,
    authUser,
    language,
    settings,
    students,
    results,
    saveSettings,
    pushToast,
  } = useSchool();

  const defaultYear = useMemo(
    () => extractEducationYear(initialYear || settings.academicSession),
    [initialYear, settings.academicSession]
  );

  const yearOptions = useMemo(() => {
    const base = getEducationYearOptions(
      defaultYear,
      settings.feeStructure,
      students.map((s) => s.session || s.admissionYear)
    );
    const set = new Set<string>(base);
    for (const r of results) {
      const yr = extractResultYear(r, defaultYear);
      if (/^\d{4}$/.test(yr)) set.add(yr);
    }
    for (const rule of settings.resultPublications || []) {
      const yr = extractEducationYear(rule.session);
      if (/^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [defaultYear, results, settings.feeStructure, settings.resultPublications, students]);

  const [selectedYear, setSelectedYear] = useState<string>(defaultYear);
  const [selectedExamKey, setSelectedExamKey] = useState<string>(OFFICIAL_EXAMINATIONS[0].key);
  const [selectedClass, setSelectedClass] = useState<string>(ALL_CLASSES_SCOPE);
  const [publishDate, setPublishDate] = useState<string>(() => getCurrentBangladeshDateTime().date);
  const [publishTime, setPublishTime] = useState<string>('10:00');
  const [saving, setSaving] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Tick every second so live countdowns stay accurate
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSelectedYear(defaultYear);
  }, [defaultYear]);

  // Build available exam options for selectedYear (5 official exams + any custom recorded exams)
  const examOptions = useMemo(() => {
    const official = buildExaminationOptions(selectedYear, language);
    const map = new Map<string, { key: string; value: string; label: string }>();
    for (const opt of official) {
      map.set(opt.key, { key: opt.key, value: opt.value, label: opt.label });
    }
    for (const r of results) {
      if (extractResultYear(r, defaultYear) !== selectedYear) continue;
      const normKey = normalizeExamKey(r.examName);
      if (normKey && map.has(normKey)) continue;
      const customKey = normalizePublicationExamKey(r.examName);
      if (!customKey || map.has(customKey)) continue;
      map.set(customKey, {
        key: customKey,
        value: r.examName,
        label: localizeExamName(r.examName, language),
      });
    }
    for (const rule of settings.resultPublications || []) {
      if (extractEducationYear(rule.session) !== selectedYear) continue;
      const key = normalizePublicationExamKey(rule.examKey || rule.examName);
      if (!key || map.has(key)) continue;
      map.set(key, {
        key,
        value: rule.examName,
        label: localizeExamName(rule.examName, language),
      });
    }
    return Array.from(map.values());
  }, [defaultYear, language, results, selectedYear, settings.resultPublications]);

  const selectedExamOption = useMemo(
    () => examOptions.find((o) => o.key === selectedExamKey) || examOptions[0] || null,
    [examOptions, selectedExamKey]
  );

  const existingRules = useMemo(
    () => (Array.isArray(settings.resultPublications) ? settings.resultPublications : []),
    [settings.resultPublications]
  );

  // Sync form date/time whenever the selected (Year, Exam, Class) matches an existing saved rule
  useEffect(() => {
    if (!selectedExamOption) return;
    const ruleId = buildResultPublicationId(selectedYear, selectedExamOption.key, selectedClass);
    const exact = existingRules.find((r) => r.id === ruleId);
    if (exact) {
      setPublishDate(exact.publishDate);
      setPublishTime(exact.publishTime);
    }
  }, [existingRules, selectedClass, selectedExamOption, selectedYear]);

  const currentResolved = useMemo(() => {
    if (!selectedExamOption) {
      return resolveResultPublicationStatus(
        { session: selectedYear, examKey: selectedExamKey, className: selectedClass },
        existingRules,
        nowMs
      );
    }
    return resolveResultPublicationStatus(
      {
        session: selectedYear,
        examKey: selectedExamOption.key,
        examName: selectedExamOption.value,
        className: selectedClass,
      },
      existingRules,
      nowMs
    );
  }, [existingRules, nowMs, selectedClass, selectedExamKey, selectedExamOption, selectedYear]);

  const isInheritedFromAllClasses = Boolean(
    selectedClass !== ALL_CLASSES_SCOPE &&
      currentResolved.rule &&
      normalizePublicationClassScope(currentResolved.rule.className) === ALL_CLASSES_SCOPE
  );

  const yearRules = useMemo(
    () =>
      existingRules
        .filter((r) => extractEducationYear(r.session) === selectedYear)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [existingRules, selectedYear]
  );

  // Strictly Headteacher ONLY — hide completely from Admin, Teachers, Students, Guardians & all other roles
  if (effectiveRole !== 'headteacher') {
    return null;
  }

  const persistRule = async (
    targetStatus: 'published' | 'unpublished',
    override?: {
      session?: string;
      examKey?: string;
      examName?: string;
      className?: string;
      date?: string;
      time?: string;
    }
  ) => {
    const session = override?.session || selectedYear;
    const examKey = override?.examKey || selectedExamOption?.key || selectedExamKey;
    const examName = override?.examName || selectedExamOption?.value || selectedExamKey;
    const classScope = normalizePublicationClassScope(override?.className || selectedClass);
    const dateVal = override?.date || publishDate;
    const timeVal = override?.time || publishTime;

    if (!examKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateVal) || !/^\d{2}:\d{2}$/.test(timeVal)) {
      pushToast(
        'error',
        tx(
          language,
          'Please select a valid Exam, Publish Date, and Publish Time.',
          'অনুগ্রহ করে সঠিক পরীক্ষা, প্রকাশের তারিখ ও সময় নির্বাচন করুন।'
        )
      );
      return;
    }

    const publishAtIso = composeBangladeshPublishAtIso(dateVal, timeVal);
    const ruleId = buildResultPublicationId(session, examKey, classScope);
    const nextRule: ResultPublicationRule = {
      id: ruleId,
      session,
      examKey: normalizePublicationExamKey(examKey),
      examName,
      className: classScope,
      status: targetStatus,
      publishDate: dateVal,
      publishTime: timeVal,
      publishAtIso,
      updatedAt: new Date().toISOString(),
      updatedBy: authUser?.uid || currentProfile?.uid || '',
      updatedByName: currentProfile?.fullName || settings.headteacherName || 'Md. Sohel Rana',
    };

    const nextList = [
      nextRule,
      ...existingRules.filter((r) => r.id !== ruleId),
    ];

    setSaving(true);
    try {
      await saveSettings({ resultPublications: nextList });
      const scopeLabel =
        classScope === ALL_CLASSES_SCOPE
          ? tx(language, 'All Classes', 'সকল শ্রেণি')
          : localizeClassName(classScope, language);
      if (targetStatus === 'published') {
        const isFuture = Date.parse(publishAtIso) > Date.now();
        pushToast(
          'success',
          isFuture
            ? tx(
                language,
                `Result scheduled for ${scopeLabel}: ${formatDateDMY(dateVal, 'en')} at ${formatTime12h(timeVal, 'en')} (BD Time).`,
                `${scopeLabel}-এর ফলাফল প্রকাশ নির্ধারিত হয়েছে: ${formatDateDMY(dateVal, 'bn')} সকাল/বিকাল ${formatTime12h(timeVal, 'bn')}।`
              )
            : tx(
                language,
                `Result published live for ${scopeLabel}! Students & Guardians can now view & download MarkSheets.`,
                `${scopeLabel}-এর ফলাফল প্রকাশিত হয়েছে! শিক্ষার্থী ও অভিভাবকরা এখন ফলাফল ও মার্কশিট দেখতে পারবেন।`
              )
        );
      } else {
        pushToast(
          'info',
          tx(
            language,
            `Result held / unpublished for ${scopeLabel}. Hidden from Students & Guardians.`,
            `${scopeLabel}-এর ফলাফল স্থগিত (অপ্রকাশিত) করা হয়েছে। শিক্ষার্থী ও অভিভাবকদের জন্য ফলাফল বন্ধ থাকবে।`
          )
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to update Result Publication schedule.', 'ফলাফল প্রকাশের সময়সূচি সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSetNow = () => {
    const bd = getCurrentBangladeshDateTime();
    setPublishDate(bd.date);
    setPublishTime(bd.time);
  };

  const loadRuleIntoForm = (rule: ResultPublicationRule) => {
    setSelectedYear(extractEducationYear(rule.session) || defaultYear);
    setSelectedExamKey(normalizePublicationExamKey(rule.examKey || rule.examName));
    setSelectedClass(normalizePublicationClassScope(rule.className));
    setPublishDate(rule.publishDate);
    setPublishTime(rule.publishTime);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#0B3B8C] via-[#1352B8] to-[#1877F2] rounded-2xl p-4 sm:p-5 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                  {tx(language, 'Result Publication Control', 'ফলাফল প্রকাশ নিয়ন্ত্রণ প্যানেল')}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-[10.5px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  {tx(language, 'Headteacher Only', 'শুধুমাত্র প্রধান শিক্ষক')}
                </span>
              </div>
              <p className="text-xs text-blue-100 mt-1 leading-relaxed max-w-2xl">
                {tx(
                  language,
                  'Newly entered or edited marks remain strictly hidden from Students & Guardians until you publish or schedule a Bangladesh date & time (Asia/Dhaka). Admin, Headteacher & Teachers can continue reviewing marks internally anytime.',
                  'শিক্ষকদের এন্ট্রি বা সংশোধন করা সকল নম্বর ডিফল্টভাবে শিক্ষার্থী ও অভিভাবকদের কাছ থেকে গোপন থাকে। আপনি প্রকাশ বা নির্ধারিত তারিখ ও সময় সেট করলেই কেবল শিক্ষার্থী ও অভিভাবকরা ফলাফল ও মার্কশিট দেখতে পারবেন।'
                )}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Schedule / Publish Form Card */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-[#E4E6EB] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Academic Year / Session */}
          <div>
            <label
              htmlFor="rp-year"
              className="block text-xs font-bold text-[#050505] mb-1.5"
            >
              {tx(language, 'Academic Year / Session', 'শিক্ষাবর্ষ / সেশন')}
            </label>
            <select
              id="rp-year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {fmtDigits(yr, language)}
                </option>
              ))}
            </select>
          </div>

          {/* Exam Name */}
          <div>
            <label
              htmlFor="rp-exam"
              className="block text-xs font-bold text-[#050505] mb-1.5"
            >
              {tx(language, 'Examination Name', 'পরীক্ষার নাম')}
            </label>
            <select
              id="rp-exam"
              value={selectedExamOption?.key || selectedExamKey}
              onChange={(e) => setSelectedExamKey(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              {examOptions.map((ex) => (
                <option key={ex.key} value={ex.key}>
                  {ex.label}
                </option>
              ))}
            </select>
          </div>

          {/* Class (All Classes or Specific Class) */}
          <div>
            <label
              htmlFor="rp-class"
              className="block text-xs font-bold text-[#050505] mb-1.5"
            >
              {tx(language, 'Class Scope', 'শ্রেণি নির্বাচন')}
            </label>
            <select
              id="rp-class"
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              <option value={ALL_CLASSES_SCOPE}>
                {tx(language, 'All Classes (School-Wide)', 'সকল শ্রেণি (সম্পূর্ণ স্কুল)')}
              </option>
              {CLASS_LIST.map((c) => (
                <option key={c} value={c}>
                  {localizeClassName(c, language)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Status Banner for Selected (Year, Exam, Class) */}
        <div
          className={`rounded-xl border px-3.5 py-3 flex items-center justify-between gap-3 flex-wrap ${
            currentResolved.state === 'published_live'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : currentResolved.state === 'scheduled'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {currentResolved.state === 'published_live' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : currentResolved.state === 'scheduled' ? (
              <Timer className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            )}
            <div className="text-xs space-y-0.5">
              <p className="font-extrabold">
                {currentResolved.state === 'published_live'
                  ? tx(
                      language,
                      `Published Live (since ${currentResolved.formattedDateEn} at ${currentResolved.formattedTimeEn})`,
                      `প্রকাশিত (${currentResolved.formattedDateBn}, ${currentResolved.formattedTimeBn} থেকে উন্মুক্ত)`
                    )
                  : currentResolved.state === 'scheduled'
                    ? tx(
                        language,
                        `Scheduled for Publication: ${currentResolved.formattedDateEn} at ${currentResolved.formattedTimeEn}`,
                        `প্রকাশের জন্য নির্ধারিত: ${currentResolved.formattedDateBn}, ${currentResolved.formattedTimeBn}`
                      )
                    : tx(
                        language,
                        'Unpublished / Pending Publication — Locked for Students & Guardians',
                        'অপ্রকাশিত / স্থগিত — শিক্ষার্থী ও অভিভাবকদের জন্য বন্ধ রয়েছে'
                      )}
              </p>
              {isInheritedFromAllClasses && (
                <p className="text-[11px] opacity-85">
                  {tx(
                    language,
                    'Currently inheriting the "All Classes" rule. Saving here will set an individual override for this class.',
                    'বর্তমানে "সকল শ্রেণি" নিয়মটি প্রযোজ্য রয়েছে। এখানে সেভ করলে এই শ্রেণির জন্য আলাদা সময়সূচি নির্ধারিত হবে।'
                  )}
                </p>
              )}
            </div>
          </div>

          {currentResolved.state === 'scheduled' && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-extrabold font-mono-num shrink-0">
              {tx(language, 'Unlocks in:', 'বাকি:')}{' '}
              {formatCountdown(currentResolved.remainingMs, language)}
            </span>
          )}
        </div>

        {/* Publish Date & Time Inputs (Bangladesh Time) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label
              htmlFor="rp-date"
              className="flex items-center gap-1.5 text-xs font-bold text-[#050505] mb-1.5"
            >
              <Calendar className="w-3.5 h-3.5 text-[#1877F2]" />
              {tx(language, 'Publish Date (BD)', 'প্রকাশের তারিখ')}
            </label>
            <input
              id="rp-date"
              type="date"
              value={publishDate}
              onChange={(e) => setPublishDate(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>

          <div>
            <label
              htmlFor="rp-time"
              className="flex items-center gap-1.5 text-xs font-bold text-[#050505] mb-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-[#1877F2]" />
              {tx(language, 'Publish Time (Asia/Dhaka)', 'প্রকাশের সময় (বাংলাদেশ)')}
            </label>
            <input
              id="rp-time"
              type="time"
              value={publishTime}
              onChange={(e) => setPublishTime(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>

          <button
            type="button"
            onClick={handleSetNow}
            className="h-11 px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1877F2]" />
            {tx(language, 'Set Current BD Time (Instant)', 'বর্তমান সময় সেট করুন (তাৎক্ষণিক)')}
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void persistRule('published')}
            className="flex-1 sm:flex-none min-h-[44px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4 shrink-0" />
            {tx(language, 'Schedule / Publish Result', 'ফলাফল প্রকাশ / শিডিউল করুন')}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void persistRule('unpublished')}
            className="flex-1 sm:flex-none min-h-[44px] px-5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-60 text-rose-700 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <EyeOff className="w-4 h-4 shrink-0" />
            {tx(language, 'Unpublish / Hold Result', 'ফলাফল স্থগিত / অপ্রকাশিত রাখুন')}
          </button>
        </div>
      </div>

      {/* Configured Schedules Table for Selected Academic Year */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-[#E4E6EB] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#1877F2]" />
            {tx(
              language,
              `Result Publication Schedule (${selectedYear})`,
              `ফলাফল প্রকাশের সময়সূচি (${fmtDigits(selectedYear, 'bn')})`
            )}
          </h3>
          <span className="text-xs font-bold text-[#65676B] font-mono-num">
            {fmtDigits(yearRules.length, language)}{' '}
            {tx(language, yearRules.length === 1 ? 'rule' : 'rules', 'টি নিয়ম')}
          </span>
        </div>

        {yearRules.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#65676B] space-y-1">
            <p className="font-bold text-[#050505]">
              {tx(
                language,
                `No results published or scheduled for ${selectedYear} yet.`,
                `${fmtDigits(selectedYear, 'bn')} শিক্ষাবর্ষে এখনো কোনো ফলাফল প্রকাশ বা শিডিউল করা হয়নি।`
              )}
            </p>
            <p>
              {tx(
                language,
                'All exam results remain securely locked for Students & Guardians until you schedule or publish them above.',
                'উপর থেকে প্রকাশ বা শিডিউল না করা পর্যন্ত সকল ফলাফল শিক্ষার্থী ও অভিভাবকদের জন্য নিরাপদে বন্ধ থাকবে।'
              )}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E4E6EB]">
            {yearRules.map((rule) => {
              const resolved = resolveResultPublicationStatus(
                {
                  session: rule.session,
                  examKey: rule.examKey,
                  examName: rule.examName,
                  className: rule.className,
                },
                existingRules,
                nowMs
              );
              const scopeLabel =
                normalizePublicationClassScope(rule.className) === ALL_CLASSES_SCOPE
                  ? tx(language, 'All Classes', 'সকল শ্রেণি')
                  : localizeClassName(rule.className, language);

              return (
                <div
                  key={rule.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap hover:bg-[#FAFBFD]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-extrabold text-[#050505]">
                        {localizeExamName(rule.examName, language)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#F0F2F5] text-[11px] font-bold text-[#050505]">
                        {scopeLabel}
                      </span>
                      {resolved.state === 'published_live' ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          {tx(language, 'Published Live', 'প্রকাশিত')}
                        </span>
                      ) : resolved.state === 'scheduled' ? (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold font-mono-num inline-flex items-center gap-1">
                          <Timer className="w-3 h-3" />
                          {tx(language, 'Scheduled', 'নির্ধারিত')} ·{' '}
                          {formatCountdown(resolved.remainingMs, language)}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          {tx(language, 'Unpublished / Held', 'অপ্রকাশিত / স্থগিত')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#65676B] font-mono-num">
                      {tx(language, 'Schedule:', 'সময়সূচি:')}{' '}
                      <strong className="text-[#050505]">
                        {formatDateDMY(rule.publishDate, language)} ·{' '}
                        {formatTime12h(rule.publishTime, language)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => loadRuleIntoForm(rule)}
                      className="h-9 px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold transition-colors cursor-pointer"
                    >
                      {tx(language, 'Edit', 'পরিবর্তন')}
                    </button>
                    {rule.status === 'published' ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void persistRule('unpublished', {
                            session: rule.session,
                            examKey: rule.examKey,
                            examName: rule.examName,
                            className: rule.className,
                            date: rule.publishDate,
                            time: rule.publishTime,
                          })
                        }
                        className="h-9 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition-colors cursor-pointer"
                      >
                        {tx(language, 'Hold / Unpublish', 'স্থগিত করুন')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          const bd = getCurrentBangladeshDateTime();
                          void persistRule('published', {
                            session: rule.session,
                            examKey: rule.examKey,
                            examName: rule.examName,
                            className: rule.className,
                            date: bd.date,
                            time: bd.time,
                          });
                        }}
                        className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        {tx(language, 'Publish Now', 'এখনই প্রকাশ করুন')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
