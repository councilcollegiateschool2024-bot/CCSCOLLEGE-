import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  Save,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';
import { formatDateDMY } from '../lib/utils';
import {
  EXAM_SCHEDULE_DATE_FIELDS,
  OFFICIAL_EXAMINATIONS,
  type ExamScheduleDates,
  type ExamScheduleRecord,
} from '../types';

const EMPTY_DATES: ExamScheduleDates = {
  examStartDate: '',
  examEndDate: '',
  markEntryDate: '',
  markEntryLastDate: '',
  resultPrepareDate: '',
  resultPublishedDate: '',
};

export const ExamScheduleManager: React.FC = () => {
  const {
    effectiveRole,
    language,
    settings,
    examSchedules,
    saveExamSchedule,
    approveExamScheduleInitial,
    approveExamScheduleChange,
    rejectExamSchedule,
    pushToast,
  } = useSchool();

  const session = settings.academicSession || '2026';
  const canSubmitInitial = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(
    effectiveRole
  );
  const canEditPublished = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const isHeadteacherRole = effectiveRole === 'headteacher';
  const isStrictAdminRole = effectiveRole === 'admin';

  const [selectedExamKey, setSelectedExamKey] = useState<string>('');
  const [dates, setDates] = useState<ExamScheduleDates>({ ...EMPTY_DATES });
  const [busy, setBusy] = useState(false);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  const examOptions = useMemo(
    () =>
      OFFICIAL_EXAMINATIONS.map((ex) => ({
        key: ex.key,
        labelEn: `${ex.nameEn} ${session}`,
        labelBn: `${ex.nameBn} ${fmtDigits(session, 'bn')}`,
        canonicalName: `${ex.nameEn} ${session}`,
      })),
    [session]
  );

  const selectedOption = useMemo(
    () => examOptions.find((o) => o.key === selectedExamKey) || null,
    [examOptions, selectedExamKey]
  );

  const existingForSelected = useMemo(
    () =>
      selectedExamKey
        ? examSchedules.find((s) => s.examKey === selectedExamKey && s.session === session) || null
        : null,
    [examSchedules, selectedExamKey, session]
  );

  const sessionSchedules = useMemo(() => {
    const orderMap = new Map<string, number>(OFFICIAL_EXAMINATIONS.map((e, i) => [e.key, i]));
    return [...examSchedules].sort((a, b) => {
      if (a.session === session && b.session !== session) return -1;
      if (b.session === session && a.session !== session) return 1;
      if (a.session !== b.session) return b.session.localeCompare(a.session);
      return (orderMap.get(a.examKey) ?? 99) - (orderMap.get(b.examKey) ?? 99);
    });
  }, [examSchedules, session]);

  const handleSelectExamKey = (key: string) => {
    setSelectedExamKey(key);
    if (!key) {
      setDates({ ...EMPTY_DATES });
      return;
    }
    const existing = examSchedules.find((s) => s.examKey === key && s.session === session);
    const source = existing?.pendingDates || existing?.publishedDates || null;
    if (source) {
      setDates({
        examStartDate: source.examStartDate || '',
        examEndDate: source.examEndDate || '',
        markEntryDate: source.markEntryDate || '',
        markEntryLastDate: source.markEntryLastDate || '',
        resultPrepareDate: source.resultPrepareDate || '',
        resultPublishedDate: source.resultPublishedDate || '',
      });
    } else {
      setDates({ ...EMPTY_DATES });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOption) return;

    const missingField = EXAM_SCHEDULE_DATE_FIELDS.find((f) => !dates[f.key]);
    if (missingField) {
      pushToast(
        'error',
        tx(
          language,
          `Please select ${missingField.labelEn}.`,
          `অনুগ্রহ করে ${missingField.labelBn} নির্বাচন করুন।`
        )
      );
      return;
    }
    if (dates.examEndDate < dates.examStartDate) {
      pushToast(
        'error',
        tx(
          language,
          'Exam End Date cannot be earlier than Exam Start Date.',
          'পরীক্ষা শেষের তারিখ পরীক্ষা শুরুর তারিখের আগে হতে পারবে না।'
        )
      );
      return;
    }
    if (dates.markEntryLastDate < dates.markEntryDate) {
      pushToast(
        'error',
        tx(
          language,
          'Mark Entry Last Date cannot be earlier than Mark Entry Date.',
          'নম্বর এন্ট্রির শেষ তারিখ নম্বর এন্ট্রি শুরুর তারিখের আগে হতে পারবে না।'
        )
      );
      return;
    }

    setBusy(true);
    try {
      await saveExamSchedule({
        id: existingForSelected?.id,
        examKey: selectedOption.key,
        examName: selectedOption.canonicalName,
        session,
        dates,
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to save Examination Schedule.', 'পরীক্ষার সময়সূচি সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleQuickApproveInitial = async (rec: ExamScheduleRecord) => {
    setReviewBusyId(rec.id);
    try {
      await approveExamScheduleInitial(rec.id);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to publish Examination Schedule.', 'পরীক্ষার সময়সূচি প্রকাশ করা যায়নি।')
      );
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleQuickApproveAdmin = async (rec: ExamScheduleRecord) => {
    setReviewBusyId(rec.id);
    try {
      await approveExamScheduleChange(rec.id);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to approve date changes.', 'তারিখ পরিবর্তন অনুমোদন করা যায়নি।')
      );
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleQuickReject = async (rec: ExamScheduleRecord) => {
    setReviewBusyId(rec.id);
    try {
      await rejectExamSchedule(rec.id);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Unable to reject request.', 'অনুরোধ বাতিল করা যায়নি।')
      );
    } finally {
      setReviewBusyId(null);
    }
  };

  const localizeExamName = (rec: ExamScheduleRecord) => {
    const match = OFFICIAL_EXAMINATIONS.find((o) => o.key === rec.examKey);
    if (!match) return rec.examName;
    return language === 'bn'
      ? `${match.nameBn} ${fmtDigits(rec.session, 'bn')}`
      : `${match.nameEn} ${rec.session}`;
  };

  if (!canSubmitInitial) {
    return null;
  }

  const isAlreadyPublished = Boolean(existingForSelected?.publishedDates);
  const canEditSelectedForm = !isAlreadyPublished || canEditPublished;

  return (
    <div className="no-print space-y-4">
      {/* Examination Schedule Setup Form Card */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2 flex-wrap bg-[#FAFBFD]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505]">
                {tx(language, 'Examination Schedule Setup', 'পরীক্ষার সময়সূচি নির্ধারণ')}
              </h2>
              <p className="text-[11px] text-[#65676B]">
                {tx(
                  language,
                  `Education Year ${session} · First-time publish requires Headteacher approval; post-publish edits require Admin approval`,
                  `শিক্ষাবর্ষ ${fmtDigits(session, 'bn')} · প্রথম প্রকাশে প্রধান শিক্ষকের অনুমোদন এবং প্রকাশের পর পরিবর্তনে অ্যাডমিনের অনুমোদন বাধ্যতামূলক`
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-4">
          {/* Exam Name Dropdown */}
          <div>
            <label className="block text-xs font-bold text-[#050505] mb-1.5">
              {tx(language, 'Select Examination Name *', 'পরীক্ষার নাম নির্বাচন করুন *')}
            </label>
            <select
              value={selectedExamKey}
              onChange={(e) => handleSelectExamKey(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              <option value="">
                {tx(
                  language,
                  '-- Select an Examination to Configure Schedule --',
                  '-- সময়সূচি নির্ধারণের জন্য পরীক্ষা নির্বাচন করুন --'
                )}
              </option>
              {examOptions.map((opt) => {
                const match = examSchedules.find(
                  (s) => s.examKey === opt.key && s.session === session
                );
                const tag = match
                  ? match.status === 'pending_admin'
                    ? tx(language, ' [Pending Admin Approval]', ' [অ্যাডমিন অনুমোদন অপেক্ষমাণ]')
                    : match.status === 'published'
                      ? tx(language, ' [Published]', ' [প্রকাশিত]')
                      : tx(language, ' [Pending Headteacher]', ' [প্রধান শিক্ষক অনুমোদন অপেক্ষমাণ]')
                  : '';
                return (
                  <option key={opt.key} value={opt.key}>
                    {language === 'bn' ? opt.labelBn : opt.labelEn}
                    {tag}
                  </option>
                );
              })}
            </select>
          </div>

          {/* 6-Date Schedule Form (Opens on Exam Selection) */}
          {selectedOption && (
            <form onSubmit={handleSave} className="space-y-4 pt-1">
              {/* Contextual Stage 1 / Stage 2 Rule Banner */}
              {isAlreadyPublished ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex items-start gap-2.5 text-xs">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-amber-900">
                      {existingForSelected?.status === 'pending_admin'
                        ? tx(
                            language,
                            'Post-Publish Date Change Pending Admin Approval',
                            'প্রকাশিত সময়সূচির তারিখ পরিবর্তন অ্যাডমিনের অনুমোদনের অপেক্ষায়'
                          )
                        : tx(
                            language,
                            'Already Published on Home Page — Admin Approval Required for Changes',
                            'হোম পেজে প্রকাশিত — যেকোনো তারিখ পরিবর্তনে অ্যাডমিনের অনুমোদন আবশ্যক'
                          )}
                    </p>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      {canEditPublished
                        ? tx(
                            language,
                            'Saving updated dates will NOT change the Home Page immediately. The previously published dates stay live until the Admin reviews and approves the requested changes.',
                            'নতুন তারিখ সংরক্ষণ করলে সাথে সাথে হোম পেজ পরিবর্তিত হবে না। অ্যাডমিন পর্যালোচনা ও অনুমোদন না করা পর্যন্ত পূর্বের প্রকাশিত তারিখগুলোই হোম পেজে থাকবে।'
                          )
                        : tx(
                            language,
                            'This examination schedule is already published. Only Headteacher or Admin can submit post-publish date change requests.',
                            'এই পরীক্ষার সময়সূচি ইতিমধ্যে প্রকাশিত। প্রকাশের পর তারিখ পরিবর্তনের অনুরোধ শুধুমাত্র প্রধান শিক্ষক বা অ্যাডমিন পাঠাতে পারবেন।'
                          )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#BFD9FF] bg-[#E7F3FF]/60 p-3 flex items-start gap-2.5 text-xs">
                  <Clock className="w-4 h-4 text-[#1877F2] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-extrabold text-[#0B3B8C]">
                      {existingForSelected
                        ? tx(
                            language,
                            'Stage 1 Draft — Pending Headteacher Approval',
                            'ধাপ ১ খসড়া — প্রধান শিক্ষকের অনুমোদনের অপেক্ষায়'
                          )
                        : tx(
                            language,
                            'Stage 1 Initial Publish — Headteacher Sole Approval',
                            'ধাপ ১ প্রথম প্রকাশ — প্রধান শিক্ষকের একক অনুমোদন'
                          )}
                    </p>
                    <p className="text-[11px] text-[#0B3B8C]/85 mt-0.5">
                      {tx(
                        language,
                        'After clicking Save, an approval notification will be sent to the Headteacher. Once the Headteacher approves, this schedule publishes immediately to the Home Page.',
                        'সংরক্ষণ বাটনে ক্লিক করলে প্রধান শিক্ষকের নিকট অনুমোদনের নোটিফিকেশন যাবে। প্রধান শিক্ষক অনুমোদন করলেই এটি সরাসরি হোম পেজে প্রকাশিত হবে।'
                      )}
                    </p>
                  </div>
                </div>
              )}

              {/* 6 Required Date Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {EXAM_SCHEDULE_DATE_FIELDS.map((field, index) => {
                  const publishedVal = existingForSelected?.publishedDates?.[field.key];
                  const isModified = Boolean(publishedVal && dates[field.key] && publishedVal !== dates[field.key]);
                  return (
                    <div key={field.key} className="space-y-1">
                      <label className="block text-xs font-bold text-[#050505]">
                        {fmtDigits(index + 1, language)}.{' '}
                        {language === 'bn' ? field.labelBn : field.labelEn} *
                      </label>
                      <p className="text-[10px] text-[#65676B] -mt-0.5">
                        {language === 'bn' ? field.labelEn : field.labelBn}
                      </p>
                      <input
                        type="date"
                        required
                        disabled={!canEditSelectedForm || busy}
                        value={dates[field.key]}
                        onChange={(e) =>
                          setDates((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className={`w-full h-10 px-3 rounded-xl text-sm font-mono-num transition-colors ${
                          isModified
                            ? 'bg-amber-50 border-2 border-amber-500 text-amber-950 font-bold'
                            : 'bg-[#F0F2F5] border border-[#CED0D4] text-[#050505]'
                        } disabled:opacity-60`}
                      />
                      {publishedVal && isModified && (
                        <p className="text-[10px] font-semibold text-amber-800 font-mono-num">
                          {tx(language, 'Live:', 'বর্তমান:')} {fmtDigits(publishedVal, language)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Bottom Save Button */}
              {canEditSelectedForm && (
                <div className="pt-2 border-t border-[#E4E6EB] flex items-center justify-end gap-2.5 flex-wrap">
                  <button
                    type="submit"
                    disabled={busy}
                    className={`min-h-[42px] px-5 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                      isAlreadyPublished
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-[#1877F2] hover:bg-[#166FE5]'
                    }`}
                  >
                    <Save className="w-4 h-4" />
                    {busy
                      ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                      : isAlreadyPublished
                        ? tx(language, 'Save & Request Admin Approval', 'সংরক্ষণ ও অ্যাডমিন অনুমোদনে পাঠান')
                        : tx(language, 'Save', 'সংরক্ষণ করুন')}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>

      {/* Configured Examination Schedules Status List */}
      {sessionSchedules.length > 0 && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#050505]">
              {tx(language, 'Examination Schedules & Approval Status', 'পরীক্ষার সময়সূচি ও অনুমোদনের অবস্থা')}
            </h3>
            <span className="text-xs font-bold text-[#65676B] font-mono-num">
              {fmtDigits(sessionSchedules.length, language)}
            </span>
          </div>

          <div className="divide-y divide-[#E4E6EB]">
            {sessionSchedules.map((rec) => {
              const activeDates = rec.publishedDates || rec.pendingDates;
              const isBusyRow = reviewBusyId === rec.id;
              return (
                <div key={rec.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-extrabold text-[#050505]">
                          {localizeExamName(rec)}
                        </h4>
                        {rec.status === 'published' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            {tx(language, 'Published on Home Page', 'হোম পেজে প্রকাশিত')}
                          </span>
                        )}
                        {rec.status === 'pending_headteacher' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            <Clock className="w-3 h-3" />
                            {tx(language, 'Pending Headteacher Approval', 'প্রধান শিক্ষকের অনুমোদন অপেক্ষমাণ')}
                          </span>
                        )}
                        {rec.status === 'pending_admin' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                            <AlertTriangle className="w-3 h-3" />
                            {tx(language, 'Date Change Pending Admin Approval', 'তারিখ পরিবর্তন অ্যাডমিন অনুমোদন অপেক্ষমাণ')}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#65676B]">
                        {rec.headteacherApprovedByName
                          ? tx(
                              language,
                              `Published by Headteacher: ${rec.headteacherApprovedByName}`,
                              `প্রকাশ করেছেন (প্রধান শিক্ষক): ${rec.headteacherApprovedByName}`
                            )
                          : tx(
                              language,
                              `Submitted by: ${rec.createdByName || 'Teacher'}`,
                              `জমা দিয়েছেন: ${rec.createdByName || 'শিক্ষক'}`
                            )}
                        {rec.adminApprovedByName &&
                          ` · ${tx(
                            language,
                            `Last Admin Approval: ${rec.adminApprovedByName}`,
                            `সর্বশেষ অ্যাডমিন অনুমোদন: ${rec.adminApprovedByName}`
                          )}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {(!rec.publishedDates || canEditPublished) && (
                        <button
                          type="button"
                          onClick={() => handleSelectExamKey(rec.examKey)}
                          className="min-h-[34px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] inline-flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#1877F2]" />
                          {tx(language, 'Edit Dates', 'তারিখ সম্পাদনা')}
                        </button>
                      )}

                      {/* Stage 1: Headteacher sole initial approval */}
                      {rec.status === 'pending_headteacher' && isHeadteacherRole && (
                        <>
                          <button
                            type="button"
                            disabled={isBusyRow}
                            onClick={() => void handleQuickApproveInitial(rec)}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {tx(language, 'Approve & Publish', 'অনুমোদন ও প্রকাশ')}
                          </button>
                          <button
                            type="button"
                            disabled={isBusyRow}
                            onClick={() => void handleQuickReject(rec)}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            {tx(language, 'Reject', 'বাতিল')}
                          </button>
                        </>
                      )}

                      {/* Stage 2: Strict Admin only approval for post-publish changes */}
                      {rec.status === 'pending_admin' && isStrictAdminRole && (
                        <>
                          <button
                            type="button"
                            disabled={isBusyRow}
                            onClick={() => void handleQuickApproveAdmin(rec)}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {tx(language, 'Approve Changes', 'পরিবর্তন অনুমোদন')}
                          </button>
                          <button
                            type="button"
                            disabled={isBusyRow}
                            onClick={() => void handleQuickReject(rec)}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            {tx(language, 'Decline', 'প্রত্যাখ্যান')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Stage 2 Comparison Table when pending Admin approval */}
                  {rec.status === 'pending_admin' && rec.publishedDates && rec.pendingDates ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 overflow-x-auto">
                      <p className="text-[11px] font-extrabold text-rose-800 mb-2">
                        {tx(
                          language,
                          'Previous Live Dates vs. Requested New Dates (Awaiting Admin Approval):',
                          'পূর্বের প্রকাশিত তারিখ বনাম প্রস্তাবিত নতুন তারিখ (অ্যাডমিনের অনুমোদনের অপেক্ষায়):'
                        )}
                      </p>
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="text-left text-[11px] text-[#65676B] border-b border-rose-200">
                            <th className="py-1.5 pr-3">{tx(language, 'Stage', 'ধাপ')}</th>
                            <th className="py-1.5 px-3">{tx(language, 'Previous (Live)', 'পূর্বের তারিখ (লাইভ)')}</th>
                            <th className="py-1.5 pl-3">{tx(language, 'Requested New Date', 'প্রস্তাবিত নতুন তারিখ')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-rose-100">
                          {EXAM_SCHEDULE_DATE_FIELDS.map((f) => {
                            const oldVal = rec.publishedDates?.[f.key] || '—';
                            const newVal = rec.pendingDates?.[f.key] || '—';
                            const changed = oldVal !== newVal;
                            return (
                              <tr key={f.key} className={changed ? 'bg-amber-50/90 font-bold' : ''}>
                                <td className="py-1.5 pr-3 text-[#050505]">
                                  {language === 'bn' ? f.labelBn : f.labelEn}
                                </td>
                                <td className="py-1.5 px-3 font-mono-num text-[#65676B]">
                                  {formatDateDMY(oldVal, language)}
                                </td>
                                <td
                                  className={`py-1.5 pl-3 font-mono-num ${
                                    changed ? 'text-rose-700 font-extrabold' : 'text-[#050505]'
                                  }`}
                                >
                                  {formatDateDMY(newVal, language)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    activeDates && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {EXAM_SCHEDULE_DATE_FIELDS.map((f) => (
                          <div
                            key={f.key}
                            className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2"
                          >
                            <p className="text-[10px] font-semibold text-[#65676B]">
                              {language === 'bn' ? f.labelBn : f.labelEn}
                            </p>
                            <p className="text-xs font-extrabold font-mono-num text-[#050505] mt-0.5">
                              {formatDateDMY(activeDates[f.key], language)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
