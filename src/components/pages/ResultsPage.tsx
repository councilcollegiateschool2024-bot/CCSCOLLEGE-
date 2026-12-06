import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  QrCode,
  Save,
  Share2,
  ShieldCheck,
  Sliders,
  User,
  Users,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  buildMarksheetRecordFromLocal,
  buildMarksheetVerifyUrl,
  downloadMarksheetPng,
  renderMarksheetToPngDataUrl,
} from '../../lib/marksheetImage';
import {
  downloadUniversalBlob,
  renderImageDataUrlToA4PdfBlob,
  shareUniversalFile,
} from '../../lib/universalDownload';
import {
  buildExaminationOptions,
  compareRollAsc,
  extractEducationYear,
  extractTutorialExamDate,
  formatDateDMY,
  formatOrdinalRank,
  formatSubjectLabel,
  formatTutorialExamName,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  localizeExamName,
  matchesExamFilter,
  mergeAndRecalculateTabulationResults,
  normalizeClassNameKey,
  normalizeSubjectKey,
  resolveAssignedClassTeacher,
  resolveExamSubjectRule,
  resolveOfficialSubject,
  scoreToGrade,
} from '../../lib/utils';
import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  OFFICIAL_SUBJECTS,
  getNextPromotionTarget,
  type ClassSubjectMarkRule,
  type ExamResultRecord,
} from '../../types';
import { MarkSystemEditor } from '../MarkSystemEditor';
import { MarksheetVerifyView } from '../MarksheetVerifyView';

interface StudentSubjectDraft {
  written: string;
  oral: string;
  practical: string;
  hasExisting: boolean;
}

function parseMarkInput(raw: string): number {
  if (raw.trim() === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

export const ResultsPage: React.FC = () => {
  const {
    effectiveRole,
    currentProfile,
    language,
    staff,
    users,
    settings,
    markSystem,
    schoolLogoUrl,
    students,
    linkedStudents,
    linkedStudent,
    results,
    saveExamSubjectMarkRule,
    saveSubjectMarksBatch,
    syncMarksheetSnapshot,
    promoteStudents,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const [marksheetQrUrl, setMarksheetQrUrl] = useState<string>('');
  const [downloadingMsImage, setDownloadingMsImage] = useState(false);
  const [downloadingMsPdf, setDownloadingMsPdf] = useState(false);
  const [sharingMsPdf, setSharingMsPdf] = useState(false);
  const [previewVerifyOpen, setPreviewVerifyOpen] = useState(false);

  const isStudent = effectiveRole === 'student';
  const canEnterMarks = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(
    effectiveRole
  );
  // Strictly Admin & Headteacher only for Main Exam & Class Mark System settings
  const canEditMarkSystem = ['headteacher', 'admin'].includes(effectiveRole);

  const defaultEducationYear = useMemo(
    () => extractEducationYear(settings.academicSession),
    [settings.academicSession]
  );

  const yearOptions = useMemo(() => {
    const base = Number(defaultEducationYear) || 2026;
    const set = new Set<string>([
      String(base - 1),
      String(base),
      String(base + 1),
      String(base + 2),
    ]);
    return Array.from(set).sort();
  }, [defaultEducationYear]);

  // Resolve Teacher's assigned classes & official subjects from user profile + staff directory
  const teacherAssignments = useMemo(() => {
    const classSet = new Set<string>();
    const subjectSet = new Set<string>();
    if (!currentProfile) return { classSet, subjectSet };

    const matchingStaff = staff.find(
      (m) =>
        (currentProfile.normalizedPhone && m.normalizedPhone === currentProfile.normalizedPhone) ||
        m.fullName.trim().toLowerCase() === currentProfile.fullName.trim().toLowerCase()
    );

    const rawClasses = [
      ...(currentProfile.assignedClasses || []),
      ...(matchingStaff?.assignedClasses || []),
    ];
    for (const cls of rawClasses) {
      const matched = CLASS_LIST.find(
        (c) => c.toLowerCase() === String(cls || '').trim().toLowerCase()
      );
      if (matched) classSet.add(matched);
    }

    const rawSubjects = [
      ...(currentProfile.subjects || []),
      ...(matchingStaff?.subjects || []),
    ];
    for (const sub of rawSubjects) {
      const trimmed = String(sub || '').trim();
      if (!trimmed) continue;
      const official = resolveOfficialSubject(trimmed);
      if (OFFICIAL_SUBJECTS.some((o) => o.name === official.name)) {
        subjectSet.add(official.name);
      }
    }

    return { classSet, subjectSet };
  }, [currentProfile, staff]);

  const [mode, setMode] = useState<'entry' | 'tabulation' | 'marksheet' | 'promotion' | 'mark_system'>(() =>
    canEnterMarks ? 'entry' : 'tabulation'
  );

  // Student Class Promotion state (Sequential: Play -> Nursery -> One -> Two -> Three -> Four -> Five -> Graduated/Passed Out)
  const [promoFromClass, setPromoFromClass] = useState<string>(CLASS_LIST[0]);
  const [promoToClass, setPromoToClass] = useState<string>(getNextPromotionTarget(CLASS_LIST[0]));
  const [promoToSession, setPromoToSession] = useState<string>(
    String((Number(extractEducationYear(settings.academicSession)) || 2026) + 1)
  );
  const [selectedPromoIds, setSelectedPromoIds] = useState<string[]>([]);
  const [promotingBusy, setPromotingBusy] = useState(false);

  // Dynamic Education Year & Exact 5 Official Examinations
  const [educationYear, setEducationYear] = useState<string>(defaultEducationYear);
  const examOptions = useMemo(
    () => buildExaminationOptions(educationYear, language),
    [educationYear, language]
  );

  // Cascading Step 1 -> (Mandatory Exam Date for Tutorial) -> Step 2 (Class) -> Step 3 (Subject)
  const [selectedExamKey, setSelectedExamKey] = useState<string>('');
  const [tutorialExamDate, setTutorialExamDate] = useState<string>('');
  const [selectedClass, setSelectedClass] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');

  // Separate filter state for Tabulation view
  const [tabExamKey, setTabExamKey] = useState<string>(OFFICIAL_EXAMINATIONS[0].key);
  const [tabTutorialDate, setTabTutorialDate] = useState<string>('');
  const [tabClass, setTabClass] = useState<string>(
    linkedStudent?.className || CLASS_LIST[0]
  );

  const [activeMarksheet, setActiveMarksheet] = useState<ExamResultRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [savedRuleBanner, setSavedRuleBanner] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  // Sync educationYear if school settings academicSession changes
  useEffect(() => {
    setEducationYear(defaultEducationYear);
  }, [defaultEducationYear]);

  // Generate verifiable MarkSheet QR code and sync public snapshot whenever activeMarksheet changes
  useEffect(() => {
    if (!activeMarksheet) {
      setMarksheetQrUrl('');
      return;
    }
    let cancelled = false;
    const verifyUrl = buildMarksheetVerifyUrl({
      resultId: activeMarksheet.id,
      studentId: activeMarksheet.studentId,
      examName: activeMarksheet.examName,
      session: activeMarksheet.session,
    });
    QRCode.toDataURL(verifyUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setMarksheetQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setMarksheetQrUrl('');
      });

    void syncMarksheetSnapshot(activeMarksheet);

    return () => {
      cancelled = true;
    };
  }, [activeMarksheet, syncMarksheetSnapshot]);

  // Strict separation: Tutorial Examination requires Exam Date & supports inline Total/Pass Mark editing
  const isTutorialExam = selectedExamKey === 'tutorial';
  const isExamStepReady = Boolean(
    selectedExamKey && (!isTutorialExam || tutorialExamDate.trim().length > 0)
  );

  // Canonical English exam name for storage & lookup
  const selectedExamName = useMemo(() => {
    if (!selectedExamKey) return '';
    if (isTutorialExam) {
      return tutorialExamDate.trim()
        ? formatTutorialExamName(educationYear, tutorialExamDate.trim())
        : '';
    }
    const match = examOptions.find((e) => e.key === selectedExamKey);
    return match ? match.value : '';
  }, [educationYear, examOptions, isTutorialExam, selectedExamKey, tutorialExamDate]);

  const tabExamName = useMemo(() => {
    const match = examOptions.find((e) => e.key === tabExamKey) || examOptions[0];
    return match ? match.value : `Tutorial Examination ${educationYear}`;
  }, [educationYear, examOptions, tabExamKey]);

  // Available recorded Tutorial Exam dates for Tabulation filtering
  const recordedTutorialDates = useMemo(() => {
    if (tabExamKey !== 'tutorial') return [];
    const dates = new Set<string>();
    for (const r of results) {
      if (
        !matchesExamFilter(r, {
          className: tabClass,
          examKey: 'tutorial',
          educationYear,
          fallbackYear: educationYear,
        })
      ) {
        continue;
      }
      const dt = extractTutorialExamDate(r.examName);
      if (dt) dates.add(dt);
    }
    return Array.from(dates).sort((a, b) => b.localeCompare(a));
  }, [educationYear, results, tabClass, tabExamKey]);

  useEffect(() => {
    if (tabExamKey !== 'tutorial') {
      setTabTutorialDate('');
    } else if (tabTutorialDate && !recordedTutorialDates.includes(tabTutorialDate)) {
      setTabTutorialDate('');
    }
  }, [recordedTutorialDates, tabExamKey, tabTutorialDate]);

  const classRules = useMemo<ClassSubjectMarkRule[]>(
    () => (selectedClass ? markSystem.classes[selectedClass] || [] : []),
    [markSystem.classes, selectedClass]
  );

  // Organize class subjects: Teacher's assigned subjects first, then other active subjects, then remaining official subjects
  const subjectGroups = useMemo(() => {
    const enabled = classRules.filter((r) => r.enabled);
    const disabled = classRules.filter((r) => !r.enabled);
    const assigned = enabled.filter((r) => teacherAssignments.subjectSet.has(r.name));
    const otherEnabled = enabled.filter((r) => !teacherAssignments.subjectSet.has(r.name));
    return {
      assigned,
      otherEnabled,
      disabled,
      ordered: [...assigned, ...otherEnabled, ...disabled],
    };
  }, [classRules, teacherAssignments.subjectSet]);

  // Resolved authoritative rule for (selectedExamName, selectedClass, selectedSubject)
  const persistedExamRule = useMemo(() => {
    if (!selectedExamName || !selectedClass || !selectedSubject) return null;
    return resolveExamSubjectRule(markSystem, selectedExamName, selectedClass, selectedSubject);
  }, [markSystem, selectedClass, selectedExamName, selectedSubject]);

  // Step 4 Draft inputs for Total Mark & Pass Mark
  const [draftFullMarks, setDraftFullMarks] = useState<string>('100');
  const [draftPassMarks, setDraftPassMarks] = useState<string>('33');
  const [ruleDirty, setRuleDirty] = useState(false);

  useEffect(() => {
    if (!persistedExamRule) return;
    setDraftFullMarks(String(persistedExamRule.fullMarks));
    setDraftPassMarks(String(persistedExamRule.passMarks));
    setRuleDirty(false);
    setSavedRuleBanner(null);
  }, [
    persistedExamRule?.code,
    persistedExamRule?.fullMarks,
    persistedExamRule?.passMarks,
    selectedExamName,
    selectedClass,
    selectedSubject,
  ]);

  // Validate Step 4 Total Mark & Pass Mark inputs
  const step4Validation = useMemo(() => {
    const full = Number(draftFullMarks);
    const pass = Number(draftPassMarks);
    if (draftFullMarks.trim() === '' || !Number.isFinite(full) || full < 1 || full > 500) {
      return {
        valid: false,
        fullMarks: persistedExamRule?.fullMarks ?? 100,
        passMarks: persistedExamRule?.passMarks ?? 33,
        error: tx(
          language,
          'Total Mark must be a valid number between 1 and 500.',
          'পূর্ণমান ১ থেকে ৫০০-এর মধ্যে একটি সঠিক সংখ্যা হতে হবে।'
        ),
      };
    }
    if (draftPassMarks.trim() === '' || !Number.isFinite(pass) || pass < 0 || pass > full) {
      return {
        valid: false,
        fullMarks: Math.round(full),
        passMarks: Math.min(Math.round(full), persistedExamRule?.passMarks ?? 0),
        error: tx(
          language,
          `Pass Mark must be between 0 and Total Mark (${Math.round(full)}).`,
          `পাশ নম্বর ০ থেকে পূর্ণমান (${fmtDigits(Math.round(full), 'bn')})-এর মধ্যে হতে হবে।`
        ),
      };
    }
    return {
      valid: true,
      fullMarks: Math.round(full),
      passMarks: Math.round(pass),
      error: null,
    };
  }, [draftFullMarks, draftPassMarks, language, persistedExamRule]);

  // Live effective rule:
  // - For Tutorial Examination ONLY: combines persisted rule with live inline Step 4 Total/Pass Mark
  // - For all 4 Main Examinations: strictly uses the pre-configured persisted rule from Admin/Academic Settings
  const activeRule = useMemo<ClassSubjectMarkRule | null>(() => {
    if (!persistedExamRule) return null;
    if (!isTutorialExam) {
      return persistedExamRule;
    }

    const liveFull = step4Validation.fullMarks;
    const livePass = step4Validation.passMarks;

    if (liveFull === persistedExamRule.fullMarks) {
      return {
        ...persistedExamRule,
        fullMarks: liveFull,
        passMarks: livePass,
      };
    }

    const isPracticalOnly =
      persistedExamRule.writtenMarks === 0 &&
      persistedExamRule.oralMarks === 0 &&
      persistedExamRule.practicalMarks > 0;

    return {
      ...persistedExamRule,
      fullMarks: liveFull,
      passMarks: livePass,
      writtenMarks: isPracticalOnly ? 0 : liveFull,
      oralMarks: 0,
      practicalMarks: isPracticalOnly ? liveFull : 0,
    };
  }, [isTutorialExam, persistedExamRule, step4Validation.fullMarks, step4Validation.passMarks]);

  const showWritten = Boolean(activeRule && activeRule.writtenMarks > 0);
  const showOral = Boolean(activeRule && activeRule.oralMarks > 0);
  const showPractical = Boolean(activeRule && activeRule.practicalMarks > 0);
  const isSingleMarkColumn =
    (showWritten ? 1 : 0) + (showOral ? 1 : 0) + (showPractical ? 1 : 0) === 1;

  // Strictly sort students numerically by Roll Number ascending (1, 2, 3, 4...)
  const classStudents = useMemo(
    () =>
      selectedClass
        ? students
            .filter(
              (s) =>
                normalizeClassNameKey(s.className) === normalizeClassNameKey(selectedClass) &&
                s.status !== 'alumni'
            )
            .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber))
        : [],
    [selectedClass, students]
  );

  // Per-student draft state for the selected (Exam, Class, Subject)
  const [studentDrafts, setStudentDrafts] = useState<Record<string, StudentSubjectDraft>>({});

  // Hydrate student drafts from saved results whenever Exam, Class, Subject, or saved results change
  useEffect(() => {
    if (mode !== 'entry' || !activeRule || !selectedExamName || !selectedClass) return;
    const targetSubKey = normalizeSubjectKey(activeRule.name, activeRule.code);
    const matchingBucket = mergeAndRecalculateTabulationResults(
      results.filter((r) =>
        matchesExamFilter(r, {
          className: selectedClass,
          examKey: selectedExamKey,
          examName: selectedExamName,
          educationYear,
          tutorialDate: isTutorialExam ? tutorialExamDate.trim() : '',
          fallbackYear: educationYear,
        })
      ),
      markSystem.gradeScale,
      students
    );
    const byStudentId = new Map<string, ExamResultRecord>();
    for (const rec of matchingBucket) {
      if (rec.studentId) byStudentId.set(rec.studentId, rec);
    }

    const nextDrafts: Record<string, StudentSubjectDraft> = {};

    for (const stu of classStudents) {
      const existingResult = byStudentId.get(stu.id);
      const existingSub = existingResult?.subjects.find(
        (s) => normalizeSubjectKey(s.subject, s.subjectCode) === targetSubKey
      );

      if (existingSub) {
        if (isSingleMarkColumn) {
          nextDrafts[stu.id] = {
            written: showWritten ? String(existingSub.obtainedMarks) : '',
            oral: showOral ? String(existingSub.obtainedMarks) : '',
            practical: showPractical ? String(existingSub.obtainedMarks) : '',
            hasExisting: true,
          };
        } else {
          const savedW =
            existingSub.writtenMarks !== undefined
              ? existingSub.writtenMarks
              : activeRule.writtenMarks > 0
                ? Math.min(activeRule.writtenMarks, existingSub.obtainedMarks)
                : 0;
          const savedO = existingSub.oralMarks ?? 0;
          const savedP = existingSub.practicalMarks ?? 0;
          nextDrafts[stu.id] = {
            written: showWritten ? String(savedW) : '',
            oral: showOral ? String(savedO) : '',
            practical: showPractical ? String(savedP) : '',
            hasExisting: true,
          };
        }
      } else {
        nextDrafts[stu.id] = {
          written: '',
          oral: '',
          practical: '',
          hasExisting: false,
        };
      }
    }

    setStudentDrafts(nextDrafts);
    setSavedBanner(null);
  }, [
    activeRule?.code,
    activeRule?.name,
    activeRule?.writtenMarks,
    classStudents,
    educationYear,
    isSingleMarkColumn,
    isTutorialExam,
    markSystem.gradeScale,
    mode,
    results,
    selectedClass,
    selectedExamKey,
    selectedExamName,
    showOral,
    showPractical,
    showWritten,
    students,
    tutorialExamDate,
  ]);

  // Compute live validation, total, pass/fail, and grade for every student row (strictly Roll ascending)
  const evaluatedRows = useMemo(() => {
    if (!activeRule) return [];
    return classStudents.map((stu) => {
      const draft = studentDrafts[stu.id] || {
        written: '',
        oral: '',
        practical: '',
        hasExisting: false,
      };
      const hasAnyInput =
        draft.hasExisting ||
        (showWritten && draft.written.trim() !== '') ||
        (showOral && draft.oral.trim() !== '') ||
        (showPractical && draft.practical.trim() !== '');

      const wNum = showWritten ? parseMarkInput(draft.written) : 0;
      const oNum = showOral ? parseMarkInput(draft.oral) : 0;
      const pNum = showPractical ? parseMarkInput(draft.practical) : 0;

      const writtenError =
        showWritten &&
        draft.written.trim() !== '' &&
        (Number.isNaN(wNum) || wNum < 0 || wNum > activeRule.writtenMarks)
          ? `${tx(language, 'Max', 'সর্বোচ্চ')} ${fmtDigits(activeRule.writtenMarks, language)}`
          : null;
      const oralError =
        showOral &&
        draft.oral.trim() !== '' &&
        (Number.isNaN(oNum) || oNum < 0 || oNum > activeRule.oralMarks)
          ? `${tx(language, 'Max', 'সর্বোচ্চ')} ${fmtDigits(activeRule.oralMarks, language)}`
          : null;
      const practicalError =
        showPractical &&
        draft.practical.trim() !== '' &&
        (Number.isNaN(pNum) || pNum < 0 || pNum > activeRule.practicalMarks)
          ? `${tx(language, 'Max', 'সর্বোচ্চ')} ${fmtDigits(activeRule.practicalMarks, language)}`
          : null;

      const safeW = Number.isNaN(wNum) ? 0 : Math.max(0, wNum);
      const safeO = Number.isNaN(oNum) ? 0 : Math.max(0, oNum);
      const safeP = Number.isNaN(pNum) ? 0 : Math.max(0, pNum);
      const totalObtained = safeW + safeO + safeP;
      const totalError =
        hasAnyInput && totalObtained > activeRule.fullMarks
          ? `${tx(language, 'Exceeds', 'অতিরিক্ত')} (${fmtDigits(activeRule.fullMarks, language)})`
          : null;

      const hasError = Boolean(writtenError || oralError || practicalError || totalError);
      const gradeInfo =
        hasAnyInput && !hasError
          ? scoreToGrade(
              totalObtained,
              activeRule.fullMarks,
              activeRule.passMarks,
              markSystem.gradeScale
            )
          : null;
      const passed =
        hasAnyInput && !hasError ? totalObtained >= activeRule.passMarks && gradeInfo?.grade !== 'F' : null;

      return {
        student: stu,
        draft,
        hasAnyInput,
        writtenVal: safeW,
        oralVal: safeO,
        practicalVal: safeP,
        totalObtained,
        writtenError,
        oralError,
        practicalError,
        totalError,
        hasError,
        gradeInfo,
        passed,
      };
    });
  }, [
    activeRule,
    classStudents,
    language,
    markSystem.gradeScale,
    showOral,
    showPractical,
    showWritten,
    studentDrafts,
  ]);

  const entrySummary = useMemo(() => {
    let entered = 0;
    let passed = 0;
    let failed = 0;
    let errors = 0;
    for (const row of evaluatedRows) {
      if (row.hasError) errors += 1;
      if (row.hasAnyInput) {
        entered += 1;
        if (row.passed === true) passed += 1;
        else if (row.passed === false) failed += 1;
      }
    }
    return { entered, passed, failed, errors };
  }, [evaluatedRows]);

  const updateStudentField = (
    studentId: string,
    field: 'written' | 'oral' | 'practical',
    value: string
  ) => {
    setSavedBanner(null);
    setStudentDrafts((prev) => {
      const current = prev[studentId] || {
        written: '',
        oral: '',
        practical: '',
        hasExisting: false,
      };
      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const handleSaveStep4Rule = async () => {
    if (!isTutorialExam || !selectedExamName || !selectedClass || !selectedSubject) return;
    if (!step4Validation.valid) {
      pushToast('error', step4Validation.error || 'Invalid Total Mark or Pass Mark.');
      return;
    }
    setSavingRule(true);
    try {
      await saveExamSubjectMarkRule({
        examName: selectedExamName,
        className: selectedClass,
        subjectName: selectedSubject,
        fullMarks: step4Validation.fullMarks,
        passMarks: step4Validation.passMarks,
      });
      setRuleDirty(false);
      setSavedRuleBanner(
        tx(
          language,
          `Saved: Total Mark ${step4Validation.fullMarks}, Pass Mark ${step4Validation.passMarks}`,
          `সংরক্ষিত: পূর্ণমান ${fmtDigits(step4Validation.fullMarks, 'bn')}, পাশ নম্বর ${fmtDigits(step4Validation.passMarks, 'bn')}`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to save Total & Pass Mark.', 'পূর্ণমান ও পাশ নম্বর সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSavingRule(false);
    }
  };

  const handleSaveSubjectMarks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isTutorialExam && !tutorialExamDate.trim()) {
      pushToast(
        'error',
        tx(
          language,
          'Please select the mandatory Exam Date for Tutorial Examination.',
          'অনুগ্রহ করে টিউটোরিয়াল পরীক্ষার বাধ্যতামূলক তারিখ নির্বাচন করুন।'
        )
      );
      return;
    }
    if (!selectedExamName || !selectedClass || !activeRule) {
      pushToast(
        'error',
        tx(
          language,
          'Please select Examination, Class, and Subject first.',
          'অনুগ্রহ করে আগে পরীক্ষা, শ্রেণি ও বিষয় নির্বাচন করুন।'
        )
      );
      return;
    }
    if (isTutorialExam && !step4Validation.valid) {
      pushToast('error', step4Validation.error || 'Invalid Total Mark or Pass Mark.');
      return;
    }
    const firstErr = evaluatedRows.find((r) => r.hasError);
    if (firstErr) {
      pushToast(
        'error',
        tx(
          language,
          `Roll ${firstErr.student.rollNumber} (${firstErr.student.fullName}): Entered mark exceeds Total Mark (${activeRule.fullMarks}).`,
          `রোল ${fmtDigits(firstErr.student.rollNumber, 'bn')} (${firstErr.student.fullNameBn || firstErr.student.fullName}): প্রদত্ত নম্বর নির্ধারিত পূর্ণমান (${fmtDigits(activeRule.fullMarks, 'bn')})-এর চেয়ে বেশি।`
        )
      );
      return;
    }

    const entriesToSave = evaluatedRows
      .filter((r) => r.hasAnyInput && r.gradeInfo)
      .map((r) => ({
        studentId: r.student.id,
        studentName: r.student.fullName,
        rollNumber: r.student.rollNumber,
        writtenMarks: showWritten ? r.writtenVal : 0,
        oralMarks: showOral ? r.oralVal : 0,
        practicalMarks: showPractical ? r.practicalVal : 0,
        obtainedMarks: Math.min(activeRule.fullMarks, r.totalObtained),
        grade: r.gradeInfo!.grade,
        gpa: r.gradeInfo!.gpa,
      }));

    if (entriesToSave.length === 0) {
      pushToast(
        'info',
        tx(
          language,
          'Enter marks for at least one student before saving.',
          'সংরক্ষণের আগে অন্তত একজন শিক্ষার্থীর নম্বর লিখুন।'
        )
      );
      return;
    }

    setBusy(true);
    try {
      // ONLY for Tutorial Examination: persist inline Total & Pass Mark changes before saving student marks
      if (isTutorialExam && ruleDirty) {
        await saveExamSubjectMarkRule({
          examName: selectedExamName,
          className: selectedClass,
          subjectName: activeRule.name,
          fullMarks: activeRule.fullMarks,
          passMarks: activeRule.passMarks,
        });
        setRuleDirty(false);
      }

      const savedCount = await saveSubjectMarksBatch({
        examName: selectedExamName,
        session: educationYear || settings.academicSession,
        className: selectedClass,
        subjectCode: activeRule.code,
        subject: activeRule.name,
        fullMarks: activeRule.fullMarks,
        passMarks: activeRule.passMarks,
        writtenFull: activeRule.writtenMarks,
        oralFull: activeRule.oralMarks,
        practicalFull: activeRule.practicalMarks,
        entries: entriesToSave,
      });

      // Immediately sync Tabulation Sheet & MarkSheet filters so newly saved marks appear instantly
      setTabExamKey(selectedExamKey);
      setTabClass(selectedClass);
      setTabTutorialDate(isTutorialExam ? tutorialExamDate.trim() : '');

      setSavedBanner(
        tx(
          language,
          `Saved ${activeRule.code} - ${activeRule.name} marks for ${savedCount} student${savedCount > 1 ? 's' : ''} ✓`,
          `${fmtDigits(activeRule.code, 'bn')} - ${activeRule.name} বিষয়ের নম্বর ${fmtDigits(savedCount, 'bn')} জন শিক্ষার্থীর জন্য সংরক্ষিত হয়েছে ✓`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to save marks', 'নম্বর সংরক্ষণ করা যায়নি')
      );
    } finally {
      setBusy(false);
    }
  };

  // Keep Tabulation filters aligned with Mark Entry selections while working in Mark Entry
  useEffect(() => {
    if (isStudent || mode !== 'entry') return;
    if (selectedExamKey) setTabExamKey(selectedExamKey);
    if (selectedClass) setTabClass(selectedClass);
    if (selectedExamKey === 'tutorial') {
      if (tutorialExamDate.trim()) setTabTutorialDate(tutorialExamDate.trim());
    } else {
      setTabTutorialDate('');
    }
  }, [isStudent, mode, selectedClass, selectedExamKey, tutorialExamDate]);

  // Tabulation Sheet: normalize & merge all saved subject marks per student, live-recalculate Grand Total / GPA / Grade / Merit, then sort strictly by Roll Number ascending (1, 2, 3...)
  const { classResults, meritRankById, tabulationSubjects, tabulationStats } = useMemo(() => {
    const linkedIdSet = new Set(linkedStudents.map((s) => s.id));
    const filteredRaw = isStudent
      ? results.filter((r) => linkedIdSet.has(r.studentId))
      : results.filter((r) =>
          matchesExamFilter(r, {
            className: tabClass,
            examKey: tabExamKey,
            examName: tabExamName,
            educationYear,
            tutorialDate: tabExamKey === 'tutorial' ? tabTutorialDate : '',
            fallbackYear: educationYear,
          })
        );

    const merged = mergeAndRecalculateTabulationResults(
      filteredRaw,
      markSystem.gradeScale,
      students,
      isStudent || (tabExamKey === 'tutorial' && !tabTutorialDate)
    );

    const byMerit = [...merged].sort(
      (a, b) =>
        b.obtainedTotal - a.obtainedTotal ||
        b.gpa - a.gpa ||
        compareRollAsc(a.rollNumber, b.rollNumber)
    );
    const rankMap = new Map<string, number>();
    byMerit.forEach((rec, i) => rankMap.set(rec.id, i + 1));

    const byRollAsc = [...merged].sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber));

    // Collect ordered unique subject columns across all students in this tabulation view
    const subjectColMap = new Map<
      string,
      { key: string; code: string; name: string; fullMarks: number }
    >();
    for (const rec of byRollAsc) {
      for (const sub of rec.subjects) {
        const key = normalizeSubjectKey(sub.subject, sub.subjectCode);
        if (!key || subjectColMap.has(key)) continue;
        const official = resolveOfficialSubject(sub.subject, sub.subjectCode);
        subjectColMap.set(key, {
          key,
          code: String(sub.subjectCode || official.code || '').trim(),
          name: String(sub.subject || official.name || '').trim(),
          fullMarks: Number(sub.fullMarks) || 100,
        });
      }
    }
    const orderedSubjects = Array.from(subjectColMap.values()).sort((a, b) => {
      const cA = parseInt(a.code || '9999', 10);
      const cB = parseInt(b.code || '9999', 10);
      if (Number.isFinite(cA) && Number.isFinite(cB) && cA !== cB) return cA - cB;
      return a.name.localeCompare(b.name);
    });

    const passedCount = byRollAsc.filter((r) => r.letterGrade !== 'F' && r.gpa > 0).length;
    const highestTotal =
      byRollAsc.length > 0 ? Math.max(...byRollAsc.map((r) => Number(r.obtainedTotal) || 0)) : 0;

    return {
      classResults: byRollAsc,
      meritRankById: rankMap,
      tabulationSubjects: orderedSubjects,
      tabulationStats: {
        totalStudents: byRollAsc.length,
        passedCount,
        failedCount: byRollAsc.length - passedCount,
        highestTotal,
      },
    };
  }, [
    educationYear,
    isStudent,
    linkedStudents,
    markSystem.gradeScale,
    results,
    students,
    tabClass,
    tabExamKey,
    tabExamName,
    tabTutorialDate,
  ]);

  // Auto-refresh open MarkSheet whenever newly saved marks update classResults
  useEffect(() => {
    if (!activeMarksheet) return;
    const refreshed = classResults.find(
      (r) =>
        r.id === activeMarksheet.id ||
        (r.studentId &&
          r.studentId === activeMarksheet.studentId &&
          normalizeClassNameKey(r.className) === normalizeClassNameKey(activeMarksheet.className))
    );
    if (refreshed && refreshed !== activeMarksheet) {
      setActiveMarksheet(refreshed);
    }
  }, [activeMarksheet, classResults]);

  // Promotion candidates enriched with their latest Annual (or most recent) exam result
  const promoNextTarget = getNextPromotionTarget(promoFromClass);
  const promoCandidates = useMemo(() => {
    return students
      .filter(
        (s) =>
          normalizeClassNameKey(s.className) === normalizeClassNameKey(promoFromClass) &&
          s.status !== 'alumni'
      )
      .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber))
      .map((s) => {
        const studentRes = results.filter(
          (r) =>
            r.studentId === s.id &&
            normalizeClassNameKey(r.className) === normalizeClassNameKey(promoFromClass)
        );
        const annualRes =
          studentRes.find((r) => /annual|বার্ষিক/i.test(r.examName || '')) || studentRes[0] || null;
        const isPassed = annualRes ? annualRes.letterGrade !== 'F' && annualRes.gpa > 0 : null;
        return {
          student: s,
          annualRes,
          isPassed,
        };
      });
  }, [promoFromClass, results, students]);

  const printableMeta = getOfficialPrintableMeta(settings);

  return (
    <div className="space-y-4 pb-6">
      {/* Sub-navigation */}
      <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex gap-1.5 flex-wrap">
        {canEnterMarks && (
          <button
            type="button"
            onClick={() => setMode('entry')}
            className={`flex-1 min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
              mode === 'entry' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
            {tx(language, 'Marks Entry', 'নম্বর এন্ট্রি')}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (!isStudent) {
              if (selectedExamKey) setTabExamKey(selectedExamKey);
              if (selectedClass) setTabClass(selectedClass);
              if (selectedExamKey === 'tutorial' && tutorialExamDate.trim()) {
                setTabTutorialDate(tutorialExamDate.trim());
              }
            }
            setMode('tabulation');
          }}
          className={`flex-1 min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            mode === 'tabulation' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'Tabulation', 'ট্যাবুলেশন')} ({fmtDigits(classResults.length, language)})
        </button>
        <button
          type="button"
          onClick={() => {
            if (!isStudent) {
              if (selectedExamKey) setTabExamKey(selectedExamKey);
              if (selectedClass) setTabClass(selectedClass);
              if (selectedExamKey === 'tutorial' && tutorialExamDate.trim()) {
                setTabTutorialDate(tutorialExamDate.trim());
              }
            }
            if (!activeMarksheet && classResults[0]) setActiveMarksheet(classResults[0]);
            setMode('marksheet');
          }}
          className={`flex-1 min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            mode === 'marksheet' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          {tx(language, 'MarkSheet', 'নম্বরপত্র')}
        </button>
        {canEnterMarks && (
          <button
            type="button"
            onClick={() => setMode('promotion')}
            className={`flex-1 min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
              mode === 'promotion' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            {tx(language, 'Promotion', 'শ্রেণি উত্তীর্ণ')}
          </button>
        )}
        {canEditMarkSystem && (
          <button
            type="button"
            onClick={() => setMode('mark_system')}
            className={`flex-1 min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
              mode === 'mark_system' ? 'bg-[#1877F2] text-white' : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            {tx(language, 'Mark System', 'নম্বর পদ্ধতি')}
          </button>
        )}
      </div>

      {/* Student Class Promotion Tab (Inside Results & Marksheet) */}
      {mode === 'promotion' && canEnterMarks && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#050505]">
                  {tx(language, 'Student Class Promotion', 'শিক্ষার্থী শ্রেণি উত্তীর্ণকরণ')}
                </h3>
                <p className="text-xs text-[#65676B]">
                  {tx(
                    language,
                    'Promote students across Play to Five based on annual results and sync automatically.',
                    'বার্ষিক ফলাফলের ভিত্তিতে প্লে থেকে পঞ্চম শ্রেণি পর্যন্ত শিক্ষার্থীদের উত্তীর্ণ করুন।'
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Current Class', 'বর্তমান শ্রেণি')}
              </label>
              <select
                value={promoFromClass}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setPromoFromClass(nextFrom);
                  setPromoToClass(getNextPromotionTarget(nextFrom));
                  setSelectedPromoIds([]);
                }}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
              >
                {CLASS_LIST.map((c) => (
                  <option key={c} value={c}>
                    {localizeClassName(c, language)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'Promote To Class', 'পরবর্তী শ্রেণি')}
              </label>
              <select
                value={promoToClass}
                onChange={(e) => setPromoToClass(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
              >
                <option value={promoNextTarget}>
                  {localizeClassName(promoNextTarget, language)}
                </option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#65676B]">
                {tx(language, 'New Session', 'নতুন শিক্ষাবর্ষ')}
              </label>
              <input
                type="text"
                value={promoToSession}
                onChange={(e) => setPromoToSession(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-mono-num text-[#050505]"
              />
            </div>
          </div>

          {promoCandidates.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  setSelectedPromoIds(
                    promoCandidates
                      .filter((c) => c.isPassed === true)
                      .map((c) => c.student.id)
                  )
                }
                className="min-h-[34px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors"
              >
                {tx(language, 'Select Passed Only', 'শুধু উত্তীর্ণ নির্বাচন')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setSelectedPromoIds(promoCandidates.map((c) => c.student.id))
                }
                className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold transition-colors"
              >
                {tx(language, 'Select All', 'সব নির্বাচন')}
              </button>
              {selectedPromoIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedPromoIds([])}
                  className="min-h-[34px] px-3 rounded-lg bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#65676B] text-xs font-bold transition-colors"
                >
                  {tx(language, 'Clear', 'বাতিল')}
                </button>
              )}
            </div>
          )}

          <div className="border border-[#E4E6EB] rounded-xl divide-y divide-[#E4E6EB]">
            {promoCandidates.length === 0 ? (
              <p className="p-4 text-sm text-[#65676B]">
                {tx(
                  language,
                  `No active students in ${promoFromClass}.`,
                  `${localizeClassName(promoFromClass, 'bn')} শ্রেণিতে কোনো সক্রিয় শিক্ষার্থী নেই।`
                )}
              </p>
            ) : (
              promoCandidates.map(({ student: s, annualRes, isPassed }) => {
                const checked = selectedPromoIds.includes(s.id);
                const displayName =
                  language === 'bn' ? s.fullNameBn || s.fullName : s.fullName;
                return (
                  <label
                    key={s.id}
                    className="px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F7F8FA]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPromoIds((prev) =>
                            checked ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                          )
                        }
                        className="w-4 h-4 accent-[#1877F2] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#050505] truncate">{displayName}</p>
                        <p className="text-xs text-[#65676B] flex items-center gap-1.5 flex-wrap">
                          <span>
                            {tx(language, 'Roll', 'রোল')} {fmtDigits(s.rollNumber, language)}
                          </span>
                          {annualRes ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  isPassed
                                    ? 'font-semibold text-emerald-700'
                                    : 'font-semibold text-[#E41E3F]'
                                }
                              >
                                GPA {fmtDigits(annualRes.gpa.toFixed(2), language)} ({annualRes.letterGrade})
                              </span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{tx(language, 'No exam result yet', 'ফলাফল এন্ট্রি হয়নি')}</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-[#1877F2] font-semibold shrink-0">
                      {localizeClassName(promoFromClass, language)} → {localizeClassName(promoToClass, language)}
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <button
            type="button"
            disabled={selectedPromoIds.length === 0 || promotingBusy}
            onClick={async () => {
              setPromotingBusy(true);
              try {
                await promoteStudents(selectedPromoIds, promoToClass, promoToSession);
                setSelectedPromoIds([]);
              } finally {
                setPromotingBusy(false);
              }
            }}
            className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowUpRight className="w-4 h-4" />
            {promotingBusy
              ? tx(language, 'Promoting...', 'উত্তীর্ণ করা হচ্ছে...')
              : tx(
                  language,
                  `Promote ${selectedPromoIds.length} Selected Student(s) to ${promoToClass}`,
                  `নির্বাচিত ${fmtDigits(selectedPromoIds.length, 'bn')} জন শিক্ষার্থীকে ${localizeClassName(promoToClass, 'bn')} শ্রেণিতে উত্তীর্ণ করুন`
                )}
          </button>
        </div>
      )}

      {/* Mark System Tab (Assistant Teachers, Headteacher & Admin) */}
      {mode === 'mark_system' && canEditMarkSystem && (
        <MarkSystemEditor initialClass={selectedClass || tabClass || CLASS_LIST[0]} />
      )}

      {/* ========================================================================
          CASCADING STEP-BY-STEP EXAM & MARK ENTRY WORKFLOW (Steps 1 -> 5)
         ======================================================================== */}
      {mode === 'entry' && canEnterMarks && (
        <div className="space-y-4">
          {/* Cascading Selection Card: Step 1 (Examination + Education Year) -> Step 2 (Class) -> Step 3 (Subject) */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap border-b border-[#E4E6EB] pb-3">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-[#050505]">
                  {tx(language, 'Exam & Mark Entry Selection', 'পরীক্ষা ও নম্বর এন্ট্রি নির্বাচন')}
                </h2>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'Select Examination, Class, and Subject. Tutorial Exam uses an Exam Date with inline Total/Pass Mark setup; Main Exams use pre-configured Admin Settings.',
                    'ধাপে ধাপে পরীক্ষা, শ্রেণি ও বিষয় নির্বাচন করুন। টিউটোরিয়াল পরীক্ষার জন্য তারিখ ও পূর্ণমান/পাশ নম্বর এখানেই সেট করা যায়; মূল পরীক্ষাগুলোর নম্বর অ্যাডমিন সেটিংস থেকে নির্ধারিত।'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-[#65676B]">
                  {tx(language, 'Education Year:', 'শিক্ষাবর্ষ:')}
                </label>
                <select
                  value={educationYear}
                  onChange={(e) => {
                    setEducationYear(e.target.value);
                    setSavedBanner(null);
                    setSavedRuleBanner(null);
                  }}
                  aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                  className="h-9 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs font-extrabold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                >
                  {yearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {fmtDigits(yr, language)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* STEP 1: Examination Dropdown with Education Year (+ Mandatory Exam Date for Tutorial Exam ONLY) */}
              <div className="rounded-xl border border-[#E4E6EB] bg-[#FAFBFD] p-3 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
                  <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                    {fmtDigits(1, language)}
                  </span>
                  {tx(language, 'Select Examination', 'পরীক্ষা নির্বাচন করুন')}
                </label>
                <select
                  value={selectedExamKey}
                  onChange={(e) => {
                    const nextExam = e.target.value;
                    setSelectedExamKey(nextExam);
                    if (!nextExam) {
                      setTutorialExamDate('');
                      setSelectedClass('');
                      setSelectedSubject('');
                    } else if (nextExam !== 'tutorial') {
                      setTutorialExamDate('');
                    }
                    setSavedBanner(null);
                    setSavedRuleBanner(null);
                  }}
                  aria-label={tx(language, 'Select Examination', 'পরীক্ষা নির্বাচন করুন')}
                  className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                >
                  <option value="">
                    {tx(language, '-- Select Examination --', '-- পরীক্ষা নির্বাচন করুন --')}
                  </option>
                  {examOptions.map((ex) => (
                    <option key={ex.key} value={ex.key}>
                      {ex.label}
                    </option>
                  ))}
                </select>

                {/* Mandatory Exam Date ONLY when Tutorial Examination is selected */}
                {isTutorialExam && (
                  <div
                    className={`rounded-xl p-2.5 border space-y-1 ${
                      tutorialExamDate
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : 'bg-amber-50 border-amber-300'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
                      <Calendar className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                      {tx(language, 'Exam Date', 'পরীক্ষার তারিখ')}{' '}
                      <span className="text-[#E41E3F]">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={tutorialExamDate}
                      onChange={(e) => {
                        setTutorialExamDate(e.target.value);
                        setSavedBanner(null);
                        setSavedRuleBanner(null);
                      }}
                      aria-label={tx(language, 'Exam Date', 'পরীক্ষার তারিখ')}
                      className="w-full h-10 px-3 rounded-lg bg-white border border-[#CED0D4] text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                    />
                    {tutorialExamDate ? (
                      <p className="text-[11px] font-bold text-emerald-700 font-mono-num">
                        {tx(language, 'Selected Date:', 'নির্বাচিত তারিখ:')}{' '}
                        {formatDateDMY(tutorialExamDate, language)}
                      </p>
                    ) : (
                      <p className="text-[11px] font-semibold text-amber-800">
                        {tx(
                          language,
                          'Exam Date is required before selecting Class & Subject.',
                          'শ্রেণি ও বিষয় নির্বাচনের আগে পরীক্ষার তারিখ দেওয়া বাধ্যতামূলক।'
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* STEP 2: Class Dropdown (appears once Exam & mandatory Tutorial Exam Date are selected) */}
              {isExamStepReady ? (
                <div className="rounded-xl border border-[#1877F2]/30 bg-[#F7FAFF] p-3 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
                    <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {fmtDigits(2, language)}
                    </span>
                    {tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                  </label>
                  <select
                    value={selectedClass}
                    onChange={(e) => {
                      const nextCls = e.target.value;
                      setSelectedClass(nextCls);
                      setSelectedSubject('');
                      setSavedBanner(null);
                      setSavedRuleBanner(null);
                    }}
                    aria-label={tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                    className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">
                      {tx(language, '-- Select Class --', '-- শ্রেণি নির্বাচন করুন --')}
                    </option>
                    {CLASS_LIST.map((c) => {
                      const isAssignedCls =
                        effectiveRole === 'teacher' && teacherAssignments.classSet.has(c);
                      const clsLabel = localizeClassName(c, language);
                      return (
                        <option key={c} value={c}>
                          {isAssignedCls
                            ? `${clsLabel} (${tx(language, 'Assigned', 'নির্ধারিত')})`
                            : clsLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#CED0D4] bg-[#F7F8FA] p-3 flex flex-col justify-center">
                  <p className="text-xs font-bold text-[#65676B]">
                    {tx(language, 'Step 2: Select Class', 'ধাপ ২: শ্রেণি নির্বাচন')}
                  </p>
                  <p className="text-[11px] text-[#65676B] mt-0.5">
                    {isTutorialExam
                      ? tx(
                          language,
                          'Select the mandatory Exam Date first.',
                          'আগে টিউটোরিয়াল পরীক্ষার তারিখ নির্বাচন করুন।'
                        )
                      : tx(
                          language,
                          'Choose an examination first.',
                          'আগে একটি পরীক্ষা নির্বাচন করুন।'
                        )}
                  </p>
                </div>
              )}

              {/* STEP 3: Subject Dropdown (appears after selecting Class) */}
              {isExamStepReady && selectedClass ? (
                <div className="rounded-xl border border-[#1877F2]/30 bg-[#F7FAFF] p-3 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
                    <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {fmtDigits(3, language)}
                    </span>
                    {tx(language, 'Select Subject', 'বিষয় নির্বাচন করুন')}
                  </label>
                  <select
                    value={selectedSubject}
                    onChange={(e) => {
                      setSelectedSubject(e.target.value);
                      setSavedBanner(null);
                      setSavedRuleBanner(null);
                    }}
                    aria-label={tx(language, 'Select Subject', 'বিষয় নির্বাচন করুন')}
                    className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  >
                    <option value="">
                      {tx(language, '-- Select Subject --', '-- বিষয় নির্বাচন করুন --')}
                    </option>
                    {subjectGroups.assigned.length > 0 && (
                      <optgroup label={tx(language, 'My Assigned Subjects', 'আমার নির্ধারিত বিষয়সমূহ')}>
                        {subjectGroups.assigned.map((r) => (
                          <option key={`assigned-${r.name}`} value={r.name}>
                            ★ {fmtDigits(r.code, language)} - {r.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {subjectGroups.otherEnabled.length > 0 && (
                      <optgroup
                        label={
                          subjectGroups.assigned.length > 0
                            ? `${tx(language, 'Other Active Subjects', 'অন্যান্য সক্রিয় বিষয়')} (${localizeClassName(selectedClass, language)})`
                            : `${tx(language, 'Active Subjects', 'সক্রিয় বিষয়সমূহ')} (${localizeClassName(selectedClass, language)})`
                        }
                      >
                        {subjectGroups.otherEnabled.map((r) => (
                          <option key={`enabled-${r.name}`} value={r.name}>
                            {fmtDigits(r.code, language)} - {r.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {subjectGroups.disabled.length > 0 && (
                      <optgroup label={tx(language, 'Other Official Subjects', 'অন্যান্য অফিসিয়াল বিষয়')}>
                        {subjectGroups.disabled.map((r) => (
                          <option key={`other-${r.name}`} value={r.name}>
                            {fmtDigits(r.code, language)} - {r.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#CED0D4] bg-[#F7F8FA] p-3 flex flex-col justify-center">
                  <p className="text-xs font-bold text-[#65676B]">
                    {tx(language, 'Step 3: Select Subject', 'ধাপ ৩: বিষয় নির্বাচন')}
                  </p>
                  <p className="text-[11px] text-[#65676B] mt-0.5">
                    {tx(language, 'Choose a class first.', 'আগে একটি শ্রেণি নির্বাচন করুন।')}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* STEP 4 (TUTORIAL EXAMINATION ONLY): Inline Editable Total Mark & Pass Mark Setup */}
          {isTutorialExam && isExamStepReady && selectedExamName && selectedClass && selectedSubject && activeRule && (
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3.5 border border-[#1877F2]/20">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {fmtDigits(4, language)}
                    </span>
                    <h3 className="text-sm font-extrabold text-[#050505]">
                      {tx(
                        language,
                        'Tutorial Exam — Total Mark & Pass Mark Setup',
                        'টিউটোরিয়াল পরীক্ষা — পূর্ণমান ও পাশ নম্বর সেটআপ'
                      )}
                    </h3>
                  </div>
                  <p className="text-xs text-[#65676B] mt-1">
                    <strong className="text-[#050505]">
                      {localizeExamName(selectedExamName, language)}
                    </strong>{' '}
                    · {tx(language, 'Class', 'শ্রেণি')}{' '}
                    <strong className="text-[#050505]">
                      {localizeClassName(selectedClass, language)}
                    </strong>{' '}
                    ·{' '}
                    <strong className="text-[#1877F2]">
                      {fmtDigits(activeRule.code, language)} - {activeRule.name}
                    </strong>
                  </p>
                </div>
                {persistedExamRule?.hasExamOverride && !ruleDirty && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-700 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {tx(language, 'Saved for this Date', 'এই তারিখের জন্য সংরক্ষিত')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, 'Total Mark', 'পূর্ণমান')} <span className="text-[#E41E3F]">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={draftFullMarks}
                    onChange={(e) => {
                      setDraftFullMarks(e.target.value);
                      setRuleDirty(true);
                      setSavedRuleBanner(null);
                    }}
                    aria-label={tx(language, 'Total Mark', 'পূর্ণমান')}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-extrabold font-mono-num text-[#050505] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#050505] mb-1">
                    {tx(language, 'Pass Mark', 'পাশ নম্বর')} <span className="text-[#E41E3F]">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={step4Validation.fullMarks}
                    value={draftPassMarks}
                    onChange={(e) => {
                      setDraftPassMarks(e.target.value);
                      setRuleDirty(true);
                      setSavedRuleBanner(null);
                    }}
                    aria-label={tx(language, 'Pass Mark', 'পাশ নম্বর')}
                    className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] border border-[#CED0D4] text-sm font-extrabold font-mono-num text-[#050505] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                  />
                </div>
                <div>
                  <button
                    type="button"
                    disabled={savingRule || !step4Validation.valid}
                    onClick={() => void handleSaveStep4Rule()}
                    className="w-full h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    {savingRule
                      ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                      : tx(language, 'Save Total & Pass Mark', 'পূর্ণমান ও পাশ নম্বর সংরক্ষণ')}
                  </button>
                </div>
              </div>

              {step4Validation.error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-[#E41E3F] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{step4Validation.error}</span>
                </div>
              )}

              {savedRuleBanner && !step4Validation.error && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{savedRuleBanner}</span>
                </div>
              )}
            </div>
          )}

          {/* MAIN EXAMINATIONS ONLY: Strictly Read-Only Pre-Configured Total Mark & Pass Mark Display (NO Edit Inputs) */}
          {!isTutorialExam && isExamStepReady && selectedExamName && selectedClass && selectedSubject && activeRule && (
            <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 border border-[#E4E6EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F0F2F5] border border-[#CED0D4] text-[11px] font-bold text-[#65676B]">
                    <Lock className="w-3 h-3" />
                    {tx(
                      language,
                      'Settings-Controlled (Read-Only)',
                      'সেটিংস থেকে নির্ধারিত (শুধু পাঠযোগ্য)'
                    )}
                  </span>
                  <span className="text-xs font-bold text-[#050505]">
                    {localizeExamName(selectedExamName, language)} ·{' '}
                    {localizeClassName(selectedClass, language)} ·{' '}
                    <span className="text-[#1877F2]">
                      {fmtDigits(activeRule.code, language)} - {activeRule.name}
                    </span>
                  </span>
                </div>
                <p className="text-[11px] text-[#65676B]">
                  {tx(
                    language,
                    'Total Mark and Pass Mark for Main Examinations are pre-configured in Admin / Academic Settings.',
                    'মূল পরীক্ষাগুলোর পূর্ণমান ও পাশ নম্বর অ্যাডমিন / একাডেমিক সেটিংস থেকে পূর্বেই নির্ধারিত।'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-1.5 rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] text-xs font-extrabold font-mono-num text-[#050505]">
                  {tx(language, 'Total Mark:', 'পূর্ণমান:')}{' '}
                  <span className="text-[#1877F2]">
                    {fmtDigits(activeRule.fullMarks, language)}
                  </span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-extrabold font-mono-num text-emerald-800">
                  {tx(language, 'Pass Mark:', 'পাশ নম্বর:')}{' '}
                  {fmtDigits(activeRule.passMarks, language)}
                </div>
                {canEditMarkSystem && (
                  <button
                    type="button"
                    onClick={() => setMode('mark_system')}
                    className="min-h-[34px] px-2.5 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    {tx(language, 'Admin Settings', 'অ্যাডমিন সেটিংস')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STUDENT MARK ENTRY TABLE (Step 5 for Tutorial, Step 4 for Main Exams) */}
          {isExamStepReady && selectedExamName && selectedClass && selectedSubject && activeRule && (
            <form
              onSubmit={handleSaveSubjectMarks}
              className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4"
            >
              <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-extrabold text-[#050505] flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {fmtDigits(isTutorialExam ? 5 : 4, language)}
                    </span>
                    <BookOpen className="w-4 h-4 text-[#1877F2]" />
                    {fmtDigits(activeRule.code, language)} - {activeRule.name}
                    <span className="text-xs font-bold text-[#65676B]">
                      · {tx(language, 'Class', 'শ্রেণি')} {localizeClassName(selectedClass, language)}
                    </span>
                  </h3>
                  <p className="text-xs text-[#65676B] mt-0.5">
                    {localizeExamName(selectedExamName, language)} ·{' '}
                    {tx(
                      language,
                      'Students sorted by Roll Number (1, 2, 3...)',
                      'শিক্ষার্থীরা রোল নম্বর অনুযায়ী ক্রমানুসারে সাজানো (১, ২, ৩...)'
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold font-mono-num">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E4E6EB] text-[#050505]">
                    {tx(language, 'Total Mark:', 'পূর্ণমান:')}{' '}
                    {fmtDigits(activeRule.fullMarks, language)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E4E6EB] text-emerald-700">
                    {tx(language, 'Pass Mark:', 'পাশ নম্বর:')}{' '}
                    {fmtDigits(activeRule.passMarks, language)}
                  </span>
                  {!isSingleMarkColumn && showWritten && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#E7F3FF] text-[#1877F2]">
                      {tx(language, 'Written:', 'লিখিত:')}{' '}
                      {fmtDigits(activeRule.writtenMarks, language)}
                    </span>
                  )}
                  {!isSingleMarkColumn && showOral && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700">
                      {tx(language, 'Oral:', 'মৌখিক:')}{' '}
                      {fmtDigits(activeRule.oralMarks, language)}
                    </span>
                  )}
                  {!isSingleMarkColumn && showPractical && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                      {tx(language, 'Practical:', 'ব্যবহারিক:')}{' '}
                      {fmtDigits(activeRule.practicalMarks, language)}
                    </span>
                  )}
                </div>
              </div>

              {classStudents.length === 0 ? (
                <div className="rounded-xl border border-[#E4E6EB] p-8 text-center text-sm text-[#65676B]">
                  {tx(
                    language,
                    `No students enrolled in Class ${selectedClass} yet.`,
                    `${localizeClassName(selectedClass, 'bn')} শ্রেণিতে এখনো কোনো শিক্ষার্থী ভর্তি নেই।`
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E4E6EB] rounded-xl">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[#F0F2F5] text-left text-xs font-bold text-[#65676B] border-b border-[#E4E6EB]">
                        <th className="px-3 py-2.5 w-16 text-center">
                          {tx(language, 'Roll', 'রোল')}
                        </th>
                        <th className="px-3 py-2.5 min-w-[160px]">
                          {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
                        </th>
                        {isSingleMarkColumn ? (
                          <th className="px-2 py-2.5 text-center w-32">
                            {tx(language, 'Obtained Mark', 'প্রাপ্ত নম্বর')}
                            <span className="block text-[10px] font-mono-num text-[#1877F2]">
                              {tx(language, 'Max', 'সর্বোচ্চ')}{' '}
                              {fmtDigits(activeRule.fullMarks, language)}
                            </span>
                          </th>
                        ) : (
                          <>
                            {showWritten && (
                              <th className="px-2 py-2.5 text-center w-24">
                                {tx(language, 'Written', 'লিখিত')}
                                <span className="block text-[10px] font-mono-num text-[#1877F2]">
                                  {tx(language, 'Max', 'সর্বোচ্চ')}{' '}
                                  {fmtDigits(activeRule.writtenMarks, language)}
                                </span>
                              </th>
                            )}
                            {showOral && (
                              <th className="px-2 py-2.5 text-center w-24">
                                {tx(language, 'Oral', 'মৌখিক')}
                                <span className="block text-[10px] font-mono-num text-indigo-700">
                                  {tx(language, 'Max', 'সর্বোচ্চ')}{' '}
                                  {fmtDigits(activeRule.oralMarks, language)}
                                </span>
                              </th>
                            )}
                            {showPractical && (
                              <th className="px-2 py-2.5 text-center w-24">
                                {tx(language, 'Practical', 'ব্যবহারিক')}
                                <span className="block text-[10px] font-mono-num text-emerald-700">
                                  {tx(language, 'Max', 'সর্বোচ্চ')}{' '}
                                  {fmtDigits(activeRule.practicalMarks, language)}
                                </span>
                              </th>
                            )}
                            <th className="px-2 py-2.5 text-center w-20">
                              {tx(language, 'Total', 'মোট')}
                              <span className="block text-[10px] font-mono-num text-[#65676B]">
                                / {fmtDigits(activeRule.fullMarks, language)}
                              </span>
                            </th>
                          </>
                        )}
                        <th className="px-2 py-2.5 text-center w-24">
                          {tx(language, 'Result', 'ফলাফল')}
                        </th>
                        <th className="px-2 py-2.5 text-center w-24">
                          {tx(language, 'Grade', 'গ্রেড')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E6EB]">
                      {evaluatedRows.map((row) => {
                        const singleField: 'written' | 'oral' | 'practical' = showWritten
                          ? 'written'
                          : showOral
                            ? 'oral'
                            : 'practical';
                        const singleError =
                          row.writtenError || row.oralError || row.practicalError || row.totalError;
                        return (
                          <tr
                            key={row.student.id}
                            className={
                              row.hasError
                                ? 'bg-rose-50/70'
                                : row.passed === true
                                  ? 'bg-emerald-50/35'
                                  : row.passed === false
                                    ? 'bg-rose-50/45'
                                    : 'bg-white'
                            }
                          >
                            <td className="px-3 py-2.5 text-center font-mono-num font-extrabold text-[#1877F2]">
                              {fmtDigits(row.student.rollNumber, language)}
                            </td>
                            <td className="px-3 py-2.5">
                              <p className="font-bold text-[#050505] leading-tight">
                                {language === 'bn'
                                  ? row.student.fullNameBn || row.student.fullName
                                  : row.student.fullName}
                              </p>
                              <p className="text-[11px] text-[#65676B]">
                                {tx(language, 'Section', 'শাখা')} {row.student.section || 'A'}
                              </p>
                            </td>

                            {isSingleMarkColumn ? (
                              <td className="px-2 py-2 text-center align-top">
                                <input
                                  type="number"
                                  min={0}
                                  max={activeRule.fullMarks}
                                  placeholder="—"
                                  aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Obtained Mark', 'প্রাপ্ত নম্বর')}`}
                                  value={row.draft[singleField]}
                                  onChange={(e) =>
                                    updateStudentField(row.student.id, singleField, e.target.value)
                                  }
                                  className={`w-24 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                    singleError
                                      ? 'bg-rose-50 border-[#E41E3F] text-[#E41E3F]'
                                      : 'bg-white border-[#CED0D4] text-[#050505]'
                                  }`}
                                />
                                {singleError && (
                                  <span className="block text-[10px] font-bold text-[#E41E3F] mt-0.5">
                                    {singleError}
                                  </span>
                                )}
                              </td>
                            ) : (
                              <>
                                {showWritten && (
                                  <td className="px-2 py-2 text-center align-top">
                                    <input
                                      type="number"
                                      min={0}
                                      max={activeRule.writtenMarks}
                                      placeholder="—"
                                      aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Written Mark', 'লিখিত নম্বর')}`}
                                      value={row.draft.written}
                                      onChange={(e) =>
                                        updateStudentField(row.student.id, 'written', e.target.value)
                                      }
                                      className={`w-20 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                        row.writtenError
                                          ? 'bg-rose-50 border-[#E41E3F] text-[#E41E3F]'
                                          : 'bg-white border-[#CED0D4] text-[#050505]'
                                      }`}
                                    />
                                    {row.writtenError && (
                                      <span className="block text-[10px] font-bold text-[#E41E3F] mt-0.5">
                                        {row.writtenError}
                                      </span>
                                    )}
                                  </td>
                                )}
                                {showOral && (
                                  <td className="px-2 py-2 text-center align-top">
                                    <input
                                      type="number"
                                      min={0}
                                      max={activeRule.oralMarks}
                                      placeholder="—"
                                      aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Oral Mark', 'মৌখিক নম্বর')}`}
                                      value={row.draft.oral}
                                      onChange={(e) =>
                                        updateStudentField(row.student.id, 'oral', e.target.value)
                                      }
                                      className={`w-20 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                        row.oralError
                                          ? 'bg-rose-50 border-[#E41E3F] text-[#E41E3F]'
                                          : 'bg-white border-[#CED0D4] text-[#050505]'
                                      }`}
                                    />
                                    {row.oralError && (
                                      <span className="block text-[10px] font-bold text-[#E41E3F] mt-0.5">
                                        {row.oralError}
                                      </span>
                                    )}
                                  </td>
                                )}
                                {showPractical && (
                                  <td className="px-2 py-2 text-center align-top">
                                    <input
                                      type="number"
                                      min={0}
                                      max={activeRule.practicalMarks}
                                      placeholder="—"
                                      aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Practical Marks', 'ব্যবহারিক নম্বর')}`}
                                      value={row.draft.practical}
                                      onChange={(e) =>
                                        updateStudentField(
                                          row.student.id,
                                          'practical',
                                          e.target.value
                                        )
                                      }
                                      className={`w-20 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                        row.practicalError
                                          ? 'bg-rose-50 border-[#E41E3F] text-[#E41E3F]'
                                          : 'bg-white border-[#CED0D4] text-[#050505]'
                                      }`}
                                    />
                                    {row.practicalError && (
                                      <span className="block text-[10px] font-bold text-[#E41E3F] mt-0.5">
                                        {row.practicalError}
                                      </span>
                                    )}
                                  </td>
                                )}
                                <td className="px-2 py-2.5 text-center font-mono-num font-extrabold">
                                  {row.hasAnyInput ? (
                                    <span
                                      className={
                                        row.totalError ? 'text-[#E41E3F]' : 'text-[#050505]'
                                      }
                                    >
                                      {fmtDigits(row.totalObtained, language)}
                                    </span>
                                  ) : (
                                    <span className="text-[#CED0D4]">—</span>
                                  )}
                                  {row.totalError && (
                                    <span className="block text-[10px] font-bold text-[#E41E3F]">
                                      {row.totalError}
                                    </span>
                                  )}
                                </td>
                              </>
                            )}

                            <td className="px-2 py-2.5 text-center">
                              {row.hasError ? (
                                <span className="inline-block px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-100 text-[#E41E3F]">
                                  {tx(language, 'Invalid', 'অবৈধ')}
                                </span>
                              ) : row.hasAnyInput && row.passed !== null ? (
                                <span
                                  className={`inline-block px-2.5 py-0.5 rounded-md text-[11px] font-extrabold ${
                                    row.passed
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                      : 'bg-rose-100 text-[#E41E3F] border border-rose-200'
                                  }`}
                                >
                                  {row.passed
                                    ? tx(language, 'Pass', 'উত্তীর্ণ')
                                    : tx(language, 'Fail', 'অনুত্তীর্ণ')}
                                </span>
                              ) : (
                                <span className="text-xs text-[#CED0D4]">—</span>
                              )}
                            </td>

                            <td className="px-2 py-2.5 text-center font-mono-num font-extrabold">
                              {row.gradeInfo ? (
                                <span
                                  className={
                                    row.gradeInfo.grade === 'F'
                                      ? 'text-[#E41E3F]'
                                      : 'text-emerald-700'
                                  }
                                >
                                  {row.gradeInfo.grade} (
                                  {fmtDigits(row.gradeInfo.gpa.toFixed(1), language)})
                                </span>
                              ) : (
                                <span className="text-xs text-[#CED0D4]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Live Summary & Validation Bar */}
              <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB] px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2 text-xs">
                <div className="flex items-center gap-3 flex-wrap font-semibold">
                  <span className="text-[#050505]">
                    {tx(language, 'Entered:', 'এন্ট্রি হয়েছে:')}{' '}
                    <strong className="font-mono-num text-[#1877F2]">
                      {fmtDigits(entrySummary.entered, language)} /{' '}
                      {fmtDigits(classStudents.length, language)}
                    </strong>
                  </span>
                  <span className="text-emerald-700">
                    {tx(language, 'Pass:', 'উত্তীর্ণ:')}{' '}
                    <strong className="font-mono-num">
                      {fmtDigits(entrySummary.passed, language)}
                    </strong>
                  </span>
                  <span className="text-[#E41E3F]">
                    {tx(language, 'Fail:', 'অনুত্তীর্ণ:')}{' '}
                    <strong className="font-mono-num">
                      {fmtDigits(entrySummary.failed, language)}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {entrySummary.errors > 0 && (
                    <span className="inline-flex items-center gap-1 font-bold text-[#E41E3F]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {tx(
                        language,
                        `${entrySummary.errors} mark error${entrySummary.errors > 1 ? 's' : ''} above Total Mark`,
                        `${fmtDigits(entrySummary.errors, 'bn')}টি নম্বর পূর্ণমানের চেয়ে বেশি রয়েছে`
                      )}
                    </span>
                  )}
                  {savedBanner && entrySummary.errors === 0 && (
                    <div className="inline-flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {savedBanner}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedExamKey) setTabExamKey(selectedExamKey);
                          if (selectedClass) setTabClass(selectedClass);
                          if (isTutorialExam && tutorialExamDate.trim()) {
                            setTabTutorialDate(tutorialExamDate.trim());
                          } else {
                            setTabTutorialDate('');
                          }
                          setMode('tabulation');
                        }}
                        className="inline-flex items-center gap-1 font-bold text-[#1877F2] bg-[#E7F3FF] hover:bg-[#D8EAFF] px-2.5 py-1 rounded-lg transition-colors"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        {tx(language, 'Open Tabulation Sheet', 'ট্যাবুলেশন শিট দেখুন')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  busy ||
                  (isTutorialExam && !step4Validation.valid) ||
                  classStudents.length === 0 ||
                  entrySummary.errors > 0 ||
                  entrySummary.entered === 0
                }
                className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                {busy
                  ? tx(language, 'Saving Marks...', 'নম্বর সংরক্ষণ হচ্ছে...')
                  : `${tx(language, 'Save Marks', 'নম্বর সংরক্ষণ করুন')} (${fmtDigits(activeRule.code, language)} - ${activeRule.name})`}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Filters for Tabulation & Marksheet Views */}
      {(mode === 'tabulation' || mode === 'marksheet') && (
        <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 flex flex-wrap gap-2.5 items-center justify-between">
          {isStudent ? (
            <div className="text-xs font-semibold text-[#65676B]">
              {tx(language, 'Showing personal published results for', 'প্রকাশিত ব্যক্তিগত ফলাফল:')}{' '}
              <strong className="text-[#050505]">
                {language === 'bn'
                  ? linkedStudent?.fullNameBn || linkedStudent?.fullName || 'শিক্ষার্থী'
                  : linkedStudent?.fullName || 'Student'}{' '}
                ({localizeClassName(linkedStudent?.className, language)})
              </strong>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2.5 items-center flex-1">
              <select
                value={educationYear}
                onChange={(e) => setEducationYear(e.target.value)}
                aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
                className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-bold font-mono-num text-[#050505]"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {fmtDigits(yr, language)}
                  </option>
                ))}
              </select>
              <select
                value={tabExamKey}
                onChange={(e) => setTabExamKey(e.target.value)}
                aria-label={tx(language, 'Select Examination', 'পরীক্ষা নির্বাচন করুন')}
                className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] min-w-[210px]"
              >
                {examOptions.map((ex) => (
                  <option key={ex.key} value={ex.key}>
                    {ex.label}
                  </option>
                ))}
              </select>
              <select
                value={tabClass}
                onChange={(e) => setTabClass(e.target.value)}
                aria-label={tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
                className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505]"
              >
                {CLASS_LIST.map((c) => (
                  <option key={c} value={c}>
                    {localizeClassName(c, language)}
                  </option>
                ))}
              </select>
              {tabExamKey === 'tutorial' && recordedTutorialDates.length > 0 && (
                <select
                  value={tabTutorialDate}
                  onChange={(e) => setTabTutorialDate(e.target.value)}
                  aria-label={tx(language, 'Exam Date', 'পরীক্ষার তারিখ')}
                  className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-sm font-semibold font-mono-num text-[#050505]"
                >
                  <option value="">
                    {tx(language, 'All Tutorial Dates', 'সকল টিউটোরিয়াল তারিখ')}
                  </option>
                  {recordedTutorialDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatDateDMY(dt, language)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {mode === 'marksheet' && activeMarksheet && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setPreviewVerifyOpen(true)}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <QrCode className="w-4 h-4" />
                {tx(language, 'Preview', 'প্রিভিউ দেখুন')}
              </button>
              <button
                type="button"
                disabled={downloadingMsImage || downloadingMsPdf}
                onClick={async () => {
                  setDownloadingMsImage(true);
                  try {
                    const stu = students.find((s) => s.id === activeMarksheet.studentId);
                    const assignedCt = resolveAssignedClassTeacher(
                      settings,
                      activeMarksheet.className,
                      staff,
                      users
                    );
                    const payload = buildMarksheetRecordFromLocal(
                      activeMarksheet,
                      stu,
                      settings,
                      results,
                      assignedCt
                    );
                    const png = await renderMarksheetToPngDataUrl(payload, language);
                    const safeFile = `${activeMarksheet.studentName}_${activeMarksheet.className}_Roll_${activeMarksheet.rollNumber}_MarkSheet.png`.replace(
                      /[^a-zA-Z0-9._-]+/g,
                      '_'
                    );
                    const outcome = await downloadMarksheetPng(png, safeFile);
                    if (outcome !== 'cancelled') {
                      pushToast(
                        'success',
                        tx(language, 'MarkSheet PNG downloaded', 'নম্বরপত্রের ছবি ডাউনলোড হয়েছে')
                      );
                    }
                  } catch {
                    pushToast(
                      'error',
                      tx(language, 'Failed to generate MarkSheet image', 'নম্বরপত্রের ছবি তৈরি করা যায়নি')
                    );
                  } finally {
                    setDownloadingMsImage(false);
                  }
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {downloadingMsImage
                  ? tx(language, 'Generating...', 'তৈরি হচ্ছে...')
                  : tx(language, 'Download PNG', 'PNG ডাউনলোড')}
              </button>
              <button
                type="button"
                disabled={downloadingMsPdf || downloadingMsImage}
                onClick={async () => {
                  setDownloadingMsPdf(true);
                  try {
                    const stu = students.find((s) => s.id === activeMarksheet.studentId);
                    const assignedCt = resolveAssignedClassTeacher(
                      settings,
                      activeMarksheet.className,
                      staff,
                      users
                    );
                    const payload = buildMarksheetRecordFromLocal(
                      activeMarksheet,
                      stu,
                      settings,
                      results,
                      assignedCt
                    );
                    const png = await renderMarksheetToPngDataUrl(payload, language);
                    const pdfBlob = await renderImageDataUrlToA4PdfBlob(png, 'portrait');
                    const safeFile = `${activeMarksheet.studentName}_${activeMarksheet.className}_Roll_${activeMarksheet.rollNumber}_MarkSheet_A4.pdf`.replace(
                      /[^a-zA-Z0-9._-]+/g,
                      '_'
                    );
                    const outcome = await downloadUniversalBlob(pdfBlob, safeFile, 'application/pdf');
                    if (outcome !== 'cancelled') {
                      pushToast(
                        'success',
                        tx(language, 'MarkSheet PDF downloaded', 'নম্বরপত্রের PDF ডাউনলোড হয়েছে')
                      );
                    }
                  } catch {
                    pushToast(
                      'error',
                      tx(language, 'Failed to generate MarkSheet PDF', 'নম্বরপত্রের PDF তৈরি করা যায়নি')
                    );
                  } finally {
                    setDownloadingMsPdf(false);
                  }
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                {downloadingMsPdf
                  ? tx(language, 'Generating...', 'তৈরি হচ্ছে...')
                  : tx(language, 'Download PDF', 'PDF ডাউনলোড')}
              </button>
              <button
                type="button"
                disabled={sharingMsPdf || downloadingMsPdf || downloadingMsImage}
                onClick={async () => {
                  setSharingMsPdf(true);
                  try {
                    const stu = students.find((s) => s.id === activeMarksheet.studentId);
                    const assignedCt = resolveAssignedClassTeacher(
                      settings,
                      activeMarksheet.className,
                      staff,
                      users
                    );
                    const payload = buildMarksheetRecordFromLocal(
                      activeMarksheet,
                      stu,
                      settings,
                      results,
                      assignedCt
                    );
                    const png = await renderMarksheetToPngDataUrl(payload, language);
                    const pdfBlob = await renderImageDataUrlToA4PdfBlob(png, 'portrait');
                    const safeFile = `${activeMarksheet.studentName}_${activeMarksheet.className}_Roll_${activeMarksheet.rollNumber}_MarkSheet_A4.pdf`.replace(
                      /[^a-zA-Z0-9._-]+/g,
                      '_'
                    );
                    const outcome = await shareUniversalFile({
                      blob: pdfBlob,
                      filename: safeFile,
                      mimeType: 'application/pdf',
                    });
                    if (outcome === 'shared') {
                      pushToast(
                        'success',
                        tx(language, 'MarkSheet PDF ready to share / open ✓', 'নম্বরপত্র PDF শেয়ার / খোলার জন্য প্রস্তুত ✓')
                      );
                    } else if (outcome === 'downloaded') {
                      pushToast(
                        'success',
                        tx(language, 'MarkSheet PDF saved to Downloads ✓', 'নম্বরপত্র PDF ডাউনলোডে সংরক্ষিত হয়েছে ✓')
                      );
                    }
                  } catch {
                    pushToast(
                      'error',
                      tx(language, 'Failed to share MarkSheet PDF', 'নম্বরপত্র PDF শেয়ার করা যায়নি')
                    );
                  } finally {
                    setSharingMsPdf(false);
                  }
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                {sharingMsPdf
                  ? tx(language, 'Preparing...', 'প্রস্তুত হচ্ছে...')
                  : tx(language, 'Share / Open PDF', 'PDF শেয়ার / খুলুন')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-bold inline-flex items-center gap-2"
              >
                <Printer className="w-4 h-4" />
                {tx(language, 'Print MarkSheet', 'নম্বরপত্র প্রিন্ট করুন')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tabulation Sheet — Strictly Sorted by Roll Number Ascending (1, 2, 3...) */}
      {mode === 'tabulation' && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-amber-600" />
                {isStudent
                  ? tx(language, 'My Published Results & Transcripts', 'আমার প্রকাশিত ফলাফল ও নম্বরপত্র')
                  : tx(language, 'Class Tabulation Sheet (Roll Ascending)', 'শ্রেণি ট্যাবুলেশন শিট (রোল ক্রমানুসারে)')}
              </h3>
              {!isStudent && (
                <p className="text-[11px] font-semibold text-[#65676B] mt-0.5">
                  {localizeClassName(tabClass, language)} · {localizeExamName(tabExamName, language)}
                  {tabExamKey === 'tutorial' && tabTutorialDate
                    ? ` · ${formatDateDMY(tabTutorialDate, language)}`
                    : ''}
                </p>
              )}
            </div>
            {!isStudent && classResults.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold font-mono-num">
                <span className="px-2 py-0.5 rounded-md bg-[#F0F2F5] text-[#050505]">
                  {tx(language, 'Students:', 'শিক্ষার্থী:')}{' '}
                  {fmtDigits(tabulationStats.totalStudents, language)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#1877F2]">
                  {tx(language, 'Subjects:', 'বিষয়:')}{' '}
                  {fmtDigits(tabulationSubjects.length, language)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">
                  {tx(language, 'Pass:', 'উত্তীর্ণ:')}{' '}
                  {fmtDigits(tabulationStats.passedCount, language)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700">
                  {tx(language, 'Highest:', 'সর্বোচ্চ:')}{' '}
                  {fmtDigits(tabulationStats.highestTotal, language)}
                </span>
              </div>
            )}
          </div>
          {classResults.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#65676B]">
              {isStudent
                ? tx(
                    language,
                    'No published exam results recorded for your account yet.',
                    'আপনার অ্যাকাউন্টের জন্য এখনো কোনো প্রকাশিত ফলাফল সংরক্ষিত নেই।'
                  )
                : tx(
                    language,
                    `No marks entered for Class ${tabClass} (${tabExamName}) yet.`,
                    `${localizeClassName(tabClass, 'bn')} শ্রেণির (${localizeExamName(tabExamName, 'bn')}) কোনো নম্বর এখনো এন্ট্রি করা হয়নি।`
                  )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#F7F8FA] text-left text-xs font-bold text-[#65676B] border-b border-[#E4E6EB]">
                    <th className="px-3 py-3 whitespace-nowrap">{tx(language, 'Roll', 'রোল')}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{tx(language, 'Merit', 'মেধাক্রম')}</th>
                    <th className="px-3 py-3 min-w-[160px]">
                      {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
                    </th>
                    {!isStudent &&
                      tabulationSubjects.map((subCol) => (
                        <th
                          key={subCol.key}
                          className="px-2.5 py-2.5 text-center whitespace-nowrap border-l border-[#E4E6EB]/70"
                        >
                          <div className="text-[11px] font-bold text-[#050505] leading-tight">
                            {subCol.name}
                          </div>
                          <div className="text-[10px] font-mono-num text-[#65676B]">
                            {subCol.code ? `${fmtDigits(subCol.code, language)} · ` : ''}
                            /{fmtDigits(subCol.fullMarks, language)}
                          </div>
                        </th>
                      ))}
                    {isStudent && (
                      <th className="px-3 py-3">
                        {tx(language, 'Subject-wise Marks', 'বিষয়ভিত্তিক নম্বর')}
                      </th>
                    )}
                    <th className="px-3 py-3 text-center whitespace-nowrap border-l border-[#E4E6EB]/70">
                      {tx(language, 'Grand Total', 'মোট নম্বর')}
                    </th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">
                      {tx(language, 'GPA', 'জিপিএ')}
                    </th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">
                      {tx(language, 'Grade', 'গ্রেড')}
                    </th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">
                      {tx(language, 'MarkSheet', 'নম্বরপত্র')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB]">
                  {classResults.map((res) => {
                    const meritRank = meritRankById.get(res.id) ?? 1;
                    const subByKey = new Map(
                      res.subjects.map((sub) => [
                        normalizeSubjectKey(sub.subject, sub.subjectCode),
                        sub,
                      ])
                    );
                    return (
                      <tr key={res.id} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-3 font-mono-num font-extrabold text-[#050505] whitespace-nowrap">
                          {fmtDigits(res.rollNumber, language)}
                        </td>
                        <td className="px-3 py-3 font-mono-num font-extrabold text-[#1877F2] whitespace-nowrap">
                          {formatOrdinalRank(meritRank, language)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                openEntityProfile({ kind: 'student', studentId: res.studentId })
                              }
                              className="font-bold text-[#050505] hover:text-[#1877F2] hover:underline text-left cursor-pointer"
                            >
                              {res.studentName}
                            </button>
                            {isStudent && (
                              <span className="px-1.5 py-0.5 rounded bg-[#F0F2F5] text-[10px] font-semibold text-[#65676B]">
                                {localizeExamName(res.examName, language)}
                              </span>
                            )}
                            {tabExamKey === 'tutorial' && extractTutorialExamDate(res.examName) && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-bold font-mono-num text-[#1877F2]">
                                {formatDateDMY(extractTutorialExamDate(res.examName), language)}
                              </span>
                            )}
                          </div>
                        </td>
                        {!isStudent &&
                          tabulationSubjects.map((subCol) => {
                            const sub = subByKey.get(subCol.key);
                            if (!sub) {
                              return (
                                <td
                                  key={subCol.key}
                                  className="px-2.5 py-3 text-center text-[#CED0D4] font-mono-num border-l border-[#E4E6EB]/50"
                                >
                                  —
                                </td>
                              );
                            }
                            const resRules = markSystem.classes[res.className] || [];
                            const official = resolveOfficialSubject(sub.subject, sub.subjectCode);
                            const matchedRule = resRules.find((r) => r.name === official.name);
                            const wFull = sub.writtenFull ?? matchedRule?.writtenMarks ?? sub.fullMarks;
                            const oFull = sub.oralFull ?? matchedRule?.oralMarks ?? 0;
                            const pFull = sub.practicalFull ?? matchedRule?.practicalMarks ?? 0;
                            const parts: string[] = [];
                            if (oFull > 0 || pFull > 0) {
                              if (wFull > 0) {
                                parts.push(
                                  `${tx(language, 'W', 'লি')}:${fmtDigits(sub.writtenMarks ?? 0, language)}`
                                );
                              }
                              if (oFull > 0) {
                                parts.push(
                                  `${tx(language, 'O', 'মৌ')}:${fmtDigits(sub.oralMarks ?? 0, language)}`
                                );
                              }
                              if (pFull > 0) {
                                parts.push(
                                  `${tx(language, 'P', 'ব্যা')}:${fmtDigits(sub.practicalMarks ?? 0, language)}`
                                );
                              }
                            }
                            return (
                              <td
                                key={subCol.key}
                                className="px-2.5 py-2.5 text-center border-l border-[#E4E6EB]/50 whitespace-nowrap"
                              >
                                <div
                                  className={`font-mono-num font-bold ${
                                    sub.grade === 'F' ? 'text-[#E41E3F]' : 'text-[#050505]'
                                  }`}
                                >
                                  {fmtDigits(sub.obtainedMarks, language)}
                                  <span className="text-[10px] font-semibold text-[#65676B]">
                                    /{fmtDigits(sub.fullMarks, language)}
                                  </span>
                                </div>
                                {parts.length > 0 && (
                                  <div className="text-[9px] text-[#65676B] font-mono-num">
                                    {parts.join(' · ')}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        {isStudent && (
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap gap-1">
                              {res.subjects.map((sub, sIdx) => (
                                <span
                                  key={sIdx}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F0F2F5] text-[10px] font-semibold text-[#050505]"
                                >
                                  <span>{formatSubjectLabel(sub.subject, sub.subjectCode)}:</span>
                                  <strong
                                    className={`font-mono-num ${
                                      sub.grade === 'F' ? 'text-[#E41E3F]' : 'text-[#1877F2]'
                                    }`}
                                  >
                                    {fmtDigits(sub.obtainedMarks, language)}/
                                    {fmtDigits(sub.fullMarks, language)}
                                  </strong>
                                </span>
                              ))}
                            </div>
                          </td>
                        )}
                        <td className="px-3 py-3 text-center font-mono-num font-bold text-[#050505] whitespace-nowrap border-l border-[#E4E6EB]/70">
                          {fmtDigits(res.obtainedTotal, language)} /{' '}
                          {fmtDigits(res.totalMarks, language)}
                        </td>
                        <td className="px-3 py-3 text-center font-mono-num font-bold whitespace-nowrap">
                          {fmtDigits(res.gpa.toFixed(2), language)}
                        </td>
                        <td
                          className={`px-3 py-3 text-center font-extrabold whitespace-nowrap ${
                            res.letterGrade === 'F' ? 'text-[#E41E3F]' : 'text-emerald-700'
                          }`}
                        >
                          {res.letterGrade}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMarksheet(res);
                              setMode('marksheet');
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] text-[#1877F2] text-xs font-bold hover:bg-[#D8EAFF]"
                          >
                            {tx(language, 'View', 'দেখুন')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* A4 Marksheet */}
      {mode === 'marksheet' && (
        <div className="print-a4-sheet bg-white rounded-2xl border-2 border-[#0B3B8C] p-6 space-y-5 shadow-sm print:rounded-none print:shadow-none">
          {!activeMarksheet ? (
            <p className="text-center text-sm text-[#65676B] py-8">
              {tx(
                language,
                'Select a student result from Tabulation to preview and print their official MarkSheet.',
                'অফিসিয়াল নম্বরপত্র দেখতে ও প্রিন্ট করতে ট্যাবুলেশন তালিকা থেকে একজন শিক্ষার্থী নির্বাচন করুন।'
              )}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4 border-b-2 border-[#0B3B8C] pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-16 h-16 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                    <img
                      src={schoolLogoUrl}
                      alt={printableMeta.primaryName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-contain"
                    />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-extrabold text-[#0B3B8C] leading-tight">
                      {printableMeta.primaryName}
                    </h2>
                    <p className="text-[11px] sm:text-xs font-medium text-[#475569] leading-snug mt-0.5">
                      {printableMeta.locationLine}
                    </p>
                    <p className="text-[11px] font-mono-num font-medium text-[#0B3B8C]/90 leading-snug mt-0.5">
                      {printableMeta.codesLine}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-block px-3 py-1 rounded bg-[#0B3B8C] text-white text-xs font-bold">
                    {tx(language, 'ACADEMIC TRANSCRIPT', 'একাডেমিক ট্রান্সক্রিপ্ট')}
                  </span>
                  <p className="text-xs font-bold mt-1">
                    {localizeExamName(activeMarksheet.examName, language)}
                  </p>
                </div>
              </div>

              {/* Student Info (Left) + Compact Official Grading Scale Table (Right) */}
              {(() => {
                const msStudent = students.find((s) => s.id === activeMarksheet.studentId);
                const msClassTeacher = resolveAssignedClassTeacher(
                  settings,
                  activeMarksheet.className,
                  staff,
                  users
                );
                const msLocalSnapshot = buildMarksheetRecordFromLocal(
                  activeMarksheet,
                  msStudent,
                  settings,
                  results,
                  msClassTeacher
                );
                const activeMeritRank =
                  msLocalSnapshot.meritRank ?? meritRankById.get(activeMarksheet.id);
                const activeClassTotal =
                  msLocalSnapshot.classTotalStudents ?? (classResults.length || undefined);
                const rawGradeScale =
                  markSystem.gradeScale && markSystem.gradeScale.length > 0
                    ? [...markSystem.gradeScale].sort((a, b) => b.minPercent - a.minPercent)
                    : [
                        { grade: 'A+', minPercent: 80, gpa: 5.0 },
                        { grade: 'A', minPercent: 70, gpa: 4.0 },
                        { grade: 'A-', minPercent: 60, gpa: 3.5 },
                        { grade: 'B', minPercent: 50, gpa: 3.0 },
                        { grade: 'C', minPercent: 40, gpa: 2.0 },
                        { grade: 'D', minPercent: 33, gpa: 1.0 },
                        { grade: 'F', minPercent: 0, gpa: 0.0 },
                      ];
                const gradeScaleRows = rawGradeScale.map((row, idx) => ({
                  grade: row.grade,
                  minPercent: row.minPercent,
                  maxPercent:
                    idx === 0
                      ? 100
                      : Math.max(row.minPercent, rawGradeScale[idx - 1].minPercent - 1),
                  gpa: row.gpa,
                }));
                return (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                    <div className="md:col-span-8 flex items-start justify-between gap-4 bg-[#F7F8FA] border border-slate-200 p-4 rounded-xl">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs flex-1 min-w-0">
                        <div className="col-span-2">
                          <span className="text-[#65676B]">
                            {tx(language, 'Student Name', 'শিক্ষার্থীর নাম')}
                          </span>
                          <p className="font-bold text-[#050505] text-sm">
                            {language === 'bn' && msStudent?.fullNameBn
                              ? `${msStudent.fullNameBn} (${activeMarksheet.studentName})`
                              : activeMarksheet.studentName}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#65676B]">
                            {tx(language, "Father's Name", 'পিতার নাম')}
                          </span>
                          <p className="font-semibold text-[#050505]">
                            {(language === 'bn'
                              ? msStudent?.fatherNameBn || msStudent?.fatherName
                              : msStudent?.fatherName || msStudent?.fatherNameBn) || '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#65676B]">
                            {tx(language, "Mother's Name", 'মাতার নাম')}
                          </span>
                          <p className="font-semibold text-[#050505]">
                            {(language === 'bn'
                              ? msStudent?.motherNameBn || msStudent?.motherName
                              : msStudent?.motherName || msStudent?.motherNameBn) || '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#65676B]">{tx(language, 'Class', 'শ্রেণি')}</span>
                          <p className="font-bold text-[#050505]">
                            {localizeClassName(activeMarksheet.className, language)} (
                            {msStudent?.section || 'A'})
                          </p>
                        </div>
                        <div>
                          <span className="text-[#65676B]">
                            {tx(language, 'Roll Number', 'রোল নম্বর')}
                          </span>
                          <p className="font-bold font-mono-num text-[#0B3B8C]">
                            {fmtDigits(activeMarksheet.rollNumber, language)}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#65676B]">
                            {tx(language, 'Final Result', 'চূড়ান্ত ফলাফল')}
                          </span>
                          <p
                            className={`font-extrabold font-mono-num ${
                              activeMarksheet.letterGrade === 'F'
                                ? 'text-[#E41E3F]'
                                : 'text-emerald-700'
                            }`}
                          >
                            {tx(language, 'GPA', 'জিপিএ')}{' '}
                            {fmtDigits(activeMarksheet.gpa.toFixed(2), language)} (
                            {activeMarksheet.letterGrade})
                          </p>
                        </div>
                        <div>
                          <span className="text-[#65676B]">
                            {tx(language, 'Merit Position', 'মেধাক্রম')}
                          </span>
                          <p className="font-extrabold font-mono-num text-[#0B3B8C]">
                            {activeMeritRank
                              ? `${formatOrdinalRank(activeMeritRank, language)}${
                                  activeClassTotal
                                    ? ` (${tx(language, 'of', 'মোট')} ${fmtDigits(activeClassTotal, language)})`
                                    : ''
                                }`
                              : '—'}
                          </p>
                        </div>
                        <div className="col-span-2">
                          <span className="text-[#65676B]">
                            {tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক')}
                          </span>
                          <p className="font-semibold text-[#050505]">
                            {msClassTeacher
                              ? language === 'bn'
                                ? msClassTeacher.nameBn || msClassTeacher.name
                                : msClassTeacher.name
                              : '—'}
                          </p>
                        </div>
                      </div>

                      {/* Passport-Style Student Profile Photo Box (Top-Right of Student Info Area) */}
                      <div className="w-[84px] h-[104px] rounded-lg border-2 border-[#0B3B8C] bg-white p-0.5 overflow-hidden shadow-xs shrink-0 flex items-center justify-center">
                        {msStudent?.avatarUrl ? (
                          <img
                            src={msStudent.avatarUrl}
                            alt={activeMarksheet.studentName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-top rounded-[4px]"
                          />
                        ) : (
                          <div className="w-full h-full rounded-[4px] bg-slate-100 flex flex-col items-center justify-center text-slate-400">
                            <User className="w-7 h-7" />
                            <span className="text-[9px] font-bold uppercase tracking-wide mt-0.5">
                              {tx(language, 'Photo', 'ছবি')}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Compact Tabular Grading Scale Side Chart */}
                    <div className="md:col-span-4 rounded-xl border border-[#0B3B8C] overflow-hidden bg-white flex flex-col">
                      <div className="bg-[#0B3B8C] text-white text-[11px] font-extrabold tracking-wide text-center py-1.5">
                        {tx(language, 'GRADING SCALE', 'গ্রেডিং স্কেল')}
                      </div>
                      <table className="w-full text-[11px] border-collapse flex-1">
                        <thead>
                          <tr className="bg-[#EFF6FF] text-[#0B3B8C] font-bold">
                            <th className="border-b border-r border-slate-200 py-1 px-1.5 text-center">
                              {tx(language, 'Grade', 'গ্রেড')}
                            </th>
                            <th className="border-b border-r border-slate-200 py-1 px-1.5 text-center">
                              {tx(language, 'Marks %', 'নম্বর %')}
                            </th>
                            <th className="border-b border-slate-200 py-1 px-1.5 text-center">
                              {tx(language, 'GPA', 'জিপিএ')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {gradeScaleRows.map((row) => (
                            <tr key={row.grade} className="odd:bg-white even:bg-slate-50/70">
                              <td
                                className={`border-b border-r border-slate-200 py-0.5 px-1.5 text-center font-bold ${
                                  row.grade === 'F' ? 'text-[#E41E3F]' : 'text-[#050505]'
                                }`}
                              >
                                {row.grade}
                              </td>
                              <td className="border-b border-r border-slate-200 py-0.5 px-1.5 text-center font-mono-num text-[#334155]">
                                {fmtDigits(row.minPercent, language)}–
                                {fmtDigits(row.maxPercent, language)}%
                              </td>
                              <td className="border-b border-slate-200 py-0.5 px-1.5 text-center font-mono-num font-bold text-[#0B3B8C]">
                                {fmtDigits(row.gpa.toFixed(2), language)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const msClassRules = markSystem.classes[activeMarksheet.className] || [];
                const enrichedSubjects = activeMarksheet.subjects.map((sub) => {
                  const official = resolveOfficialSubject(sub.subject, sub.subjectCode);
                  const rule = msClassRules.find((r) => r.name === official.name);
                  const writtenFull = sub.writtenFull ?? rule?.writtenMarks ?? sub.fullMarks;
                  const oralFull = sub.oralFull ?? rule?.oralMarks ?? 0;
                  const practicalFull = sub.practicalFull ?? rule?.practicalMarks ?? 0;
                  const passMarks =
                    sub.passMarks ?? rule?.passMarks ?? Math.round((sub.fullMarks * 33) / 100);
                  return {
                    ...sub,
                    subjectCode: sub.subjectCode || rule?.code || official.code,
                    subject: official.name,
                    passMarks,
                    writtenFull,
                    oralFull,
                    practicalFull,
                  };
                });
                const showWrittenCol = enrichedSubjects.some((s) => s.writtenFull > 0);
                const showOralCol = enrichedSubjects.some((s) => s.oralFull > 0);
                const showPracticalCol = enrichedSubjects.some((s) => s.practicalFull > 0);

                return (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm border-collapse border border-[#CED0D4]">
                      <thead>
                        <tr className="bg-[#F0F2F5] text-left text-xs font-bold">
                          <th className="border border-[#CED0D4] px-3 py-2">
                            {tx(language, 'Subject (Code & Name)', 'বিষয় (কোড ও নাম)')}
                          </th>
                          <th className="border border-[#CED0D4] px-2 py-2 text-center">
                            {tx(language, 'Full', 'পূর্ণমান')}
                          </th>
                          <th className="border border-[#CED0D4] px-2 py-2 text-center">
                            {tx(language, 'Pass', 'পাশ')}
                          </th>
                          {showWrittenCol && (
                            <th className="border border-[#CED0D4] px-2 py-2 text-center">
                              {tx(language, 'Written', 'লিখিত')}
                            </th>
                          )}
                          {showOralCol && (
                            <th className="border border-[#CED0D4] px-2 py-2 text-center">
                              {tx(language, 'Oral', 'মৌখিক')}
                            </th>
                          )}
                          {showPracticalCol && (
                            <th className="border border-[#CED0D4] px-2 py-2 text-center">
                              {tx(language, 'Practical', 'ব্যবহারিক')}
                            </th>
                          )}
                          <th className="border border-[#CED0D4] px-2 py-2 text-center">
                            {tx(language, 'Obtained', 'প্রাপ্ত')}
                          </th>
                          <th className="border border-[#CED0D4] px-2 py-2 text-center">
                            {tx(language, 'Grade', 'গ্রেড')}
                          </th>
                          <th className="border border-[#CED0D4] px-2 py-2 text-center">
                            {tx(language, 'GP', 'জিপি')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {enrichedSubjects.map((sub, i) => (
                          <tr key={i}>
                            <td className="border border-[#CED0D4] px-3 py-2 font-semibold">
                              {formatSubjectLabel(sub.subject, sub.subjectCode)}
                            </td>
                            <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                              {fmtDigits(sub.fullMarks, language)}
                            </td>
                            <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                              {fmtDigits(sub.passMarks, language)}
                            </td>
                            {showWrittenCol && (
                              <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                                {sub.writtenFull > 0
                                  ? `${fmtDigits(sub.writtenMarks ?? sub.obtainedMarks, language)}/${fmtDigits(sub.writtenFull, language)}`
                                  : '—'}
                              </td>
                            )}
                            {showOralCol && (
                              <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                                {sub.oralFull > 0
                                  ? `${fmtDigits(sub.oralMarks ?? 0, language)}/${fmtDigits(sub.oralFull, language)}`
                                  : '—'}
                              </td>
                            )}
                            {showPracticalCol && (
                              <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                                {sub.practicalFull > 0
                                  ? `${fmtDigits(sub.practicalMarks ?? 0, language)}/${fmtDigits(sub.practicalFull, language)}`
                                  : '—'}
                              </td>
                            )}
                            <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num font-bold">
                              {fmtDigits(sub.obtainedMarks, language)}
                            </td>
                            <td
                              className={`border border-[#CED0D4] px-2 py-2 text-center font-bold ${
                                sub.grade === 'F' ? 'text-[#E41E3F]' : ''
                              }`}
                            >
                              {sub.grade}
                            </td>
                            <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                              {fmtDigits(sub.gpa.toFixed(2), language)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#F7F8FA] font-bold">
                          <td className="border border-[#CED0D4] px-3 py-2">
                            {tx(language, 'Grand Total', 'সর্বমোট')}
                          </td>
                          <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                            {fmtDigits(activeMarksheet.totalMarks, language)}
                          </td>
                          <td className="border border-[#CED0D4] px-2 py-2 text-center">—</td>
                          {showWrittenCol && (
                            <td className="border border-[#CED0D4] px-2 py-2 text-center">—</td>
                          )}
                          {showOralCol && (
                            <td className="border border-[#CED0D4] px-2 py-2 text-center">—</td>
                          )}
                          {showPracticalCol && (
                            <td className="border border-[#CED0D4] px-2 py-2 text-center">—</td>
                          )}
                          <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num">
                            {fmtDigits(activeMarksheet.obtainedTotal, language)}
                          </td>
                          <td className="border border-[#CED0D4] px-2 py-2 text-center text-emerald-700">
                            {activeMarksheet.letterGrade}
                          </td>
                          <td className="border border-[#CED0D4] px-2 py-2 text-center font-mono-num text-[#0B3B8C]">
                            {fmtDigits(activeMarksheet.gpa.toFixed(2), language)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                );
              })()}

              {/* Footer: [Class Teacher Signature (Left)] --- [Centered QR Code (Center)] --- [Headteacher Signature (Right)] */}
              {(() => {
                const assignedCt = resolveAssignedClassTeacher(
                  settings,
                  activeMarksheet.className,
                  staff,
                  users
                );
                const ctDisplayName = assignedCt
                  ? language === 'bn'
                    ? assignedCt.nameBn || assignedCt.name
                    : assignedCt.name
                  : '';
                return (
                  <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 items-end gap-6 text-xs border-t border-slate-200 mt-4">
                    {/* Left: Class Teacher Signature */}
                    <div className="flex flex-col items-center sm:items-start text-center">
                      <div className="w-40 sm:w-44 border-b border-[#050505] h-11 flex items-end justify-center pb-1">
                        {assignedCt?.signatureDataUrl ? (
                          <img
                            src={assignedCt.signatureDataUrl}
                            alt={tx(language, 'Class Teacher Signature', 'শ্রেণি শিক্ষকের স্বাক্ষর')}
                            referrerPolicy="no-referrer"
                            className="max-h-10 object-contain"
                          />
                        ) : ctDisplayName ? (
                          <span className="italic text-[#0B3B8C] text-xs">{ctDisplayName}</span>
                        ) : null}
                      </div>
                      <div className="w-40 sm:w-44 text-center mt-1">
                        {ctDisplayName && (
                          <p className="font-bold text-[#050505] leading-tight">{ctDisplayName}</p>
                        )}
                        <p className="font-semibold text-[#65676B]">
                          {tx(language, 'Class Teacher', 'শ্রেণি শিক্ষক')}
                        </p>
                      </div>
                    </div>

                    {/* Center: Verification QR Code Centered Between Signatures */}
                    <div className="flex justify-center">
                      <div className="flex flex-col items-center text-center bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-4 py-2.5 shadow-xs">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold mb-1.5">
                          <ShieldCheck className="w-3 h-3" />
                          {tx(language, 'Scan to Verify', 'স্ক্যান করে যাচাই করুন')}
                        </span>
                        {marksheetQrUrl ? (
                          <img
                            src={marksheetQrUrl}
                            alt={tx(
                              language,
                              'MarkSheet Verification QR Code',
                              'নম্বরপত্র যাচাই QR কোড'
                            )}
                            className="w-20 h-20 rounded-lg border border-slate-200 bg-white p-1"
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-400">
                            <QrCode className="w-8 h-8" />
                          </div>
                        )}
                        <p className="text-[10px] font-mono-num text-[#65676B] mt-1">
                          ID: {activeMarksheet.id.slice(0, 18)}
                        </p>
                      </div>
                    </div>

                    {/* Right: Headteacher Signature */}
                    <div className="flex flex-col items-center sm:items-end text-center">
                      <div className="w-40 sm:w-44 border-b border-[#050505] h-11 flex items-end justify-center pb-1">
                        {settings.headteacherSignature ? (
                          <img
                            src={settings.headteacherSignature}
                            alt={tx(language, 'Headteacher Signature', 'প্রধান শিক্ষকের স্বাক্ষর')}
                            referrerPolicy="no-referrer"
                            className="max-h-10 object-contain"
                          />
                        ) : (
                          <span className="italic text-[#0B3B8C]">
                            {getLocalizedHeadteacherName(settings)}
                          </span>
                        )}
                      </div>
                      <div className="w-40 sm:w-44 text-center mt-1">
                        <p className="font-bold text-[#050505] leading-tight">
                          {getLocalizedHeadteacherName(settings)}
                        </p>
                        <p className="font-semibold text-[#65676B]">
                          {tx(language, 'Headteacher', 'প্রধান শিক্ষক')}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}

      {previewVerifyOpen && activeMarksheet && (
        <MarksheetVerifyView
          resultId={activeMarksheet.id}
          verifyQuery={{
            resultId: activeMarksheet.id,
            studentId: activeMarksheet.studentId,
            exam: activeMarksheet.examName,
            year: activeMarksheet.session,
          }}
          initialRecord={buildMarksheetRecordFromLocal(
            activeMarksheet,
            students.find((s) => s.id === activeMarksheet.studentId),
            settings,
            results,
            resolveAssignedClassTeacher(settings, activeMarksheet.className, staff, users)
          )}
          language={language}
          onClose={() => setPreviewVerifyOpen(false)}
        />
      )}
    </div>
  );
};
