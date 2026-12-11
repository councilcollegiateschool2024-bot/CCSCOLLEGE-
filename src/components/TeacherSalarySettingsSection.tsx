import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Lock,
  Phone,
  Save,
  Search,
  Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';
import {
  formatYYYYMM,
  getCurrentYYYYMM,
  isValidYYYYMM,
} from '../lib/salaryUtils';
import { formatDisplayMobile, sortPersonnelHeadteacherFirst } from '../lib/utils';

interface DraftSalaryRow {
  rate: string;
  startMonth: string;
}

function buildSelectableMonthOptions(extraMonths: string[]): string[] {
  const now = new Date();
  const baseAbs = now.getFullYear() * 12 + now.getMonth();
  const set = new Set<string>();

  // 24 months back through 12 months ahead
  for (let offset = -24; offset <= 12; offset += 1) {
    const abs = baseAbs + offset;
    const y = Math.floor(abs / 12);
    const m = (abs % 12) + 1;
    set.add(`${y}-${String(m).padStart(2, '0')}`);
  }

  for (const ym of extraMonths) {
    if (isValidYYYYMM(ym)) set.add(ym.trim());
  }

  // Newest month first for quick selection
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export const TeacherSalarySettingsSection: React.FC = () => {
  const {
    language,
    effectiveRole,
    staff,
    updateStaffMonthlySalary,
    pushToast,
  } = useSchool();

  const canEditSalary = effectiveRole === 'headteacher';
  const currentMonth = getCurrentYYYYMM();

  const [searchQuery, setSearchQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DraftSalaryRow>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  const activeTeachers = useMemo(() => {
    const active = staff.filter((s) => s.status !== 'inactive' && !s.resignationDate);
    return sortPersonnelHeadteacherFirst(active);
  }, [staff]);

  const monthOptions = useMemo(() => {
    const existingStartMonths = activeTeachers
      .map((t) => t.salaryStartMonth || '')
      .filter(Boolean);
    return buildSelectableMonthOptions(existingStartMonths);
  }, [activeTeachers]);

  // Synchronize local drafts whenever active teachers load or update from Firestore
  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, DraftSalaryRow> = {};
      for (const t of activeTeachers) {
        const savedRate =
          t.monthlySalary && t.monthlySalary > 0 ? String(Math.round(t.monthlySalary)) : '';
        const savedStart = isValidYYYYMM(t.salaryStartMonth)
          ? t.salaryStartMonth!.trim()
          : currentMonth;
        const existingDraft = prev[t.id];
        next[t.id] = existingDraft
          ? {
              rate: existingDraft.rate,
              startMonth: existingDraft.startMonth,
            }
          : {
              rate: savedRate,
              startMonth: savedStart,
            };
      }
      return next;
    });
  }, [activeTeachers, currentMonth]);

  const filteredTeachers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeTeachers;
    return activeTeachers.filter((t) => {
      const phone = formatDisplayMobile(t.normalizedPhone, t.phoneNumber).toLowerCase();
      return (
        t.fullName.toLowerCase().includes(q) ||
        (t.fullNameBn || '').toLowerCase().includes(q) ||
        (t.designation || '').toLowerCase().includes(q) ||
        phone.includes(q)
      );
    });
  }, [activeTeachers, searchQuery]);

  const isRowDirty = (staffId: string): boolean => {
    const member = activeTeachers.find((t) => t.id === staffId);
    const draft = drafts[staffId];
    if (!member || !draft) return false;
    const savedRate =
      member.monthlySalary && member.monthlySalary > 0
        ? Math.round(member.monthlySalary)
        : 0;
    const draftRate = Math.max(0, Math.round(Number(draft.rate) || 0));
    const savedStart = isValidYYYYMM(member.salaryStartMonth)
      ? member.salaryStartMonth!.trim()
      : '';
    const draftStart = draft.startMonth || currentMonth;
    if (draftRate !== savedRate) return true;
    if (draftRate > 0 && draftStart !== savedStart) return true;
    return false;
  };

  const dirtyTeacherIds = useMemo(
    () => activeTeachers.filter((t) => isRowDirty(t.id)).map((t) => t.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTeachers, drafts, currentMonth]
  );

  const handleSaveSingle = async (staffId: string) => {
    if (!canEditSalary) return;
    const draft = drafts[staffId];
    if (!draft) return;
    const cleanRate = Math.max(0, Math.round(Number(draft.rate) || 0));
    if (!Number.isFinite(cleanRate) || cleanRate > 10000000) {
      pushToast(
        'error',
        tx(language, 'Please enter a valid monthly salary rate.', 'অনুগ্রহ করে সঠিক মাসিক বেতনের হার লিখুন।')
      );
      return;
    }
    const chosenStartMonth = isValidYYYYMM(draft.startMonth)
      ? draft.startMonth.trim()
      : currentMonth;

    setSavingId(staffId);
    try {
      await updateStaffMonthlySalary(staffId, cleanRate, chosenStartMonth);
      setDrafts((prev) => ({
        ...prev,
        [staffId]: {
          rate: cleanRate > 0 ? String(cleanRate) : '',
          startMonth: chosenStartMonth,
        },
      }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save teacher salary settings.', 'শিক্ষকের বেতন সেটিংস সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveAllDirty = async () => {
    if (!canEditSalary || dirtyTeacherIds.length === 0) return;
    setSavingAll(true);
    let savedCount = 0;
    try {
      for (const staffId of dirtyTeacherIds) {
        const draft = drafts[staffId];
        if (!draft) continue;
        const cleanRate = Math.max(0, Math.round(Number(draft.rate) || 0));
        if (!Number.isFinite(cleanRate) || cleanRate > 10000000) continue;
        const chosenStartMonth = isValidYYYYMM(draft.startMonth)
          ? draft.startMonth.trim()
          : currentMonth;
        await updateStaffMonthlySalary(staffId, cleanRate, chosenStartMonth);
        setDrafts((prev) => ({
          ...prev,
          [staffId]: {
            rate: cleanRate > 0 ? String(cleanRate) : '',
            startMonth: chosenStartMonth,
          },
        }));
        savedCount += 1;
      }
      if (savedCount > 0) {
        pushToast(
          'success',
          tx(
            language,
            `Saved salary settings for ${savedCount} teacher(s).`,
            `${fmtDigits(savedCount, 'bn')} জন শিক্ষকের বেতন সেটিংস সংরক্ষিত হয়েছে।`
          )
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Could not save all teacher salaries.', 'সকল শিক্ষকের বেতন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingAll(false);
    }
  };

  const configuredCount = activeTeachers.filter(
    (t) => Number(t.monthlySalary || 0) > 0
  ).length;

  return (
    <div className="space-y-3">
      {/* Header Summary + Search + Save All */}
      <div className="rounded-xl bg-white border border-[#E4E6EB] p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <p className="text-xs font-extrabold text-[#050505] flex items-center gap-1.5">
              <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
              {tx(
                language,
                'Active Teachers Monthly Salary & Start Month',
                'সক্রিয় শিক্ষকদের মাসিক বেতন ও শুরুর মাস'
              )}
            </p>
            <p className="text-[11px] text-[#65676B] mt-0.5">
              {tx(
                language,
                `${configuredCount} of ${activeTeachers.length} active teachers configured · Changes immediately update Economic Account & Teacher Dashboards.`,
                `${fmtDigits(activeTeachers.length, 'bn')} জন সক্রিয় শিক্ষকের মধ্যে ${fmtDigits(configuredCount, 'bn')} জনের বেতন নির্ধারিত · পরিবর্তন সাথে সাথে অর্থনৈতিক হিসাব ও শিক্ষক ড্যাশবোর্ডে যুক্ত হয়।`
              )}
            </p>
          </div>

          {canEditSalary && dirtyTeacherIds.length > 0 && (
            <button
              type="button"
              disabled={savingAll || savingId !== null}
              onClick={handleSaveAllDirty}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] disabled:bg-slate-400 text-white text-xs font-extrabold shadow-xs shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {savingAll
                ? tx(language, 'Saving All...', 'সংরক্ষণ হচ্ছে...')
                : tx(
                    language,
                    `Save All Changes (${dirtyTeacherIds.length})`,
                    `সব পরিবর্তন সেভ করুন (${fmtDigits(dirtyTeacherIds.length, 'bn')})`
                  )}
            </button>
          )}
        </div>

        {/* Read-Only Banner for Admin */}
        {!canEditSalary && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
            <span className="text-[11px] font-semibold">
              {tx(
                language,
                'Read-only view: Only the Headteacher can set or update teacher monthly salary rates and start months.',
                'শুধুমাত্র দেখার অনুমতি: শিক্ষকদের মাসিক বেতন ও শুরুর মাস শুধুমাত্র প্রধান শিক্ষক নির্ধারণ বা পরিবর্তন করতে পারবেন।'
              )}
            </span>
          </div>
        )}

        {/* Search Teachers */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tx(
              language,
              'Search active teacher by name or phone...',
              'নাম বা মোবাইল নম্বর দিয়ে সক্রিয় শিক্ষক খুঁজুন...'
            )}
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#CED0D4] bg-[#F7F8FA] focus:bg-white text-xs text-slate-800 focus:outline-none focus:border-[#1877F2]"
          />
        </div>
      </div>

      {/* Active Teacher Rows */}
      {filteredTeachers.length === 0 ? (
        <div className="rounded-xl bg-white border border-dashed border-[#CED0D4] p-5 text-center text-xs text-[#65676B] flex flex-col items-center gap-1.5">
          <Users className="w-5 h-5 text-slate-400" />
          <span>
            {tx(language, 'No active teachers matched your search.', 'কোনো সক্রিয় শিক্ষক পাওয়া যায়নি।')}
          </span>
        </div>
      ) : (
        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-0.5">
          {filteredTeachers.map((member) => {
            const draft = drafts[member.id] || {
              rate:
                member.monthlySalary && member.monthlySalary > 0
                  ? String(Math.round(member.monthlySalary))
                  : '',
              startMonth: isValidYYYYMM(member.salaryStartMonth)
                ? member.salaryStartMonth!.trim()
                : currentMonth,
            };
            const phoneDisplay = formatDisplayMobile(member.normalizedPhone, member.phoneNumber);
            const dirty = isRowDirty(member.id);
            const isSavingRow = savingId === member.id;
            const isConfigured = Number(member.monthlySalary || 0) > 0;

            return (
              <div
                key={member.id}
                className={`rounded-xl border p-3 bg-white transition-colors ${
                  dirty
                    ? 'border-[#1877F2]/60 ring-1 ring-[#1877F2]/15'
                    : 'border-[#E4E6EB]'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  {/* Teacher Identity & Phone */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-extrabold text-[#050505] truncate">
                        {member.fullName}
                      </p>
                      {member.designation && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {member.designation}
                        </span>
                      )}
                      {isConfigured && !dirty && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" />
                          {tx(language, 'Configured', 'নির্ধারিত')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 flex-wrap mt-0.5 text-[11px] text-[#65676B]">
                      {phoneDisplay && (
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {phoneDisplay}
                        </span>
                      )}
                      {isConfigured && member.salaryStartMonth && (
                        <span>
                          {tx(language, 'Current:', 'বর্তমান:')} ৳
                          {fmtDigits(
                            Math.round(member.monthlySalary || 0).toLocaleString(),
                            language
                          )}{' '}
                          · {tx(language, 'From', 'শুরু')}{' '}
                          {formatYYYYMM(member.salaryStartMonth, language)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Rate Input + Start Month Dropdown + Save Button */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end lg:w-[430px] shrink-0">
                    <div className="sm:col-span-4">
                      <label
                        htmlFor={`salary-rate-${member.id}`}
                        className="block text-[10px] font-bold text-slate-600 mb-1"
                      >
                        {tx(language, 'Monthly Rate (৳)', 'মাসিক বেতন (৳)')}
                      </label>
                      <input
                        id={`salary-rate-${member.id}`}
                        type="number"
                        min={0}
                        max={10000000}
                        step="1"
                        inputMode="numeric"
                        disabled={!canEditSalary || isSavingRow || savingAll}
                        value={draft.rate}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [member.id]: {
                              rate: e.target.value,
                              startMonth: draft.startMonth,
                            },
                          }))
                        }
                        placeholder="e.g. 12000"
                        className="w-full h-9 px-2.5 rounded-lg border border-[#CED0D4] bg-white disabled:bg-slate-100 disabled:text-slate-500 text-xs font-extrabold font-mono-num text-slate-900 focus:outline-none focus:border-[#1877F2]"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <label
                        htmlFor={`salary-start-${member.id}`}
                        className="block text-[10px] font-bold text-slate-600 mb-1"
                      >
                        {tx(language, 'Salary Start Month', 'বেতন শুরুর মাস')}
                      </label>
                      <select
                        id={`salary-start-${member.id}`}
                        disabled={!canEditSalary || isSavingRow || savingAll}
                        value={draft.startMonth}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [member.id]: {
                              rate: draft.rate,
                              startMonth: e.target.value || currentMonth,
                            },
                          }))
                        }
                        className="w-full h-9 px-2 rounded-lg border border-[#CED0D4] bg-white disabled:bg-slate-100 disabled:text-slate-500 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#1877F2]"
                      >
                        {monthOptions.map((ym) => (
                          <option key={ym} value={ym}>
                            {formatYYYYMM(ym, language)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      {canEditSalary ? (
                        <button
                          type="button"
                          disabled={isSavingRow || savingAll || !dirty}
                          onClick={() => handleSaveSingle(member.id)}
                          className={`w-full h-9 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1 transition-colors ${
                            dirty
                              ? 'bg-[#1877F2] hover:bg-[#166FE5] text-white shadow-xs'
                              : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <Save className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {isSavingRow
                              ? tx(language, 'Saving...', 'সেভ...')
                              : tx(language, 'Save', 'সেভ')}
                          </span>
                        </button>
                      ) : (
                        <div className="h-9 px-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-500">
                          {tx(language, 'View Only', 'শুধু দেখুন')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
