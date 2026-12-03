import React, { useMemo } from 'react';
import { CalendarDays, CheckCircle2, Clock } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';
import { formatDateDMY } from '../lib/utils';
import {
  EXAM_SCHEDULE_DATE_FIELDS,
  OFFICIAL_EXAMINATIONS,
  type ExamScheduleRecord,
} from '../types';

interface HomeExamScheduleSectionProps {
  onOpenExamSchedule?: () => void;
}

export const HomeExamScheduleSection: React.FC<HomeExamScheduleSectionProps> = ({
  onOpenExamSchedule,
}) => {
  const { effectiveRole, language, settings, examSchedules } = useSchool();
  const session = settings.academicSession || '2026';
  const canManage = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(
    effectiveRole
  );
  const isAdminOrHt = effectiveRole === 'headteacher' || effectiveRole === 'admin';

  // Strictly display ONLY schedules that have officially approved publishedDates
  const publishedSchedules = useMemo(() => {
    const orderMap = new Map<string, number>(OFFICIAL_EXAMINATIONS.map((e, i) => [e.key, i]));
    return examSchedules
      .filter((s): s is ExamScheduleRecord & { publishedDates: NonNullable<ExamScheduleRecord['publishedDates']> } =>
        Boolean(s.publishedDates)
      )
      .sort((a, b) => {
        if (a.session === session && b.session !== session) return -1;
        if (b.session === session && a.session !== session) return 1;
        if (a.session !== b.session) return b.session.localeCompare(a.session);
        return (orderMap.get(a.examKey) ?? 99) - (orderMap.get(b.examKey) ?? 99);
      });
  }, [examSchedules, session]);

  const localizeExamTitle = (rec: ExamScheduleRecord) => {
    const official = OFFICIAL_EXAMINATIONS.find((o) => o.key === rec.examKey);
    if (!official) return rec.examName;
    return language === 'bn'
      ? `${official.nameBn} ${fmtDigits(rec.session, 'bn')}`
      : `${official.nameEn} ${rec.session}`;
  };

  if (publishedSchedules.length === 0) {
    if (!canManage) return null;
    return (
      <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[#050505]">
              {tx(language, 'Examination Schedule', 'পরীক্ষার সময়সূচি')}
            </h2>
            <p className="text-xs text-[#65676B]">
              {tx(
                language,
                `No examination schedule published for ${session} yet.`,
                `${fmtDigits(session, 'bn')} শিক্ষাবর্ষের কোনো পরীক্ষার সময়সূচি এখনো প্রকাশিত হয়নি।`
              )}
            </p>
          </div>
        </div>
        {onOpenExamSchedule && (
          <button
            type="button"
            onClick={onOpenExamSchedule}
            className="min-h-[36px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold shrink-0 transition-colors"
          >
            {tx(language, 'Set Schedule', 'সময়সূচি নির্ধারণ')}
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2 bg-[#FAFBFD]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#050505] leading-snug">
              {tx(language, 'Official Examination Schedule', 'অফিসিয়াল পরীক্ষার সময়সূচি')}
            </h2>
            <p className="text-[11px] text-[#65676B]">
              {tx(language, 'Education Year', 'শিক্ষাবর্ষ')}{' '}
              {fmtDigits(session, language)}
            </p>
          </div>
        </div>
        {onOpenExamSchedule && (
          <button
            type="button"
            onClick={onOpenExamSchedule}
            className="text-xs font-bold text-[#1877F2] hover:underline shrink-0"
          >
            {canManage
              ? tx(language, 'Manage', 'পরিচালনা')
              : tx(language, 'Exam Routine', 'পরীক্ষার রুটিন')}
          </button>
        )}
      </div>

      <div className="divide-y divide-[#E4E6EB]">
        {publishedSchedules.map((rec) => {
          const liveDates = rec.publishedDates;
          return (
            <div key={rec.id} className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold text-[#0B3B8C]">
                  {localizeExamTitle(rec)}
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3 h-3" />
                    {tx(language, 'Official', 'অনুমোদিত')}
                  </span>
                  {isAdminOrHt && rec.status === 'pending_admin' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      <Clock className="w-3 h-3" />
                      {tx(language, 'Edit Pending Admin', 'পরিবর্তন অ্যাডমিন অপেক্ষমাণ')}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {EXAM_SCHEDULE_DATE_FIELDS.map((f) => (
                  <div
                    key={f.key}
                    className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] px-3 py-2"
                  >
                    <p className="text-[11px] font-semibold text-[#65676B] leading-tight">
                      {language === 'bn' ? f.labelBn : f.labelEn}
                    </p>
                    <p className="text-xs sm:text-sm font-extrabold font-mono-num text-[#050505] mt-0.5">
                      {formatDateDMY(liveDates[f.key], language)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
