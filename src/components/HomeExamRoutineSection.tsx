import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Download,
  Eye,
  FileBadge,
  GraduationCap,
  Users,
} from 'lucide-react';
import { UniversalDocumentPreviewModal } from './UniversalDocumentPreviewModal';
import { useSchool } from '../context/SchoolContext';
import {
  downloadStudentsCopyA4Pdf,
  downloadTeachersCopyA4Pdf,
  formatCompactDateDMY,
  formatExamTimeRange,
  getDayNameFromISO,
  localizeCompactClassName,
  localizeDayName,
  localizeMasterExamTitle,
  localizeShortDayName,
  renderStudentsCopyToPngDataUrl,
  renderTeachersCopyToPngDataUrl,
  sortRoutineRows,
} from '../lib/examRoutineUtils';
import { localizeClassName, tx } from '../lib/i18n';
import { formatDateDMY } from '../lib/utils';
import { CLASS_LIST, OFFICIAL_EXAMINATIONS, type MasterExamRoutineRecord } from '../types';

interface HomeExamRoutineSectionProps {
  onOpenRoutine?: () => void;
  onOpenAdmitCard?: () => void;
}

export const HomeExamRoutineSection: React.FC<HomeExamRoutineSectionProps> = ({
  onOpenRoutine,
  onOpenAdmitCard,
}) => {
  const {
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    linkedStudent,
    examRoutineSheets,
  } = useSchool();

  const isStudent = effectiveRole === 'student';
  const session = settings.academicSession || '2026';

  const publishedSheets = useMemo(() => {
    const orderMap = new Map<string, number>(OFFICIAL_EXAMINATIONS.map((e, i) => [e.key, i]));
    return examRoutineSheets
      .filter((s) => s.status === 'published' && Array.isArray(s.rows) && s.rows.length > 0)
      .sort((a, b) => {
        if (a.session === session && b.session !== session) return -1;
        if (b.session === session && a.session !== session) return 1;
        const at = a.headteacherApprovedAt || '';
        const bt = b.headteacherApprovedAt || '';
        if (at !== bt) return bt.localeCompare(at);
        return (orderMap.get(a.examKey) ?? 99) - (orderMap.get(b.examKey) ?? 99);
      });
  }, [examRoutineSheets, session]);

  const [selectedSheetId, setSelectedSheetId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'teachers' | 'students'>(
    isStudent ? 'students' : 'teachers'
  );
  const [selectedClass, setSelectedClass] = useState<string>(linkedStudent?.className || 'Play');
  const [downloading, setDownloading] = useState(false);
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    filename: string;
    loading: boolean;
  }>({
    open: false,
    title: '',
    subtitle: '',
    imageDataUrl: null,
    filename: 'exam_routine.png',
    loading: false,
  });

  const activeSheet: MasterExamRoutineRecord | null = useMemo(() => {
    if (publishedSheets.length === 0) return null;
    return publishedSheets.find((s) => s.id === selectedSheetId) || publishedSheets[0];
  }, [publishedSheets, selectedSheetId]);

  const effectiveClass = isStudent
    ? linkedStudent?.className || 'Play'
    : selectedClass;

  const sortedRows = useMemo(
    () => (activeSheet ? sortRoutineRows(activeSheet.rows) : []),
    [activeSheet]
  );

  if (!activeSheet) {
    return null;
  }

  const examTitle = localizeMasterExamTitle(
    activeSheet.examKey,
    activeSheet.examName,
    activeSheet.session,
    language
  );
  const timeRange = formatExamTimeRange(activeSheet.startTime, activeSheet.endTime, language);

  const handleDownloadTeachers = async () => {
    setDownloading(true);
    try {
      await downloadTeachersCopyA4Pdf({
        sheet: activeSheet,
        settings,
        schoolLogoUrl,
        language,
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadStudents = async () => {
    setDownloading(true);
    try {
      await downloadStudentsCopyA4Pdf({
        sheet: activeSheet,
        className: effectiveClass,
        settings,
        schoolLogoUrl,
        language,
      });
    } finally {
      setDownloading(false);
    }
  };

  const handlePreviewCopy = async () => {
    const isStudentCopy = isStudent || viewMode === 'students';
    const safeSlug = activeSheet.examName.replace(/[^a-zA-Z0-9]+/g, '_');
    const filename = isStudentCopy
      ? `CCSC_Students_Copy_${safeSlug}.png`
      : `CCSC_Teachers_Copy_${safeSlug}.png`;
    setPreviewState({
      open: true,
      title: isStudentCopy
        ? tx(language, "Student's Copy (All Classes)", 'শিক্ষার্থীর কপি (সকল শ্রেণি)')
        : tx(language, "Teacher's Copy (All Classes)", 'শিক্ষকের কপি (সকল শ্রেণি)'),
      subtitle: `${examTitle} · ${timeRange}`,
      imageDataUrl: null,
      filename,
      loading: true,
    });
    try {
      const dataUrl = isStudentCopy
        ? await renderStudentsCopyToPngDataUrl({
            sheet: activeSheet,
            className: effectiveClass,
            settings,
            schoolLogoUrl,
            language,
          })
        : await renderTeachersCopyToPngDataUrl({
            sheet: activeSheet,
            settings,
            schoolLogoUrl,
            language,
          });
      setPreviewState((prev) => ({ ...prev, imageDataUrl: dataUrl, loading: false }));
    } catch {
      setPreviewState((prev) => ({ ...prev, loading: false }));
    }
  };

  return (
    <section className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#E4E6EB] bg-[#FAFBFD] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#0B3B8C] flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505] leading-snug">
                {tx(language, 'Official Examination Routine', 'অফিসিয়াল পরীক্ষার রুটিন')}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3" />
                {tx(language, 'Approved', 'অনুমোদিত')}
              </span>
            </div>
            <p className="text-[11px] text-[#65676B]">
              {examTitle} · {tx(language, 'Time:', 'সময়:')} {timeRange}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {publishedSheets.length > 1 && (
            <select
              value={activeSheet.id}
              onChange={(e) => setSelectedSheetId(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-[#F0F2F5] text-xs font-bold text-[#050505]"
            >
              {publishedSheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {localizeMasterExamTitle(s.examKey, s.examName, s.session, language)}
                </option>
              ))}
            </select>
          )}
          {onOpenRoutine && (
            <button
              type="button"
              onClick={onOpenRoutine}
              className="text-xs font-bold text-[#1877F2] hover:underline shrink-0"
            >
              {tx(language, 'Full View', 'সম্পূর্ণ দেখুন')}
            </button>
          )}
        </div>
      </div>

      {/* Controls Bar */}
      <div className="px-4 py-2.5 border-b border-[#E4E6EB] bg-white flex flex-wrap items-center justify-between gap-2">
        {isStudent ? (
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B3B8C]">
            <GraduationCap className="w-4 h-4" />
            <span>
              {tx(language, "Student's Copy", 'শিক্ষার্থীর কপি')} —{' '}
              {localizeClassName(effectiveClass, language)}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setViewMode('teachers')}
              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'teachers'
                  ? 'bg-[#0B3B8C] text-white'
                  : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {tx(language, "Teacher's Copy (All Classes)", 'শিক্ষকের কপি (সকল শ্রেণি)')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('students')}
              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'students'
                  ? 'bg-[#0B3B8C] text-white'
                  : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              {tx(language, "Student's Copy", 'শিক্ষার্থীর কপি')}
            </button>
            {viewMode === 'students' && (
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#E7F3FF] text-[#0B3B8C] text-xs font-bold"
              >
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {localizeClassName(cls, language)}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => void handlePreviewCopy()}
            className="h-8 px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() =>
              void (isStudent || viewMode === 'students'
                ? handleDownloadStudents()
                : handleDownloadTeachers())
            }
            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            {tx(language, 'A4 PDF', 'A4 পিডিএফ')}
          </button>
          {onOpenAdmitCard && (
            <button
              type="button"
              onClick={onOpenAdmitCard}
              className="h-8 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <FileBadge className="w-3.5 h-3.5" />
              {tx(language, 'Admit Card', 'প্রবেশপত্র')}
            </button>
          )}
        </div>
      </div>

      {/* Unified Compact Full-Width 9-Column Table (All 7 Classes Visible Together) */}
      <div className="p-2 sm:p-4 space-y-2">
        <div className="w-full rounded-lg border border-[#CED0D4] overflow-hidden bg-white">
          <table className="w-full table-fixed border-collapse text-[9px] sm:text-xs">
            <colgroup>
              <col className="w-[13%]" />
              <col className="w-[10%]" />
              {CLASS_LIST.map((cls) => (
                <col key={cls} className="w-[11%]" />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-[#E7F3FF] text-[#0B3B8C] font-bold">
                <th className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center leading-tight">
                  {tx(language, 'Date', 'তারিখ')}
                </th>
                <th className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center leading-tight">
                  {tx(language, 'Day', 'বার')}
                </th>
                {CLASS_LIST.map((cls) => {
                  const isHighlighted =
                    (isStudent || viewMode === 'students') && cls === effectiveClass;
                  return (
                    <th
                      key={cls}
                      className={`border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center leading-tight break-words ${
                        isHighlighted ? 'bg-[#BFDBFE] text-[#0B3B8C]' : ''
                      }`}
                    >
                      <span className="sm:hidden">
                        {localizeCompactClassName(cls, language)}
                      </span>
                      <span className="hidden sm:inline">
                        {localizeClassName(cls, language)}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row, rIdx) => {
                const dayEn = row.dayName || getDayNameFromISO(row.examDate).en;
                return (
                  <tr key={row.id} className={rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}>
                    <td className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center font-mono-num font-bold text-[#0B3B8C] leading-tight break-words">
                      <span className="sm:hidden">
                        {formatCompactDateDMY(row.examDate, language)}
                      </span>
                      <span className="hidden sm:inline">
                        {formatDateDMY(row.examDate, language)}
                      </span>
                    </td>
                    <td className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center font-semibold text-[#050505] leading-tight break-words">
                      <span className="sm:hidden">
                        {localizeShortDayName(dayEn, language)}
                      </span>
                      <span className="hidden sm:inline">
                        {localizeDayName(dayEn, language)}
                      </span>
                    </td>
                    {CLASS_LIST.map((cls) => {
                      const sub = String(row.subjects?.[cls] || '').trim();
                      const isHighlighted =
                        (isStudent || viewMode === 'students') && cls === effectiveClass;
                      return (
                        <td
                          key={cls}
                          className={`border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center align-middle leading-tight break-words ${
                            isHighlighted
                              ? rIdx % 2 === 0
                                ? 'bg-[#EFF6FF]'
                                : 'bg-[#E0ECFF]'
                              : ''
                          }`}
                        >
                          {sub ? (
                            <span className="font-semibold text-[#050505] break-words">
                              {sub}
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center justify-center text-rose-600 font-bold text-[10px] sm:text-xs"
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
        <p className="text-[10px] sm:text-[11px] text-[#65676B]">
          {tx(
            language,
            'Note: ✕ indicates No Exam scheduled for that class on the given date.',
            'বিঃদ্রঃ ✕ চিহ্নিত শ্রেণির উক্ত তারিখে কোনো পরীক্ষা নেই।'
          )}
        </p>
      </div>

      <UniversalDocumentPreviewModal
        open={previewState.open}
        title={previewState.title}
        subtitle={previewState.subtitle}
        imageDataUrl={previewState.imageDataUrl}
        filename={previewState.filename}
        loading={previewState.loading}
        onDownloadPdf={() =>
          void (isStudent || viewMode === 'students'
            ? handleDownloadStudents()
            : handleDownloadTeachers())
        }
        downloadPdfLabel={tx(language, 'Download A4 PDF', 'A4 পিডিএফ ডাউনলোড')}
        onClose={() => setPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </section>
  );
};
