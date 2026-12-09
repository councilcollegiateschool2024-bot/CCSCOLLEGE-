import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  downloadMasterRoutineA4Pdf,
  downloadStudentsCopyA4Pdf,
  extractClassRoutineEntries,
  formatExamTimeRange,
  formatStudentRoutineSubjectLabel,
  getDayNameFromISO,
  getPublishedSheetSortKey,
  localizeDayName,
  localizeMasterExamTitle,
  sortRoutineRows,
} from '../lib/examRoutineUtils';
import { localizeClassName, tx } from '../lib/i18n';
import { formatDateDMY, getTodayISO } from '../lib/utils';
import { CLASS_LIST, OFFICIAL_EXAMINATIONS, type MasterExamRoutineRecord } from '../types';
import { NoticePostLikeBar } from './NoticePostLikeBar';

function extractPublishedDateISO(sheet: MasterExamRoutineRecord): string {
  const latestIso = getPublishedSheetSortKey(sheet);
  if (latestIso && latestIso.length >= 10) {
    const parsed = new Date(latestIso);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return latestIso.slice(0, 10);
  }
  return getTodayISO();
}

interface PublishedExamRoutinePostCardProps {
  sheet: MasterExamRoutineRecord;
}

export const PublishedExamRoutinePostCard: React.FC<PublishedExamRoutinePostCardProps> = ({
  sheet,
}) => {
  const {
    effectiveRole,
    language,
    settings,
    markSystem,
    schoolLogoUrl,
    linkedStudent,
    pushToast,
  } = useSchool();

  const isStudentOrGuardian =
    effectiveRole === 'student' || String(effectiveRole) === 'guardian';
  const [downloading, setDownloading] = useState(false);

  const studentClass = linkedStudent?.className || 'Play';

  const sortedRows = useMemo(() => sortRoutineRows(sheet.rows || []), [sheet]);

  const studentClassEntries = useMemo(
    () =>
      isStudentOrGuardian ? extractClassRoutineEntries(sheet, studentClass, markSystem) : [],
    [sheet, isStudentOrGuardian, studentClass, markSystem]
  );

  const examTitle = localizeMasterExamTitle(
    sheet.examKey,
    sheet.examName,
    sheet.session,
    language
  );
  const publishedDateDisplay = formatDateDMY(extractPublishedDateISO(sheet), language);

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const outcome = isStudentOrGuardian
        ? await downloadStudentsCopyA4Pdf({
            sheet,
            className: studentClass,
            markSystem,
            settings,
            schoolLogoUrl,
            language,
          })
        : await downloadMasterRoutineA4Pdf({
            sheet,
            settings,
            schoolLogoUrl,
            language,
          });

      if (outcome === 'shared') {
        pushToast(
          'success',
          tx(
            language,
            'Routine PDF saved & ready to open/share ✓',
            'রুটিন PDF সংরক্ষিত ও শেয়ারের জন্য প্রস্তুত ✓'
          )
        );
      } else if (outcome === 'downloaded') {
        pushToast(
          'success',
          tx(language, 'Routine PDF downloaded ✓', 'রুটিন PDF ডাউনলোড হয়েছে ✓')
        );
      }
    } catch {
      pushToast(
        'error',
        tx(language, 'Could not download Routine PDF.', 'রুটিন PDF ডাউনলোড করা যায়নি।')
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <article className="bg-white rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-[#0B3B8C]/15 overflow-hidden">
      {/* Minimal Card Header: Exam Name, Published Date, and ONE compact Download PDF button */}
      <div className="px-4 py-3 bg-[#0B3B8C] text-white flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-extrabold text-white leading-snug truncate">
            {examTitle}
          </h3>
          <p className="text-[11px] sm:text-xs font-medium text-white/85 font-mono-num mt-0.5">
            {tx(language, 'Published:', 'প্রকাশিত:')} {publishedDateDisplay}
          </p>
        </div>

        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleDownloadPdf()}
          className="h-8 sm:h-9 px-3 rounded-lg bg-white hover:bg-[#F0F6FF] disabled:opacity-60 text-[#0B3B8C] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors shrink-0 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>
            {downloading
              ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
              : tx(language, 'Download PDF', 'ডাউনলোড PDF')}
          </span>
        </button>
      </div>

      {/* Routine Table Directly Below Header */}
      <div className="p-2.5 sm:p-3.5">
        {isStudentOrGuardian ? (
          <div className="w-full overflow-x-auto rounded-lg border border-[#CED0D4] bg-white">
            <table className="w-full min-w-[520px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#E7F3FF] text-[#0B3B8C] font-bold">
                  <th className="border border-[#CED0D4] px-3 py-2 text-center whitespace-nowrap">
                    {tx(language, 'Date', 'তারিখ')}
                  </th>
                  <th className="border border-[#CED0D4] px-3 py-2 text-center whitespace-nowrap">
                    {tx(language, 'Day', 'বার')}
                  </th>
                  <th className="border border-[#CED0D4] px-3 py-2 text-left whitespace-nowrap">
                    {tx(language, 'Subject', 'বিষয়')}
                  </th>
                  <th className="border border-[#CED0D4] px-3 py-2 text-center whitespace-nowrap">
                    {tx(language, 'Time', 'সময়')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {studentClassEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="border border-[#CED0D4] px-3 py-5 text-center text-xs font-semibold text-[#65676B]"
                    >
                      {tx(
                        language,
                        `No exam dates scheduled for Class ${studentClass}.`,
                        `${localizeClassName(studentClass, 'bn')} শ্রেণির জন্য কোনো পরীক্ষার তারিখ নেই।`
                      )}
                    </td>
                  </tr>
                ) : (
                  studentClassEntries.map((entry, rIdx) => {
                    const dayEn = entry.dayName || getDayNameFromISO(entry.examDate).en;
                    const entryTime = formatExamTimeRange(
                      entry.startTime || sheet.startTime,
                      entry.endTime || sheet.endTime,
                      language
                    ).replace(/\s*–\s*/g, ' - ');
                    return (
                      <tr key={entry.id} className={rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}>
                        <td className="border border-[#CED0D4] px-3 py-2 text-center font-mono-num font-bold text-[#0B3B8C] whitespace-nowrap">
                          {formatDateDMY(entry.examDate, language)}
                        </td>
                        <td className="border border-[#CED0D4] px-3 py-2 text-center font-semibold text-[#050505] whitespace-nowrap">
                          {localizeDayName(dayEn, language)}
                        </td>
                        <td className="border border-[#CED0D4] px-3 py-2 text-left font-bold text-[#050505] whitespace-nowrap">
                          {formatStudentRoutineSubjectLabel(entry)}
                        </td>
                        <td className="border border-[#CED0D4] px-3 py-2 text-center font-mono-num font-semibold text-[#374151] whitespace-nowrap">
                          {entryTime}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="w-full overflow-x-auto rounded-lg border border-[#CED0D4] bg-white">
            <table className="w-full min-w-[650px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#E7F3FF] text-[#0B3B8C] font-bold">
                  <th className="border border-[#CED0D4] px-2.5 py-2 text-center whitespace-nowrap">
                    {tx(language, 'Date', 'তারিখ')}
                  </th>
                  <th className="border border-[#CED0D4] px-2.5 py-2 text-center whitespace-nowrap">
                    {tx(language, 'Day', 'বার')}
                  </th>
                  {CLASS_LIST.map((cls) => (
                    <th
                      key={cls}
                      className="border border-[#CED0D4] px-2.5 py-2 text-center whitespace-nowrap"
                    >
                      {localizeClassName(cls, language)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row, rIdx) => {
                  const dayEn = row.dayName || getDayNameFromISO(row.examDate).en;
                  return (
                    <tr key={row.id} className={rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}>
                      <td className="border border-[#CED0D4] px-2.5 py-2 text-center font-mono-num font-bold text-[#0B3B8C] whitespace-nowrap">
                        {formatDateDMY(row.examDate, language)}
                      </td>
                      <td className="border border-[#CED0D4] px-2.5 py-2 text-center font-semibold text-[#050505] whitespace-nowrap">
                        {localizeDayName(dayEn, language)}
                      </td>
                      {CLASS_LIST.map((cls) => {
                        const sub = String(row.subjects?.[cls] || '').trim();
                        return (
                          <td
                            key={cls}
                            className="border border-[#CED0D4] px-2.5 py-2 text-center align-middle whitespace-nowrap"
                          >
                            {sub ? (
                              <span className="font-semibold text-[#050505] whitespace-nowrap">
                                {sub}
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center justify-center text-rose-600 font-bold text-xs"
                                title={tx(language, 'No Exam', 'কোনো পরীক্ষা নেই')}
                              >
                                ✕
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Facebook-style Like Bar */}
      <NoticePostLikeBar
        postType="exam_routine"
        postId={sheet.id}
        likedBy={sheet.likedBy}
        likesCount={sheet.likesCount}
      />
    </article>
  );
};

export const HomeExamRoutineSection: React.FC = () => {
  const { examRoutineSheets } = useSchool();

  const latestSheet: MasterExamRoutineRecord | null = useMemo(() => {
    const orderMap = new Map<string, number>(OFFICIAL_EXAMINATIONS.map((e, i) => [e.key, i]));
    const published = examRoutineSheets
      .filter((s) => s.status === 'published' && Array.isArray(s.rows) && s.rows.length > 0)
      .sort((a, b) => {
        const at = getPublishedSheetSortKey(a);
        const bt = getPublishedSheetSortKey(b);
        if (at !== bt) return bt.localeCompare(at);
        return (orderMap.get(b.examKey) ?? -1) - (orderMap.get(a.examKey) ?? -1);
      });
    return published[0] || null;
  }, [examRoutineSheets]);

  if (!latestSheet) {
    return null;
  }

  return <PublishedExamRoutinePostCard sheet={latestSheet} />;
};
