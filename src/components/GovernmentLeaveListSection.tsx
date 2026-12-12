import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  Info,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';
import {
  countHolidayDays,
  getDefaultBangladeshHolidaysForYear,
  getEffectiveGovernmentHolidaysForYear,
  getSchoolHolidayInfoForDate,
} from '../lib/governmentHolidays';
import {
  extractEducationYear,
  formatDateDMY,
  getEducationYearOptions,
  getTodayISO,
} from '../lib/utils';
import type { GovernmentHolidayEntry, GovernmentHolidayType } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface GovernmentLeaveListSectionProps {
  embedded?: boolean;
}

const HOLIDAY_TYPE_OPTIONS: Array<{
  value: GovernmentHolidayType;
  labelEn: string;
  labelBn: string;
}> = [
  { value: 'National', labelEn: 'National', labelBn: 'জাতীয়' },
  { value: 'Religious', labelEn: 'Religious', labelBn: 'ধর্মীয়' },
  { value: 'Institutional', labelEn: 'Institutional', labelBn: 'প্রাতিষ্ঠানিক' },
];

function getHolidayTypeBadgeClass(type: GovernmentHolidayType): string {
  if (type === 'National') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (type === 'Religious') {
    return 'bg-violet-50 text-violet-800 border-violet-200';
  }
  return 'bg-sky-50 text-sky-800 border-sky-200';
}

function localizeHolidayType(type: GovernmentHolidayType, language: 'en' | 'bn'): string {
  if (language === 'bn') {
    if (type === 'National') return 'জাতীয়';
    if (type === 'Religious') return 'ধর্মীয়';
    return 'প্রাতিষ্ঠানিক';
  }
  return type;
}

export const GovernmentLeaveListSection: React.FC<GovernmentLeaveListSectionProps> = ({
  embedded = false,
}) => {
  const { effectiveRole, language, settings, saveSettings, pushToast } = useSchool();

  const canManage = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const todayISO = getTodayISO();

  const defaultYear = useMemo(
    () => extractEducationYear(settings.academicSession) || todayISO.slice(0, 4) || '2026',
    [settings.academicSession, todayISO]
  );

  const yearOptions = useMemo(
    () =>
      getEducationYearOptions(
        defaultYear,
        settings.feeStructure,
        (settings.governmentHolidays || []).map((h) => h.academicYear || h.startDate.slice(0, 4))
      ),
    [defaultYear, settings.feeStructure, settings.governmentHolidays]
  );

  const [selectedYear, setSelectedYear] = useState<string>(defaultYear);
  const [typeFilter, setTypeFilter] = useState<'All' | GovernmentHolidayType>('All');
  const [searchText, setSearchText] = useState<string>('');

  // Add / Edit Form State (Admin & Headteacher only)
  const [showForm, setShowForm] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState<string>('');
  const [startDateInput, setStartDateInput] = useState<string>(`${defaultYear}-02-21`);
  const [endDateInput, setEndDateInput] = useState<string>(`${defaultYear}-02-21`);
  const [holidayTypeInput, setHolidayTypeInput] = useState<GovernmentHolidayType>('National');
  const [noteInput, setNoteInput] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const [deleteTarget, setDeleteTarget] = useState<GovernmentHolidayEntry | null>(null);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState<boolean>(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  const todayHolidayInfo = useMemo(
    () => getSchoolHolidayInfoForDate(todayISO, settings),
    [settings, todayISO]
  );

  const yearHolidays = useMemo(
    () => getEffectiveGovernmentHolidaysForYear(selectedYear, settings),
    [selectedYear, settings]
  );

  const filteredHolidays = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return yearHolidays.filter((h) => {
      if (typeFilter !== 'All' && h.holidayType !== typeFilter) return false;
      if (!q) return true;
      return (
        h.title.toLowerCase().includes(q) ||
        (h.titleBn || '').toLowerCase().includes(q) ||
        (h.note || '').toLowerCase().includes(q) ||
        h.startDate.includes(q) ||
        h.endDate.includes(q) ||
        h.holidayType.toLowerCase().includes(q)
      );
    });
  }, [searchText, typeFilter, yearHolidays]);

  const summaryStats = useMemo(() => {
    let totalDays = 0;
    let national = 0;
    let religious = 0;
    let institutional = 0;
    for (const h of yearHolidays) {
      totalDays += countHolidayDays(h.startDate, h.endDate);
      if (h.holidayType === 'National') national += 1;
      else if (h.holidayType === 'Religious') religious += 1;
      else institutional += 1;
    }
    return { totalEntries: yearHolidays.length, totalDays, national, religious, institutional };
  }, [yearHolidays]);

  const upcomingHoliday = useMemo(() => {
    if (todayHolidayInfo.isHoliday) return null;
    return yearHolidays.find((h) => h.endDate >= todayISO) || null;
  }, [todayHolidayInfo.isHoliday, todayISO, yearHolidays]);

  const resetForm = (targetYr = selectedYear) => {
    setEditingId(null);
    setTitleInput('');
    const fallbackDate = todayISO.startsWith(`${targetYr}-`) ? todayISO : `${targetYr}-01-01`;
    setStartDateInput(fallbackDate);
    setEndDateInput(fallbackDate);
    setHolidayTypeInput('National');
    setNoteInput('');
  };

  const handleOpenAddForm = () => {
    resetForm(selectedYear);
    setShowForm(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleStartEdit = (entry: GovernmentHolidayEntry) => {
    setEditingId(entry.id);
    setTitleInput(entry.title);
    setStartDateInput(entry.startDate);
    setEndDateInput(entry.endDate || entry.startDate);
    setHolidayTypeInput(entry.holidayType);
    setNoteInput(entry.note || '');
    setShowForm(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const persistYearHolidays = async (
    targetYear: string,
    nextYearList: GovernmentHolidayEntry[],
    removedLegacyDate?: string
  ) => {
    const existingSavedAll = Array.isArray(settings.governmentHolidays)
      ? settings.governmentHolidays
      : [];
    const otherYears = existingSavedAll.filter(
      (h) =>
        h.academicYear !== targetYear &&
        !String(h.startDate || '').startsWith(`${targetYear}-`)
    );
    const cleanedYearList = nextYearList
      .filter((h) => !h.id.startsWith('legacy_'))
      .map((h) => ({ ...h, academicYear: h.startDate.slice(0, 4) || targetYear }));

    const nextAll = [...otherYears, ...cleanedYearList].sort(
      (a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title)
    );
    const nextCustomizedYears = Array.from(
      new Set([...(settings.governmentHolidaysCustomizedYears || []), targetYear])
    ).sort();

    const patch: Partial<typeof settings> = {
      governmentHolidays: nextAll,
      governmentHolidaysCustomizedYears: nextCustomizedYears,
    };

    if (removedLegacyDate) {
      patch.schoolHolidays = (settings.schoolHolidays || []).filter(
        (d) => d !== removedLegacyDate
      );
    }

    await saveSettings(patch);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const cleanTitle = titleInput.trim();
    const cleanStart = startDateInput.trim().slice(0, 10);
    const cleanEnd = (endDateInput.trim() || cleanStart).slice(0, 10);

    if (!cleanTitle) {
      pushToast(
        'error',
        tx(language, 'Please enter a Holiday Title.', 'অনুগ্রহ করে ছুটির শিরোনাম লিখুন।')
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStart)) {
      pushToast(
        'error',
        tx(language, 'Please select a valid Start Date.', 'অনুগ্রহ করে সঠিক শুরুর তারিখ নির্বাচন করুন।')
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanEnd) || cleanEnd < cleanStart) {
      pushToast(
        'error',
        tx(
          language,
          'End Date must be on or after the Start Date.',
          'শেষের তারিখ অবশ্যই শুরুর তারিখের সমান বা পরে হতে হবে।'
        )
      );
      return;
    }

    const entryYear = cleanStart.slice(0, 4);
    setSaving(true);
    try {
      const baseListForEntryYear = getEffectiveGovernmentHolidaysForYear(entryYear, settings);
      const isEditingLegacy = Boolean(editingId && editingId.startsWith('legacy_'));
      const legacyDateToRemove = isEditingLegacy ? editingId!.replace('legacy_', '') : undefined;

      const existingEntry = editingId
        ? baseListForEntryYear.find((h) => h.id === editingId)
        : undefined;

      const nextEntry: GovernmentHolidayEntry = {
        id:
          editingId && !isEditingLegacy
            ? editingId
            : `hol_${entryYear}_${Date.now().toString(36)}`,
        title: cleanTitle.slice(0, 140),
        ...(existingEntry?.titleBn && existingEntry.title === cleanTitle
          ? { titleBn: existingEntry.titleBn }
          : {}),
        startDate: cleanStart,
        endDate: cleanEnd,
        holidayType: holidayTypeInput,
        academicYear: entryYear,
        ...(noteInput.trim() ? { note: noteInput.trim().slice(0, 240) } : {}),
      };

      const nextList = editingId
        ? [
            ...baseListForEntryYear.filter((h) => h.id !== editingId),
            nextEntry,
          ]
        : [...baseListForEntryYear, nextEntry];

      // If an edited entry moved from selectedYear to another year, also remove it from selectedYear
      if (editingId && entryYear !== selectedYear) {
        const prevYearFiltered = yearHolidays.filter((h) => h.id !== editingId);
        await persistYearHolidays(selectedYear, prevYearFiltered, legacyDateToRemove);
      }
      await persistYearHolidays(entryYear, nextList, legacyDateToRemove);

      setSelectedYear(entryYear);
      pushToast(
        'success',
        editingId
          ? tx(language, 'Holiday updated and saved permanently.', 'ছুটির তথ্য হালনাগাদ ও স্থায়ীভাবে সংরক্ষিত হয়েছে।')
          : tx(language, 'New holiday added to the Government Leave List.', 'সরকারি ছুটির তালিকায় নতুন ছুটি যুক্ত হয়েছে।')
      );
      resetForm(entryYear);
      setShowForm(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save holiday.', 'ছুটির তথ্য সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canManage) return;
    setSaving(true);
    try {
      const targetYear = deleteTarget.academicYear || deleteTarget.startDate.slice(0, 4) || selectedYear;
      const isLegacy = deleteTarget.id.startsWith('legacy_');
      const legacyDate = isLegacy ? deleteTarget.id.replace('legacy_', '') : undefined;
      const currentList = getEffectiveGovernmentHolidaysForYear(targetYear, settings);
      const nextList = currentList.filter((h) => h.id !== deleteTarget.id);
      await persistYearHolidays(targetYear, nextList, legacyDate);
      if (editingId === deleteTarget.id) {
        resetForm(selectedYear);
        setShowForm(false);
      }
      setDeleteTarget(null);
      pushToast(
        'success',
        tx(language, 'Holiday removed from the list.', 'ছুটি তালিকা থেকে মুছে ফেলা হয়েছে।')
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not delete holiday.', 'ছুটি মুছে ফেলা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefaults = async () => {
    if (!canManage) return;
    setSaving(true);
    try {
      const defaults = getDefaultBangladeshHolidaysForYear(selectedYear);
      await persistYearHolidays(selectedYear, defaults);
      setRestoreConfirmOpen(false);
      pushToast(
        'success',
        tx(
          language,
          `Standard Bangladesh school holidays restored for ${selectedYear}.`,
          `${fmtDigits(selectedYear, 'bn')} শিক্ষাবর্ষের আদর্শ সরকারি ছুটির তালিকা পুনঃস্থাপিত হয়েছে।`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not restore default holidays.', 'আদর্শ ছুটির তালিকা পুনঃস্থাপন করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-4 pb-6'}>
      {/* Header Card with Academic Year Filter & Add Holiday CTA */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-[#050505] flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                {tx(language, 'Government Leave / Holiday List', 'সরকারি ছুটি ও বিদ্যালয় ছুটির তালিকা')}
              </span>
            </h2>
            <p className="text-xs text-[#65676B] mt-1 leading-relaxed">
              {tx(
                language,
                'Official Bangladesh school holidays & weekly Fridays. Auto-absence marking and daily cutoff penalties are automatically suspended on every holiday listed below.',
                'বাংলাদেশের সরকারি ও বিদ্যালয় ছুটির তালিকা এবং প্রতি শুক্রবার সাপ্তাহিক ছুটি। নিচের যেকোনো ছুটির দিনে স্বয়ংক্রিয় অনুপস্থিতি ও কাট-অফ লক স্থগিত থাকবে।'
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <div className="w-36">
              <label className="block text-[10px] font-bold uppercase tracking-wide text-[#65676B] mb-1">
                {tx(language, 'Academic Year', 'শিক্ষাবর্ষ')}
              </label>
              <select
                value={selectedYear}
                onChange={(e) => {
                  const yr = e.target.value;
                  setSelectedYear(yr);
                  if (!editingId) {
                    const fallbackDate = todayISO.startsWith(`${yr}-`) ? todayISO : `${yr}-01-01`;
                    setStartDateInput(fallbackDate);
                    setEndDateInput(fallbackDate);
                  }
                }}
                className="w-full h-10 px-3 rounded-xl bg-amber-50 border border-amber-300 text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {fmtDigits(yr, language)}
                  </option>
                ))}
              </select>
            </div>

            {canManage && (
              <div className="pt-4">
                <button
                  type="button"
                  onClick={handleOpenAddForm}
                  className="h-10 px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {tx(language, 'Add Holiday', 'নতুন ছুটি যোগ করুন')}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Weekly Friday + Auto-Absence Protection Info Banner */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <CalendarCheck2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-900">
              <span className="font-extrabold">
                {tx(language, 'Weekly Holiday: Every Friday', 'সাপ্তাহিক ছুটি: প্রতি শুক্রবার')}
              </span>
              <span className="text-emerald-800">
                {' — '}
                {tx(
                  language,
                  'Automatically active all year. Holidays are excluded from working-day absence totals.',
                  'সারা বছর স্বয়ংক্রিয়ভাবে কার্যকর। মাসিক উপস্থিতি রিপোর্টে ছুটির দিনগুলো অনুপস্থিতি হিসেবে গণ্য হবে না।'
                )}
              </span>
            </div>
          </div>
          {canManage ? (
            <button
              type="button"
              onClick={() => setRestoreConfirmOpen(true)}
              disabled={saving}
              className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1 shrink-0 underline underline-offset-2"
            >
              <RotateCcw className="w-3 h-3" />
              {tx(
                language,
                `Restore BD ${selectedYear} Defaults`,
                `${fmtDigits(selectedYear, 'bn')} আদর্শ তালিকা রিস্টোর`
              )}
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-emerald-800 inline-flex items-center gap-1 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              {tx(language, 'Read-only · Managed by Admin/Headteacher', 'শুধুমাত্র দেখার জন্য · অ্যাডমিন/প্রধান শিক্ষক নিয়ন্ত্রিত')}
            </span>
          )}
        </div>

        {/* Today / Upcoming Status Strip */}
        {todayHolidayInfo.isHoliday ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-amber-950">
            <CalendarOff className="w-4 h-4 text-amber-700 shrink-0" />
            <div>
              <span className="font-extrabold">
                {tx(language, 'Today is a Holiday:', 'আজ সরকারি/বিদ্যালয় ছুটি:')}
              </span>{' '}
              <span className="font-bold">
                {language === 'bn' ? todayHolidayInfo.holidayTitleBn : todayHolidayInfo.holidayTitle}
              </span>{' '}
              ({formatDateDMY(todayISO, language)}) —{' '}
              {tx(language, 'Auto-absence is suspended today.', 'আজ অটো-অনুপস্থিতি বন্ধ রয়েছে।')}
            </div>
          </div>
        ) : upcomingHoliday ? (
          <div className="rounded-xl border border-blue-100 bg-[#E7F3FF]/60 px-3.5 py-2 flex items-center gap-2 text-xs text-[#0B3B8C]">
            <Info className="w-4 h-4 shrink-0" />
            <span>
              <strong>{tx(language, 'Next Upcoming Holiday:', 'আসন্ন ছুটি:')}</strong>{' '}
              {language === 'bn' && upcomingHoliday.titleBn
                ? upcomingHoliday.titleBn
                : upcomingHoliday.title}{' '}
              ({formatDateDMY(upcomingHoliday.startDate, language)}
              {upcomingHoliday.endDate !== upcomingHoliday.startDate
                ? ` – ${formatDateDMY(upcomingHoliday.endDate, language)}`
                : ''}
              )
            </span>
          </div>
        ) : null}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-2.5">
            <p className="text-[11px] font-bold text-[#65676B]">
              {tx(language, 'Total Holidays', 'মোট ছুটি')} ({fmtDigits(selectedYear, language)})
            </p>
            <p className="text-lg font-extrabold font-mono-num text-[#050505] mt-0.5">
              {fmtDigits(summaryStats.totalEntries, language)}{' '}
              <span className="text-xs font-semibold text-[#65676B]">
                ({fmtDigits(summaryStats.totalDays, language)} {tx(language, 'days', 'দিন')})
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-2.5">
            <p className="text-[11px] font-bold text-emerald-700">
              {tx(language, 'National', 'জাতীয়')}
            </p>
            <p className="text-lg font-extrabold font-mono-num text-emerald-800 mt-0.5">
              {fmtDigits(summaryStats.national, language)}
            </p>
          </div>
          <div className="rounded-xl bg-violet-50/70 border border-violet-200/80 p-2.5">
            <p className="text-[11px] font-bold text-violet-700">
              {tx(language, 'Religious', 'ধর্মীয়')}
            </p>
            <p className="text-lg font-extrabold font-mono-num text-violet-800 mt-0.5">
              {fmtDigits(summaryStats.religious, language)}
            </p>
          </div>
          <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-2.5">
            <p className="text-[11px] font-bold text-sky-700">
              {tx(language, 'Institutional', 'প্রাতিষ্ঠানিক')}
            </p>
            <p className="text-lg font-extrabold font-mono-num text-sky-800 mt-0.5">
              {fmtDigits(summaryStats.institutional, language)}
            </p>
          </div>
        </div>
      </div>

      {/* Add / Edit Holiday Form (Strictly Admin & Headteacher) */}
      {canManage && showForm && (
        <form
          ref={formRef}
          onSubmit={handleSubmitForm}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border-2 border-[#1877F2]/30 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E4E6EB] pb-3">
            <h3 className="text-sm sm:text-base font-extrabold text-[#050505] flex items-center gap-2">
              {editingId ? (
                <>
                  <Pencil className="w-4 h-4 text-[#1877F2]" />
                  {tx(language, 'Edit Holiday Entry', 'ছুটির তথ্য সম্পাদনা করুন')}
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 text-[#1877F2]" />
                  {tx(language, 'Add New Holiday', 'নতুন ছুটি যুক্ত করুন')}
                </>
              )}
            </h3>
            <button
              type="button"
              onClick={() => {
                resetForm(selectedYear);
                setShowForm(false);
              }}
              className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] flex items-center justify-center text-[#65676B]"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[#050505] mb-1">
                {tx(language, 'Holiday Title *', 'ছুটির শিরোনাম *')}
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder={tx(
                  language,
                  'e.g. Eid-ul-Fitr, Independence Day, Winter Vacation...',
                  'যেমন: ঈদ-উল-ফিতর, স্বাধীনতা দিবস, শীতকালীন ছুটি...'
                )}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#050505] mb-1">
                {tx(language, 'Start Date *', 'শুরুর তারিখ *')}
              </label>
              <input
                type="date"
                required
                value={startDateInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDateInput(val);
                  if (!endDateInput || endDateInput < val) {
                    setEndDateInput(val);
                  }
                }}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-mono-num font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#050505] mb-1">
                {tx(language, 'End Date * (same date for single-day)', 'শেষের তারিখ * (একদিনের হলে একই তারিখ)')}
              </label>
              <input
                type="date"
                required
                min={startDateInput}
                value={endDateInput}
                onChange={(e) => setEndDateInput(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-mono-num font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#050505] mb-1">
                {tx(language, 'Holiday Type *', 'ছুটির ধরন *')}
              </label>
              <select
                value={holidayTypeInput}
                onChange={(e) => setHolidayTypeInput(e.target.value as GovernmentHolidayType)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] focus:bg-white"
              >
                {HOLIDAY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {language === 'bn' ? opt.labelBn : opt.labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#050505] mb-1">
                {tx(language, 'Note (Optional)', 'মন্তব্য (ঐচ্ছিক)')}
              </label>
              <input
                type="text"
                maxLength={240}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder={tx(
                  language,
                  'e.g. Subject to moon sighting, School notice #12',
                  'যেমন: চাঁদ দেখার উপর নির্ভরশীল'
                )}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] focus:bg-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 flex-wrap">
            <p className="text-xs font-semibold text-[#65676B]">
              {tx(language, 'Duration:', 'সময়কাল:')}{' '}
              <strong className="text-[#050505] font-mono-num">
                {fmtDigits(countHolidayDays(startDateInput, endDateInput), language)}{' '}
                {tx(
                  language,
                  countHolidayDays(startDateInput, endDateInput) === 1 ? 'Day' : 'Days',
                  'দিন'
                )}
              </strong>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  resetForm(selectedYear);
                  setShowForm(false);
                }}
                className="h-10 px-4 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs sm:text-sm font-bold text-[#050505]"
              >
                {tx(language, 'Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {editingId
                  ? tx(language, 'Save Changes', 'পরিবর্তন সংরক্ষণ করুন')
                  : tx(language, 'Save Holiday', 'ছুটি সংরক্ষণ করুন')}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter Bar + Holiday Rows */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-[#E4E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* Type Filter Tabs */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['All', 'National', 'Religious', 'Institutional'] as const).map((tKey) => (
              <button
                key={tKey}
                type="button"
                onClick={() => setTypeFilter(tKey)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  typeFilter === tKey
                    ? 'bg-[#0B3B8C] text-white'
                    : 'bg-[#F0F2F5] text-[#65676B] hover:bg-[#E4E6EB]'
                }`}
              >
                {tKey === 'All'
                  ? tx(language, 'All', 'সব')
                  : localizeHolidayType(tKey, language)}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#65676B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={tx(language, 'Search holiday or date...', 'ছুটির নাম বা তারিখ খুঁজুন...')}
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>
        </div>

        {filteredHolidays.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <CalendarOff className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-[#050505]">
              {tx(
                language,
                `No holidays listed for ${selectedYear}.`,
                `${fmtDigits(selectedYear, 'bn')} শিক্ষাবর্ষের জন্য কোনো ছুটি পাওয়া যায়নি।`
              )}
            </p>
            {canManage && (
              <p className="text-xs text-[#65676B]">
                {tx(
                  language,
                  'Click "Add Holiday" above or restore standard Bangladesh holidays.',
                  'উপরের "নতুন ছুটি যোগ করুন" বাটনে ক্লিক করুন অথবা আদর্শ তালিকা রিস্টোর করুন।'
                )}
              </p>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E4E6EB]">
            {filteredHolidays.map((entry, idx) => {
              const daysCount = countHolidayDays(entry.startDate, entry.endDate);
              const isMultiDay = entry.endDate && entry.endDate !== entry.startDate;
              const isTodayInHoliday = todayISO >= entry.startDate && todayISO <= entry.endDate;
              const displayTitle =
                language === 'bn' && entry.titleBn ? entry.titleBn : entry.title;

              return (
                <div
                  key={entry.id}
                  className={`px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isTodayInHoliday ? 'bg-amber-50/70' : 'hover:bg-[#FAFBFD]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[#F0F2F5] text-[#65676B] text-xs font-extrabold font-mono-num inline-flex items-center justify-center shrink-0 mt-0.5">
                      {fmtDigits(idx + 1, language)}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-extrabold text-[#050505] leading-snug">
                          {displayTitle}
                        </p>
                        {isTodayInHoliday && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-extrabold uppercase tracking-wide">
                            {tx(language, 'Today', 'আজ')}
                          </span>
                        )}
                      </div>
                      {language === 'bn' && entry.titleBn && entry.titleBn !== entry.title && (
                        <p className="text-[11px] font-medium text-[#65676B]">{entry.title}</p>
                      )}
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className="font-mono-num font-bold text-[#0B3B8C] bg-[#E7F3FF] px-2 py-0.5 rounded-md">
                          {formatDateDMY(entry.startDate, language)}
                          {isMultiDay ? ` – ${formatDateDMY(entry.endDate, language)}` : ''}
                        </span>
                        <span className="text-[11px] font-bold text-[#65676B] font-mono-num">
                          {fmtDigits(daysCount, language)}{' '}
                          {tx(language, daysCount === 1 ? 'Day' : 'Days', 'দিন')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${getHolidayTypeBadgeClass(
                            entry.holidayType
                          )}`}
                        >
                          {localizeHolidayType(entry.holidayType, language)}
                        </span>
                      </div>
                      {entry.note && (
                        <p className="text-[11px] text-[#65676B] italic">{entry.note}</p>
                      )}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleStartEdit(entry)}
                        className="h-8 px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E7F3FF] hover:text-[#1877F2] text-xs font-bold text-[#050505] inline-flex items-center gap-1 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {tx(language, 'Edit', 'সম্পাদনা')}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setDeleteTarget(entry)}
                        className="h-8 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {tx(language, 'Delete', 'মুছুন')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Holiday Confirm Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={tx(language, 'Delete Holiday', 'ছুটি মুছে ফেলুন')}
        message={
          deleteTarget
            ? tx(
                language,
                `Remove "${deleteTarget.title}" (${formatDateDMY(deleteTarget.startDate, 'en')}${
                  deleteTarget.endDate !== deleteTarget.startDate
                    ? ` – ${formatDateDMY(deleteTarget.endDate, 'en')}`
                    : ''
                }) from the ${selectedYear} Government Leave List?`,
                `${fmtDigits(selectedYear, 'bn')} সালের তালিকা থেকে "${deleteTarget.titleBn || deleteTarget.title}" ছুটিটি মুছে ফেলতে চান?`
              )
            : ''
        }
        confirmLabel={tx(language, 'Delete Holiday', 'মুছে ফেলুন')}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        destructive
        busy={saving}
      />

      {/* Restore Defaults Confirm Modal */}
      <ConfirmModal
        open={restoreConfirmOpen}
        title={tx(
          language,
          `Restore ${selectedYear} Standard Holidays`,
          `${fmtDigits(selectedYear, 'bn')} আদর্শ ছুটির তালিকা রিস্টোর`
        )}
        message={tx(
          language,
          `Replace the ${selectedYear} holiday list with standard Bangladesh school government holidays? Any custom edits for ${selectedYear} will be reset (other years remain untouched).`,
          `${fmtDigits(selectedYear, 'bn')} শিক্ষাবর্ষের তালিকাটি বাংলাদেশের আদর্শ সরকারি ছুটির তালিকা দিয়ে প্রতিস্থাপন করতে চান? অন্যান্য শিক্ষাবর্ষ অপরিবর্তিত থাকবে।`
        )}
        confirmLabel={tx(language, 'Restore Defaults', 'রিস্টোর করুন')}
        onConfirm={handleRestoreDefaults}
        onCancel={() => setRestoreConfirmOpen(false)}
        destructive={false}
        busy={saving}
      />
    </div>
  );
};
