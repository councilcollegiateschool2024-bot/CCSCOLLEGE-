import React from 'react';
import { CalendarDays, CalendarOff, ChevronRight } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { getSchoolHolidayInfoForDate } from '../lib/governmentHolidays';
import { formatDateDMY, getTodayISO } from '../lib/utils';

interface TodayHolidayBannerProps {
  onOpenHolidayList?: () => void;
  compact?: boolean;
}

export const TodayHolidayBanner: React.FC<TodayHolidayBannerProps> = ({
  onOpenHolidayList,
  compact = false,
}) => {
  const { language, settings } = useSchool();
  const todayISO = getTodayISO();
  const holidayInfo = getSchoolHolidayInfoForDate(todayISO, settings);

  if (!holidayInfo.isHoliday) return null;

  const displayTitle =
    language === 'bn' ? holidayInfo.holidayTitleBn : holidayInfo.holidayTitle;
  const isRange =
    Boolean(holidayInfo.startDate && holidayInfo.endDate) &&
    holidayInfo.startDate !== holidayInfo.endDate;

  return (
    <div
      role="status"
      className={`rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-teal-50/80 to-amber-50/70 shadow-[0_1px_2px_rgba(0,0,0,0.06)] ${
        compact ? 'px-3.5 py-3' : 'px-4 py-3.5'
      } flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
          <CalendarOff className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm sm:text-[15px] font-extrabold text-emerald-950 leading-snug">
            {tx(language, 'Holiday:', 'ছুটির দিন:')} {displayTitle}
          </p>
          <p className="text-xs font-medium text-emerald-900/85 mt-0.5 leading-relaxed">
            {isRange && holidayInfo.startDate && holidayInfo.endDate
              ? `${formatDateDMY(holidayInfo.startDate, language)} – ${formatDateDMY(
                  holidayInfo.endDate,
                  language
                )} · `
              : `${formatDateDMY(todayISO, language)} · `}
            {tx(
              language,
              'Auto-absence marking & daily attendance cutoff are suspended today for students and teachers.',
              'আজ শিক্ষার্থী ও শিক্ষকদের জন্য স্বয়ংক্রিয় অনুপস্থিতি এবং দৈনিক কাট-অফ স্থগিত রয়েছে।'
            )}
          </p>
          {holidayInfo.holidayNote && (
            <p className="text-[11px] font-semibold text-emerald-800/80 mt-0.5">
              {holidayInfo.holidayNote}
            </p>
          )}
        </div>
      </div>

      {onOpenHolidayList && (
        <button
          type="button"
          onClick={onOpenHolidayList}
          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-xs font-bold text-emerald-900 inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center transition-colors"
        >
          <CalendarDays className="w-3.5 h-3.5 text-emerald-700" />
          <span>{tx(language, 'Holiday List', 'ছুটির তালিকা')}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
