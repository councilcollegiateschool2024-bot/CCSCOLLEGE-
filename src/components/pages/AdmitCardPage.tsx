import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, FileText, Loader2, User } from 'lucide-react';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { useSchool } from '../../context/SchoolContext';
import {
  renderAdmitCardToPngDataUrl,
} from '../../lib/documentExport';
import {
  downloadPDF,
  downloadUniversalDataUrl,
} from '../../lib/universalDownload';
import { buildAdmitCardPrintUrl } from '../../lib/printDocRoute';
import {
  extractClassRoutineEntries,
  formatExamTimeRange,
  getDayNameFromISO,
  localizeDayName,
  localizeMasterExamTitle,
} from '../../lib/examRoutineUtils';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  formatDateDMY,
  formatSubjectLabel,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
} from '../../lib/utils';
import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  type MasterExamRoutineRecord,
  type StudentRecord,
} from '../../types';

export const AdmitCardPage: React.FC = () => {
  const {
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    students,
    linkedStudents,
    linkedStudent,
    examRoutines,
    examRoutineSheets,
    pushToast,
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

  const [selectedClass, setSelectedClass] = useState<string>(linkedStudent?.className || 'Five');
  const [selectedSheetId, setSelectedSheetId] = useState<string>('');
  const [customExamName, setCustomExamName] = useState<string>(`Annual Examination ${session}`);
  const [downloadingStudentId, setDownloadingStudentId] = useState<string>('');
  const [downloadingBatchPdf, setDownloadingBatchPdf] = useState(false);
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    filename: string;
    externalPrintUrl?: string;
    loading: boolean;
  }>({
    open: false,
    title: '',
    subtitle: '',
    imageDataUrl: null,
    filename: 'admit_card.png',
    externalPrintUrl: undefined,
    loading: false,
  });

  const activeClass = isStudent ? linkedStudent?.className || selectedClass : selectedClass;

  const activeSheet: MasterExamRoutineRecord | null = useMemo(() => {
    if (publishedSheets.length === 0) return null;
    if (selectedSheetId === '__custom__') return null;
    return publishedSheets.find((s) => s.id === selectedSheetId) || publishedSheets[0];
  }, [publishedSheets, selectedSheetId]);

  const displayExamName = activeSheet
    ? localizeMasterExamTitle(
        activeSheet.examKey,
        activeSheet.examName,
        activeSheet.session,
        language
      )
    : customExamName;

  const classStudents = useMemo(() => {
    if (isStudent) return linkedStudents;
    return students
      .filter((s) => s.className === activeClass)
      .sort((a, b) => Number(a.rollNumber) - Number(b.rollNumber));
  }, [activeClass, isStudent, linkedStudents, students]);

  // Automatically pull class-specific approved routine (strictly excluding ❌ days)
  const approvedClassRoutineEntries = useMemo(
    () => extractClassRoutineEntries(activeSheet, activeClass),
    [activeClass, activeSheet]
  );

  // Legacy fallback only when no approved Master Exam Routine is active
  const legacyClassRoutines = useMemo(
    () =>
      examRoutines
        .filter((r) => r.className === activeClass)
        .sort((a, b) => a.examDate.localeCompare(b.examDate)),
    [activeClass, examRoutines]
  );

  const admitRoutineRows = useMemo(() => {
    if (activeSheet) {
      return approvedClassRoutineEntries.map((e) => ({
        id: e.id,
        examDate: e.examDate,
        dayName: e.dayName,
        timeLabel: formatExamTimeRange(e.startTime, e.endTime, language),
        subjectLabel: e.subjectCode ? `${e.subjectCode} - ${e.subject}` : e.subject,
      }));
    }
    return legacyClassRoutines.map((r) => ({
      id: r.id,
      examDate: r.examDate,
      dayName: getDayNameFromISO(r.examDate).en,
      timeLabel: formatExamTimeRange(r.startTime, r.endTime, language),
      subjectLabel: formatSubjectLabel(r.subject, r.subjectCode),
    }));
  }, [activeSheet, approvedClassRoutineEntries, language, legacyClassRoutines]);

  // Pair students 2-per-page for clean printing
  const studentPairs = useMemo(() => {
    const pairs: StudentRecord[][] = [];
    for (let i = 0; i < classStudents.length; i += 2) {
      pairs.push(classStudents.slice(i, i + 2));
    }
    return pairs;
  }, [classStudents]);

  const buildAdmitFilename = (student: StudentRecord) =>
    `CCS_Admit_Card_${student.fullName}_${student.className}_Roll_${student.rollNumber}.png`.replace(
      /[^a-zA-Z0-9._-]+/g,
      '_'
    );

  const handlePreviewAdmitCard = async (student: StudentRecord) => {
    const filename = buildAdmitFilename(student);
    const externalPrintUrl = buildAdmitCardPrintUrl({
      student,
      examName: displayExamName,
      routineRows: admitRoutineRows,
      settings,
      language,
    });
    setPreviewState({
      open: true,
      title: `${tx(language, 'Admit Card', 'প্রবেশপত্র')} — ${
        language === 'bn' ? student.fullNameBn || student.fullName : student.fullName
      }`,
      subtitle: `${displayExamName} · ${localizeClassName(student.className, language)} · ${tx(
        language,
        'Roll',
        'রোল'
      )} ${fmtDigits(student.rollNumber, language)}`,
      imageDataUrl: null,
      filename,
      externalPrintUrl,
      loading: true,
    });
    try {
      const dataUrl = await renderAdmitCardToPngDataUrl({
        student,
        examName: displayExamName,
        routineRows: admitRoutineRows,
        settings,
        schoolLogoUrl,
        language,
        localizeDayNameFn: localizeDayName,
      });
      setPreviewState((prev) => ({ ...prev, imageDataUrl: dataUrl, loading: false }));
    } catch {
      setPreviewState((prev) => ({ ...prev, loading: false }));
      pushToast(
        'error',
        tx(language, 'Could not render Admit Card preview', 'প্রবেশপত্রের প্রিভিউ তৈরি করা যায়নি')
      );
    }
  };

  const handleDownloadAdmitCard = async (student: StudentRecord) => {
    setDownloadingStudentId(student.id);
    try {
      const dataUrl = await renderAdmitCardToPngDataUrl({
        student,
        examName: displayExamName,
        routineRows: admitRoutineRows,
        settings,
        schoolLogoUrl,
        language,
        localizeDayNameFn: localizeDayName,
      });
      if (dataUrl) {
        const outcome = await downloadUniversalDataUrl(
          dataUrl,
          buildAdmitFilename(student),
          'image/png'
        );
        if (outcome !== 'cancelled') {
          pushToast(
            'success',
            tx(language, 'Admit Card PNG downloaded', 'প্রবেশপত্রের ছবি (PNG) ডাউনলোড হয়েছে')
          );
        }
      }
    } finally {
      setDownloadingStudentId('');
    }
  };

  const handleDownloadAdmitCardPdf = async (student: StudentRecord) => {
    setDownloadingStudentId(student.id);
    try {
      const dataUrl = await renderAdmitCardToPngDataUrl({
        student,
        examName: displayExamName,
        routineRows: admitRoutineRows,
        settings,
        schoolLogoUrl,
        language,
        localizeDayNameFn: localizeDayName,
      });
      if (dataUrl) {
        const pdfName = buildAdmitFilename(student).replace(/\.png$/i, '.pdf');
        const externalPrintUrl = buildAdmitCardPrintUrl({
          student,
          examName: displayExamName,
          routineRows: admitRoutineRows,
          settings,
          language,
        });
        const outcome = await downloadPDF(
          { imageDataUrl: dataUrl, orientation: 'portrait' },
          pdfName,
          { dialogTitle: 'Open or Save Admit Card PDF', externalPrintUrl }
        );
        if (outcome !== 'cancelled') {
          pushToast(
            'success',
            tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
          );
        }
      }
    } catch {
      pushToast(
        'error',
        tx(language, 'Could not generate Admit Card PDF', 'প্রবেশপত্রের PDF তৈরি করা যায়নি')
      );
    } finally {
      setDownloadingStudentId('');
    }
  };

  return (
    <div className="space-y-4 pb-28">
      {/* Controls (Hidden on Print) */}
      <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          {isStudent ? (
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'My Enrolled Class', 'আমার শ্রেণি')}
              </label>
              <div className="mt-1 h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-bold text-[#050505] flex items-center">
                {localizeClassName(activeClass, language)}
              </div>
            </div>
          ) : (
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Class', 'শ্রেণি')}
              </label>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              >
                {CLASS_LIST.map((c) => (
                  <option key={c} value={c}>
                    {localizeClassName(c, language)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-[#65676B] flex items-center gap-1.5">
              <span>{tx(language, 'Examination & Routine', 'পরীক্ষা ও রুটিন')}</span>
              {activeSheet && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                  <CheckCircle2 className="w-3 h-3" />
                  {tx(language, 'Routine Auto-Attached', 'রুটিন স্বয়ংক্রিয় যুক্ত')}
                </span>
              )}
            </label>
            {publishedSheets.length > 0 ? (
              <select
                value={activeSheet?.id || '__custom__'}
                onChange={(e) => setSelectedSheetId(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              >
                {publishedSheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {localizeMasterExamTitle(s.examKey, s.examName, s.session, language)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={customExamName}
                onChange={(e) => setCustomExamName(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold"
              />
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={classStudents.length === 0 || downloadingBatchPdf}
          onClick={async () => {
            if (downloadingBatchPdf) return;
            const pageNodes = Array.from(
              document.querySelectorAll<HTMLElement>('.admit-pair-page')
            );
            if (pageNodes.length === 0) {
              pushToast(
                'error',
                tx(language, 'No admit cards available to download.', 'ডাউনলোডের জন্য কোনো প্রবেশপত্র নেই।')
              );
              return;
            }
            setDownloadingBatchPdf(true);
            try {
              const safeCls = (activeClass || 'Class').replace(/[^a-zA-Z0-9._-]+/g, '_');
              const filename = isStudent
                ? `Admit_Card_${safeCls}_${(classStudents[0]?.rollNumber || 'Roll').replace(/[^a-zA-Z0-9._-]+/g, '_')}.pdf`
                : `Admit_Cards_Class_${safeCls}.pdf`;
              const firstStudent = classStudents[0];
              const externalPrintUrl = firstStudent
                ? buildAdmitCardPrintUrl({
                    student: firstStudent,
                    examName: displayExamName,
                    routineRows: admitRoutineRows,
                    settings,
                    language,
                  })
                : undefined;
              const outcome = await downloadPDF(
                { elements: pageNodes, orientation: 'portrait', marginMm: 6 },
                filename,
                { dialogTitle: 'Open or Save Admit Card PDF', externalPrintUrl }
              );
              if (outcome !== 'cancelled') {
                pushToast(
                  'success',
                  outcome === 'shared'
                    ? tx(language, 'Admit Card PDF ready to open or save!', 'প্রবেশপত্র PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!')
                    : tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
                );
              }
            } catch (err) {
              const msg =
                err instanceof Error && err.message
                  ? err.message
                  : tx(language, 'Could not generate Admit Card PDF', 'প্রবেশপত্রের PDF তৈরি করা যায়নি');
              pushToast('error', msg);
            } finally {
              setDownloadingBatchPdf(false);
            }
          }}
          className="min-h-[42px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
        >
          {downloadingBatchPdf ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          {downloadingBatchPdf
            ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
            : isStudent
              ? tx(language, 'Download My Admit Card (PDF)', 'আমার প্রবেশপত্র ডাউনলোড (PDF)')
              : tx(
                  language,
                  `Download Admit Cards PDF (${classStudents.length})`,
                  `প্রবেশপত্র PDF ডাউনলোড (${fmtDigits(classStudents.length, 'bn')})`
                )}
        </button>
      </div>

      {/* Admit Cards Preview & Print Container */}
      {studentPairs.length === 0 ? (
        <div className="bg-white rounded-2xl p-8 text-center text-sm text-[#65676B]">
          {tx(
            language,
            `No students found in ${activeClass}. Add students first to generate Admit Cards.`,
            `${localizeClassName(activeClass, 'bn')} শ্রেণিতে কোনো শিক্ষার্থী নেই। প্রবেশপত্র তৈরি করতে প্রথমে শিক্ষার্থী যুক্ত করুন।`
          )}
        </div>
      ) : (
        <div className="space-y-6 print-a4-sheet">
          {studentPairs.map((pair, pageIndex) => (
            <div key={pageIndex} className="admit-pair-page space-y-5">
              {pair.map((student) => (
                <div
                  key={student.id}
                  className="admit-card-box bg-white rounded-2xl border-2 border-[#0B3B8C] p-5 shadow-sm print:rounded-none print:shadow-none"
                >
                  {/* School Header */}
                  <div className="flex items-center justify-between gap-3 border-b-2 border-[#0B3B8C] pb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-14 h-14 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                        <img
                          src={schoolLogoUrl}
                          alt={getOfficialPrintableMeta(settings).primaryName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-contain"
                        />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-extrabold text-[#0B3B8C] leading-tight">
                          {getOfficialPrintableMeta(settings).primaryName}
                        </h3>
                        <p className="text-[11px] sm:text-xs font-bold text-[#000000] leading-snug mt-0.5">
                          {getOfficialPrintableMeta(settings).locationLine}
                        </p>
                        <p className="text-[11px] font-mono-num font-bold text-[#000000] leading-snug mt-0.5">
                          {getOfficialPrintableMeta(settings).codesLine}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-block px-3 py-1 rounded-md bg-[#0B3B8C] text-white text-xs font-extrabold tracking-wide">
                        {tx(language, 'ADMIT CARD', 'প্রবেশপত্র')}
                      </span>
                      <p className="text-xs font-extrabold text-[#000000] mt-1">{displayExamName}</p>
                      <div className="no-print mt-1.5 flex items-center justify-end gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => void handlePreviewAdmitCard(student)}
                          className="h-7 px-2.5 rounded-lg bg-[#E7F3FF] hover:bg-[#D5E9FF] text-[#1877F2] text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          {tx(language, 'Preview', 'প্রিভিউ')}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingStudentId === student.id}
                          onClick={() => void handleDownloadAdmitCardPdf(student)}
                          className="h-7 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <FileText className="w-3 h-3" />
                          {tx(language, 'PDF', 'PDF')}
                        </button>
                        <button
                          type="button"
                          disabled={downloadingStudentId === student.id}
                          onClick={() => void handleDownloadAdmitCard(student)}
                          className="h-7 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          {tx(language, 'PNG', 'PNG')}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Student Details + Passport-Style Student Photo (Top-Right) */}
                  <div className="flex items-start justify-between gap-4 py-3 text-xs border-b border-[#000000]">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 flex-1 min-w-0">
                      <div>
                        <span className="font-bold text-[#000000]">
                          {tx(language, 'Student Name:', 'শিক্ষার্থীর নাম:')}
                        </span>
                        <p className="font-extrabold text-[#000000] text-sm leading-snug">
                          {language === 'bn' ? student.fullNameBn || student.fullName : student.fullName}
                        </p>
                      </div>
                      <div>
                        <span className="font-bold text-[#000000]">
                          {tx(language, 'Class Roll:', 'রোল নম্বর:')}
                        </span>
                        <p className="font-extrabold text-[#000000] font-mono-num text-sm">
                          {fmtDigits(student.rollNumber, language)}
                        </p>
                      </div>
                      <div>
                        <span className="font-bold text-[#000000]">
                          {tx(language, 'Class & Section:', 'শ্রেণি ও শাখা:')}
                        </span>
                        <p className="font-extrabold text-[#000000]">
                          {localizeClassName(student.className, language)} ({student.section || 'A'})
                        </p>
                      </div>
                      <div>
                        <span className="font-bold text-[#000000]">
                          {tx(language, 'Guardian:', 'অভিভাবক:')}
                        </span>
                        <p className="font-bold text-[#000000]">{student.guardianName}</p>
                      </div>
                    </div>

                    {/* Passport-Style Student Photo Box */}
                    <div className="w-[76px] h-[94px] rounded-lg border-2 border-[#000000] bg-white p-0.5 overflow-hidden shadow-xs shrink-0 flex items-center justify-center">
                      {student.avatarUrl ? (
                        <img
                          src={student.avatarUrl}
                          alt={student.fullName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-top rounded-[4px]"
                        />
                      ) : (
                        <div className="w-full h-full rounded-[4px] bg-slate-100 flex flex-col items-center justify-center text-[#000000]">
                          <User className="w-6 h-6" />
                          <span className="text-[9.5px] font-bold uppercase tracking-wide mt-0.5">
                            {tx(language, 'Photo', 'ছবি')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Embedded Class-Specific Exam Routine (Excludes ❌ No-Exam Days) */}
                  <div className="py-3">
                    <p className="text-[11.5px] font-extrabold text-[#000000] mb-1.5">
                      {tx(language, 'EXAMINATION ROUTINE', 'পরীক্ষার রুটিন')} (
                      {localizeClassName(activeClass, language)})
                    </p>
                    {admitRoutineRows.length === 0 ? (
                      <p className="text-xs font-semibold text-[#000000]">
                        {tx(
                          language,
                          'Approved Exam Routine for this class will appear here automatically once published by the Headteacher.',
                          'প্রধান শিক্ষক রুটিন অনুমোদন ও প্রকাশ করলে এই শ্রেণির পরীক্ষার সময়সূচি এখানে স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
                        )}
                      </p>
                    ) : (
                      <table className="w-full text-xs border-collapse border border-[#000000]">
                        <thead>
                          <tr className="bg-[#F0F2F5] text-[#000000]">
                            <th className="border border-[#000000] px-2 py-1 text-left font-extrabold">
                              {tx(language, 'Date', 'তারিখ')}
                            </th>
                            <th className="border border-[#000000] px-2 py-1 text-left font-extrabold">
                              {tx(language, 'Day', 'বার')}
                            </th>
                            <th className="border border-[#000000] px-2 py-1 text-left font-extrabold">
                              {tx(language, 'Time', 'সময়')}
                            </th>
                            <th className="border border-[#000000] px-2 py-1 text-left font-extrabold">
                              {tx(language, 'Subject', 'বিষয়')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {admitRoutineRows.map((r) => (
                            <tr key={r.id}>
                              <td className="border border-[#000000] px-2 py-1 font-mono-num font-bold text-[#000000]">
                                {formatDateDMY(r.examDate, language)}
                              </td>
                              <td className="border border-[#000000] px-2 py-1 font-bold text-[#000000]">
                                {localizeDayName(r.dayName, language)}
                              </td>
                              <td className="border border-[#000000] px-2 py-1 font-mono-num font-bold text-[#000000]">
                                {r.timeLabel}
                              </td>
                              <td className="border border-[#000000] px-2 py-1 font-extrabold text-[#000000]">
                                {r.subjectLabel}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  {/* Official Signatures Footer */}
                  <div className="pt-4 flex items-end justify-between gap-4 text-xs">
                    <div className="text-center">
                      <div className="w-32 border-b border-[#000000] h-10" />
                      <p className="mt-1 font-extrabold text-[#000000]">
                        {tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক')}
                      </p>
                    </div>
                    <div className="text-center">
                      <div className="w-40 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                        {settings.headteacherSignature ? (
                          <img
                            src={settings.headteacherSignature}
                            alt={tx(language, 'Headteacher Signature', 'প্রধান শিক্ষকের স্বাক্ষর')}
                            referrerPolicy="no-referrer"
                            className="max-h-9 object-contain"
                          />
                        ) : (
                          <span className="text-[11px] italic font-bold text-[#000000]">
                            {getLocalizedHeadteacherName(settings)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-extrabold text-[#000000]">
                        {tx(language, 'Headteacher', 'প্রধান শিক্ষক')},{' '}
                        {getLocalizedHeadteacherName(settings)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <UniversalDocumentPreviewModal
        open={previewState.open}
        title={previewState.title}
        subtitle={previewState.subtitle}
        imageDataUrl={previewState.imageDataUrl}
        filename={previewState.filename}
        loading={previewState.loading}
        externalPrintUrl={previewState.externalPrintUrl}
        onDownloadPdf={async () => {
          if (!previewState.imageDataUrl) return;
          try {
            const pdfName = previewState.filename.replace(/\.png$/i, '.pdf');
            const outcome = await downloadPDF(
              { imageDataUrl: previewState.imageDataUrl, orientation: 'portrait' },
              pdfName,
              {
                dialogTitle: 'Open or Save Admit Card PDF',
                externalPrintUrl: previewState.externalPrintUrl,
              }
            );
            if (outcome !== 'cancelled') {
              pushToast(
                'success',
                tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!')
              );
            }
          } catch {
            pushToast(
              'error',
              tx(language, 'Could not generate Admit Card PDF', 'প্রবেশপত্রের PDF তৈরি করা যায়নি')
            );
          }
        }}
        onClose={() => setPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
