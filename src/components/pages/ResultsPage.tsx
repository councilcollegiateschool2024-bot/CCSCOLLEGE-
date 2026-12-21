import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lock,
  Megaphone,
  Pencil,
  QrCode,
  Save,
  Search,
  ShieldCheck,
  Sliders,
  Timer,
  User,
  Users,
  X,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  buildMarksheetRecordFromLocal,
  buildMarksheetVerifyUrl,
  renderMarksheetToPngDataUrl,
} from '../../lib/marksheetImage';
import {
  getLocalProfileMediaSync,
  getProfileMediaEntryForId,
} from '../../lib/markSystemStorage';
import {
  FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
  downloadMarksheetPdfFromElement,
  downloadPDF,
  isAndroidWebView,
  isCapacitorNative,
  sanitizeDownloadFilename,
} from '../../lib/universalDownload';
import { generateBulkMarksheetsSequentialPdf } from '../../lib/bulkMarksheetPdf';
import {
  buildBulkClassMarksheetsPrintUrl,
  buildMarksheetPrintUrl,
  buildSingleMarksheetPrintUrl,
  buildTabulationPrintUrl,
  saveTabulationPrintCache,
} from '../../lib/printDocRoute';
import {
  PrintableTabulationSheet,
} from '../PrintableTabulationSheet';
import {
  buildExaminationOptions,
  compareRollAsc,
  compareStudentsByMerit,
  countFailedSubjects,
  deduplicateStudentProfiles,
  extractEducationYear,
  extractResultYear,
  extractTutorialExamDate,
  formatDateDMY,
  formatOrdinalRank,
  formatSubjectLabel,
  formatTutorialExamName,
  getEducationYearOptions,
  getLeftStudentUnpaidDueBlock,
  getLocalizedHeadteacherName,
  getOfficialPrintableMeta,
  getTabulationSubjectColumnsForClass,
  isMeritEligiblePassed,
  isSamePhoneNumber,
  isStudentEnrolledInYear,
  localizeExamName,
  matchesExamFilter,
  mergeAndRecalculateTabulationResults,
  normalizeClassNameKey,
  normalizeExamKey,
  normalizeSubjectKey,
  resolveActiveMarksheetSubjects,
  resolveAssignedClassTeacher,
  resolveExamSubjectRule,
  resolveOfficialSubject,
  scoreToGrade,
} from '../../lib/utils';
import {
  CLASS_LIST,
  OFFICIAL_EXAMINATIONS,
  OFFICIAL_SUBJECTS,
  type ClassSubjectMarkRule,
  type ExamResultRecord,
} from '../../types';
import { getAllowedMarkEntryClasses } from '../../lib/adminApproval';
import { MarkEditPanel } from '../MarkEditPanel';
import { MarkEditRequestModal } from '../MarkEditRequestModal';
import { MarkSystemEditor } from '../MarkSystemEditor';
import { PromotionDemotionPanel } from '../PromotionDemotionPanel';

const getMarksheetContentFingerprint = (rec: ExamResultRecord | null | undefined): string => {
  if (!rec) return '';
  const subjectsSig = (rec.subjects || [])
    .map(
      (s) =>
        `${s.subjectCode || ''}|${s.subject || ''}|${s.fullMarks ?? ''}|${s.obtainedMarks ?? ''}|${s.writtenMarks ?? ''}|${s.oralMarks ?? ''}|${s.practicalMarks ?? ''}|${s.grade || ''}|${s.gpa ?? ''}|${s.absent ? '1' : '0'}`
    )
    .join(';');
  return [
    rec.id,
    rec.studentId,
    rec.studentName,
    rec.rollNumber,
    rec.className,
    rec.examName,
    rec.session,
    rec.obtainedTotal,
    rec.totalMarks,
    rec.gpa,
    rec.letterGrade,
    String(rec.updatedAt || ''),
    subjectsSig,
  ].join('||');
};
import { ResultPublicationControlPanel } from '../ResultPublicationControlPanel';
import {
  formatCountdown,
  getScheduledPublicationsForStudent,
  isExamResultPublishedForStudent,
  resolveResultPublicationStatus,
} from '../../lib/resultPublication';

import {
  buildMarkDraftKey,
  clearMarkDraftContext,
  readAllMarkDrafts,
  readMarkDraftBucket,
  saveStudentMarkDraft,
} from '../../lib/markDraftStorage';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

interface StudentSubjectDraft {
  written: string;
  oral: string;
  practical: string;
  hasExisting: boolean;
  isDirty?: boolean;
}

function parseMarkInput(raw: string): number {
  const bn = '০১২৩৪৫৬৭৮৯';
  const cleaned = String(raw || '')
    .replace(/[০-৯]/g, (ch) => {
      const i = bn.indexOf(ch);
      return i >= 0 ? String(i) : ch;
    })
    .trim();
  if (cleaned === '') return 0;
  const n = parseFloat(cleaned);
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
    fees,
    linkedStudents,
    linkedStudent,
    results,
    adminApprovalRequests,
    marksSyncing,
    syncLiveMarksNow,
    saveExamSubjectMarkRule,
    saveSubjectMarksBatch,
    syncMarksheetSnapshot,
    refreshAppData,
    openEntityProfile,
    pushToast,
  } = useSchool();

  const [markEditRequestTarget, setMarkEditRequestTarget] = useState<{
    student: {
      id: string;
      fullName: string;
      fullNameBn?: string;
      rollNumber: string;
    };
    previousMark: {
      writtenMarks: number;
      oralMarks: number;
      practicalMarks: number;
      obtainedMarks: number;
      grade: string;
      gpa: number;
    };
  } | null>(null);

  const [marksheetQrUrl, setMarksheetQrUrl] = useState<string>('');
  const [isDownloading, setIsDownloading] = useState(false);
  const [msBulkOrder, setMsBulkOrder] = useState<'roll' | 'merit'>('merit');
  const [bulkPdfProgress, setBulkPdfProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isStudent = effectiveRole === 'student';
  const isStrictHeadteacher = effectiveRole === 'headteacher';
  const canEnterMarks = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(
    effectiveRole
  );
  // Admin, Headteacher, Assistant Headteacher, and all Teachers can export All-Class Bulk MarkSheets;
  // Students remain strictly restricted to their own individual MarkSheet.
  const canDownloadBulkMarksheets = [
    'headteacher',
    'assistant_headteacher',
    'admin',
    'teacher',
  ].includes(effectiveRole);
  // Strictly Admin & Headteacher only for Main Exam & Class Mark System settings
  const canEditMarkSystem = ['headteacher', 'admin'].includes(effectiveRole);

  const defaultEducationYear = useMemo(
    () => extractEducationYear(settings.academicSession),
    [settings.academicSession]
  );

  const yearOptions = useMemo(
    () =>
      getEducationYearOptions(
        defaultEducationYear,
        settings.feeStructure,
        students.map((s) => s.session || s.admissionYear)
      ),
    [defaultEducationYear, settings.feeStructure, students]
  );

  // Resolve Teacher's assigned classes & official subjects from user profile + staff directory
  const teacherAssignments = useMemo(() => {
    const classSet = new Set<string>();
    const subjectSet = new Set<string>();
    if (!currentProfile) return { classSet, subjectSet };

    const matchingStaff = staff.find(
      (m) =>
        (currentProfile.normalizedPhone && isSamePhoneNumber(m.normalizedPhone, currentProfile.normalizedPhone)) ||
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

  const allowedMarkClasses = useMemo(
    () => getAllowedMarkEntryClasses(effectiveRole, currentProfile, staff, settings),
    [currentProfile, effectiveRole, settings, staff]
  );

  const [mode, setMode] = useState<
    'entry' | 'tabulation' | 'marksheet' | 'promotion' | 'mark_system' | 'publication'
  >(() => (canEnterMarks ? 'entry' : 'tabulation'));
  const [entrySubMode, setEntrySubMode] = useState<'bulk' | 'edit'>('bulk');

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

  useEffect(() => {
    if (selectedClass && !allowedMarkClasses.includes(selectedClass)) {
      setSelectedClass('');
      setSelectedSubject('');
    }
  }, [allowedMarkClasses, selectedClass]);

  // Separate filter state for Tabulation view
  const [tabExamKey, setTabExamKey] = useState<string>(OFFICIAL_EXAMINATIONS[0].key);
  const [tabTutorialDate, setTabTutorialDate] = useState<string>('');
  const [tabClass, setTabClass] = useState<string>(
    linkedStudent?.className || CLASS_LIST[0]
  );
  const [tabulationMode, setTabulationMode] = useState<'roll' | 'merit'>('roll');

  // Step-by-Step Marksheet Search & Selection Workflow State
  const [msYear, setMsYear] = useState<string>(defaultEducationYear);
  const [msClass, setMsClass] = useState<string>(() =>
    isStudent ? linkedStudent?.className || '' : ''
  );
  const [msExamKey, setMsExamKey] = useState<string>('');
  const [msSearchQuery, setMsSearchQuery] = useState<string>('');
  const debouncedMsSearchQuery = useDebouncedValue(msSearchQuery, 250);
  const [visibleMsCount, setVisibleMsCount] = useState<number>(24);

  const [activeMarksheet, setActiveMarksheet] = useState<ExamResultRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [savedRuleBanner, setSavedRuleBanner] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  // Sync default Education Year only when unset so background settings updates never reset active Mark Entry selection
  useEffect(() => {
    setEducationYear((prev) => prev || defaultEducationYear);
    setMsYear((prev) => prev || defaultEducationYear);
  }, [defaultEducationYear]);

  // Keep latest context callbacks in refs so effects only react to intentional filter/view changes
  const syncLiveMarksNowRef = React.useRef(syncLiveMarksNow);
  syncLiveMarksNowRef.current = syncLiveMarksNow;
  const refreshAppDataRef = React.useRef(refreshAppData);
  refreshAppDataRef.current = refreshAppData;
  const syncMarksheetSnapshotRef = React.useRef(syncMarksheetSnapshot);
  syncMarksheetSnapshotRef.current = syncMarksheetSnapshot;
  const activeMarksheetRef = React.useRef(activeMarksheet);
  activeMarksheetRef.current = activeMarksheet;

  // Immediately pull & sync live cloud marks whenever opening Tabulation Sheet or MarkSheet
  // or switching Academic Year / Exam / Class so saved marks from any device appear instantly.
  useEffect(() => {
    if (mode !== 'tabulation' && mode !== 'marksheet') return;
    void syncLiveMarksNowRef.current();
  }, [mode, educationYear, tabExamKey, tabClass, msYear, msExamKey, msClass]);

  // Live 1-second clock ONLY while at least one future-scheduled Result Publication countdown is active
  const hasFutureScheduledPublication = useMemo(() => {
    const rules = settings.resultPublications || [];
    return rules.some((rule) => {
      if (rule.status !== 'published' || !rule.publishAtIso) return false;
      const ts = Date.parse(rule.publishAtIso);
      return Number.isFinite(ts) && ts > nowMs;
    });
  }, [nowMs, settings.resultPublications]);

  useEffect(() => {
    if (!hasFutureScheduledPublication) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasFutureScheduledPublication]);

  // Only pass the ticking clock into student-gated result memos so staff/admin views never churn on timer ticks
  const studentPublicationClockMs = isStudent ? nowMs : 0;

  // Auto-refresh app data at the exact second a future-scheduled publication unlocks for a Student/Guardian
  const pendingUnlockIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    const upcoming = getScheduledPublicationsForStudent(
      linkedStudent?.className,
      settings,
      nowMs
    );
    const currentPendingIds = new Set(upcoming.map((u) => u.rule.id));
    let newlyUnlocked = false;
    for (const prevId of pendingUnlockIdsRef.current) {
      if (!currentPendingIds.has(prevId)) {
        const rule = (settings.resultPublications || []).find((r) => r.id === prevId);
        if (rule && rule.status === 'published' && Date.parse(rule.publishAtIso) <= nowMs) {
          newlyUnlocked = true;
        }
      }
    }
    pendingUnlockIdsRef.current = currentPendingIds;
    if (newlyUnlocked && isStudent) {
      void refreshAppDataRef.current();
    }
  }, [isStudent, linkedStudent?.className, nowMs, settings]);

  // Ensure an opened MarkSheet immediately closes if the Headteacher holds/unpublishes it while a Student is viewing
  useEffect(() => {
    if (
      isStudent &&
      activeMarksheet &&
      !isExamResultPublishedForStudent(activeMarksheet, settings, nowMs)
    ) {
      setActiveMarksheet(null);
    }
  }, [activeMarksheet, isStudent, nowMs, settings]);

  // If role switches away from Headteacher while on Result Publication tab, redirect safely
  useEffect(() => {
    if (mode === 'publication' && !isStrictHeadteacher) {
      setMode(canEnterMarks ? 'entry' : 'tabulation');
    }
  }, [canEnterMarks, isStrictHeadteacher, mode]);

  // Generate verifiable MarkSheet QR code lazily ONLY for the currently viewed single student
  // and debounce public snapshot sync so rapid Previous/Next switching never blocks the UI thread.
  const activeMarksheetFingerprint = useMemo(
    () => getMarksheetContentFingerprint(activeMarksheet),
    [activeMarksheet]
  );

  useEffect(() => {
    const current = activeMarksheetRef.current;
    if (!current || !activeMarksheetFingerprint) {
      setMarksheetQrUrl('');
      return;
    }
    let cancelled = false;
    setMarksheetQrUrl('');
    const verifyUrl = buildMarksheetVerifyUrl({
      resultId: current.id,
      studentId: current.studentId,
      examName: current.examName,
      session: current.session,
    });
    QRCode.toDataURL(verifyUrl, {
      width: 220,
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

    const syncTimer = window.setTimeout(() => {
      if (!cancelled) {
        void syncMarksheetSnapshotRef.current(current);
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(syncTimer);
    };
  }, [activeMarksheetFingerprint]);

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
    if (mode === 'entry') return;
    if (tabExamKey !== 'tutorial') {
      if (tabTutorialDate) setTabTutorialDate('');
    } else if (tabTutorialDate && !recordedTutorialDates.includes(tabTutorialDate)) {
      setTabTutorialDate('');
    }
  }, [mode, recordedTutorialDates, tabExamKey, tabTutorialDate]);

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

  const lastRuleContextKeyRef = React.useRef<string>('');
  useEffect(() => {
    if (!persistedExamRule) return;
    const ruleCtxKey = `${selectedExamName}|${selectedClass}|${selectedSubject}|${persistedExamRule.code}`;
    // If the teacher is actively editing Tutorial Total/Pass Marks for this same subject, don't overwrite on cloud sync
    if (ruleDirty && lastRuleContextKeyRef.current === ruleCtxKey) {
      return;
    }
    lastRuleContextKeyRef.current = ruleCtxKey;
    setDraftFullMarks(String(persistedExamRule.fullMarks));
    setDraftPassMarks(String(persistedExamRule.passMarks));
    setRuleDirty(false);
    setSavedRuleBanner(null);
  }, [
    persistedExamRule?.code,
    persistedExamRule?.fullMarks,
    persistedExamRule?.passMarks,
    ruleDirty,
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

  // Strictly build roster from deduplicated active Student profiles for the selected Education Year & Class,
  // sorted numerically by Roll Number ascending (1, 2, 3, 4...)
  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    const activeEnrolled = students.filter(
      (s) =>
        normalizeClassNameKey(s.className) === normalizeClassNameKey(selectedClass) &&
        s.status !== 'alumni' &&
        s.status !== 'left' &&
        isStudentEnrolledInYear(s, educationYear, settings.academicSession)
    );
    return deduplicateStudentProfiles(activeEnrolled, results)
      .students.filter((s) => s.status !== 'alumni' && s.status !== 'left')
      .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber));
  }, [educationYear, results, selectedClass, settings.academicSession, students]);

  // Isolated local draft state keyed by `${year}_${examId}_${className}_${subjectId}` (auto-saved to localStorage)
  const draftContextKey = useMemo(
    () =>
      buildMarkDraftKey(
        educationYear,
        selectedExamKey,
        selectedClass,
        activeRule?.code || selectedSubject,
        isTutorialExam ? tutorialExamDate.trim() : ''
      ),
    [
      activeRule?.code,
      educationYear,
      isTutorialExam,
      selectedClass,
      selectedExamKey,
      selectedSubject,
      tutorialExamDate,
    ]
  );

  const [draftMarks, setDraftMarks] = useState<
    Record<string, Record<string, StudentSubjectDraft>>
  >(() => {
    const persisted = readAllMarkDrafts();
    const initial: Record<string, Record<string, StudentSubjectDraft>> = {};
    for (const [ctxKey, bucket] of Object.entries(persisted)) {
      const mapped: Record<string, StudentSubjectDraft> = {};
      for (const [stuId, item] of Object.entries(bucket)) {
        mapped[stuId] = {
          written: item.written ?? '',
          oral: item.oral ?? '',
          practical: item.practical ?? '',
          hasExisting: false,
          isDirty: true,
        };
      }
      initial[ctxKey] = mapped;
    }
    return initial;
  });

  const studentDrafts = useMemo<Record<string, StudentSubjectDraft>>(
    () => (draftContextKey ? draftMarks[draftContextKey] || {} : {}),
    [draftContextKey, draftMarks]
  );

  // Clear savedBanner only when switching the active (year, exam, class, subject) context
  const lastDraftCtxBannerRef = React.useRef<string>('');
  useEffect(() => {
    if (lastDraftCtxBannerRef.current !== draftContextKey) {
      lastDraftCtxBannerRef.current = draftContextKey;
      setSavedBanner(null);
    }
  }, [draftContextKey]);

  // Hydrate untouched rows from cloud results while STRICTLY preserving any unsaved local draft inputs (isDirty)
  useEffect(() => {
    if (mode !== 'entry' || !activeRule || !selectedExamName || !selectedClass || !draftContextKey) {
      return;
    }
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
      classStudents.length > 0 ? classStudents : students,
      false,
      { activeStudentsOnly: true }
    );
    const byStudentId = new Map<string, ExamResultRecord>();
    for (const rec of matchingBucket) {
      if (rec.studentId) byStudentId.set(rec.studentId, rec);
    }

    const persistedBucket = readMarkDraftBucket(draftContextKey);

    setDraftMarks((prev) => {
      const existingBucket = prev[draftContextKey] || {};
      const nextBucket: Record<string, StudentSubjectDraft> = {};
      let changed = !prev[draftContextKey];

      for (const stu of classStudents) {
        const existingResult = byStudentId.get(stu.id);
        const existingSub = existingResult?.subjects.find(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === targetSubKey
        );
        const hasCloudRecord = Boolean(existingSub);

        let cloudWritten = '';
        let cloudOral = '';
        let cloudPractical = '';
        if (existingSub) {
          if (isSingleMarkColumn) {
            cloudWritten = showWritten ? String(existingSub.obtainedMarks) : '';
            cloudOral = showOral ? String(existingSub.obtainedMarks) : '';
            cloudPractical = showPractical ? String(existingSub.obtainedMarks) : '';
          } else {
            const savedW =
              existingSub.writtenMarks !== undefined
                ? existingSub.writtenMarks
                : activeRule.writtenMarks > 0
                  ? Math.min(activeRule.writtenMarks, existingSub.obtainedMarks)
                  : 0;
            const savedO = existingSub.oralMarks ?? 0;
            const savedP = existingSub.practicalMarks ?? 0;
            cloudWritten = showWritten ? String(savedW) : '';
            cloudOral = showOral ? String(savedO) : '';
            cloudPractical = showPractical ? String(savedP) : '';
          }
        }

        const currentLocal = existingBucket[stu.id];
        const storedLocal = persistedBucket[stu.id];

        // NEVER overwrite a student's row if the teacher has typed/cleared unsaved marks locally
        if (currentLocal?.isDirty) {
          nextBucket[stu.id] = {
            ...currentLocal,
            hasExisting: hasCloudRecord,
          };
          if (currentLocal.hasExisting !== hasCloudRecord) {
            changed = true;
          }
        } else if (storedLocal) {
          const restored: StudentSubjectDraft = {
            written: storedLocal.written ?? '',
            oral: storedLocal.oral ?? '',
            practical: storedLocal.practical ?? '',
            hasExisting: hasCloudRecord,
            isDirty: true,
          };
          nextBucket[stu.id] = restored;
          if (
            !currentLocal ||
            currentLocal.written !== restored.written ||
            currentLocal.oral !== restored.oral ||
            currentLocal.practical !== restored.practical ||
            currentLocal.hasExisting !== restored.hasExisting ||
            !currentLocal.isDirty
          ) {
            changed = true;
          }
        } else {
          const synced: StudentSubjectDraft = {
            written: cloudWritten,
            oral: cloudOral,
            practical: cloudPractical,
            hasExisting: hasCloudRecord,
            isDirty: false,
          };
          nextBucket[stu.id] = synced;
          if (
            !currentLocal ||
            currentLocal.written !== synced.written ||
            currentLocal.oral !== synced.oral ||
            currentLocal.practical !== synced.practical ||
            currentLocal.hasExisting !== synced.hasExisting
          ) {
            changed = true;
          }
        }
      }

      if (!changed && Object.keys(existingBucket).length === Object.keys(nextBucket).length) {
        return prev;
      }

      return {
        ...prev,
        [draftContextKey]: nextBucket,
      };
    });
  }, [
    activeRule?.code,
    activeRule?.name,
    activeRule?.writtenMarks,
    classStudents,
    draftContextKey,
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
      const hasTypedInput =
        (showWritten && draft.written.trim() !== '') ||
        (showOral && draft.oral.trim() !== '') ||
        (showPractical && draft.practical.trim() !== '');
      const hasAnyInput = hasTypedInput;
      const isMarkedCleared = Boolean(draft.hasExisting && !hasTypedInput);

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
        isMarkedCleared,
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
    let cleared = 0;
    let lockedCount = 0;
    let unlockedNewCount = 0;
    for (const row of evaluatedRows) {
      const isRowLocked = !isStrictHeadteacher && Boolean(row.draft.hasExisting);
      if (isRowLocked) lockedCount += 1;
      if (row.hasError) errors += 1;
      if (!isRowLocked && row.isMarkedCleared) cleared += 1;
      if (row.hasAnyInput) {
        entered += 1;
        if (!isRowLocked && !row.draft.hasExisting) {
          unlockedNewCount += 1;
        }
        if (row.passed === true) passed += 1;
        else if (row.passed === false) failed += 1;
      }
    }
    return { entered, passed, failed, errors, cleared, lockedCount, unlockedNewCount };
  }, [evaluatedRows, isStrictHeadteacher]);

  const markLockedNoticeText = tx(
    language,
    'Saved marks are locked. Click "Request Edit" on any locked student row to submit a mandatory Reason for Edit to Headteacher Md. Sohel Rana.',
    'সংরক্ষিত নম্বর লক করা থাকে। সংশোধনের জন্য লক করা সারিতে "Request Edit" বাটনে ক্লিক করে কারণসহ প্রধান শিক্ষক Md. Sohel Rana-এর অনুমোদনের অনুরোধ পাঠান।'
  );

  const pendingMarkEditStudentIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedClass || !selectedExamName || !activeRule) return set;
    const targetSubKey = normalizeSubjectKey(activeRule.name, activeRule.code);
    for (const req of adminApprovalRequests) {
      if (req.type !== 'EDIT_EXAM_MARK' || req.status !== 'PENDING') continue;
      if (!req.payload || req.payload.kind !== 'EDIT_EXAM_MARK') continue;
      if (
        normalizeClassNameKey(req.payload.className) === normalizeClassNameKey(selectedClass) &&
        req.payload.examName === selectedExamName &&
        normalizeSubjectKey(req.payload.subject, req.payload.subjectCode) === targetSubKey
      ) {
        set.add(req.payload.studentId);
      }
    }
    return set;
  }, [activeRule, adminApprovalRequests, selectedClass, selectedExamName]);

  const updateStudentField = (
    studentId: string,
    field: 'written' | 'oral' | 'practical',
    value: string
  ) => {
    if (!draftContextKey) return;
    const existingRow = (draftMarks[draftContextKey] || {})[studentId];
    if (!isStrictHeadteacher && existingRow?.hasExisting) {
      pushToast('info', markLockedNoticeText);
      return;
    }
    setSavedBanner(null);
    setDraftMarks((prev) => {
      const bucket = prev[draftContextKey] || {};
      const current = bucket[studentId] || {
        written: '',
        oral: '',
        practical: '',
        hasExisting: false,
      };
      if (!isStrictHeadteacher && current.hasExisting) {
        return prev;
      }
      const updated: StudentSubjectDraft = {
        ...current,
        [field]: value,
        isDirty: true,
      };
      // Auto-save to localStorage immediately as the teacher types
      saveStudentMarkDraft(draftContextKey, studentId, {
        written: updated.written,
        oral: updated.oral,
        practical: updated.practical,
      });
      return {
        ...prev,
        [draftContextKey]: {
          ...bucket,
          [studentId]: updated,
        },
      };
    });
  };

  const clearStudentMark = (studentId: string) => {
    if (!draftContextKey) return;
    const existingRow = (draftMarks[draftContextKey] || {})[studentId];
    if (!isStrictHeadteacher && existingRow?.hasExisting) {
      pushToast('info', markLockedNoticeText);
      return;
    }
    setSavedBanner(null);
    setDraftMarks((prev) => {
      const bucket = prev[draftContextKey] || {};
      const current = bucket[studentId] || {
        written: '',
        oral: '',
        practical: '',
        hasExisting: false,
      };
      if (!isStrictHeadteacher && current.hasExisting) {
        return prev;
      }
      const updated: StudentSubjectDraft = {
        ...current,
        written: '',
        oral: '',
        practical: '',
        isDirty: true,
      };
      saveStudentMarkDraft(draftContextKey, studentId, {
        written: '',
        oral: '',
        practical: '',
      });
      return {
        ...prev,
        [draftContextKey]: {
          ...bucket,
          [studentId]: updated,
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

    // Non-Headteacher roles can ONLY submit newly entered marks for blank rows —
    // already-saved marks are locked and can never be modified or deleted by non-Headteacher roles.
    const entriesToSave = evaluatedRows
      .filter((r) => {
        if (!r.hasAnyInput || !r.gradeInfo) return false;
        if (!isStrictHeadteacher && r.draft.hasExisting) return false;
        return true;
      })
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

    const clearStudentIds = isStrictHeadteacher
      ? evaluatedRows.filter((r) => r.isMarkedCleared).map((r) => r.student.id)
      : [];

    if (entriesToSave.length === 0 && clearStudentIds.length === 0) {
      pushToast(
        'info',
        !isStrictHeadteacher && entrySummary.lockedCount > 0
          ? markLockedNoticeText
          : tx(
              language,
              'Enter marks for at least one blank student row before saving.',
              'সংরক্ষণের আগে অন্তত একজন ফাঁকা শিক্ষার্থীর নম্বর লিখুন।'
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

      const totalUpdated = await saveSubjectMarksBatch({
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
        clearStudentIds,
      });

      // Clear localStorage & dirty flags for this subject context now that marks are safely persisted
      if (draftContextKey) {
        clearMarkDraftContext(draftContextKey);
        const savedIdSet = new Set(entriesToSave.map((e) => e.studentId));
        const clearedIdSet = new Set(clearStudentIds);
        setDraftMarks((prev) => {
          const bucket = prev[draftContextKey];
          if (!bucket) return prev;
          const nextBucket: Record<string, StudentSubjectDraft> = {};
          for (const [stuId, d] of Object.entries(bucket)) {
            nextBucket[stuId] = {
              ...d,
              hasExisting: savedIdSet.has(stuId)
                ? true
                : clearedIdSet.has(stuId)
                  ? false
                  : d.hasExisting,
              isDirty: false,
            };
          }
          return {
            ...prev,
            [draftContextKey]: nextBucket,
          };
        });
      }

      // Immediately sync Tabulation Sheet & MarkSheet filters so newly saved/cleared marks appear instantly
      setTabExamKey(selectedExamKey);
      setTabClass(selectedClass);
      setTabTutorialDate(isTutorialExam ? tutorialExamDate.trim() : '');

      const clearedCount = clearStudentIds.length;
      const savedOnlyCount = entriesToSave.length;
      setSavedBanner(
        clearedCount > 0 && savedOnlyCount > 0
          ? tx(
              language,
              `Saved ${savedOnlyCount} & cleared ${clearedCount} absent mark(s) for ${activeRule.code} - ${activeRule.name} ✓`,
              `${fmtDigits(activeRule.code, 'bn')} - ${activeRule.name}: ${fmtDigits(savedOnlyCount, 'bn')}টি সংরক্ষিত ও ${fmtDigits(clearedCount, 'bn')}টি অনুপস্থিত নম্বর মুছে ফেলা হয়েছে ✓`
            )
          : clearedCount > 0
            ? tx(
                language,
                `Cleared ${clearedCount} absent/unattempted mark${clearedCount > 1 ? 's' : ''} for ${activeRule.code} - ${activeRule.name} ✓`,
                `${fmtDigits(activeRule.code, 'bn')} - ${activeRule.name}: ${fmtDigits(clearedCount, 'bn')} জন শিক্ষার্থীর নম্বর মুছে ফেলা হয়েছে ✓`
              )
            : tx(
                language,
                `Saved ${activeRule.code} - ${activeRule.name} marks for ${totalUpdated} student${totalUpdated > 1 ? 's' : ''} ✓`,
                `${fmtDigits(activeRule.code, 'bn')} - ${activeRule.name} বিষয়ের নম্বর ${fmtDigits(totalUpdated, 'bn')} জন শিক্ষার্থীর জন্য সংরক্ষিত হয়েছে ✓`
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
      ? results.filter(
          (r) =>
            linkedIdSet.has(r.studentId) &&
            isExamResultPublishedForStudent(r, settings, studentPublicationClockMs)
        )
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

    const leftStudentIds = new Set(students.filter((s) => s.status === 'left').map((s) => s.id));
    const mergedRaw = mergeAndRecalculateTabulationResults(
      filteredRaw,
      markSystem.gradeScale,
      students,
      isStudent || (tabExamKey === 'tutorial' && !tabTutorialDate),
      { activeStudentsOnly: !isStudent }
    );
    const merged = isStudent
      ? mergedRaw
      : mergedRaw.filter((rec) => !leftStudentIds.has(rec.studentId));

    const byMerit = [...merged].sort(compareStudentsByMerit);
    const rankMap = new Map<string, number>();
    let nextRank = 1;
    for (const rec of byMerit) {
      if (isMeritEligiblePassed(rec)) {
        rankMap.set(rec.id, nextRank++);
      }
    }

    // Dynamically fetch EVERY enabled subject configured for the selected Class & Exam
    // (applying any exam overrides + merging any extra recorded subjects on saved student rows)
    const effectiveTabExamName =
      tabExamKey === 'tutorial' && tabTutorialDate.trim()
        ? formatTutorialExamName(educationYear, tabTutorialDate.trim())
        : tabExamName;
    const orderedSubjects = getTabulationSubjectColumnsForClass(
      tabClass,
      markSystem,
      byMerit,
      effectiveTabExamName
    );

    const passedRows = byMerit.filter(
      (r) =>
        Array.isArray(r.subjects) &&
        r.subjects.length > 0 &&
        countFailedSubjects(r) === 0 &&
        r.letterGrade !== 'F' &&
        r.gpa > 0
    );
    const passedCount = passedRows.length;
    const highestTotal =
      passedRows.length > 0
        ? Math.max(...passedRows.map((r) => Number(r.obtainedTotal) || 0))
        : byMerit.length > 0
          ? Math.max(...byMerit.map((r) => Number(r.obtainedTotal) || 0))
          : 0;

    return {
      classResults: byMerit,
      meritRankById: rankMap,
      tabulationSubjects: orderedSubjects,
      tabulationStats: {
        totalStudents: byMerit.length,
        passedCount,
        failedCount: byMerit.length - passedCount,
        highestTotal,
      },
    };
  }, [
    educationYear,
    isStudent,
    linkedStudents,
    markSystem,
    results,
    settings,
    studentPublicationClockMs,
    students,
    tabClass,
    tabExamKey,
    tabExamName,
    tabTutorialDate,
  ]);

  // Marksheet Step 1: Available Academic Years (newest first, combining configured years + saved result years)
  const msYearOptions = useMemo(() => {
    const set = new Set<string>(yearOptions);
    for (const r of results) {
      const yr = extractResultYear(r, defaultEducationYear);
      if (/^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [defaultEducationYear, results, yearOptions]);

  // Marksheet Step 3: Examination options filtered for the selected Year & Class
  const msExamOptions = useMemo(() => {
    if (!msYear) return [];
    const targetClass = isStudent ? linkedStudent?.className || msClass : msClass;
    if (!isStudent && !targetClass) return [];

    const linkedIdSet = new Set(linkedStudents.map((s) => s.id));
    const officialForYear = buildExaminationOptions(msYear, language);

    const matchingClassYearResults = results.filter((r) => {
      if (isStudent) {
        if (!linkedIdSet.has(r.studentId)) return false;
        if (!isExamResultPublishedForStudent(r, settings, studentPublicationClockMs)) return false;
      }
      if (
        targetClass &&
        normalizeClassNameKey(r.className) !== normalizeClassNameKey(targetClass)
      ) {
        return false;
      }
      const rYear = extractResultYear(r, defaultEducationYear);
      return rYear === msYear;
    });

    const optionMap = new Map<
      string,
      { key: string; value: string; label: string; count: number; isRecorded: boolean }
    >();

    // First populate official examinations for the chosen year
    for (const opt of officialForYear) {
      const bucket = matchingClassYearResults.filter((r) =>
        matchesExamFilter(r, {
          className: targetClass || r.className,
          examKey: opt.key,
          examName: opt.value,
          educationYear: msYear,
          fallbackYear: defaultEducationYear,
        })
      );
      const mergedBucket = mergeAndRecalculateTabulationResults(
        bucket,
        markSystem.gradeScale,
        students,
        opt.key === 'tutorial',
        { activeStudentsOnly: !isStudent }
      );
      optionMap.set(opt.key, {
        key: opt.key,
        value: opt.value,
        label: opt.label,
        count: mergedBucket.length,
        isRecorded: mergedBucket.length > 0,
      });
    }

    // Also include any distinct non-standard recorded exam names for this Year & Class
    for (const r of matchingClassYearResults) {
      const normKey = normalizeExamKey(r.examName);
      if (normKey && optionMap.has(normKey)) continue;
      const customKey = `custom:${String(r.examName || '').trim().toLowerCase()}`;
      if (!customKey || optionMap.has(customKey)) continue;
      const sameCustom = matchingClassYearResults.filter(
        (x) =>
          String(x.examName || '').trim().toLowerCase() ===
          String(r.examName || '').trim().toLowerCase()
      );
      const mergedCustom = mergeAndRecalculateTabulationResults(
        sameCustom,
        markSystem.gradeScale,
        students,
        false,
        { activeStudentsOnly: !isStudent }
      );
      optionMap.set(customKey, {
        key: customKey,
        value: r.examName,
        label: localizeExamName(r.examName, language),
        count: mergedCustom.length,
        isRecorded: mergedCustom.length > 0,
      });
    }

    const allOptions = Array.from(optionMap.values());
    // Put examinations with recorded results for this Year & Class first, preserving official order
    return [
      ...allOptions.filter((o) => o.isRecorded),
      ...allOptions.filter((o) => !o.isRecorded),
    ];
  }, [
    defaultEducationYear,
    isStudent,
    language,
    linkedStudent?.className,
    linkedStudents,
    markSystem.gradeScale,
    msClass,
    msYear,
    results,
    settings,
    studentPublicationClockMs,
    students,
  ]);

  // Marksheet Step 4: Matching Student Results for selected Year + Class + Examination (strictly Roll ascending)
  const { msClassResults, msMeritRankById, msSelectedExamLabel } = useMemo(() => {
    const selectedOpt = msExamOptions.find((o) => o.key === msExamKey) || null;
    if (!msYear || !msExamKey || (!isStudent && !msClass)) {
      return {
        msClassResults: [] as ExamResultRecord[],
        msMeritRankById: new Map<string, number>(),
        msSelectedExamLabel: selectedOpt?.label || '',
      };
    }

    const linkedIdSet = new Set(linkedStudents.map((s) => s.id));
    const targetClass = isStudent ? linkedStudent?.className || msClass : msClass;

    const filteredRaw = results.filter((r) => {
      if (isStudent) {
        if (!linkedIdSet.has(r.studentId)) return false;
        if (!isExamResultPublishedForStudent(r, settings, studentPublicationClockMs)) return false;
      }
      if (
        targetClass &&
        normalizeClassNameKey(r.className) !== normalizeClassNameKey(targetClass)
      ) {
        return false;
      }
      if (msExamKey.startsWith('custom:')) {
        const expected = msExamKey.slice('custom:'.length);
        return (
          extractResultYear(r, defaultEducationYear) === msYear &&
          String(r.examName || '').trim().toLowerCase() === expected
        );
      }
      return matchesExamFilter(r, {
        className: targetClass || r.className,
        examKey: msExamKey,
        examName: selectedOpt?.value || '',
        educationYear: msYear,
        fallbackYear: defaultEducationYear,
      });
    });

    const leftStudentIds = new Set(students.filter((s) => s.status === 'left').map((s) => s.id));
    const merged = mergeAndRecalculateTabulationResults(
      filteredRaw,
      markSystem.gradeScale,
      students,
      isStudent || msExamKey === 'tutorial',
      { activeStudentsOnly: !isStudent }
    );

    // Exclude Left School students from class merit list rankings
    const meritEligible = merged.filter((rec) => !leftStudentIds.has(rec.studentId));
    const byMerit = [...meritEligible].sort(compareStudentsByMerit);
    const rankMap = new Map<string, number>();
    let nextMsRank = 1;
    for (const rec of byMerit) {
      if (isMeritEligiblePassed(rec)) {
        rankMap.set(rec.id, nextMsRank++);
      }
    }

    const byRollAsc = [...merged].sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber));

    return {
      msClassResults: byRollAsc,
      msMeritRankById: rankMap,
      msSelectedExamLabel: selectedOpt?.label || '',
    };
  }, [
    defaultEducationYear,
    isStudent,
    linkedStudent?.className,
    linkedStudents,
    markSystem.gradeScale,
    msClass,
    msExamKey,
    msExamOptions,
    msYear,
    results,
    settings,
    studentPublicationClockMs,
    students,
  ]);

  // Upcoming scheduled publications for the logged-in Student/Guardian (for live countdown banners)
  const studentUpcomingSchedules = useMemo(
    () =>
      isStudent
        ? getScheduledPublicationsForStudent(linkedStudent?.className, settings, nowMs)
        : [],
    [isStudent, linkedStudent?.className, nowMs, settings]
  );

  // Resolved publication status for currently filtered Tabulation exam (Staff/Teacher/Admin/Headteacher)
  const tabPublicationStatus = useMemo(
    () =>
      resolveResultPublicationStatus(
        {
          session: educationYear,
          examKey: tabExamKey,
          examName: tabExamName,
          className: tabClass,
        },
        settings.resultPublications,
        nowMs
      ),
    [educationYear, nowMs, settings.resultPublications, tabClass, tabExamKey, tabExamName]
  );

  // Resolved publication status for currently filtered MarkSheet exam
  const msPublicationStatus = useMemo(() => {
    const selectedOpt = msExamOptions.find((o) => o.key === msExamKey) || null;
    const targetClass = isStudent ? linkedStudent?.className || msClass : msClass;
    if (!msYear || !msExamKey) return null;
    return resolveResultPublicationStatus(
      {
        session: msYear,
        examKey: msExamKey,
        examName: selectedOpt?.value || msExamKey,
        className: targetClass,
      },
      settings.resultPublications,
      nowMs
    );
  }, [
    isStudent,
    linkedStudent?.className,
    msClass,
    msExamKey,
    msExamOptions,
    msYear,
    nowMs,
    settings.resultPublications,
  ]);

  // Pre-indexed student lookups to avoid repeated O(n) scans inside list cards
  const studentLookupMaps = useMemo(() => {
    const byId = new Map<string, (typeof students)[number]>();
    const byClassRoll = new Map<string, (typeof students)[number]>();
    for (const s of students) {
      byId.set(s.id, s);
      const key = `${normalizeClassNameKey(s.className)}__${String(s.rollNumber).trim()}`;
      if (!byClassRoll.has(key)) byClassRoll.set(key, s);
    }
    return { byId, byClassRoll };
  }, [students]);

  // Real-time debounced search filter over matching student file cards (name or roll)
  const msFilteredResults = useMemo(() => {
    const q = debouncedMsSearchQuery.trim().toLowerCase();
    if (!q) return msClassResults;
    return msClassResults.filter((rec) => {
      const stu = studentLookupMaps.byId.get(rec.studentId);
      const nameEn = String(stu?.fullName || rec.studentName || '').toLowerCase();
      const nameBn = String(stu?.fullNameBn || '').toLowerCase();
      const roll = String(rec.rollNumber || stu?.rollNumber || '').toLowerCase();
      return nameEn.includes(q) || nameBn.includes(q) || roll.includes(q);
    });
  }, [debouncedMsSearchQuery, msClassResults, studentLookupMaps.byId]);

  useEffect(() => {
    setVisibleMsCount(24);
  }, [msYear, msClass, msExamKey, debouncedMsSearchQuery]);

  const visibleMsResults = useMemo(
    () => msFilteredResults.slice(0, visibleMsCount),
    [msFilteredResults, visibleMsCount]
  );

  const visibleMsCardMeta = useMemo(() => {
    const map = new Map<
      string,
      {
        stu?: (typeof students)[number];
        dueBlock: ReturnType<typeof getLeftStudentUnpaidDueBlock>;
      }
    >();
    for (const res of visibleMsResults) {
      const stu =
        studentLookupMaps.byId.get(res.studentId) ||
        studentLookupMaps.byClassRoll.get(
          `${normalizeClassNameKey(res.className)}__${String(res.rollNumber).trim()}`
        );
      map.set(res.id, {
        stu,
        dueBlock: getLeftStudentUnpaidDueBlock(stu, fees, settings),
      });
    }
    return map;
  }, [fees, settings, studentLookupMaps, visibleMsResults]);

  // Lightweight count of active students eligible for All-Class Bulk PDF export
  // (Full marksheet records, photos, and QR codes are built lazily ONLY on Download click)
  const msActiveBulkCount = useMemo(() => {
    if (!canDownloadBulkMarksheets || !msClass || !msExamKey || msClassResults.length === 0) {
      return 0;
    }
    const studentById = new Map(students.map((s) => [s.id, s]));
    let count = 0;
    for (const rec of msClassResults) {
      const stu = studentById.get(rec.studentId);
      if (!stu || !stu.status || stu.status === 'active') {
        count += 1;
      }
    }
    return count;
  }, [canDownloadBulkMarksheets, msClass, msClassResults, msExamKey, students]);

  // Build full bulk MarkSheet verification records lazily ONLY when Download All Class Marksheets is clicked
  const buildActiveBulkMarksheetRecords = () => {
    if (!canDownloadBulkMarksheets || !msClass || !msExamKey || msClassResults.length === 0) {
      return [];
    }
    const assignedCt = resolveAssignedClassTeacher(settings, msClass, staff, users);
    const studentById = new Map(students.map((s) => [s.id, s]));
    const activeOnly = msClassResults.filter((rec) => {
      const stu = studentById.get(rec.studentId);
      return !stu || !stu.status || stu.status === 'active';
    });

    const mapped = activeOnly.map((rec) => {
      const stu =
        studentById.get(rec.studentId) ||
        students.find(
          (s) =>
            normalizeClassNameKey(s.className) === normalizeClassNameKey(rec.className) &&
            String(s.rollNumber).trim() === String(rec.rollNumber).trim()
        );
      return buildMarksheetRecordFromLocal(rec, stu, settings, results, assignedCt);
    });

    return mapped.sort((a, b) => {
      if (msBulkOrder === 'merit') {
        return compareStudentsByMerit(a, b);
      }
      return compareRollAsc(a.rollNumber, b.rollNumber);
    });
  };

  // Single-card navigation list & index for Previous / Next + Student Selector dropdown
  const msNavList = useMemo(() => {
    return msFilteredResults.length > 0 ? msFilteredResults : msClassResults;
  }, [msClassResults, msFilteredResults]);

  const activeMarksheetIndex = useMemo(() => {
    if (!activeMarksheet) return -1;
    return msNavList.findIndex(
      (r) => r.id === activeMarksheet.id || r.studentId === activeMarksheet.studentId
    );
  }, [activeMarksheet, msNavList]);

  const handleStepActiveMarksheet = (delta: -1 | 1) => {
    if (msNavList.length === 0) return;
    const baseIdx = activeMarksheetIndex >= 0 ? activeMarksheetIndex : 0;
    const nextIdx = baseIdx + delta;
    if (nextIdx >= 0 && nextIdx < msNavList.length) {
      setActiveMarksheet(msNavList[nextIdx]);
    }
  };

  const useExternalBulkPrintLink = !isCapacitorNative() && isAndroidWebView();
  const [downloadingTabulationPdf, setDownloadingTabulationPdf] = useState(false);

  const handleDownloadAllClassMarksheetsPdf = async () => {
    if (!canDownloadBulkMarksheets || msActiveBulkCount === 0 || bulkPdfProgress) {
      return;
    }
    const bulkRecords = buildActiveBulkMarksheetRecords();
    if (bulkRecords.length === 0) {
      return;
    }
    const resolvedExam =
      msSelectedExamLabel || bulkRecords[0]?.examName || msExamKey || 'Examination';
    const safeSlug = sanitizeDownloadFilename(
      `All_Marksheets_Class_${msClass || 'Class'}_${resolvedExam}`,
      'All_Class_Marksheets'
    );
    const totalCount = bulkRecords.length;
    setBulkPdfProgress({ current: 1, total: totalCount });

    try {
      const result = await generateBulkMarksheetsSequentialPdf({
        records: bulkRecords,
        filename: `${safeSlug}.pdf`,
        markSystem,
        schoolLogoFallback: schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL,
        onProgress: (current, total) => {
          setBulkPdfProgress({ current, total });
        },
      });
      pushToast(
        'success',
        tx(
          language,
          `Downloaded all ${result.totalPages} MarkSheets (${result.filename})`,
          `সকল ${fmtDigits(result.totalPages, 'bn')}টি মার্কশিট ডাউনলোড হয়েছে (${result.filename})`
        )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Could not generate All-Class MarkSheets PDF. Please try again.',
              'সম্পূর্ণ শ্রেণির মার্কশিট PDF তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
            )
      );
    } finally {
      setBulkPdfProgress(null);
    }
  };

  const tabulationClassTeacher = useMemo(
    () => resolveAssignedClassTeacher(settings, tabClass, staff, users),
    [settings, staff, tabClass, users]
  );

  const tabulationPrintUrl = useMemo(() => {
    if (isStudent || !canDownloadBulkMarksheets || classResults.length === 0) return '';
    return buildTabulationPrintUrl({
      className: tabClass,
      examName:
        tabExamKey === 'tutorial' && tabTutorialDate
          ? `${tabExamName} (${formatDateDMY(tabTutorialDate, 'en')})`
          : tabExamName,
      year: educationYear || defaultEducationYear,
      order: tabulationMode,
      subjectColumns: tabulationSubjects,
      rows: classResults,
      settings,
      classTeacherName: tabulationClassTeacher?.name || '',
    });
  }, [
    canDownloadBulkMarksheets,
    classResults,
    defaultEducationYear,
    educationYear,
    isStudent,
    settings,
    tabClass,
    tabExamKey,
    tabExamName,
    tabTutorialDate,
    tabulationClassTeacher?.name,
    tabulationMode,
    tabulationSubjects,
  ]);

  const handleSyncTabulationSnapshots = () => {
    if (!canDownloadBulkMarksheets || classResults.length === 0) return;
    saveTabulationPrintCache({
      className: tabClass,
      examName:
        tabExamKey === 'tutorial' && tabTutorialDate
          ? `${tabExamName} (${formatDateDMY(tabTutorialDate, 'en')})`
          : tabExamName,
      year: educationYear || defaultEducationYear,
      order: tabulationMode,
      classTeacherName: tabulationClassTeacher?.name || '',
      subjectColumns: tabulationSubjects,
      rows: classResults,
    });
    classResults.slice(0, 80).forEach((rec) => {
      void syncMarksheetSnapshot(rec);
    });
  };

  const handleDownloadTabulationPdf = async () => {
    if (!canDownloadBulkMarksheets || classResults.length === 0 || downloadingTabulationPdf) return;
    handleSyncTabulationSnapshots();
    setDownloadingTabulationPdf(true);

    let offscreenHost: HTMLDivElement | null = null;
    let offscreenRoot: ReturnType<typeof createRoot> | null = null;

    try {
      // Mount a dedicated fixed-width (1120px) white off-screen container with
      // paginateForPrint={true} so EVERY dynamically packed A4 Landscape page is captured cleanly
      // at full resolution without mobile viewport clipping or sticky offsets.
      offscreenHost = document.createElement('div');
      offscreenHost.setAttribute('data-tabulation-pdf-host', 'true');
      offscreenHost.style.position = 'fixed';
      offscreenHost.style.left = '-10000px';
      offscreenHost.style.top = '0';
      offscreenHost.style.width = '1120px';
      offscreenHost.style.minWidth = '1120px';
      offscreenHost.style.background = '#ffffff';
      offscreenHost.style.pointerEvents = 'none';
      offscreenHost.style.overflow = 'visible';
      offscreenHost.style.zIndex = '-1';
      document.body.appendChild(offscreenHost);

      const formattedExamName =
        tabExamKey === 'tutorial' && tabTutorialDate
          ? `${tabExamName} (${formatDateDMY(tabTutorialDate, 'en')})`
          : tabExamName;

      offscreenRoot = createRoot(offscreenHost);
      offscreenRoot.render(
        <PrintableTabulationSheet
          classNameLabel={tabClass}
          examName={formattedExamName}
          session={educationYear || defaultEducationYear}
          rows={classResults}
          subjectColumns={tabulationSubjects}
          schoolCode={settings.schoolCode || '491957'}
          emisCode={settings.emisCode || '0070240143'}
          schoolName={settings.schoolName || 'Council Collegiate School and College'}
          address={settings.address || 'Council Bazar, Ranishankail, Thakurgaon'}
          establishedYear={settings.establishedYear || '2024'}
          schoolLogoUrl={schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL}
          classTeacherName={tabulationClassTeacher?.name || ''}
          classTeacherSignature={tabulationClassTeacher?.signatureDataUrl || ''}
          headteacherSignature={settings.headteacherSignature || ''}
          sortMode={tabulationMode}
          gradeScale={markSystem.gradeScale}
          paginateForPrint
        />
      );

      // Allow React commit, layout, and embedded images/signatures to paint cleanly
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 160)))
      );

      const tabNodes = Array.from(
        offscreenHost.querySelectorAll<HTMLElement>('[data-tabulation-page="true"]')
      );
      if (tabNodes.length === 0) {
        throw new Error('Tabulation Sheet has not finished rendering yet.');
      }

      const modeTag = tabulationMode === 'roll' ? 'Tabulation_1_Roll_Order' : 'Tabulation_2_Merit_Order';
      const examPart =
        tabExamKey === 'tutorial' && tabTutorialDate
          ? `${tabExamName}_${formatDateDMY(tabTutorialDate, 'en')}`
          : tabExamName;
      const filename = `${sanitizeDownloadFilename(
        `${modeTag}_Class_${tabClass}_${examPart}_${educationYear || defaultEducationYear}`,
        modeTag
      )}.pdf`;
      const outcome = await downloadPDF(
        { elements: tabNodes, orientation: 'landscape', marginMm: 4 },
        filename,
        {
          minCaptureWidth: 1120,
          containerPaddingPx: 0,
          scale: 3,
          settleMs: 250,
          dialogTitle:
            tabulationMode === 'roll'
              ? `Tabulation-1 (Roll Order) - Class ${tabClass}`
              : `Tabulation-2 (Merit Order) - Class ${tabClass}`,
          externalPrintUrl: tabulationPrintUrl || undefined,
        }
      );
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(language, 'Tabulation Sheet PDF ready to save or share!', 'ট্যাবুলেশন শিট PDF সংরক্ষণ বা শেয়ারের জন্য প্রস্তুত!')
            : tx(language, `Downloaded ${filename}`, `${filename} ডাউনলোড হয়েছে`)
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(
              language,
              'Could not generate Tabulation Sheet PDF. Please try again.',
              'ট্যাবুলেশন শিট PDF তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
            )
      );
    } finally {
      try {
        offscreenRoot?.unmount();
      } catch {
        // Ignore unmount errors during cleanup
      }
      if (offscreenHost && offscreenHost.parentNode) {
        offscreenHost.parentNode.removeChild(offscreenHost);
      }
      setDownloadingTabulationPdf(false);
    }
  };

  // Single unified auto-refresh for an open MarkSheet whenever newly saved or cloud-synced marks change its actual content
  useEffect(() => {
    if (!activeMarksheet) return;
    const matchRecord = (r: ExamResultRecord) =>
      r.id === activeMarksheet.id ||
      (Boolean(r.studentId) &&
        r.studentId === activeMarksheet.studentId &&
        normalizeClassNameKey(r.className) === normalizeClassNameKey(activeMarksheet.className) &&
        normalizeExamKey(r.examName) === normalizeExamKey(activeMarksheet.examName) &&
        extractResultYear(r) === extractResultYear(activeMarksheet));

    const refreshed =
      msClassResults.find(matchRecord) ||
      classResults.find(matchRecord) ||
      results.find(matchRecord);

    if (
      refreshed &&
      getMarksheetContentFingerprint(refreshed) !== getMarksheetContentFingerprint(activeMarksheet)
    ) {
      setActiveMarksheet(refreshed);
    }
  }, [activeMarksheet, classResults, msClassResults, results]);

  const activeMarksheetDueBlock = useMemo(() => {
    if (!activeMarksheet) return { blocked: false, dueAmount: 0, leftDate: '' };
    const stu =
      students.find((s) => s.id === activeMarksheet.studentId) ||
      students.find(
        (s) =>
          normalizeClassNameKey(s.className) === normalizeClassNameKey(activeMarksheet.className) &&
          String(s.rollNumber).trim() === String(activeMarksheet.rollNumber).trim()
      );
    return getLeftStudentUnpaidDueBlock(stu, fees, settings);
  }, [activeMarksheet, fees, settings, students]);

  const handleDownloadActiveMarksheetPdf = async () => {
    if (!activeMarksheet || isDownloading) return;
    if (activeMarksheetDueBlock.blocked) {
      pushToast(
        'error',
        tx(
          language,
          `MarkSheet download blocked: ${activeMarksheet.studentName} left school with ৳${activeMarksheetDueBlock.dueAmount.toLocaleString()} unpaid due. Clear dues in Economic Account -> Left / Due Archive first.`,
          `মার্কশিট ডাউনলোড বন্ধ: ${activeMarksheet.studentName}-এর ৳${fmtDigits(activeMarksheetDueBlock.dueAmount.toLocaleString(), 'bn')} বকেয়া পরিশোধ না হওয়া পর্যন্ত ডাউনলোড বন্ধ থাকবে।`
        )
      );
      return;
    }
    const studentName = activeMarksheet.studentName;
    const roll = activeMarksheet.rollNumber;
    const stu = students.find((s) => s.id === activeMarksheet.studentId);
    const assignedCt = resolveAssignedClassTeacher(
      settings,
      activeMarksheet.className,
      staff,
      users
    );
    const marksheetPayload = buildMarksheetRecordFromLocal(
      activeMarksheet,
      stu,
      settings,
      results,
      assignedCt
    );
    const externalPrintUrl = buildMarksheetPrintUrl(marksheetPayload, {
      studentId: activeMarksheet.studentId,
      exam: activeMarksheet.examName,
      year: activeMarksheet.session || settings.academicSession,
      rid: activeMarksheet.id,
    });
    setIsDownloading(true);
    try {
      const outcome = await downloadMarksheetPdfFromElement({
        elementId: 'marksheet-print-area',
        studentName,
        roll,
        externalPrintUrl,
        fallbackImageBuilder: async () => renderMarksheetToPngDataUrl(marksheetPayload, 'en'),
      });
      if (outcome !== 'cancelled') {
        pushToast(
          'success',
          outcome === 'shared'
            ? tx(
                language,
                'Marksheet PDF saved & ready to open/share ✓',
                'নম্বরপত্রের PDF সংরক্ষিত হয়েছে ও শেয়ার/খোলার জন্য প্রস্তুত ✓'
              )
            : tx(language, 'Marksheet PDF downloaded ✓', 'নম্বরপত্রের PDF ডাউনলোড হয়েছে ✓')
        );
      }
    } catch (error) {
      console.error('Marksheet download error:', error);
      const exactMessage = error instanceof Error && error.message ? error.message : String(error || 'Unknown error');
      pushToast('error', `Download error: ${exactMessage}`);
    } finally {
      setIsDownloading(false);
    }
  };

  const printableMeta = getOfficialPrintableMeta(settings);

  return (
    <div className="space-y-4 pb-28">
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
            setActiveMarksheet(null);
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
            {tx(language, 'Promotion / Demotion', 'উত্তীর্ণ / অবনমন')}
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
        {isStrictHeadteacher && (
          <button
            type="button"
            onClick={() => setMode('publication')}
            className={`flex-1 min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
              mode === 'publication'
                ? 'bg-[#0B3B8C] text-white shadow-xs'
                : 'text-[#0B3B8C] bg-[#E7F3FF]/70 hover:bg-[#E7F3FF]'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5 shrink-0" />
            {tx(language, 'Result Publication', 'ফলাফল প্রকাশ')}
          </button>
        )}
      </div>

      {/* Headteacher-Only Result Publication & Schedule Control Panel */}
      {mode === 'publication' && isStrictHeadteacher && (
        <ResultPublicationControlPanel initialYear={educationYear} />
      )}

      {/* Merit-Based Promotion & Demotion System (Inside Results & Marksheet) */}
      {mode === 'promotion' && canEnterMarks && (
        <PromotionDemotionPanel
          initialClass={selectedClass || tabClass || CLASS_LIST[0]}
          initialYear={educationYear}
        />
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
          {/* Sub-mode Toggle: Class Bulk Marks Entry vs Headteacher-Only Step-by-Step Edit Entered Marks */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <button
                type="button"
                onClick={() => setEntrySubMode('bulk')}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors ${
                  entrySubMode === 'bulk'
                    ? 'bg-[#1877F2] text-white shadow-sm'
                    : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                }`}
              >
                <ClipboardCheck className="w-4 h-4 shrink-0" />
                {tx(language, 'Class Marks Entry', 'শ্রেণিভিত্তিক নম্বর এন্ট্রি')}
              </button>
              <button
                type="button"
                onClick={() => setEntrySubMode('edit')}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  entrySubMode === 'edit'
                    ? 'bg-[#1877F2] text-white shadow-sm'
                    : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB]'
                }`}
              >
                <Pencil className="w-4 h-4 shrink-0" />
                {isStrictHeadteacher
                  ? tx(language, 'Edit Entered Marks', 'এন্ট্রিকৃত নম্বর সংশোধন')
                  : tx(language, 'Request Mark Edit', 'নম্বর সংশোধনের অনুরোধ')}
              </button>
            </div>
            {!isStrictHeadteacher && (
              <div className="w-full sm:w-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>{markLockedNoticeText}</span>
              </div>
            )}
          </div>

          {entrySubMode === 'edit' && (
            <MarkEditPanel
              effectiveRole={effectiveRole}
              teacherAssignments={teacherAssignments}
              yearOptions={yearOptions}
              initialYear={educationYear}
              initialExamKey={selectedExamKey}
              initialTutorialDate={tutorialExamDate}
              initialClass={selectedClass}
              onMarksUpdated={({ examKey, className, tutorialDate, year }) => {
                setEducationYear(year);
                setTabExamKey(examKey);
                setTabClass(className);
                setTabTutorialDate(tutorialDate);
                setMsYear(year);
                setMsClass(className);
                setMsExamKey(examKey);
              }}
            />
          )}

          {entrySubMode === 'bulk' && (
            <>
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
                      {allowedMarkClasses.length === 0
                        ? tx(language, 'No assigned class', 'কোনো নির্ধারিত শ্রেণি নেই')
                        : tx(language, '-- Select Class --', '-- শ্রেণি নির্বাচন করুন --')}
                    </option>
                    {allowedMarkClasses.map((c) => {
                      const clsLabel = localizeClassName(c, language);
                      return (
                        <option key={c} value={c}>
                          {effectiveRole === 'teacher'
                            ? `${clsLabel} (${tx(language, 'Assigned', 'নির্ধারিত')})`
                            : clsLabel}
                        </option>
                      );
                    })}
                  </select>
                  {effectiveRole === 'teacher' && (
                    <p
                      className={`text-[11px] font-semibold ${
                        allowedMarkClasses.length === 0 ? 'text-amber-800' : 'text-[#1877F2]'
                      }`}
                    >
                      {allowedMarkClasses.length === 0
                        ? tx(
                            language,
                            'No class is assigned to your account yet. Ask Headteacher Md. Sohel Rana to assign your class.',
                            'আপনার অ্যাকাউন্টে এখনো কোনো শ্রেণি নির্ধারিত নেই। প্রধান শিক্ষক Md. Sohel Rana-কে আপনার শ্রেণি নির্ধারণ করতে বলুন।'
                          )
                        : tx(
                            language,
                            'Class Teachers can enter marks only for their assigned class(es).',
                            'শ্রেণি শিক্ষক শুধুমাত্র নির্ধারিত শ্রেণির নম্বর এন্ট্রি করতে পারবেন।'
                          )}
                    </p>
                  )}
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

              {/* Strict Mark Edit Lock Banner for all non-Headteacher roles */}
              {!isStrictHeadteacher && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold">{markLockedNoticeText}</p>
                    {entrySummary.lockedCount > 0 && (
                      <p className="text-[11px] text-amber-800">
                        {tx(
                          language,
                          `${entrySummary.lockedCount} saved mark row${entrySummary.lockedCount > 1 ? 's are' : ' is'} locked. You can still enter marks for blank/unsubmitted students below.`,
                          `${fmtDigits(entrySummary.lockedCount, 'bn')} জন শিক্ষার্থীর সংরক্ষিত নম্বর লক করা আছে। নিচের ফাঁকা ঘরগুলোতে নতুন নম্বর এন্ট্রি করা যাবে।`
                        )}
                      </p>
                    )}
                  </div>
                </div>
              )}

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
                        <th className="px-2 py-2.5 text-center w-24">
                          {isStrictHeadteacher
                            ? tx(language, 'Clear', 'মুছুন')
                            : tx(language, 'Action', 'অ্যাকশন')}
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
                        const isRowLocked = !isStrictHeadteacher && Boolean(row.draft.hasExisting);
                        return (
                          <tr
                            key={row.student.id}
                            className={
                              isRowLocked
                                ? 'bg-slate-50/90'
                                : row.hasError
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
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="font-bold text-[#050505] leading-tight">
                                  {language === 'bn'
                                    ? row.student.fullNameBn || row.student.fullName
                                    : row.student.fullName}
                                </p>
                                {isRowLocked && (
                                  <span
                                    title={markLockedNoticeText}
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-200/90 text-slate-700 text-[10px] font-bold"
                                  >
                                    <Lock className="w-2.5 h-2.5" />
                                    {tx(language, 'Locked', 'লক')}
                                  </span>
                                )}
                              </div>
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
                                  placeholder=""
                                  disabled={isRowLocked}
                                  readOnly={isRowLocked}
                                  title={isRowLocked ? markLockedNoticeText : undefined}
                                  aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Obtained Mark', 'প্রাপ্ত নম্বর')}`}
                                  value={row.draft[singleField]}
                                  onChange={(e) =>
                                    updateStudentField(row.student.id, singleField, e.target.value)
                                  }
                                  className={`w-24 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                    isRowLocked
                                      ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                                      : singleError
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
                                      placeholder=""
                                      disabled={isRowLocked}
                                      readOnly={isRowLocked}
                                      title={isRowLocked ? markLockedNoticeText : undefined}
                                      aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Written Mark', 'লিখিত নম্বর')}`}
                                      value={row.draft.written}
                                      onChange={(e) =>
                                        updateStudentField(row.student.id, 'written', e.target.value)
                                      }
                                      className={`w-20 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                        isRowLocked
                                          ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                                          : row.writtenError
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
                                      placeholder=""
                                      disabled={isRowLocked}
                                      readOnly={isRowLocked}
                                      title={isRowLocked ? markLockedNoticeText : undefined}
                                      aria-label={`${tx(language, 'Roll', 'রোল')} ${row.student.rollNumber} ${row.student.fullName} ${tx(language, 'Oral Mark', 'মৌখিক নম্বর')}`}
                                      value={row.draft.oral}
                                      onChange={(e) =>
                                        updateStudentField(row.student.id, 'oral', e.target.value)
                                      }
                                      className={`w-20 h-9 px-2 rounded-lg font-mono-num text-xs sm:text-sm font-bold text-center border focus:outline-none focus:ring-2 focus:ring-[#1877F2] ${
                                        isRowLocked
                                          ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                                          : row.oralError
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
                                      placeholder=""
                                      disabled={isRowLocked}
                                      readOnly={isRowLocked}
                                      title={isRowLocked ? markLockedNoticeText : undefined}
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
                                        isRowLocked
                                          ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                                          : row.practicalError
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
                              ) : row.isMarkedCleared ? (
                                <span className="inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  {tx(language, 'Absent / Cleared', 'অনুপস্থিত / মুছবে')}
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

                            <td className="px-2 py-2 text-center align-middle">
                              {isRowLocked ? (
                                pendingMarkEditStudentIds.has(row.student.id) ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[10.5px] font-extrabold whitespace-nowrap">
                                    {tx(language, 'Edit Pending', 'অনুমোদন বাকি')}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const prevW = showWritten ? parseMarkInput(row.draft.written) : 0;
                                      const prevO = showOral ? parseMarkInput(row.draft.oral) : 0;
                                      const prevP = showPractical ? parseMarkInput(row.draft.practical) : 0;
                                      setMarkEditRequestTarget({
                                        student: {
                                          id: row.student.id,
                                          fullName: row.student.fullName,
                                          fullNameBn: row.student.fullNameBn,
                                          rollNumber: row.student.rollNumber,
                                        },
                                        previousMark: {
                                          writtenMarks: Number.isFinite(prevW) ? prevW : 0,
                                          oralMarks: Number.isFinite(prevO) ? prevO : 0,
                                          practicalMarks: Number.isFinite(prevP) ? prevP : 0,
                                          obtainedMarks: row.totalObtained,
                                          grade: row.gradeInfo?.grade || 'F',
                                          gpa: row.gradeInfo?.gpa ?? 0,
                                        },
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-extrabold whitespace-nowrap transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3 shrink-0" />
                                    {tx(language, 'Request Edit', 'সংশোধন অনুরোধ')}
                                  </button>
                                )
                              ) : row.hasAnyInput ? (
                                <button
                                  type="button"
                                  onClick={() => clearStudentMark(row.student.id)}
                                  title={tx(
                                    language,
                                    'Clear / Delete Mark (Absent / Not Attempted)',
                                    'নম্বর মুছুন (অনুপস্থিত / পরীক্ষায় অংশ নেয়নি)'
                                  )}
                                  aria-label={`Clear mark for ${row.student.fullName}`}
                                  className="w-7 h-7 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[#E41E3F] inline-flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              ) : row.isMarkedCleared ? (
                                <span className="text-[10px] font-bold text-amber-700">
                                  {tx(language, 'Cleared', 'মুছেছে')}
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
                  {entrySummary.cleared > 0 && (
                    <span className="text-amber-700">
                      {tx(language, 'Cleared (Absent):', 'মুছে ফেলা হবে:')}{' '}
                      <strong className="font-mono-num">
                        {fmtDigits(entrySummary.cleared, language)}
                      </strong>
                    </span>
                  )}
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
                  (isStrictHeadteacher
                    ? entrySummary.entered === 0 && entrySummary.cleared === 0
                    : entrySummary.unlockedNewCount === 0)
                }
                className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:bg-[#E4E6EB] disabled:text-[#65676B] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                {!isStrictHeadteacher &&
                entrySummary.unlockedNewCount === 0 &&
                entrySummary.lockedCount > 0 ? (
                  <>
                    <Lock className="w-4 h-4" />
                    {tx(
                      language,
                      'Saved Marks Locked (Headteacher Edit Only)',
                      'সংরক্ষিত নম্বর লক করা আছে (শুধুমাত্র প্রধান শিক্ষক সংশোধন করতে পারবেন)'
                    )}
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    {busy
                      ? tx(language, 'Saving Marks...', 'নম্বর সংরক্ষণ হচ্ছে...')
                      : `${tx(language, 'Save Marks', 'নম্বর সংরক্ষণ করুন')} (${fmtDigits(activeRule.code, language)} - ${activeRule.name})`}
                  </>
                )}
              </button>
            </form>
          )}
            </>
          )}
        </div>
      )}

      {/* Filters for Tabulation View */}
      {mode === 'tabulation' && (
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
              <div
                role="group"
                aria-label="Select Tabulation Sheet Mode"
                className="inline-flex items-center p-1 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB]"
              >
                <button
                  type="button"
                  onClick={() => setTabulationMode('roll')}
                  className={`h-8 px-3 rounded-lg text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                    tabulationMode === 'roll'
                      ? 'bg-[#1877F2] text-white shadow-xs'
                      : 'text-[#050505] hover:bg-white/70'
                  }`}
                >
                  Tabulation-1 (Roll Order)
                </button>
                <button
                  type="button"
                  onClick={() => setTabulationMode('merit')}
                  className={`h-8 px-3 rounded-lg text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                    tabulationMode === 'merit'
                      ? 'bg-[#1877F2] text-white shadow-xs'
                      : 'text-[#050505] hover:bg-white/70'
                  }`}
                >
                  Tabulation-2 (Merit Order)
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tabulation Sheet — Supports Tabulation-1 (Roll Order) & Tabulation-2 (Merit Order) */}
      {mode === 'tabulation' && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-x-hidden overflow-y-visible">
          <div className="no-print px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2 flex-wrap">
                <FileSpreadsheet className="w-4 h-4 text-amber-600" />
                {isStudent
                  ? tx(language, 'My Published Results & Transcripts', 'আমার প্রকাশিত ফলাফল ও নম্বরপত্র')
                  : tabulationMode === 'roll'
                    ? 'Tabulation-1 (Roll Order)'
                    : 'Tabulation-2 (Merit Order)'}
                {marksSyncing && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E7F3FF] border border-[#BFDBFE] text-[#1877F2] text-[11px] font-bold">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')}
                  </span>
                )}
              </h3>
              {!isStudent && (
                <div className="flex items-center gap-2 flex-wrap mt-0.5">
                  <p className="text-[11px] font-semibold text-[#65676B]">
                    Class {tabClass} · {tabExamName}
                    {tabExamKey === 'tutorial' && tabTutorialDate
                      ? ` · ${formatDateDMY(tabTutorialDate, 'en')}`
                      : ''}{' '}
                    · Session {educationYear}
                  </p>
                  {tabPublicationStatus.state === 'published_live' ? (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-extrabold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      {tx(language, 'Published Live', 'প্রকাশিত')}
                    </span>
                  ) : tabPublicationStatus.state === 'scheduled' ? (
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-extrabold font-mono-num inline-flex items-center gap-1">
                      <Timer className="w-3 h-3" />
                      {tx(
                        language,
                        `Scheduled: ${tabPublicationStatus.formattedDateEn} at ${tabPublicationStatus.formattedTimeEn}`,
                        `নির্ধারিত: ${tabPublicationStatus.formattedDateBn} ${tabPublicationStatus.formattedTimeBn}`
                      )}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[10.5px] font-extrabold inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      {tx(language, 'Unpublished — Internal Review Only', 'অপ্রকাশিত — অভ্যন্তরীণ পর্যালোচনা')}
                    </span>
                  )}
                  {isStrictHeadteacher && (
                    <button
                      type="button"
                      onClick={() => setMode('publication')}
                      className="text-[11px] font-extrabold text-[#1877F2] hover:underline cursor-pointer"
                    >
                      {tx(language, 'Manage Publication →', 'প্রকাশ নিয়ন্ত্রণ →')}
                    </button>
                  )}
                </div>
              )}
            </div>

            {!isStudent && classResults.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold font-mono-num">
                  <span className="px-2 py-0.5 rounded-md bg-[#F0F2F5] text-[#050505]">
                    Students: {tabulationStats.totalStudents}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">
                    Pass: {tabulationStats.passedCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-50 text-[#E41E3F]">
                    Fail: {tabulationStats.failedCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700">
                    Highest: {tabulationStats.highestTotal}
                  </span>
                </div>

                {canDownloadBulkMarksheets && classResults.length > 0 && (
                  <button
                    type="button"
                    disabled={downloadingTabulationPdf}
                    onClick={() => void handleDownloadTabulationPdf()}
                    onMouseEnter={handleSyncTabulationSnapshots}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
                  >
                    {downloadingTabulationPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {downloadingTabulationPdf
                        ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                        : tabulationMode === 'roll'
                        ? 'Download Tabulation-1 (PDF)'
                        : 'Download Tabulation-2 (PDF)'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Upcoming Scheduled Result Countdown Banner for Students & Guardians */}
          {isStudent && studentUpcomingSchedules.length > 0 && (
            <div className="p-4 border-b border-amber-200 bg-amber-50/80 space-y-2.5">
              {studentUpcomingSchedules.map(({ rule, resolved }) => (
                <div
                  key={rule.id}
                  className="rounded-xl bg-white border border-amber-200 px-3.5 py-3 flex items-center justify-between gap-3 flex-wrap shadow-2xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="text-xs space-y-0.5">
                      <p className="font-extrabold text-[#050505]">
                        {localizeExamName(rule.examName, language)}
                      </p>
                      <p className="font-bold text-amber-900">
                        {tx(
                          language,
                          `Result Will Be Published On: ${resolved.formattedDateEn} at ${resolved.formattedTimeEn}`,
                          `ফলাফল প্রকাশিত হবে: ${resolved.formattedDateBn} তারিখ, ${resolved.formattedTimeBn}`
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-extrabold font-mono-num shrink-0 inline-flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5" />
                    {formatCountdown(resolved.remainingMs, language)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {classResults.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              {isStudent ? (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                    <Lock className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-extrabold text-[#050505]">
                    {studentUpcomingSchedules.length > 0
                      ? tx(
                          language,
                          `Result Will Be Published On: ${studentUpcomingSchedules[0].resolved.formattedDateEn} at ${studentUpcomingSchedules[0].resolved.formattedTimeEn}`,
                          `ফলাফল প্রকাশিত হবে: ${studentUpcomingSchedules[0].resolved.formattedDateBn} তারিখ, ${studentUpcomingSchedules[0].resolved.formattedTimeBn}`
                        )
                      : tx(
                          language,
                          'Result Not Published Yet.',
                          'ফলাফল এখনো প্রকাশিত হয়নি।'
                        )}
                  </p>
                  <p className="text-xs text-[#65676B] max-w-md mx-auto">
                    {studentUpcomingSchedules.length > 0
                      ? tx(
                          language,
                          `Your result and downloadable MarkSheet will unlock automatically when the countdown completes (${formatCountdown(studentUpcomingSchedules[0].resolved.remainingMs, 'en')}).`,
                          `কাউন্টডাউন শেষ হওয়ার সাথে সাথেই আপনার ফলাফল ও মার্কশিট স্বয়ংক্রিয়ভাবে উন্মুক্ত হবে (${formatCountdown(studentUpcomingSchedules[0].resolved.remainingMs, 'bn')})।`
                        )
                      : tx(
                          language,
                          'Please wait for the Headteacher\'s official announcement.',
                          'অনুগ্রহ করে প্রধান শিক্ষকের আনুষ্ঠানিক ঘোষণার জন্য অপেক্ষা করুন।'
                        )}
                  </p>
                </>
              ) : (
                <p className="text-sm text-[#65676B]">
                  {`No marks entered for Class ${tabClass} (${tabExamName}) yet.`}
                </p>
              )}
            </div>
          ) : !isStudent ? (
            <div className="bg-slate-50/70 p-2 sm:p-4">
              <PrintableTabulationSheet
                classNameLabel={tabClass}
                examName={
                  tabExamKey === 'tutorial' && tabTutorialDate
                    ? `${tabExamName} (${formatDateDMY(tabTutorialDate, 'en')})`
                    : tabExamName
                }
                session={educationYear || defaultEducationYear}
                rows={classResults}
                subjectColumns={tabulationSubjects}
                schoolCode={settings.schoolCode || '491957'}
                emisCode={settings.emisCode || '0070240143'}
                schoolName={settings.schoolName || 'Council Collegiate School and College'}
                address={settings.address || 'Council Bazar, Ranishankail, Thakurgaon'}
                establishedYear={settings.establishedYear || '2024'}
                schoolLogoUrl={schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL}
                classTeacherName={tabulationClassTeacher?.name || ''}
                classTeacherSignature={tabulationClassTeacher?.signatureDataUrl || ''}
                headteacherSignature={settings.headteacherSignature || ''}
                sortMode={tabulationMode}
                gradeScale={markSystem.gradeScale}
                onOpenStudentProfile={(studentId) =>
                  openEntityProfile({ kind: 'student', studentId })
                }
                onViewMarksheet={(rowId) => {
                  const res = classResults.find((item) => item.id === rowId);
                  if (!res) return;
                  const yr = extractResultYear(res, educationYear);
                  const normKey = normalizeExamKey(res.examName);
                  setMsYear(yr);
                  setMsClass(res.className);
                  setMsExamKey(
                    normKey || `custom:${String(res.examName || '').trim().toLowerCase()}`
                  );
                  setActiveMarksheet(res);
                  setMode('marksheet');
                }}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#F7F8FA] text-left text-xs font-bold text-[#65676B] border-b border-[#E4E6EB]">
                    <th className="px-3 py-3 whitespace-nowrap">Merit</th>
                    <th className="px-3 py-3 whitespace-nowrap">Roll</th>
                    <th className="px-3 py-3 min-w-[160px]">Student Name</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">Total Marks</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">GPA &amp; Grade</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E6EB]">
                  {classResults.map((res, idx) => {
                    const meritRank = meritRankById.get(res.id);
                    const failedCnt = countFailedSubjects(res);
                    const passed = failedCnt === 0 && res.letterGrade !== 'F' && res.gpa > 0;
                    return (
                      <tr key={`${res.id}-${res.studentId || idx}`} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-3 font-mono-num font-extrabold whitespace-nowrap">
                          {meritRank ? (
                            <span className="text-[#1877F2]">
                              {formatOrdinalRank(meritRank, 'en')}
                            </span>
                          ) : (
                            <span className="text-[#E41E3F]">Fail</span>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono-num font-extrabold text-[#050505] whitespace-nowrap">
                          {res.rollNumber}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-[#050505]">{res.studentName}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#F0F2F5] text-[10px] font-semibold text-[#65676B]">
                              {res.examName}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center font-mono-num font-bold text-[#050505] whitespace-nowrap">
                          {res.obtainedTotal} / {res.totalMarks}
                        </td>
                        <td className="px-3 py-3 text-center font-mono-num font-bold whitespace-nowrap">
                          {res.gpa.toFixed(2)}{' '}
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-extrabold ${
                              passed
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-[#E41E3F]'
                            }`}
                          >
                            {res.letterGrade}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              const yr = extractResultYear(res, educationYear);
                              const normKey = normalizeExamKey(res.examName);
                              setMsYear(yr);
                              setMsClass(res.className);
                              setMsExamKey(
                                normKey || `custom:${String(res.examName || '').trim().toLowerCase()}`
                              );
                              setActiveMarksheet(res);
                              setMode('marksheet');
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-[#E7F3FF] text-[#1877F2] text-xs font-bold hover:bg-[#D8EAFF] cursor-pointer"
                          >
                            View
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

      {/* Marksheet Step-by-Step Search, Student File List & Dedicated Opened Marksheet */}
      {mode === 'marksheet' && !activeMarksheet && (
        <div className="space-y-4">
          {isStudent && studentUpcomingSchedules.length > 0 && (
            <div className="no-print rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 sm:p-4 space-y-2.5">
              {studentUpcomingSchedules.map(({ rule, resolved }) => (
                <div
                  key={rule.id}
                  className="rounded-xl bg-white border border-amber-200 px-3.5 py-3 flex items-center justify-between gap-3 flex-wrap shadow-2xs"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="text-xs space-y-0.5">
                      <p className="font-extrabold text-[#050505]">
                        {localizeExamName(rule.examName, language)}
                      </p>
                      <p className="font-bold text-amber-900">
                        {tx(
                          language,
                          `Result Will Be Published On: ${resolved.formattedDateEn} at ${resolved.formattedTimeEn}`,
                          `ফলাফল প্রকাশিত হবে: ${resolved.formattedDateBn} তারিখ, ${resolved.formattedTimeBn}`
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-extrabold font-mono-num shrink-0 inline-flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5" />
                    {formatCountdown(resolved.remainingMs, language)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Top Section: Step-by-Step Filter Controls */}
          <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-base font-bold text-[#050505] flex items-center gap-2 flex-wrap">
                  {tx(language, 'Find Student Marksheet', 'শিক্ষার্থীর নম্বরপত্র খুঁজুন')}
                  {marksSyncing && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E7F3FF] border border-[#BFDBFE] text-[#1877F2] text-[11px] font-bold">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      {tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-[#65676B] mt-0.5">
                  {tx(
                    language,
                    'Select Year, Class, and Examination to view marksheet files, then click a student card to open.',
                    'নম্বরপত্রের ফাইল দেখতে শিক্ষাবর্ষ, শ্রেণি ও পরীক্ষা নির্বাচন করুন এবং শিক্ষার্থীর কার্ডে ক্লিক করুন।'
                  )}
                </p>
              </div>
              {(msClass || msExamKey || msSearchQuery) && !isStudent && (
                <button
                  type="button"
                  onClick={() => {
                    setMsClass('');
                    setMsExamKey('');
                    setMsSearchQuery('');
                  }}
                  className="text-xs font-semibold text-[#1877F2] hover:underline"
                >
                  {tx(language, 'Reset Filters', 'ফিল্টার রিসেট')}
                </button>
              )}
            </div>

            {/* Steps 1, 2, 3: Year -> Class -> Examination Name */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Step 1: Year Dropdown */}
              <div>
                <label
                  htmlFor="ms-step-year"
                  className="text-xs font-bold text-[#050505] flex items-center gap-1.5 mb-1.5"
                >
                  <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                    1
                  </span>
                  {tx(language, 'Academic Year', 'শিক্ষাবর্ষ')}
                </label>
                <select
                  id="ms-step-year"
                  value={msYear}
                  onChange={(e) => {
                    setMsYear(e.target.value);
                    setMsExamKey('');
                    setMsSearchQuery('');
                    setActiveMarksheet(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                >
                  <option value="">
                    {tx(language, 'Select Year...', 'শিক্ষাবর্ষ নির্বাচন করুন...')}
                  </option>
                  {msYearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {fmtDigits(yr, language)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2: Class Dropdown */}
              <div>
                <label
                  htmlFor="ms-step-class"
                  className="text-xs font-bold text-[#050505] flex items-center gap-1.5 mb-1.5"
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${
                      msYear ? 'bg-[#1877F2] text-white' : 'bg-[#E4E6EB] text-[#65676B]'
                    }`}
                  >
                    2
                  </span>
                  {tx(language, 'Class', 'শ্রেণি')}
                </label>
                <select
                  id="ms-step-class"
                  value={isStudent ? linkedStudent?.className || msClass : msClass}
                  disabled={!msYear || isStudent}
                  onChange={(e) => {
                    setMsClass(e.target.value);
                    setMsExamKey('');
                    setMsSearchQuery('');
                    setActiveMarksheet(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505] disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                >
                  <option value="">
                    {tx(language, 'Select Class...', 'শ্রেণি নির্বাচন করুন...')}
                  </option>
                  {CLASS_LIST.map((c) => (
                    <option key={c} value={c}>
                      {localizeClassName(c, language)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 3: Examination Name Dropdown */}
              <div>
                <label
                  htmlFor="ms-step-exam"
                  className="text-xs font-bold text-[#050505] flex items-center gap-1.5 mb-1.5"
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${
                      msYear && (isStudent || msClass)
                        ? 'bg-[#1877F2] text-white'
                        : 'bg-[#E4E6EB] text-[#65676B]'
                    }`}
                  >
                    3
                  </span>
                  {tx(language, 'Examination Name', 'পরীক্ষার নাম')}
                </label>
                <select
                  id="ms-step-exam"
                  value={msExamKey}
                  disabled={!msYear || (!isStudent && !msClass)}
                  onChange={(e) => {
                    setMsExamKey(e.target.value);
                    setMsSearchQuery('');
                    setActiveMarksheet(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm font-semibold text-[#050505] disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                >
                  <option value="">
                    {tx(language, 'Select Examination...', 'পরীক্ষা নির্বাচন করুন...')}
                  </option>
                  {msExamOptions.map((ex) => (
                    <option key={ex.key} value={ex.key}>
                      {ex.label}
                      {ex.count > 0 ? ` (${fmtDigits(ex.count, language)})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Step 4: Student Search Box */}
            <div>
              <label
                htmlFor="ms-step-search"
                className="text-xs font-bold text-[#050505] flex items-center gap-1.5 mb-1.5"
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${
                    msYear && (isStudent || msClass) && msExamKey
                      ? 'bg-[#1877F2] text-white'
                      : 'bg-[#E4E6EB] text-[#65676B]'
                  }`}
                >
                  4
                </span>
                {tx(language, 'Search Student', 'শিক্ষার্থী খুঁজুন')}
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="ms-step-search"
                  type="text"
                  value={msSearchQuery}
                  disabled={!msYear || (!isStudent && !msClass) || !msExamKey}
                  onChange={(e) => setMsSearchQuery(e.target.value)}
                  placeholder=""
                  className="w-full h-11 pl-10 pr-9 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-sm text-[#050505] placeholder:text-[#65676B] disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                />
                {msSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setMsSearchQuery('')}
                    aria-label="Clear search"
                    className="w-7 h-7 rounded-full hover:bg-[#E4E6EB] text-[#65676B] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Student File List (Search Results — clickable document cards + All-Class Bulk Download) */}
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-x-hidden overflow-y-visible">
            <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[#DC2626] shrink-0" />
                <h4 className="text-sm font-bold text-[#050505]">
                  {tx(language, 'Marksheet Files', 'নম্বরপত্র ফাইল তালিকা')}
                  {msYear && (isStudent || msClass) && msExamKey
                    ? ` (${fmtDigits(msFilteredResults.length, language)})`
                    : ''}
                </h4>
                {msYear && (isStudent || msClass) && msExamKey && (
                  <span className="text-xs font-semibold text-[#65676B] hidden sm:inline">
                    · {localizeClassName(isStudent ? linkedStudent?.className || msClass : msClass, language)}{' '}
                    · {msSelectedExamLabel}
                  </span>
                )}
                {!isStudent && msPublicationStatus && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold inline-flex items-center gap-1 ${
                      msPublicationStatus.state === 'published_live'
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                        : msPublicationStatus.state === 'scheduled'
                          ? 'bg-amber-50 border border-amber-200 text-amber-800 font-mono-num'
                          : 'bg-slate-100 border border-slate-200 text-slate-700'
                    }`}
                  >
                    {msPublicationStatus.state === 'published_live' ? (
                      <>
                        <CheckCircle2 className="w-3 h-3" />
                        {tx(language, 'Published Live', 'প্রকাশিত')}
                      </>
                    ) : msPublicationStatus.state === 'scheduled' ? (
                      <>
                        <Timer className="w-3 h-3" />
                        {tx(
                          language,
                          `Scheduled: ${msPublicationStatus.formattedDateEn} ${msPublicationStatus.formattedTimeEn}`,
                          `নির্ধারিত: ${msPublicationStatus.formattedDateBn} ${msPublicationStatus.formattedTimeBn}`
                        )}
                      </>
                    ) : (
                      <>
                        <Lock className="w-3 h-3" />
                        {tx(language, 'Unpublished', 'অপ্রকাশিত')}
                      </>
                    )}
                  </span>
                )}
              </div>

              {msFilteredResults.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setActiveMarksheet(msFilteredResults[0])}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    {tx(language, 'Open Single MarkSheet Viewer', 'একক মার্কশিট দেখুন')}
                  </button>

                  {canDownloadBulkMarksheets && msActiveBulkCount > 0 && (
                    <>
                      <select
                        aria-label={tx(language, 'All-Class PDF order', 'সকল মার্কশিটের ক্রম')}
                        value={msBulkOrder}
                        disabled={Boolean(bulkPdfProgress)}
                        onChange={(e) => setMsBulkOrder(e.target.value === 'roll' ? 'roll' : 'merit')}
                        className="h-9 px-2.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs font-bold text-[#050505]"
                      >
                        <option value="merit">{tx(language, 'Order: Merit Position', 'ক্রম: মেধাক্রম')}</option>
                        <option value="roll">{tx(language, 'Order: Roll No.', 'ক্রম: রোল নম্বর')}</option>
                      </select>

                      <button
                        type="button"
                        disabled={Boolean(bulkPdfProgress)}
                        onClick={() => void handleDownloadAllClassMarksheetsPdf()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] disabled:opacity-75 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {bulkPdfProgress ? (
                          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {bulkPdfProgress
                          ? tx(
                              language,
                              `Generating ${bulkPdfProgress.current} of ${bulkPdfProgress.total}...`,
                              `তৈরি হচ্ছে ${fmtDigits(bulkPdfProgress.current, 'bn')} / ${fmtDigits(bulkPdfProgress.total, 'bn')}...`
                            )
                          : tx(
                              language,
                              `Download All Class Marksheets (PDF) (${msActiveBulkCount})`,
                              `সম্পূর্ণ শ্রেণির মার্কশিট ডাউনলোড (PDF) (${fmtDigits(msActiveBulkCount, language)})`
                            )}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {bulkPdfProgress && (
              <div className="px-4 py-2.5 bg-[#E7F3FF] border-b border-[#BFDBFE] flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B3B8C]">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>
                    {tx(
                      language,
                      `Generating ${bulkPdfProgress.current} of ${bulkPdfProgress.total} marksheets sequentially...`,
                      `পর্যায়ক্রমে ${fmtDigits(bulkPdfProgress.current, 'bn')} / ${fmtDigits(bulkPdfProgress.total, 'bn')} টি মার্কশিট তৈরি হচ্ছে...`
                    )}
                  </span>
                </div>
                <div className="w-full sm:w-48 h-2 rounded-full bg-white/80 overflow-hidden border border-[#BFDBFE]">
                  <div
                    className="h-full bg-[#1877F2] transition-all duration-200"
                    style={{
                      width: `${Math.min(100, Math.round((bulkPdfProgress.current / Math.max(1, bulkPdfProgress.total)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {!msYear || (!isStudent && !msClass) || !msExamKey ? (
              <div className="p-8 text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#F0F2F5] text-[#65676B] mx-auto flex items-center justify-center">
                  <FileText className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-[#050505]">
                  {!msYear
                    ? tx(language, 'Step 1: Select an Academic Year', 'ধাপ ১: শিক্ষাবর্ষ নির্বাচন করুন')
                    : !isStudent && !msClass
                      ? tx(language, 'Step 2: Select a Class', 'ধাপ ২: শ্রেণি নির্বাচন করুন')
                      : tx(
                          language,
                          'Step 3: Select an Examination Name',
                          'ধাপ ৩: পরীক্ষার নাম নির্বাচন করুন'
                        )}
                </p>
                <p className="text-xs text-[#65676B] max-w-md mx-auto">
                  {tx(
                    language,
                    'Complete the steps above to load matching student marksheet files. Click any student card to view and download their official PDF transcript.',
                    'উপরের ধাপগুলো নির্বাচন করলে শিক্ষার্থীদের নম্বরপত্রের ফাইল তালিকা দেখাবে। যেকোনো শিক্ষার্থীর কার্ডে ক্লিক করে পূর্ণাঙ্গ মার্কশিট দেখুন ও PDF ডাউনলোড করুন।'
                  )}
                </p>
              </div>
            ) : msFilteredResults.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                {isStudent && !msSearchQuery.trim() && msPublicationStatus?.state === 'scheduled' ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 mx-auto flex items-center justify-center">
                      <Clock className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-extrabold text-[#050505]">
                      {tx(
                        language,
                        `Result Will Be Published On: ${msPublicationStatus.formattedDateEn} at ${msPublicationStatus.formattedTimeEn}`,
                        `ফলাফল প্রকাশিত হবে: ${msPublicationStatus.formattedDateBn} তারিখ, ${msPublicationStatus.formattedTimeBn}`
                      )}
                    </p>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-extrabold font-mono-num">
                      <Timer className="w-3.5 h-3.5" />
                      {formatCountdown(msPublicationStatus.remainingMs, language)}
                    </div>
                    <p className="text-xs text-[#65676B] max-w-md mx-auto">
                      {tx(
                        language,
                        'Your MarkSheet and PDF download will unlock automatically at the scheduled publication time.',
                        'নির্ধারিত প্রকাশের সময় হওয়ার সাথে সাথেই আপনার মার্কশিট ও PDF ডাউনলোড স্বয়ংক্রিয়ভাবে উন্মুক্ত হবে।'
                      )}
                    </p>
                  </>
                ) : isStudent && !msSearchQuery.trim() && msPublicationStatus?.state !== 'published_live' ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 mx-auto flex items-center justify-center">
                      <Lock className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-extrabold text-[#050505]">
                      {tx(
                        language,
                        'Result Not Published Yet.',
                        'ফলাফল এখনো প্রকাশিত হয়নি।'
                      )}
                    </p>
                    <p className="text-xs text-[#65676B] max-w-md mx-auto">
                      {tx(
                        language,
                        'Please wait for the Headteacher\'s official announcement.',
                        'অনুগ্রহ করে প্রধান শিক্ষকের আনুষ্ঠানিক ঘোষণার জন্য অপেক্ষা করুন।'
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-bold text-[#050505]">
                      {msSearchQuery.trim()
                        ? tx(
                            language,
                            `No student matched "${msSearchQuery.trim()}"`,
                            `"${msSearchQuery.trim()}" এর সাথে কোনো শিক্ষার্থী মেলেনি`
                          )
                        : tx(
                            language,
                            'No marksheets recorded for this Year, Class, and Examination yet.',
                            'এই শিক্ষাবর্ষ, শ্রেণি ও পরীক্ষার জন্য এখনো কোনো নম্বরপত্র পাওয়া যায়নি।'
                          )}
                    </p>
                    <p className="text-xs text-[#65676B]">
                      {msSearchQuery.trim()
                        ? tx(
                            language,
                            'Try searching with a different student name or roll number.',
                            'অন্য নাম বা রোল নম্বর দিয়ে চেষ্টা করুন।'
                          )
                        : isStudent
                          ? tx(
                              language,
                              'No published marksheet was found for your account in this examination.',
                              'এই পরীক্ষায় আপনার অ্যাকাউন্টের কোনো প্রকাশিত নম্বরপত্র পাওয়া যায়নি।'
                            )
                          : tx(
                              language,
                              'Enter marks in the Marks Entry tab first, or choose another examination.',
                              'আগে নম্বর এন্ট্রি ট্যাব থেকে নম্বর যুক্ত করুন অথবা অন্য পরীক্ষা নির্বাচন করুন।'
                            )}
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {visibleMsResults.map((res, idx) => {
                  const meta = visibleMsCardMeta.get(res.id);
                  const stu = meta?.stu;
                  const isFailed = res.letterGrade === 'F' || res.gpa <= 0;
                  const meritRank = msMeritRankById.get(res.id);
                  const displayStudentName = stu?.fullName || res.studentName;
                  const cardDueBlock = meta?.dueBlock || { blocked: false, dueAmount: 0 };
                  return (
                    <button
                      key={`${res.id}-${res.studentId || idx}`}
                      type="button"
                      onClick={() => setActiveMarksheet(res)}
                      className="group w-full text-left p-3.5 rounded-xl border border-[#E4E6EB] bg-white hover:border-[#1877F2] hover:bg-[#F7FAFF] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all flex items-center gap-3 cursor-pointer"
                    >
                      {/* PDF / Marksheet File Icon */}
                      <div className="w-11 h-12 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex flex-col items-center justify-center shrink-0">
                        {cardDueBlock.blocked ? (
                          <Lock className="w-5 h-5" />
                        ) : (
                          <FileText className="w-5 h-5" />
                        )}
                        <span className="text-[8px] font-black tracking-wider leading-none mt-0.5">
                          {cardDueBlock.blocked ? 'LOCK' : 'PDF'}
                        </span>
                      </div>

                      {/* Student Info */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-[#050505] group-hover:text-[#1877F2] truncate transition-colors">
                            {displayStudentName}
                          </p>
                          {cardDueBlock.blocked && (
                            <span className="px-1.5 py-0.5 rounded-md bg-rose-100 border border-rose-200 text-[10px] font-extrabold text-rose-700 inline-flex items-center gap-0.5">
                              <Lock className="w-2.5 h-2.5" />
                              {tx(
                                language,
                                `Left · Due ৳${cardDueBlock.dueAmount.toLocaleString()}`,
                                `বকেয়া ৳${fmtDigits(cardDueBlock.dueAmount.toLocaleString(), 'bn')}`
                              )}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1 text-xs text-[#65676B]">
                          <span className="font-mono-num font-bold text-[#050505]">
                            {tx(language, 'Roll', 'রোল')}: {fmtDigits(res.rollNumber, language)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {localizeClassName(res.className, language)} ({stu?.section || 'A'})
                          </span>
                          {meritRank && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num font-semibold text-[#1877F2]">
                                {formatOrdinalRank(meritRank, language)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* GPA / Result Badge + Open Arrow */}
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-extrabold font-mono-num ${
                              isFailed
                                ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
                                : 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]'
                            }`}
                          >
                            GPA {res.gpa.toFixed(2)} ({res.letterGrade})
                          </span>
                          <p className="text-[10px] font-mono-num text-[#65676B] mt-0.5">
                            {fmtDigits(res.obtainedTotal, language)}/{fmtDigits(res.totalMarks, language)}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#1877F2] group-hover:translate-x-0.5 transition-all" />
                      </div>
                    </button>
                  );
                })}
                {msFilteredResults.length > visibleMsCount && (
                  <div className="sm:col-span-2 pt-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleMsCount((prev) => prev + 24)}
                      className="min-h-[40px] px-5 rounded-xl bg-white hover:bg-[#F0F2F5] border border-[#CED0D4] text-xs font-bold text-[#1877F2] transition-colors"
                    >
                      {tx(
                        language,
                        `Load More (${msFilteredResults.length - visibleMsCount} remaining)`,
                        `আরও দেখুন (${fmtDigits(msFilteredResults.length - visibleMsCount, language)} জন বাকি)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Opened Marksheet Preview Section (Lazy Single-Card Rendering — Only ONE Student Mounted at a Time) */}
      {mode === 'marksheet' && activeMarksheet && (
        <div className="space-y-3">
          {/* Top Action Bar: Back + Single-Student Previous/Next & Selector + PDF Actions */}
          <div className="no-print bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveMarksheet(null)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  {tx(language, 'Back to Student List', 'শিক্ষার্থী তালিকায় ফিরুন')}
                </button>
                {marksSyncing && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E7F3FF] border border-[#BFDBFE] text-[#1877F2] text-xs font-bold">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {tx(language, 'Syncing...', 'সিঙ্ক হচ্ছে...')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {activeMarksheetDueBlock.blocked ? (
                  <button
                    type="button"
                    disabled
                    className="min-h-[40px] px-4 rounded-xl bg-rose-100 border border-rose-300 text-rose-800 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    {tx(
                      language,
                      `Download Locked (Due ৳${activeMarksheetDueBlock.dueAmount.toLocaleString()})`,
                      `ডাউনলোড বন্ধ (বকেয়া ৳${fmtDigits(activeMarksheetDueBlock.dueAmount.toLocaleString(), 'bn')})`
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isDownloading}
                    onClick={() => void handleDownloadActiveMarksheetPdf()}
                    className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                  >
                    {isDownloading ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    {isDownloading
                      ? tx(language, 'Generating PDF...', 'PDF তৈরি হচ্ছে...')
                      : tx(language, 'Download Single Marksheet (PDF)', 'একক মার্কশিট ডাউনলোড (PDF)')}
                  </button>
                )}

                {canDownloadBulkMarksheets && msActiveBulkCount > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(bulkPdfProgress)}
                    onClick={() => void handleDownloadAllClassMarksheetsPdf()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#0B3B8C] hover:bg-[#092F70] disabled:opacity-75 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {bulkPdfProgress ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4 shrink-0" />
                    )}
                    {bulkPdfProgress
                      ? tx(
                          language,
                          `Generating ${bulkPdfProgress.current} of ${bulkPdfProgress.total}...`,
                          `তৈরি হচ্ছে ${fmtDigits(bulkPdfProgress.current, 'bn')} / ${fmtDigits(bulkPdfProgress.total, 'bn')}...`
                        )
                      : tx(
                          language,
                          `Download All Class Marksheets (PDF) (${msActiveBulkCount})`,
                          `সম্পূর্ণ শ্রেণির মার্কশিট (PDF) (${fmtDigits(msActiveBulkCount, language)})`
                        )}
                  </button>
                )}
              </div>
            </div>

            {/* Single-Student Previous / Next & Dropdown Selector Bar */}
            {!isStudent && msNavList.length > 1 && (
              <div className="pt-2.5 border-t border-[#E4E6EB] flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <button
                    type="button"
                    disabled={activeMarksheetIndex <= 0}
                    onClick={() => handleStepActiveMarksheet(-1)}
                    className="min-h-[38px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-45 disabled:cursor-not-allowed text-[#050505] text-xs font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    {tx(language, 'Previous', 'পূর্ববর্তী')}
                  </button>

                  <select
                    aria-label={tx(language, 'Select student marksheet', 'শিক্ষার্থীর মার্কশিট নির্বাচন করুন')}
                    value={activeMarksheet.id}
                    onChange={(e) => {
                      const nextRec = msNavList.find((r) => r.id === e.target.value);
                      if (nextRec) setActiveMarksheet(nextRec);
                    }}
                    className="flex-1 min-w-0 h-[38px] px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs sm:text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30"
                  >
                    {msNavList.map((rec) => {
                      const stu = students.find((s) => s.id === rec.studentId);
                      const labelName = stu?.fullName || rec.studentName;
                      return (
                        <option key={rec.id} value={rec.id}>
                          {tx(language, 'Roll', 'রোল')} {fmtDigits(rec.rollNumber, language)} — {labelName}
                        </option>
                      );
                    })}
                  </select>

                  <button
                    type="button"
                    disabled={activeMarksheetIndex < 0 || activeMarksheetIndex >= msNavList.length - 1}
                    onClick={() => handleStepActiveMarksheet(1)}
                    className="min-h-[38px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] disabled:opacity-45 disabled:cursor-not-allowed text-[#050505] text-xs font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  >
                    {tx(language, 'Next', 'পরবর্তী')}
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                <span className="px-2.5 py-1 rounded-lg bg-[#F0F2F5] text-xs font-extrabold font-mono-num text-[#65676B] shrink-0">
                  {fmtDigits(Math.max(1, activeMarksheetIndex + 1), language)} / {fmtDigits(msNavList.length, language)}
                </span>
              </div>
            )}

            {bulkPdfProgress && (
              <div className="pt-2.5 border-t border-[#E4E6EB] flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B3B8C]">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>
                    {tx(
                      language,
                      `Generating ${bulkPdfProgress.current} of ${bulkPdfProgress.total} marksheets sequentially...`,
                      `পর্যায়ক্রমে ${fmtDigits(bulkPdfProgress.current, 'bn')} / ${fmtDigits(bulkPdfProgress.total, 'bn')} টি মার্কশিট তৈরি হচ্ছে...`
                    )}
                  </span>
                </div>
                <div className="w-full sm:w-48 h-2 rounded-full bg-[#E7F3FF] overflow-hidden border border-[#BFDBFE]">
                  <div
                    className="h-full bg-[#1877F2] transition-all duration-200"
                    style={{
                      width: `${Math.min(100, Math.round((bulkPdfProgress.current / Math.max(1, bulkPdfProgress.total)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {activeMarksheetDueBlock.blocked && (
            <div className="no-print rounded-2xl bg-rose-50 border-2 border-rose-300 p-4 flex items-start gap-3">
              <Lock className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-rose-900">
                  {tx(
                    language,
                    'MarkSheet Download Blocked — Unpaid Left School Due',
                    'মার্কশিট ডাউনলোড বন্ধ — স্কুল ত্যাগের অপরিশোধিত বকেয়া রয়েছে'
                  )}
                </p>
                <p className="text-xs text-rose-800">
                  {tx(
                    language,
                    `${activeMarksheet.studentName} is marked as Left School with ৳${activeMarksheetDueBlock.dueAmount.toLocaleString()} unpaid due. MarkSheet PDF download stays locked until their due balance reaches ৳0 in Economic Account -> Left / Due Archive.`,
                    `${activeMarksheet.studentName} স্কুল ত্যাগ (Left) তালিকায় আছেন এবং ৳${fmtDigits(activeMarksheetDueBlock.dueAmount.toLocaleString(), 'bn')} বকেয়া অপরিশোধিত রয়েছে। Economic Account -> Left / Due Archive থেকে বকেয়া ৳০ না হওয়া পর্যন্ত মার্কশিট PDF ডাউনলোড বন্ধ থাকবে।`
                  )}
                </p>
              </div>
            </div>
          )}

          {/* Fixed 794px A4 Marksheet inside Horizontally Scrollable Wrapper */}
          <div className="w-full overflow-x-auto pb-2">
            <div
              id="marksheet-print-area"
              data-marksheet-page="true"
              className="pdf-export-root pdf-crisp-print-root print-a4-sheet w-[794px] min-w-[794px] mx-auto bg-[#FFFFFF] text-[#000000] p-5 box-border print:shadow-none"
              style={{
                WebkitFontSmoothing: 'antialiased',
                MozOsxFontSmoothing: 'grayscale',
                textRendering: 'geometricPrecision',
              }}
            >
              <div className="border-[2.5px] border-[#1B365D] p-[3px] bg-[#FFFFFF]">
              <div
                data-keep-overflow-hidden="true"
                className="relative overflow-hidden border border-[#C59B27] px-4 py-3.5 bg-[#FFFFFF]"
              >
                {/* Centered Official Institutional Logo Watermark */}
                <img
                  src={schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL}
                  alt=""
                  aria-hidden="true"
                  data-pdf-logo="true"
                  data-pdf-watermark="true"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                  }}
                  style={{
                    position: 'absolute',
                    top: '54%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: '280px',
                    height: '280px',
                    objectFit: 'contain',
                    opacity: 0.07,
                    pointerEvents: 'none',
                    zIndex: 0,
                  }}
                />
                <div className="relative z-10 space-y-2.5" style={{ position: 'relative', zIndex: 10 }}>
              {(() => {
                const msStudent =
                  students.find((s) => s.id === activeMarksheet.studentId) ||
                  students.find(
                    (s) =>
                      normalizeClassNameKey(s.className) ===
                        normalizeClassNameKey(activeMarksheet.className) &&
                      String(s.rollNumber).trim() === String(activeMarksheet.rollNumber).trim()
                  );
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
                  msLocalSnapshot.meritRank ??
                  msMeritRankById.get(activeMarksheet.id) ??
                  meritRankById.get(activeMarksheet.id);
                const activeClassTotal =
                  msLocalSnapshot.classTotalStudents ??
                  (msClassResults.length || classResults.length || undefined);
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
                const msSession =
                  extractEducationYear(activeMarksheet.session || settings.academicSession) || '2026';
                const escapedSession = msSession.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const cleanExamName = String(activeMarksheet.examName || '')
                  .replace(new RegExp(`\\s*${escapedSession}\\s*`, 'g'), ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                const examDisplayTitle = cleanExamName || `Examination ${msSession}`;

                const schoolCodeVal = String(settings.schoolCode || '491957').trim() || '491957';
                const rawEmisVal = String(settings.emisCode || '').trim();
                const emisCodeVal =
                  !rawEmisVal || rawEmisVal === '00702040143' ? '0070240143' : rawEmisVal;
                const estdYearVal = String(settings.establishedYear || '2024').trim() || '2024';
                const isPassed = activeMarksheet.letterGrade !== 'F';
                const meritLabel = activeMeritRank
                  ? `${formatOrdinalRank(activeMeritRank, 'en')}${
                      activeClassTotal ? ` (of ${activeClassTotal})` : ''
                    }`
                  : '—';

                const expectedStudentUid = msStudent?.id
                  ? `usr_stu_${String(msStudent.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`
                  : '';
                const linkedStudentUser = msStudent
                  ? users.find(
                      (u) =>
                        u.role === 'student' &&
                        ((u.linkedStudentId && u.linkedStudentId === msStudent.id) ||
                          (expectedStudentUid &&
                            (u.uid === expectedStudentUid || u.id === expectedStudentUid)))
                    )
                  : undefined;
                const mediaMap = getLocalProfileMediaSync();
                const msStudentAny = msStudent as unknown as Record<string, unknown> | undefined;
                const studentPhotoSrc = String(
                  msStudent?.photoDataUrl ||
                    msStudent?.avatarUrl ||
                    msStudentAny?.photo ||
                    msStudentAny?.photoUrl ||
                    msStudentAny?.image ||
                    msStudentAny?.avatar ||
                    linkedStudentUser?.photoDataUrl ||
                    linkedStudentUser?.avatarUrl ||
                    getProfileMediaEntryForId(mediaMap, msStudent?.id)?.photoDataUrl ||
                    getProfileMediaEntryForId(mediaMap, msStudent?.id)?.avatarUrl ||
                    getProfileMediaEntryForId(mediaMap, linkedStudentUser?.uid)?.photoDataUrl ||
                    getProfileMediaEntryForId(mediaMap, linkedStudentUser?.uid)?.avatarUrl ||
                    msLocalSnapshot.studentAvatarUrl ||
                    ''
                ).trim();

                const { rows: resolvedSubjectRows, totalFullMarks } =
                  resolveActiveMarksheetSubjects({
                    className: activeMarksheet.className,
                    examName: activeMarksheet.examName,
                    subjects: activeMarksheet.subjects,
                    markSystem,
                    peerRows: msClassResults.length > 0 ? msClassResults : [activeMarksheet],
                  });
                const effectiveTotalMarks =
                  totalFullMarks > 0
                    ? totalFullMarks
                    : Math.max(0, Number(activeMarksheet.totalMarks || 0));
                const compactRow = resolvedSubjectRows.length > 8;
                const ctDisplayName = msClassTeacher
                  ? msClassTeacher.name || msClassTeacher.nameBn || ''
                  : '';

                const studentInfoRows: Array<{
                  label: string;
                  value: string;
                  bold?: boolean;
                  accent?: boolean;
                }> = [
                  { label: 'Student Name', value: activeMarksheet.studentName || '—', bold: true },
                  { label: "Father's Name", value: msStudent?.fatherName || '—' },
                  { label: "Mother's Name", value: msStudent?.motherName || '—' },
                  {
                    label: 'Class',
                    value: `${activeMarksheet.className} (${msStudent?.section || 'A'})`,
                    bold: true,
                  },
                  { label: 'Roll No.', value: String(activeMarksheet.rollNumber || '—'), bold: true },
                  { label: 'Session', value: msSession },
                  { label: 'Examination', value: examDisplayTitle, bold: true, accent: true },
                  { label: 'Merit Position', value: meritLabel, bold: true, accent: true },
                ];

                return (
                  <>
                    {/* 1. Official Top Header */}
                    <div className="pb-2.5 border-b-2 border-[#1B365D]">
                      <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[#000000] text-[11px]">
                        <span className="font-mono-num font-extrabold text-[#000000]">
                          School Code: {schoolCodeVal}
                        </span>
                        <span className="font-mono-num font-extrabold text-[#000000]">
                          EMIS Code: {emisCodeVal}
                        </span>
                      </div>

                      <div className="grid grid-cols-[68px_1fr_68px] items-center gap-2">
                        <div className="flex items-center justify-start">
                          <img
                            src={schoolLogoUrl || FALLBACK_SCHOOL_LOGO_SVG_DATA_URL}
                            alt={settings.schoolName || 'Council Collegiate School and College'}
                            data-pdf-logo="true"
                            crossOrigin="anonymous"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = FALLBACK_SCHOOL_LOGO_SVG_DATA_URL;
                            }}
                            className="w-[60px] h-[60px] object-contain shrink-0"
                          />
                        </div>

                        <div className="text-center min-w-0">
                          <h1 className="text-[19px] font-black text-[#1B365D] uppercase leading-tight tracking-wide">
                            {String(
                              settings.schoolName || 'COUNCIL COLLEGIATE SCHOOL AND COLLEGE'
                            ).toUpperCase()}
                          </h1>
                          <p className="text-[11.5px] font-bold text-[#000000] mt-0.5 leading-snug">
                            Council Bazar, Ranishankail, Thakurgaon | ESTD-{estdYearVal}
                          </p>
                        </div>

                        <div aria-hidden="true" />
                      </div>

                      {/* Formal Title Banner — display: table-cell for dead-center vertical alignment in html2canvas */}
                      <div className="mt-2 text-center">
                        <div
                          style={{
                            display: 'table',
                            margin: '0 auto',
                            height: '30px',
                            backgroundColor: '#1B365D',
                            border: '1px solid #C59B27',
                            borderRadius: '4px',
                          }}
                        >
                          <div
                            data-pdf-table-cell-badge="true"
                            data-marksheet-transcript-badge="true"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '30px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              paddingLeft: '24px',
                              paddingRight: '24px',
                              color: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 800,
                              letterSpacing: '0.14em',
                              textTransform: 'uppercase',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            ACADEMIC TRANSCRIPT / PROGRESS REPORT
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 2. Student Information Grid (Borderless Colon-Aligned Table + Passport Photo) & Compact Grading Scale */}
                    <div className="grid grid-cols-[1fr_202px] gap-2.5 items-stretch">
                      <div className="bg-[#F8FAFC] border border-[#000000] rounded-md px-3 py-2 flex items-start justify-between gap-2.5">
                        <table
                          className="marksheet-info-table flex-1 min-w-0 border-collapse text-[11.5px]"
                          style={{ width: '100%', borderCollapse: 'collapse', border: 'none' }}
                        >
                          <tbody>
                            {studentInfoRows.map((row) => (
                              <tr key={row.label}>
                                <td
                                  style={{
                                    width: '115px',
                                    minWidth: '115px',
                                    maxWidth: '115px',
                                    border: 'none',
                                    textAlign: 'left',
                                    verticalAlign: 'middle',
                                    paddingTop: '1px',
                                    paddingBottom: '3px',
                                    whiteSpace: 'nowrap',
                                    color: '#000000',
                                    fontWeight: 700,
                                  }}
                                >
                                  {row.label}
                                </td>
                                <td
                                  className="marksheet-info-colon"
                                  style={{
                                    width: '12px',
                                    minWidth: '12px',
                                    maxWidth: '12px',
                                    border: 'none',
                                    textAlign: 'center',
                                    verticalAlign: 'middle',
                                    paddingTop: '1px',
                                    paddingBottom: '3px',
                                    color: '#000000',
                                    fontWeight: 800,
                                  }}
                                >
                                  :
                                </td>
                                <td
                                  style={{
                                    border: 'none',
                                    textAlign: 'left',
                                    verticalAlign: 'middle',
                                    paddingTop: '1px',
                                    paddingBottom: '3px',
                                    color: row.accent ? '#1B365D' : '#000000',
                                    fontWeight: row.bold ? 800 : 700,
                                    fontSize: row.label === 'Student Name' ? '12.5px' : '11.5px',
                                  }}
                                >
                                  {row.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        {/* Passport Photo Box */}
                        <div
                          data-keep-overflow-hidden="true"
                          className="w-[74px] h-[90px] border-2 border-[#000000] rounded overflow-hidden bg-[#FFFFFF] flex items-center justify-center shrink-0 mt-0.5"
                        >
                          {studentPhotoSrc ? (
                            <img
                              src={studentPhotoSrc}
                              alt={activeMarksheet.studentName}
                              crossOrigin="anonymous"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <div className="text-center text-[#000000] font-bold text-[9.5px] p-1 flex flex-col items-center justify-center">
                              <User className="w-5 h-5 mb-0.5" />
                              <span>PHOTO</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Compact Grading Scale */}
                      <div className="border border-[#000000] rounded-md overflow-hidden bg-[#FFFFFF] flex flex-col">
                        <div
                          style={{
                            display: 'table',
                            width: '100%',
                            height: '22px',
                            backgroundColor: '#1B365D',
                          }}
                        >
                          <div
                            data-pdf-table-cell-badge="true"
                            style={{
                              display: 'table-cell',
                              verticalAlign: 'middle',
                              textAlign: 'center',
                              height: '22px',
                              lineHeight: 1.1,
                              paddingTop: '2px',
                              paddingBottom: '6px',
                              color: '#FFFFFF',
                              fontSize: '10px',
                              fontWeight: 800,
                              letterSpacing: '0.08em',
                              textTransform: 'uppercase',
                            }}
                          >
                            Grading Scale
                          </div>
                        </div>
                        <table className="marksheet-grade-table w-full text-[10px] border-collapse flex-1">
                          <thead>
                            <tr className="bg-[#EFF6FF] text-[#000000] font-extrabold">
                              <th className="border border-[#000000] px-1 py-0.5 text-center">
                                Marks %
                              </th>
                              <th className="border border-[#000000] px-1 py-0.5 text-center">
                                Grade
                              </th>
                              <th className="border border-[#000000] px-1 py-0.5 text-center">
                                GP
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {gradeScaleRows.map((row, idx) => (
                              <tr
                                key={row.grade}
                                className={idx % 2 === 0 ? 'bg-[#FFFFFF]' : 'bg-[#F8FAFC]'}
                              >
                                <td className="border border-[#000000] px-1 py-0.5 text-center font-mono-num font-bold text-[#000000]">
                                  {row.minPercent}-{row.maxPercent}
                                </td>
                                <td
                                  className={`border border-[#000000] px-1 py-0.5 text-center font-extrabold ${
                                    row.grade === 'F' ? 'text-[#B91C1C]' : 'text-[#000000]'
                                  }`}
                                >
                                  {row.grade}
                                </td>
                                <td className="border border-[#000000] px-1 py-0.5 text-center font-mono-num font-extrabold text-[#000000]">
                                  {row.gpa.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* 3. Formal 6-Column Marks Table (All Active Class Subjects | NO Written/Oral/Practical Columns) */}
                    <div className="w-full" style={{ position: 'relative', zIndex: 10 }}>
                      <table
                        className="marksheet-table w-full text-[12px] border-collapse border border-[#000000]"
                        style={{ backgroundColor: 'transparent' }}
                      >
                        <thead>
                          <tr className="bg-[#1B365D] text-[#FFFFFF] font-extrabold">
                            <th
                              className="border border-[#000000] px-2 text-center w-[44px]"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'center',
                                height: '30px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                backgroundColor: '#1B365D',
                                color: '#FFFFFF',
                              }}
                            >
                              SL
                            </th>
                            <th
                              className="marksheet-subject-cell border border-[#000000] px-3 text-left"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'left',
                                height: '30px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                backgroundColor: '#1B365D',
                                color: '#FFFFFF',
                              }}
                            >
                              Subject Name
                            </th>
                            <th
                              className="border border-[#000000] px-2 text-center w-[90px]"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'center',
                                height: '30px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                backgroundColor: '#1B365D',
                                color: '#FFFFFF',
                              }}
                            >
                              Full Marks
                            </th>
                            <th
                              className="border border-[#000000] px-2 text-center w-[112px]"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'center',
                                height: '30px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                backgroundColor: '#1B365D',
                                color: '#FFFFFF',
                              }}
                            >
                              Obtained Marks
                            </th>
                            <th
                              className="border border-[#000000] px-2 text-center w-[94px]"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'center',
                                height: '30px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                backgroundColor: '#1B365D',
                                color: '#FFFFFF',
                              }}
                            >
                              Letter Grade
                            </th>
                            <th
                              className="border border-[#000000] px-2 text-center w-[94px]"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'center',
                                height: '30px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                backgroundColor: '#1B365D',
                                color: '#FFFFFF',
                              }}
                            >
                              Grade Point
                            </th>
                          </tr>
                        </thead>
                        <tbody style={{ backgroundColor: 'transparent' }}>
                          {resolvedSubjectRows.map((sub, i) => (
                            <tr
                              key={`${sub.subjectCode}-${sub.subject}-${i}`}
                              style={{ backgroundColor: 'transparent' }}
                            >
                              <td
                                className={`border border-[#000000] px-2 ${
                                  compactRow ? 'py-1' : 'py-1.5'
                                } text-center font-mono-num font-bold text-[#000000]`}
                                style={{ backgroundColor: 'transparent' }}
                              >
                                {i + 1}
                              </td>
                              <td
                                className={`marksheet-subject-cell border border-[#000000] px-3 ${
                                  compactRow ? 'py-1' : 'py-1.5'
                                } text-left font-bold text-[#000000]`}
                                style={{ textAlign: 'left', backgroundColor: 'transparent' }}
                              >
                                {sub.subject}
                              </td>
                              <td
                                className={`border border-[#000000] px-2 ${
                                  compactRow ? 'py-1' : 'py-1.5'
                                } text-center font-mono-num font-bold text-[#000000]`}
                                style={{ backgroundColor: 'transparent' }}
                              >
                                {sub.fullMarks}
                              </td>
                              <td
                                className={`border border-[#000000] px-2 ${
                                  compactRow ? 'py-1' : 'py-1.5'
                                } text-center font-mono-num font-extrabold text-[#000000]`}
                                style={{ backgroundColor: 'transparent' }}
                              >
                                {sub.isAttempted && sub.obtainedMarks !== null
                                  ? sub.obtainedMarks
                                  : '—'}
                              </td>
                              <td
                                className={`border border-[#000000] px-2 ${
                                  compactRow ? 'py-1' : 'py-1.5'
                                } text-center font-extrabold ${
                                  !sub.isAttempted
                                    ? 'text-[#000000]'
                                    : sub.grade === 'F'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#047857]'
                                }`}
                                style={{ backgroundColor: 'transparent' }}
                              >
                                {sub.isAttempted ? sub.grade : '—'}
                              </td>
                              <td
                                className={`border border-[#000000] px-2 ${
                                  compactRow ? 'py-1' : 'py-1.5'
                                } text-center font-mono-num font-extrabold text-[#000000]`}
                                style={{ backgroundColor: 'transparent' }}
                              >
                                {sub.isAttempted && sub.gpa !== null ? sub.gpa.toFixed(2) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr
                            className="font-extrabold text-[#000000]"
                            style={{ backgroundColor: 'rgba(239, 246, 255, 0.72)' }}
                          >
                            <td
                              colSpan={2}
                              className="marksheet-subject-cell border border-[#000000] px-3 py-1.5 text-left text-[#000000]"
                              style={{ textAlign: 'left' }}
                            >
                              Grand Total
                            </td>
                            <td className="border border-[#000000] px-2 py-1.5 text-center font-mono-num text-[#000000]">
                              {effectiveTotalMarks}
                            </td>
                            <td className="border border-[#000000] px-2 py-1.5 text-center font-mono-num text-[#000000]">
                              {activeMarksheet.obtainedTotal}
                            </td>
                            <td
                              className={`border border-[#000000] px-2 py-1.5 text-center ${
                                isPassed ? 'text-[#047857]' : 'text-[#B91C1C]'
                              }`}
                            >
                              {activeMarksheet.letterGrade}
                            </td>
                            <td className="border border-[#000000] px-2 py-1.5 text-center font-mono-num text-[#000000]">
                              {activeMarksheet.gpa.toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* 4. Academic Result Summary Strip */}
                    <div className="grid grid-cols-5 border border-[#000000] rounded-md overflow-hidden bg-[#F8FAFC] divide-x divide-[#000000] text-center">
                      <div className="px-2 pt-1.5 pb-2">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                          Total Marks
                        </span>
                        <span className="block text-[13px] font-black font-mono-num text-[#000000] mt-0.5 leading-tight">
                          {activeMarksheet.obtainedTotal} / {effectiveTotalMarks}
                        </span>
                      </div>
                      <div className="px-2 pt-1.5 pb-2">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                          GPA
                        </span>
                        <span className="block text-[13px] font-black font-mono-num text-[#1B365D] mt-0.5 leading-tight">
                          {activeMarksheet.gpa.toFixed(2)}
                        </span>
                      </div>
                      <div className="px-2 pt-1.5 pb-2">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                          Final Grade
                        </span>
                        <span
                          className={`block text-[13px] font-black mt-0.5 leading-tight ${
                            isPassed ? 'text-[#047857]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {activeMarksheet.letterGrade}
                        </span>
                      </div>
                      <div className="px-2 pt-1.5 pb-2">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                          Result Status
                        </span>
                        <span
                          className={`block text-[12px] font-black tracking-wide mt-0.5 leading-tight ${
                            isPassed ? 'text-[#047857]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {isPassed ? 'PASSED' : 'FAILED'}
                        </span>
                      </div>
                      <div className="px-2 pt-1.5 pb-2">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wide text-[#000000] leading-tight">
                          Merit Position
                        </span>
                        <span className="block text-[12.5px] font-black font-mono-num text-[#1B365D] mt-0.5 leading-tight">
                          {meritLabel}
                        </span>
                      </div>
                    </div>

                    {/* 5. Footer: Class Teacher Signature | QR Verification Code | Headteacher Signature */}
                    <div className="pt-3 grid grid-cols-[1fr_168px_1fr] items-end gap-3 text-xs border-t border-[#000000] mt-1">
                      {/* Left: Class Teacher Signature */}
                      <div className="flex flex-col items-start text-center">
                        <div className="w-48 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                          {msClassTeacher?.signatureDataUrl ? (
                            <img
                              src={msClassTeacher.signatureDataUrl}
                              alt="Class Teacher Signature"
                              crossOrigin="anonymous"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              className="max-h-9 object-contain"
                            />
                          ) : ctDisplayName ? (
                            <span className="italic text-[#1B365D] text-xs font-bold">
                              {ctDisplayName}
                            </span>
                          ) : null}
                        </div>
                        <div className="w-48 text-center mt-1">
                          {ctDisplayName && (
                            <p className="font-extrabold text-[#000000] text-[11.5px] leading-tight">
                              {ctDisplayName}
                            </p>
                          )}
                          <p className="font-bold text-[#000000] text-[10.5px]">
                            Class Teacher
                          </p>
                        </div>
                      </div>

                      {/* Center: Verification QR Code */}
                      <div className="flex justify-center">
                        <div className="flex flex-col items-center text-center bg-[#F8FAFC] border border-[#000000] rounded-lg px-3 py-1.5">
                          <div
                            style={{
                              display: 'table',
                              height: '20px',
                              backgroundColor: '#D1FAE5',
                              borderRadius: '4px',
                              marginBottom: '4px',
                            }}
                          >
                            <div
                              data-pdf-table-cell-badge="true"
                              style={{
                                display: 'table-cell',
                                verticalAlign: 'middle',
                                textAlign: 'center',
                                height: '20px',
                                lineHeight: 1.1,
                                paddingTop: '2px',
                                paddingBottom: '6px',
                                paddingLeft: '8px',
                                paddingRight: '8px',
                                color: '#065F46',
                                fontSize: '9.5px',
                                fontWeight: 800,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <ShieldCheck
                                className="w-3 h-3"
                                style={{
                                  display: 'inline-block',
                                  verticalAlign: 'middle',
                                  marginRight: '4px',
                                  marginTop: '-2px',
                                }}
                              />
                              Scan to Verify
                            </div>
                          </div>
                          {marksheetQrUrl ? (
                            <img
                              src={marksheetQrUrl}
                              alt="MarkSheet Verification QR Code"
                              className="w-[68px] h-[68px] rounded border border-[#000000] bg-[#FFFFFF] p-0.5"
                            />
                          ) : (
                            <div className="w-[68px] h-[68px] rounded border border-[#000000] bg-[#FFFFFF] flex items-center justify-center text-[#000000]">
                              <QrCode className="w-7 h-7" />
                            </div>
                          )}
                          <p className="text-[9px] font-mono-num font-bold text-[#000000] mt-1 leading-tight">
                            ID: {activeMarksheet.id.slice(0, 16)}
                          </p>
                        </div>
                      </div>

                      {/* Right: Headteacher Signature */}
                      <div className="flex flex-col items-end text-center">
                        <div className="w-56 border-b border-[#000000] h-10 flex items-end justify-center pb-1">
                          {settings.headteacherSignature ? (
                            <img
                              src={settings.headteacherSignature}
                              alt="Headteacher Signature"
                              crossOrigin="anonymous"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              className="max-h-9 object-contain"
                            />
                          ) : (
                            <span className="italic text-[#1B365D] text-xs font-bold">
                              {getLocalizedHeadteacherName(settings)}
                            </span>
                          )}
                        </div>
                        <div className="w-56 text-center mt-1">
                          <p className="font-extrabold text-[#000000] text-[11.5px] leading-tight">
                            {getLocalizedHeadteacherName(settings)}
                          </p>
                          <p className="font-bold text-[#000000] text-[10px] leading-tight mt-0.5">
                            Headteacher, Council Collegiate School and College
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {markEditRequestTarget && activeRule && selectedClass && selectedExamName && (
        <MarkEditRequestModal
          open={Boolean(markEditRequestTarget)}
          onClose={() => setMarkEditRequestTarget(null)}
          student={markEditRequestTarget.student}
          className={selectedClass}
          examKey={selectedExamKey}
          examName={selectedExamName}
          session={educationYear || settings.academicSession}
          tutorialDate={isTutorialExam ? tutorialExamDate.trim() : undefined}
          rule={activeRule}
          previousMark={markEditRequestTarget.previousMark}
        />
      )}
    </div>
  );
};
