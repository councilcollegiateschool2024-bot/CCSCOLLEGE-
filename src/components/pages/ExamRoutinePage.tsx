import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  GraduationCap,
  Printer,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { UniversalDocumentPreviewModal } from '../UniversalDocumentPreviewModal';
import { useSchool } from '../../context/SchoolContext';
import {
  buildMasterRoutinePdfFilename,
  buildStudentsCopyPdfFilename,
  createEmptySubjectsMap,
  downloadMasterRoutineA4Pdf,
  downloadStudentsCopyA4Pdf,
  extractClassRoutineEntries,
  formatCompactDateDMY,
  formatExamTimeRange,
  formatStudentRoutineSubjectLabel,
  getClassSubjectChoices,
  getDayNameFromISO,
  getPublishedSheetSortKey,
  localizeCompactClassName,
  localizeDayName,
  localizeMasterExamTitle,
  localizeShortDayName,
  renderStudentsCopyToPngDataUrl,
  renderTeachersCopyToPngDataUrl,
  sortRoutineRows,
} from '../../lib/examRoutineUtils';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  formatDateDMY,
  generateSafeId,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  getTodayISO,
} from '../../lib/utils';
import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  type ExamRoutineDateRow,
  type MasterExamRoutineRecord,
} from '../../types';
import { ExamScheduleManager } from '../ExamScheduleManager';

function suggestNextExamDate(rows: ExamRoutineDateRow[]): string {
  const validDates = rows
    .map((r) => r.examDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (validDates.length === 0) {
    return getTodayISO();
  }
  const last = validDates[validDates.length - 1];
  const [y, m, d] = last.split('-').map(Number);
  const dt = new Date(y, m - 1, d + 1);
  // Skip Friday by default for Bangladesh school calendar
  if (dt.getDay() === 5) dt.setDate(dt.getDate() + 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function normalizeRowSubjects(raw?: Record<string, string>): Record<string, string> {
  const out = createEmptySubjectsMap();
  if (raw) {
    for (const cls of CLASS_LIST) {
      out[cls] = String(raw[cls] || '').trim();
    }
  }
  return out;
}

export const ExamRoutinePage: React.FC = () => {
  const {
    effectiveRole,
    language,
    settings,
    markSystem,
    schoolLogoUrl,
    linkedStudent,
    examRoutineSheets,
    saveExamRoutineSheet,
    approveExamRoutineSheet,
    rejectExamRoutineSheet,
    deleteExamRoutineSheet,
    pushToast,
  } = useSchool();

  const session = settings.academicSession || '2026';
  const isStudent = effectiveRole === 'student' || String(effectiveRole) === 'guardian';
  const canBuild = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(
    effectiveRole
  );
  const canPublish = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const canDelete = canPublish;
  const isHeadteacher = canPublish;

  // ============================================================================
  // STEP-BY-STEP MULTI-ROW EXAM ROUTINE BUILDER STATE
  // ============================================================================
  const [builderExamKey, setBuilderExamKey] = useState<string>(OFFICIAL_EXAMINATIONS[0].key);
  const [builderStartTime, setBuilderStartTime] = useState<string>('10:00');
  const [builderEndTime, setBuilderEndTime] = useState<string>('12:00');

  // Growing accumulated list of saved exam date rows for the selected exam
  const [draftRows, setDraftRows] = useState<ExamRoutineDateRow[]>([]);

  // Active single input row (cleared automatically after each Save so user can add unlimited rows)
  const [entryDate, setEntryDate] = useState<string>(getTodayISO());
  const [entrySubjects, setEntrySubjects] = useState<Record<string, string>>(() =>
    createEmptySubjectsMap()
  );
  const [editingRowId, setEditingRowId] = useState<string | null>(null);

  const [savingEntry, setSavingEntry] = useState(false);
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);
  const [submittingFinal, setSubmittingFinal] = useState(false);

  const hydratedSelectionRef = useRef<string>('');

  const selectedOfficialExam = useMemo(
    () => OFFICIAL_EXAMINATIONS.find((e) => e.key === builderExamKey) || OFFICIAL_EXAMINATIONS[0],
    [builderExamKey]
  );

  const builderExamFullName = `${selectedOfficialExam.nameEn} ${session}`;

  const existingSheetForBuilder = useMemo(
    () =>
      examRoutineSheets.find(
        (s) => s.examKey === builderExamKey && s.session === session
      ) || null,
    [builderExamKey, examRoutineSheets, session]
  );

  // Hydrate draftRows ONLY when switching Exam Name / Session or when an existing sheet first loads
  useEffect(() => {
    const selectionKey = `${builderExamKey}__${session}__${existingSheetForBuilder?.id || 'none'}`;
    if (hydratedSelectionRef.current === selectionKey) {
      return;
    }
    hydratedSelectionRef.current = selectionKey;

    if (existingSheetForBuilder) {
      setBuilderStartTime(existingSheetForBuilder.startTime || '10:00');
      setBuilderEndTime(existingSheetForBuilder.endTime || '12:00');
      const loadedRows = sortRoutineRows(
        (existingSheetForBuilder.rows || []).map((r) => ({
          id: r.id || generateSafeId('rrow'),
          examDate: r.examDate,
          dayName: r.dayName || getDayNameFromISO(r.examDate).en,
          subjects: normalizeRowSubjects(r.subjects),
        }))
      );
      setDraftRows(loadedRows);
      setEditingRowId(null);
      setEntrySubjects(createEmptySubjectsMap());
      setEntryDate(suggestNextExamDate(loadedRows));
    } else {
      setBuilderStartTime('10:00');
      setBuilderEndTime('12:00');
      setDraftRows([]);
      setEditingRowId(null);
      setEntrySubjects(createEmptySubjectsMap());
      setEntryDate(getTodayISO());
    }
  }, [builderExamKey, existingSheetForBuilder, session]);

  // Class-specific subject dropdown lists
  const classSubjectsMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof getClassSubjectChoices>> = {};
    CLASS_LIST.forEach((cls) => {
      map[cls] = getClassSubjectChoices(markSystem, cls);
    });
    return map;
  }, [markSystem]);

  const entryDayEn = useMemo(() => getDayNameFromISO(entryDate).en, [entryDate]);

  const entryHasAnySubject = useMemo(
    () => CLASS_LIST.some((cls) => Boolean(String(entrySubjects[cls] || '').trim())),
    [entrySubjects]
  );

  const resetEntryInput = (nextRows: ExamRoutineDateRow[]) => {
    setEditingRowId(null);
    setEntrySubjects(createEmptySubjectsMap());
    setEntryDate(suggestNextExamDate(nextRows));
  };

  // Append or update a single exam day row into the growing Draft Routine Preview Table
  const handleSaveEntryRow = async () => {
    const cleanDate = String(entryDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      pushToast(
        'error',
        tx(
          language,
          'Please select a valid Exam Date first.',
          'অনুগ্রহ করে প্রথমে সঠিক পরীক্ষার তারিখ নির্বাচন করুন।'
        )
      );
      return;
    }

    if (!entryHasAnySubject) {
      pushToast(
        'error',
        tx(
          language,
          'Please select at least one subject for this date before clicking Save.',
          'সংরক্ষণ করার আগে এই তারিখের জন্য কমপক্ষে একটি শ্রেণির বিষয় নির্বাচন করুন।'
        )
      );
      return;
    }

    // Prevent accidental overwrite of a different existing date row
    const duplicate = draftRows.find(
      (r) => r.examDate === cleanDate && r.id !== editingRowId
    );
    if (duplicate) {
      pushToast(
        'error',
        tx(
          language,
          `Date ${formatDateDMY(cleanDate, 'en')} is already in the Draft Routine below. Click Edit on that row to modify it, or choose a new date.`,
          `${formatDateDMY(cleanDate, 'bn')} তারিখটি ইতিমধ্যে নিচের খসড়া রুটিনে রয়েছে। পরিবর্তন করতে উক্ত সারির সম্পাদনা বাটনে ক্লিক করুন বা নতুন তারিখ নিন।`
        )
      );
      return;
    }

    const rowPayload: ExamRoutineDateRow = {
      id: editingRowId || generateSafeId('rrow'),
      examDate: cleanDate,
      dayName: getDayNameFromISO(cleanDate).en,
      subjects: normalizeRowSubjects(entrySubjects),
    };

    const nextDraftRows = editingRowId
      ? sortRoutineRows(draftRows.map((r) => (r.id === editingRowId ? rowPayload : r)))
      : sortRoutineRows([...draftRows, rowPayload]);

    setSavingEntry(true);
    try {
      const savedSheet = await saveExamRoutineSheet({
        id: existingSheetForBuilder?.id,
        examKey: builderExamKey,
        examName: builderExamFullName,
        session,
        startTime: builderStartTime,
        endTime: builderEndTime,
        rows: nextDraftRows,
        submitForApproval: false,
      });
      // Keep ref synced with newly created sheet ID so hydration doesn't reset local state
      if (savedSheet?.id) {
        hydratedSelectionRef.current = `${builderExamKey}__${session}__${savedSheet.id}`;
      }
      setDraftRows(nextDraftRows);
      resetEntryInput(nextDraftRows);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to save routine row.', 'রুটিন সারি সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingEntry(false);
    }
  };

  // Load any draft row from the Preview Table back into the Input Row for editing
  const handleStartEditDraftRow = (row: ExamRoutineDateRow) => {
    setEditingRowId(row.id);
    setEntryDate(row.examDate);
    setEntrySubjects(normalizeRowSubjects(row.subjects));
  };

  // Remove a single row from the Draft Routine Preview Table
  const handleRemoveDraftRow = async (rowId: string) => {
    const nextDraftRows = draftRows.filter((r) => r.id !== rowId);
    setDeletingRowId(rowId);
    try {
      if (existingSheetForBuilder?.id || nextDraftRows.length > 0) {
        const savedSheet = await saveExamRoutineSheet({
          id: existingSheetForBuilder?.id,
          examKey: builderExamKey,
          examName: builderExamFullName,
          session,
          startTime: builderStartTime,
          endTime: builderEndTime,
          rows: nextDraftRows,
          submitForApproval: false,
        });
        if (savedSheet?.id) {
          hydratedSelectionRef.current = `${builderExamKey}__${session}__${savedSheet.id}`;
        }
      }
      setDraftRows(nextDraftRows);
      if (editingRowId === rowId) {
        resetEntryInput(nextDraftRows);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to remove row.', 'সারি মুছে ফেলা যায়নি।')
      );
    } finally {
      setDeletingRowId(null);
    }
  };

  // Bottom "Final Save Routine" — validates & saves the complete multi-row routine permanently
  const handleFinalSaveForApproval = async () => {
    let rowsToSubmit = [...draftRows];

    // If user filled subjects in the active entry row and forgot to press "Add / Save Row" first, include/merge it cleanly
    const cleanEntryDate = String(entryDate || '').trim();
    if (entryHasAnySubject && /^\d{4}-\d{2}-\d{2}$/.test(cleanEntryDate)) {
      const existingSameDate = rowsToSubmit.find((r) => r.examDate === cleanEntryDate);
      const targetRowId = editingRowId || existingSameDate?.id || generateSafeId('rrow');
      const unsavedRow: ExamRoutineDateRow = {
        id: targetRowId,
        examDate: cleanEntryDate,
        dayName: getDayNameFromISO(cleanEntryDate).en,
        subjects: normalizeRowSubjects(entrySubjects),
      };
      const existsInList = rowsToSubmit.some((r) => r.id === targetRowId);
      rowsToSubmit = existsInList
        ? sortRoutineRows(rowsToSubmit.map((r) => (r.id === targetRowId ? unsavedRow : r)))
        : sortRoutineRows([...rowsToSubmit, unsavedRow]);
    }

    const hasAnySubjectAcrossRows = rowsToSubmit.some((row) =>
      CLASS_LIST.some((cls) => Boolean(String(row.subjects?.[cls] || '').trim()))
    );

    if (rowsToSubmit.length === 0 || !hasAnySubjectAcrossRows) {
      pushToast(
        'error',
        tx(
          language,
          'Please add at least one exam date and subject before clicking Final Save Routine.',
          'চূড়ান্ত রুটিন সংরক্ষণ করার আগে কমপক্ষে একটি পরীক্ষার তারিখ ও বিষয় যুক্ত করুন।'
        )
      );
      return;
    }

    setSubmittingFinal(true);
    try {
      const savedSheet = await saveExamRoutineSheet({
        id: existingSheetForBuilder?.id,
        examKey: builderExamKey,
        examName: builderExamFullName,
        session,
        startTime: builderStartTime,
        endTime: builderEndTime,
        rows: rowsToSubmit,
        submitForApproval: true,
      });
      if (savedSheet?.id) {
        hydratedSelectionRef.current = `${builderExamKey}__${session}__${savedSheet.id}`;
        if (savedSheet.status === 'published') {
          setSelectedPublishedId(savedSheet.id);
        }
      }
      setDraftRows(rowsToSubmit);
      resetEntryInput(rowsToSubmit);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to save Exam Routine.', 'পরীক্ষার রুটিন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSubmittingFinal(false);
    }
  };

  // ============================================================================
  // PUBLISHED COPIES VIEWER (TEACHER'S COPY & STUDENT'S COPY)
  // ============================================================================
  const pendingSheets = useMemo(
    () => examRoutineSheets.filter((s) => s.status === 'pending_headteacher'),
    [examRoutineSheets]
  );

  const publishedSheets = useMemo(() => {
    const orderMap = new Map<string, number>(OFFICIAL_EXAMINATIONS.map((e, i) => [e.key, i]));
    return examRoutineSheets
      .filter((s) => s.status === 'published')
      .sort((a, b) => {
        const at = getPublishedSheetSortKey(a);
        const bt = getPublishedSheetSortKey(b);
        if (at !== bt) return bt.localeCompare(at);
        if (a.session === session && b.session !== session) return -1;
        if (b.session === session && a.session !== session) return 1;
        return (orderMap.get(a.examKey) ?? 99) - (orderMap.get(b.examKey) ?? 99);
      });
  }, [examRoutineSheets, session]);

  const [copyTab, setCopyTab] = useState<'teachers' | 'students'>(
    isStudent ? 'students' : 'teachers'
  );
  const [selectedPublishedId, setSelectedPublishedId] = useState<string>('');
  const [studentCopyClass, setStudentCopyClass] = useState<string>(
    linkedStudent?.className || 'Play'
  );
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    isStudentCopy: boolean;
    studentClass: string;
    title: string;
    subtitle: string;
    imageDataUrl: string | null;
    filename: string;
    loading: boolean;
  }>({
    open: false,
    isStudentCopy: false,
    studentClass: linkedStudent?.className || 'Play',
    title: '',
    subtitle: '',
    imageDataUrl: null,
    filename: 'exam_routine.pdf',
    loading: false,
  });

  const activePublishedSheet: MasterExamRoutineRecord | null = useMemo(() => {
    if (publishedSheets.length === 0) return null;
    return publishedSheets.find((s) => s.id === selectedPublishedId) || publishedSheets[0];
  }, [publishedSheets, selectedPublishedId]);

  const activeStudentClass = isStudent
    ? linkedStudent?.className || studentCopyClass
    : studentCopyClass;

  const isViewingStudentCopy = isStudent || copyTab === 'students';

  const activeStudentEntries = useMemo(
    () =>
      activePublishedSheet
        ? extractClassRoutineEntries(activePublishedSheet, activeStudentClass, markSystem)
        : [],
    [activePublishedSheet, activeStudentClass, markSystem]
  );

  const meta = getOfficialPrintableMeta(settings);

  const handleDownloadActiveRoutinePdf = async (
    overrideMode?: 'master' | 'student',
    overrideClass?: string
  ) => {
    if (!activePublishedSheet) return;
    const downloadStudentMode =
      isStudent || (overrideMode ? overrideMode === 'student' : isViewingStudentCopy);
    const targetClass = isStudent
      ? activeStudentClass
      : overrideClass || activeStudentClass;
    setDownloadingPng(true);
    try {
      const outcome = downloadStudentMode
        ? await downloadStudentsCopyA4Pdf({
            sheet: activePublishedSheet,
            className: targetClass,
            markSystem,
            settings,
            schoolLogoUrl,
            language,
          })
        : await downloadMasterRoutineA4Pdf({
            sheet: activePublishedSheet,
            settings,
            schoolLogoUrl,
            language,
          });
      if (outcome === 'shared') {
        pushToast(
          'success',
          tx(language, 'Routine PDF saved & ready to open/share ✓', 'রুটিন PDF সংরক্ষিত ও শেয়ারের জন্য প্রস্তুত ✓')
        );
      } else if (outcome === 'downloaded') {
        pushToast(
          'success',
          tx(language, 'Routine A4 PDF downloaded ✓', 'রুটিন A4 PDF ডাউনলোড হয়েছে ✓')
        );
      }
    } catch {
      pushToast(
        'error',
        tx(language, 'Could not download Routine PDF.', 'রুটিন PDF ডাউনলোড করা যায়নি।')
      );
    } finally {
      setDownloadingPng(false);
    }
  };

  const openOrRefreshRoutinePreview = async (isStudentCopy: boolean, targetClass: string) => {
    if (!activePublishedSheet) return;
    const enforcedStudentCopy = isStudent ? true : isStudentCopy;
    const enforcedClass = isStudent ? activeStudentClass : targetClass;
    const filename = enforcedStudentCopy
      ? buildStudentsCopyPdfFilename(enforcedClass, activePublishedSheet.examName)
      : buildMasterRoutinePdfFilename(activePublishedSheet.examName);
    const examTitle = localizeMasterExamTitle(
      activePublishedSheet.examKey,
      activePublishedSheet.examName,
      activePublishedSheet.session,
      language
    );
    const timeRange = formatExamTimeRange(
      activePublishedSheet.startTime,
      activePublishedSheet.endTime,
      language
    ).replace(/\s*–\s*/g, ' - ');

    setPreviewState({
      open: true,
      isStudentCopy: enforcedStudentCopy,
      studentClass: enforcedClass,
      title: enforcedStudentCopy
        ? tx(
            language,
            `Student's Copy - Class ${enforcedClass}`,
            `শিক্ষার্থীর কপি - শ্রেণি ${localizeClassName(enforcedClass, 'bn')}`
          )
        : tx(language, 'Master Routine (All Classes)', 'মাস্টার রুটিন (সকল শ্রেণি)'),
      subtitle: `${examTitle} · ${timeRange}`,
      imageDataUrl: null,
      filename,
      loading: true,
    });

    try {
      const dataUrl = enforcedStudentCopy
        ? await renderStudentsCopyToPngDataUrl({
            sheet: activePublishedSheet,
            className: enforcedClass,
            markSystem,
            settings,
            schoolLogoUrl,
            language,
          })
        : await renderTeachersCopyToPngDataUrl({
            sheet: activePublishedSheet,
            settings,
            schoolLogoUrl,
            language,
          });
      setPreviewState((prev) => ({ ...prev, imageDataUrl: dataUrl, loading: false }));
    } catch {
      setPreviewState((prev) => ({ ...prev, loading: false }));
      pushToast(
        'error',
        tx(language, 'Could not render routine preview', 'রুটিনের প্রিভিউ তৈরি করা যায়নি')
      );
    }
  };

  const handlePreviewPublishedRoutine = async () => {
    await openOrRefreshRoutinePreview(isViewingStudentCopy, activeStudentClass);
  };

  const handlePreviewClassChange = (nextClass: string) => {
    if (!isStudent) {
      setStudentCopyClass(nextClass);
    }
    void openOrRefreshRoutinePreview(true, nextClass);
  };

  const handleQuickApprovePending = async (sheetId: string) => {
    setApprovingId(sheetId);
    try {
      await approveExamRoutineSheet(sheetId);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Approval failed.', 'অনুমোদন সম্পন্ন করা যায়নি।')
      );
    } finally {
      setApprovingId(null);
    }
  };

  return (
    <div className="space-y-5 pb-8">
      {/* 1. Official Examination Schedule Setup (6 Dates + Two-Stage Approval) */}
      <div className="no-print">
        <ExamScheduleManager />
      </div>

      {/* 2. Headteacher Pending Approval Banner (Quick Action) */}
      {isHeadteacher && pendingSheets.length > 0 && (
        <div className="no-print bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-900">
            <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0" />
            <h3 className="text-sm font-extrabold">
              {tx(
                language,
                `Pending Exam Routine Approval (${pendingSheets.length})`,
                `অনুমোদনের অপেক্ষায় পরীক্ষার রুটিন (${fmtDigits(pendingSheets.length, 'bn')})`
              )}
            </h3>
          </div>
          <div className="space-y-2">
            {pendingSheets.map((ps) => (
              <div
                key={ps.id}
                className="bg-white rounded-xl border border-amber-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div>
                  <p className="text-sm font-extrabold text-[#0B3B8C]">
                    {localizeMasterExamTitle(ps.examKey, ps.examName, ps.session, language)}
                  </p>
                  <p className="text-xs text-[#65676B]">
                    {tx(language, 'Submitted by:', 'জমা দিয়েছেন:')}{' '}
                    <span className="font-semibold text-[#050505]">
                      {ps.createdByName || 'Staff'}
                    </span>{' '}
                    · {fmtDigits(ps.rows.length, language)}{' '}
                    {tx(language, 'exam dates', 'টি পরীক্ষার তারিখ')} ·{' '}
                    {formatExamTimeRange(ps.startTime, ps.endTime, language)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      hydratedSelectionRef.current = '';
                      setBuilderExamKey(ps.examKey);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[#E7F3FF] text-[#1877F2] text-xs font-bold"
                  >
                    {tx(language, 'Inspect in Builder', 'বিল্ডারে দেখুন')}
                  </button>
                  <button
                    type="button"
                    disabled={approvingId === ps.id}
                    onClick={() => void handleQuickApprovePending(ps.id)}
                    className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {approvingId === ps.id
                      ? tx(language, 'Publishing...', 'প্রকাশ হচ্ছে...')
                      : tx(language, 'Approve & Publish', 'অনুমোদন ও প্রকাশ')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. STEP-BY-STEP MULTI-ROW EXAM ROUTINE BUILDER */}
      {canBuild && (
        <section className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB] bg-[#FAFBFD] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#E7F3FF] text-[#0B3B8C] flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[#050505]">
                  {tx(language, 'Exam Routine Builder', 'পরীক্ষার রুটিন নির্মাতা')}
                </h2>
                <p className="text-[11px] text-[#65676B]">
                  {tx(
                    language,
                    'Add exam dates one by one using Save, review the full Draft Routine Table below, then click Final Save Routine for Headteacher approval.',
                    'প্রতিটি তারিখের বিষয় নির্বাচন করে সংরক্ষণ বাটনে ক্লিক করে খসড়া তালিকায় যুক্ত করুন, শেষে "চূড়ান্ত রুটিন সংরক্ষণ" বাটনে ক্লিক করে প্রধান শিক্ষকের অনুমোদনের জন্য পাঠান।'
                  )}
                </p>
              </div>
            </div>

            {existingSheetForBuilder && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border self-start sm:self-auto ${
                  existingSheetForBuilder.status === 'published'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : existingSheetForBuilder.status === 'pending_headteacher'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {existingSheetForBuilder.status === 'published'
                  ? tx(language, 'Published Live', 'প্রকাশিত')
                  : existingSheetForBuilder.status === 'pending_headteacher'
                    ? tx(language, 'Pending Headteacher Approval', 'প্রধান শিক্ষকের অনুমোদন অপেক্ষমাণ')
                    : tx(language, 'Draft In Progress', 'খসড়া চলমান')}
              </span>
            )}
          </div>

          <div className="p-4 space-y-5">
            {/* STEP 1: Select Exam Name Dropdown & Exam Time */}
            <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 space-y-2.5">
              <p className="text-xs font-extrabold text-[#0B3B8C] uppercase tracking-wide">
                {tx(language, 'Step 1 — Select Examination & Time', 'ধাপ ১ — পরীক্ষা ও সময় নির্বাচন করুন')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Exam Name', 'পরীক্ষার নাম')} *
                  </label>
                  <select
                    value={builderExamKey}
                    onChange={(e) => {
                      hydratedSelectionRef.current = '';
                      setBuilderExamKey(e.target.value);
                    }}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505]"
                  >
                    {OFFICIAL_EXAMINATIONS.map((ex) => (
                      <option key={ex.key} value={ex.key}>
                        {language === 'bn'
                          ? `${ex.nameBn} ${fmtDigits(session, 'bn')}`
                          : `${ex.nameEn} ${session}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'Start Time', 'শুরুর সময়')}
                  </label>
                  <input
                    type="time"
                    value={builderStartTime}
                    onChange={(e) => setBuilderStartTime(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                    {tx(language, 'End Time', 'শেষের সময়')}
                  </label>
                  <input
                    type="time"
                    value={builderEndTime}
                    onChange={(e) => setBuilderEndTime(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-mono-num font-semibold"
                  />
                </div>
              </div>
            </div>

            {/* STEP 2: Single Dedicated Input Row (Appends to Draft Routine Table & Resets on Save) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-extrabold text-[#0B3B8C] uppercase tracking-wide">
                  {editingRowId
                    ? tx(
                        language,
                        `Step 2 — Editing Saved Row (${formatDateDMY(entryDate, 'en')})`,
                        `ধাপ ২ — সংরক্ষিত তারিখ সম্পাদনা (${formatDateDMY(entryDate, 'bn')})`
                      )
                    : tx(
                        language,
                        'Step 2 — Add Exam Date & Class-Wise Subjects',
                        'ধাপ ২ — পরীক্ষার তারিখ ও শ্রেণিভিত্তিক বিষয় যুক্ত করুন'
                      )}
                </p>
                {editingRowId && (
                  <button
                    type="button"
                    onClick={() => resetEntryInput(draftRows)}
                    className="h-8 px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {tx(language, 'Cancel Edit', 'সম্পাদনা বাতিল')}
                  </button>
                )}
              </div>

              <div
                className={`rounded-xl border-2 p-3 space-y-3 ${
                  editingRowId ? 'border-amber-400 bg-amber-50/40' : 'border-[#1877F2]/35 bg-[#FAFBFD]'
                }`}
              >
                {/* Date, Auto Day Name, and Save Button */}
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="col-span-1 sm:col-span-5">
                    <label className="block text-[11px] font-bold text-[#0B3B8C] mb-1">
                      {tx(language, 'Exam Date', 'পরীক্ষার তারিখ')} *
                    </label>
                    <input
                      type="date"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-white border border-[#CED0D4] text-xs font-mono-num font-semibold"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-4">
                    <label className="block text-[11px] font-bold text-[#65676B] mb-1">
                      {tx(language, 'Day & Date', 'বার ও তারিখ')}
                    </label>
                    <div className="h-9 px-2.5 rounded-lg bg-[#E7F3FF] border border-[#BFD9FF] flex items-center justify-between gap-1 text-xs font-bold text-[#0B3B8C]">
                      <span className="truncate">{localizeDayName(entryDayEn, language)}</span>
                      <span className="font-mono-num text-[11px] shrink-0">
                        {entryDate ? formatCompactDateDMY(entryDate, language) : '—'}
                      </span>
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <button
                      type="button"
                      disabled={savingEntry}
                      onClick={() => void handleSaveEntryRow()}
                      className={`w-full h-9 px-3 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors ${
                        editingRowId
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : 'bg-[#1877F2] hover:bg-[#166FE5] text-white'
                      } disabled:opacity-50`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingEntry
                        ? tx(language, 'Saving...', 'সংরক্ষণ...')
                        : editingRowId
                          ? tx(language, 'Update Date', 'আপডেট করুন')
                          : tx(language, 'Save Date', 'সংরক্ষণ করুন')}
                    </button>
                  </div>
                </div>

                {/* All 7 Classes (Play .. Five) Subject Selectors in Responsive Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {CLASS_LIST.map((cls) => {
                    const val = String(entrySubjects[cls] || '');
                    const options = classSubjectsMap[cls] || [];
                    return (
                      <div
                        key={cls}
                        className={`rounded-lg border p-1.5 ${
                          val
                            ? 'bg-emerald-50/70 border-emerald-300'
                            : 'bg-white border-[#CED0D4]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1 px-0.5">
                          <span className="text-[11px] font-extrabold text-[#0B3B8C]">
                            {localizeClassName(cls, language)}
                          </span>
                          {!val && (
                            <span
                              className="text-[10px] font-extrabold text-rose-600"
                              title={tx(language, 'No Exam', 'কোনো পরীক্ষা নেই')}
                            >
                              ✕
                            </span>
                          )}
                        </div>
                        <select
                          value={val}
                          onChange={(e) =>
                            setEntrySubjects((prev) => ({
                              ...prev,
                              [cls]: e.target.value,
                            }))
                          }
                          className={`w-full h-8 px-1.5 rounded-md border text-[11px] font-semibold ${
                            val
                              ? 'bg-white border-emerald-400 text-[#050505]'
                              : 'bg-rose-50/40 border-rose-200 text-rose-700'
                          }`}
                        >
                          <option value="">
                            {tx(language, '✕ No Exam', '✕ পরীক্ষা নেই')}
                          </option>
                          {options.map((opt) => (
                            <option key={opt.code + opt.name} value={opt.name}>
                              {opt.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* STEP 3: Growing Draft Routine Preview Table (All 7 Classes Visible Together Without Horizontal Clipping) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-xs font-extrabold text-[#050505] uppercase tracking-wide">
                    {tx(
                      language,
                      'Draft Routine Preview Table',
                      'খসড়া রুটিন প্রিভিউ টেবিল'
                    )}
                  </p>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E7F3FF] text-[#0B3B8C] border border-[#BFD9FF]">
                    {fmtDigits(draftRows.length, language)}{' '}
                    {tx(
                      language,
                      draftRows.length === 1 ? 'Exam Date Added' : 'Exam Dates Added',
                      'টি পরীক্ষার তারিখ যুক্ত হয়েছে'
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-[#65676B]">
                  {localizeMasterExamTitle(
                    builderExamKey,
                    builderExamFullName,
                    session,
                    language
                  )}{' '}
                  · {formatExamTimeRange(builderStartTime, builderEndTime, language)}
                </p>
              </div>

              {draftRows.length === 0 ? (
                <div className="rounded-xl border-2 border-dashed border-[#CED0D4] bg-[#FAFBFD] px-4 py-7 text-center space-y-1">
                  <p className="text-xs sm:text-sm font-bold text-[#050505]">
                    {tx(
                      language,
                      'No exam dates saved in draft yet.',
                      'খসড়া রুটিনে এখনো কোনো পরীক্ষার তারিখ সংরক্ষিত হয়নি।'
                    )}
                  </p>
                  <p className="text-[11px] text-[#65676B]">
                    {tx(
                      language,
                      'Select a Date and class subjects in the input section above, then click "Save Date". Each saved date will appear here together across all classes.',
                      'উপরের ইনপুট অংশে তারিখ ও শ্রেণিভিত্তিক বিষয় নির্বাচন করে "সংরক্ষণ করুন" বাটনে ক্লিক করুন। প্রতিটি সংরক্ষিত তারিখ সকল শ্রেণিসহ এখানে একসাথে দেখা যাবে।'
                    )}
                  </p>
                </div>
              ) : (
                <div className="w-full rounded-xl border border-[#CED0D4] bg-white overflow-hidden">
                  <table className="w-full table-fixed border-collapse text-[9px] sm:text-xs">
                    <colgroup>
                      <col className="w-[12.5%]" />
                      <col className="w-[8.5%]" />
                      {CLASS_LIST.map((cls) => (
                        <col key={cls} className="w-[10.1%]" />
                      ))}
                      <col className="w-[8.3%]" />
                    </colgroup>
                    <thead>
                      <tr className="bg-[#E7F3FF] text-[#0B3B8C] font-bold">
                        <th className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 text-center leading-tight">
                          {tx(language, 'Date', 'তারিখ')}
                        </th>
                        <th className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 text-center leading-tight">
                          {tx(language, 'Day', 'বার')}
                        </th>
                        {CLASS_LIST.map((cls) => (
                          <th
                            key={cls}
                            className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 text-center leading-tight break-words"
                          >
                            <span className="sm:hidden">
                              {localizeCompactClassName(cls, language)}
                            </span>
                            <span className="hidden sm:inline">
                              {localizeClassName(cls, language)}
                            </span>
                          </th>
                        ))}
                        <th className="border border-[#CED0D4] px-0.5 sm:px-1 py-1.5 text-center leading-tight">
                          <span className="sm:hidden">{tx(language, 'Act.', 'কাজ')}</span>
                          <span className="hidden sm:inline">{tx(language, 'Edit', 'সম্পাদনা')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {draftRows.map((row, idx) => {
                        const isBeingEdited = editingRowId === row.id;
                        const isDeleting = deletingRowId === row.id;
                        const dayEn = row.dayName || getDayNameFromISO(row.examDate).en;
                        return (
                          <tr
                            key={row.id}
                            className={
                              isBeingEdited
                                ? 'bg-amber-50'
                                : idx % 2 === 0
                                  ? 'bg-white'
                                  : 'bg-[#F8FAFC]'
                            }
                          >
                            <td className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 text-center font-mono-num font-bold text-[#0B3B8C] leading-tight break-words">
                              <span className="sm:hidden">
                                {formatCompactDateDMY(row.examDate, language)}
                              </span>
                              <span className="hidden sm:inline">
                                {formatDateDMY(row.examDate, language)}
                              </span>
                            </td>
                            <td className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 text-center font-semibold text-[#050505] leading-tight break-words">
                              <span className="sm:hidden">
                                {localizeShortDayName(dayEn, language)}
                              </span>
                              <span className="hidden sm:inline">
                                {localizeDayName(dayEn, language)}
                              </span>
                            </td>
                            {CLASS_LIST.map((cls) => {
                              const sub = String(row.subjects?.[cls] || '').trim();
                              return (
                                <td
                                  key={cls}
                                  className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 text-center align-middle leading-tight break-words"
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
                            <td className="border border-[#CED0D4] px-0.5 sm:px-1 py-1 text-center align-middle">
                              <div className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStartEditDraftRow(row)}
                                  className="w-5 h-5 sm:w-7 sm:h-7 rounded bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] inline-flex items-center justify-center"
                                  title={tx(language, 'Edit this date row', 'এই তারিখ সম্পাদনা করুন')}
                                >
                                  <Edit3 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => void handleRemoveDraftRow(row.id)}
                                  className="w-5 h-5 sm:w-7 sm:h-7 rounded text-rose-600 hover:bg-rose-50 disabled:opacity-40 inline-flex items-center justify-center"
                                  title={tx(language, 'Remove this row', 'এই সারি মুছুন')}
                                >
                                  <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* STEP 4: Prominent Final Save Routine Button Directly Below Preview Table */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E4E6EB]">
                <p className="text-[11px] text-[#65676B] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                  {isHeadteacher
                    ? tx(
                        language,
                        'Clicking "Final Save Routine" saves and publishes all exam dates immediately as an official Published routine.',
                        '"চূড়ান্ত রুটিন সংরক্ষণ" বাটনে ক্লিক করলে সকল পরীক্ষার তারিখ সরাসরি প্রকাশিত অফিসিয়াল রুটিন হিসেবে সংরক্ষিত হবে।'
                      )
                    : tx(
                        language,
                        'Clicking "Final Save Routine" saves all exam dates permanently and sends them to the Headteacher for approval.',
                        '"চূড়ান্ত রুটিন সংরক্ষণ" বাটনে ক্লিক করলে সকল পরীক্ষার তারিখ স্থায়ীভাবে সংরক্ষিত হবে এবং অনুমোদনের জন্য প্রধান শিক্ষকের কাছে পাঠানো হবে।'
                      )}
                </p>

                <button
                  type="button"
                  disabled={submittingFinal}
                  onClick={() => void handleFinalSaveForApproval()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0B3B8C] hover:bg-[#082d6b] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm shrink-0 whitespace-nowrap transition-colors"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  {submittingFinal
                    ? tx(language, 'Saving Routine...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Final Save Routine', 'চূড়ান্ত রুটিন সংরক্ষণ')}
                </button>
              </div>
            </div>
          </div>

          {/* Saved Exam Routines List (Always Visible After Final Save) */}
          {examRoutineSheets.length > 0 && (
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden mt-4">
              <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#050505]">
                    {tx(language, 'Saved Exam Routines', 'সংরক্ষিত পরীক্ষার রুটিনসমূহ')}
                  </h3>
                  <p className="text-[11px] text-[#65676B]">
                    {tx(
                      language,
                      `${examRoutineSheets.length} routine(s) saved permanently and synced.`,
                      `মোট ${fmtDigits(examRoutineSheets.length, 'bn')}টি রুটিন স্থায়ীভাবে সংরক্ষিত ও সিঙ্ক করা আছে।`
                    )}
                  </p>
                </div>
              </div>
              <div className="divide-y divide-[#E4E6EB]">
                {examRoutineSheets.map((sheet) => {
                  const statusMeta =
                    sheet.status === 'published'
                      ? {
                          label: tx(language, 'Published', 'প্রকাশিত'),
                          className: 'text-emerald-700',
                        }
                      : sheet.status === 'pending_headteacher'
                        ? {
                            label: tx(
                              language,
                              'Pending Headteacher Approval',
                              'প্রধান শিক্ষকের অনুমোদনের অপেক্ষায়'
                            ),
                            className: 'text-amber-700',
                          }
                        : {
                            label: tx(language, 'Draft', 'খসড়া'),
                            className: 'text-[#65676B]',
                          };
                  const isLoaded =
                    builderExamKey === sheet.examKey && session === sheet.session;
                  return (
                    <div
                      key={sheet.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#F7F8FA] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#050505] truncate">
                          {localizeMasterExamTitle(
                            sheet.examKey,
                            sheet.examName,
                            sheet.session,
                            language
                          )}
                        </p>
                        <p className="text-xs text-[#65676B] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          <span className={`font-bold ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                          <span>·</span>
                          <span className="font-mono-num tabular-nums">
                            {fmtDigits((sheet.rows || []).length, language)}{' '}
                            {tx(language, 'Exam Dates', 'টি পরীক্ষার তারিখ')}
                          </span>
                          <span>·</span>
                          <span>
                            {formatExamTimeRange(sheet.startTime, sheet.endTime, language)}
                          </span>
                          {sheet.createdByName && (
                            <>
                              <span>·</span>
                              <span>{sheet.createdByName}</span>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setBuilderExamKey(sheet.examKey);
                            hydratedSelectionRef.current = '';
                          }}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                            isLoaded
                              ? 'bg-[#E7F3FF] text-[#1877F2]'
                              : 'bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505]'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5 shrink-0" />
                          {isLoaded
                            ? tx(language, 'Editing Now', 'সম্পাদনায় আছে')
                            : tx(language, 'Open in Builder', 'বিল্ডারে খুলুন')}
                        </button>

                        {canPublish && sheet.status !== 'published' && (
                          <button
                            type="button"
                            onClick={() => void approveExamRoutineSheet(sheet.id)}
                            className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            {tx(language, 'Approve & Publish', 'অনুমোদন ও প্রকাশ')}
                          </button>
                        )}

                        {sheet.status === 'published' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setSelectedPublishedId(sheet.id)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#0B3B8C] hover:bg-[#082d6b] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              {tx(language, 'View Published', 'প্রকাশিত দেখুন')}
                            </button>
                            {canPublish && (
                              <button
                                type="button"
                                onClick={() => void rejectExamRoutineSheet(sheet.id)}
                                className="min-h-[36px] px-3 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                                title={tx(language, 'Unpublish from Dashboards', 'ড্যাশবোর্ড থেকে আনপাবলিশ করুন')}
                              >
                                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                {tx(language, 'Unpublish', 'আনপাবলিশ')}
                              </button>
                            )}
                          </>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void deleteExamRoutineSheet(sheet.id)}
                            className="min-h-[36px] w-9 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center shrink-0"
                            title={tx(language, 'Delete Routine', 'রুটিন মুছুন')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4. PUBLISHED COPIES VIEWER: ROLE-BASED MASTER ROUTINE & STUDENT'S COPY */}
      <section className="space-y-3">
        {/* Controls Bar (Hidden on Print) */}
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {!isStudent && (
                <button
                  type="button"
                  onClick={() => setCopyTab('teachers')}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors ${
                    copyTab === 'teachers'
                      ? 'bg-[#0B3B8C] text-white'
                      : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  {tx(language, 'Master Routine (All Classes)', 'মাস্টার রুটিন (সকল শ্রেণি)')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCopyTab('students')}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors ${
                  isStudent || copyTab === 'students'
                    ? 'bg-[#0B3B8C] text-white'
                    : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                }`}
              >
                <GraduationCap className="w-4 h-4" />
                {isStudent
                  ? tx(
                      language,
                      `My Routine (Class ${activeStudentClass})`,
                      `আমার রুটিন (শ্রেণি ${localizeClassName(activeStudentClass, 'bn')})`
                    )
                  : tx(language, "Student's Copy", 'শিক্ষার্থীর কপি')}
              </button>

              {publishedSheets.length > 0 && (
                <select
                  value={activePublishedSheet?.id || ''}
                  onChange={(e) => setSelectedPublishedId(e.target.value)}
                  className="h-[38px] px-3 rounded-xl bg-[#F0F2F5] text-xs sm:text-sm font-bold text-[#050505]"
                >
                  {publishedSheets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {localizeMasterExamTitle(s.examKey, s.examName, s.session, language)}
                    </option>
                  ))}
                </select>
              )}

              {isViewingStudentCopy &&
                (isStudent ? (
                  <span className="h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] text-[#0B3B8C] text-xs sm:text-sm font-bold inline-flex items-center">
                    {tx(language, 'Class:', 'শ্রেণি:')} {localizeClassName(activeStudentClass, language)}
                  </span>
                ) : (
                  <select
                    value={studentCopyClass}
                    onChange={(e) => setStudentCopyClass(e.target.value)}
                    className="h-[38px] px-3 rounded-xl bg-[#E7F3FF] text-[#0B3B8C] text-xs sm:text-sm font-bold"
                  >
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {localizeClassName(cls, language)}
                      </option>
                    ))}
                  </select>
                ))}
            </div>

            {activePublishedSheet && (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handlePreviewPublishedRoutine()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <Eye className="w-4 h-4" />
                  {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
                </button>
                {isStudent ? (
                  <button
                    type="button"
                    disabled={downloadingPng}
                    onClick={() => void handleDownloadActiveRoutinePdf('student', activeStudentClass)}
                    className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <Download className="w-4 h-4" />
                    {tx(language, 'Download Routine (PDF)', 'রুটিন ডাউনলোড (PDF)')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={downloadingPng}
                      onClick={() => void handleDownloadActiveRoutinePdf('master')}
                      className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <Download className="w-4 h-4" />
                      {tx(language, 'Master Routine (All Classes)', 'মাস্টার রুটিন (সকল শ্রেণি)')}
                    </button>
                    {copyTab === 'students' && (
                      <button
                        type="button"
                        disabled={downloadingPng}
                        onClick={() => void handleDownloadActiveRoutinePdf('student', activeStudentClass)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm"
                      >
                        <Download className="w-4 h-4" />
                        {tx(
                          language,
                          `Download Class ${activeStudentClass} (PDF)`,
                          `শ্রেণি ${localizeClassName(activeStudentClass, 'bn')} ডাউনলোড (PDF)`
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                    >
                      <Printer className="w-4 h-4" />
                      {tx(language, 'Print', 'প্রিন্ট')}
                    </button>
                  </>
                )}
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void deleteExamRoutineSheet(activePublishedSheet.id)}
                    className="min-h-[38px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold inline-flex items-center gap-1"
                    title={tx(language, 'Delete Published Routine', 'প্রকাশিত রুটিন মুছুন')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Printable Official Routine Sheet (Unified All 7 Classes for Both Teacher's & Student's Copy) */}
        {!activePublishedSheet ? (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-2">
            <CalendarDays className="w-10 h-10 text-[#65676B]/50 mx-auto" />
            <p className="text-sm font-bold text-[#050505]">
              {tx(
                language,
                'No Approved Exam Routine Published Yet',
                'এখনো কোনো অনুমোদিত পরীক্ষার রুটিন প্রকাশিত হয়নি'
              )}
            </p>
            <p className="text-xs text-[#65676B]">
              {tx(
                language,
                "Once a routine is submitted and approved by the Headteacher, Teacher's Copy, Student's Copy, Home Page display, and Admit Card integration will activate automatically.",
                'প্রধান শিক্ষক পরীক্ষার রুটিন অনুমোদন ও প্রকাশ করলে শিক্ষকের কপি, শিক্ষার্থীর কপি, হোম পেজ ও প্রবেশপত্রে স্বয়ংক্রিয়ভাবে যুক্ত হয়ে যাবে।'
              )}
            </p>
          </div>
        ) : (
          <div
            className={`print-a4-sheet ${
              isViewingStudentCopy ? '' : 'print-landscape-sheet'
            } bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border-2 border-[#0B3B8C] p-2.5 sm:p-6 space-y-4 print:rounded-none print:shadow-none`}
          >
            {/* Official School Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b-2 border-[#0B3B8C] pb-3">
              <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                <span className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                  <img
                    src={schoolLogoUrl}
                    alt={meta.primaryName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-contain"
                  />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-xl font-extrabold text-[#0B3B8C] leading-tight">
                    {meta.primaryName}
                  </h2>
                  <p className="text-[11px] sm:text-xs text-[#65676B] leading-snug">
                    {meta.locationLine}
                  </p>
                  <p className="text-[10px] sm:text-[11px] font-mono-num font-semibold text-[#050505]/80 leading-snug">
                    {meta.codesLine}
                  </p>
                </div>
              </div>
              <div className="sm:text-right shrink-0 flex sm:block items-center justify-between gap-2 pt-1 sm:pt-0 border-t sm:border-t-0 border-[#E4E6EB]">
                <span className="inline-block px-2.5 py-1 rounded-md bg-[#0B3B8C] text-white text-[10px] sm:text-xs font-extrabold tracking-wide">
                  {isStudent || copyTab === 'students'
                    ? tx(language, "STUDENT'S COPY", 'শিক্ষার্থীর কপি')
                    : tx(language, "TEACHER'S COPY", 'শিক্ষকের কপি')}
                </span>
                <div className="text-right">
                  <p className="text-[11px] sm:text-xs font-bold text-[#050505] sm:mt-1">
                    {localizeMasterExamTitle(
                      activePublishedSheet.examKey,
                      activePublishedSheet.examName,
                      activePublishedSheet.session,
                      language
                    )}
                  </p>
                  <p className="text-[10px] sm:text-[11px] font-mono-num font-semibold text-[#65676B]">
                    {tx(language, 'Time:', 'সময়:')}{' '}
                    {formatExamTimeRange(
                      activePublishedSheet.startTime,
                      activePublishedSheet.endTime,
                      language
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Student's Copy: Single-Class 4-Column Schedule vs Teacher's Copy: All-Classes Master Schedule */}
            {isViewingStudentCopy ? (
              <div className="space-y-3">
                <div className="bg-[#0B3B8C] text-white px-3.5 py-2 rounded-lg text-center">
                  <p className="text-xs sm:text-sm font-extrabold tracking-wide">
                    {language === 'bn'
                      ? `পরীক্ষার রুটিন - শিক্ষার্থীর কপি (শ্রেণি: ${localizeClassName(activeStudentClass, 'bn')})`
                      : `EXAMINATION ROUTINE - STUDENT'S COPY (CLASS: ${activeStudentClass.toUpperCase()})`}
                  </p>
                </div>

                <div className="w-full rounded-lg border border-[#0B3B8C]/40 overflow-hidden bg-white">
                  <table className="w-full border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[#E7F3FF] text-[#0B3B8C] font-bold">
                        <th className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-center w-[20%]">
                          {tx(language, 'Date', 'তারিখ')}
                        </th>
                        <th className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-center w-[18%]">
                          {tx(language, 'Day', 'বার')}
                        </th>
                        <th className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-left w-[38%]">
                          {tx(language, 'Subject Code & Name', 'বিষয় কোড ও নাম')}
                        </th>
                        <th className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-center w-[24%]">
                          {tx(language, 'Exam Time', 'পরীক্ষার সময়')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeStudentEntries.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="border border-[#CED0D4] px-4 py-6 text-center text-xs sm:text-sm font-semibold text-[#65676B]"
                          >
                            {tx(
                              language,
                              `No exam dates scheduled for Class ${activeStudentClass} in this routine.`,
                              `${localizeClassName(activeStudentClass, 'bn')} শ্রেণির জন্য এই রুটিনে কোনো পরীক্ষার তারিখ নেই।`
                            )}
                          </td>
                        </tr>
                      ) : (
                        activeStudentEntries.map((entry, rIdx) => {
                          const dayEn = entry.dayName || getDayNameFromISO(entry.examDate).en;
                          const timeRange = formatExamTimeRange(
                            entry.startTime || activePublishedSheet.startTime,
                            entry.endTime || activePublishedSheet.endTime,
                            language
                          ).replace(/\s*–\s*/g, ' - ');
                          return (
                            <tr
                              key={entry.id}
                              className={rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}
                            >
                              <td className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-center font-mono-num font-bold text-[#0B3B8C] whitespace-nowrap">
                                {formatDateDMY(entry.examDate, language)}
                              </td>
                              <td className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-center font-semibold text-[#050505]">
                                {localizeDayName(dayEn, language)}
                              </td>
                              <td className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-left font-bold text-[#050505]">
                                {formatStudentRoutineSubjectLabel(entry)}
                              </td>
                              <td className="border border-[#CED0D4] px-2.5 sm:px-3 py-2 text-center font-mono-num font-semibold text-[#374151] whitespace-nowrap">
                                {timeRange}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="text-[10px] sm:text-[11px] text-[#65676B]">
                  {tx(
                    language,
                    `Showing only scheduled exam dates for Class ${activeStudentClass}. Students must arrive 15 minutes before exam time with their Admit Card.`,
                    `শুধুমাত্র ${localizeClassName(activeStudentClass, 'bn')} শ্রেণির নির্ধারিত পরীক্ষার তারিখসমূহ প্রদর্শিত হচ্ছে। পরীক্ষা শুরুর ১৫ মিনিট পূর্বে প্রবেশপত্রসহ উপস্থিত হতে হবে।`
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="w-full rounded-lg border border-[#0B3B8C]/40 overflow-hidden bg-white">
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
                        {CLASS_LIST.map((cls) => (
                          <th
                            key={cls}
                            className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center leading-tight break-words"
                          >
                            <span className="sm:hidden">
                              {localizeCompactClassName(cls, language)}
                            </span>
                            <span className="hidden sm:inline">
                              {localizeClassName(cls, language)}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sortRoutineRows(activePublishedSheet.rows).map((row, rIdx) => {
                        const dayEn = row.dayName || getDayNameFromISO(row.examDate).en;
                        return (
                          <tr
                            key={row.id}
                            className={rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}
                          >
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
                              return (
                                <td
                                  key={cls}
                                  className="border border-[#CED0D4] px-0.5 sm:px-1.5 py-1.5 sm:py-2 text-center align-middle leading-tight break-words"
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
            )}

            {/* Official Signature Footer */}
            <div className="pt-5 sm:pt-8 flex items-end justify-between gap-4">
              <div className="text-[10px] sm:text-[11px] text-[#65676B]">
                {activePublishedSheet.headteacherApprovedAt && (
                  <p>
                    {tx(language, 'Approved Date:', 'অনুমোদনের তারিখ:')}{' '}
                    <span className="font-mono-num font-bold text-[#050505]">
                      {formatDateDMY(activePublishedSheet.headteacherApprovedAt.slice(0, 10), language)}
                    </span>
                  </p>
                )}
              </div>
              <div className="text-center">
                <div className="w-36 sm:w-44 border-b border-[#050505] h-9 sm:h-10 flex items-end justify-center pb-1">
                  {settings.headteacherSignature ? (
                    <img
                      src={settings.headteacherSignature}
                      alt={tx(language, 'Headteacher Signature', 'প্রধান শিক্ষকের স্বাক্ষর')}
                      referrerPolicy="no-referrer"
                      className="max-h-8 sm:max-h-9 object-contain"
                    />
                  ) : (
                    <span className="text-[11px] sm:text-xs italic text-[#0B3B8C]">
                      {getLocalizedHeadteacherName(settings)}
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs font-bold text-[#050505] mt-1">
                  {tx(language, 'Headteacher', 'প্রধান শিক্ষক')},{' '}
                  {getLocalizedHeadteacherName(settings)}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      <UniversalDocumentPreviewModal
        open={previewState.open}
        title={previewState.title}
        subtitle={previewState.subtitle}
        orientationBadge={
          previewState.isStudentCopy
            ? tx(language, 'A4 Portrait', 'A4 পোর্ট্রেট')
            : tx(language, 'A4 Landscape', 'A4 ল্যান্ডস্কেপ')
        }
        headerExtra={
          previewState.isStudentCopy && !isStudent ? (
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B3B8C] bg-[#E7F3FF] px-2.5 h-10 rounded-xl border border-[#BFD9FF]">
              <span>{tx(language, 'Class:', 'শ্রেণি:')}</span>
              <select
                value={previewState.studentClass}
                onChange={(e) => handlePreviewClassChange(e.target.value)}
                className="bg-transparent text-[#0B3B8C] font-extrabold outline-none cursor-pointer pr-1"
              >
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {localizeClassName(cls, language)}
                  </option>
                ))}
              </select>
            </label>
          ) : undefined
        }
        imageDataUrl={previewState.imageDataUrl}
        filename={previewState.filename}
        loading={previewState.loading}
        singlePdfActionOnly={true}
        onDownloadPdf={() =>
          handleDownloadActiveRoutinePdf(
            previewState.isStudentCopy ? 'student' : 'master',
            previewState.isStudentCopy ? previewState.studentClass : undefined
          )
        }
        downloadPdfLabel={
          previewState.isStudentCopy
            ? tx(language, 'Download Routine (PDF)', 'রুটিন ডাউনলোড (PDF)')
            : tx(language, 'Download Master Routine (PDF)', 'মাস্টার রুটিন ডাউনলোড (PDF)')
        }
        onPrint={() => {
          setPreviewState((prev) => ({ ...prev, open: false }));
          setTimeout(() => window.print(), 150);
        }}
        onClose={() => setPreviewState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
