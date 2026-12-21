import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Loader2,
  Lock,
  Pencil,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  getAllowedMarkEntryClasses,
  type AdminApprovalEditExamMarkPayload,
} from '../lib/adminApproval';
import { fmtDigits, localizeClassName, tx } from '../lib/i18n';
import {
  buildExaminationOptions,
  calculateOverallResult,
  compareRollAsc,
  compareStudentsByMerit,
  countFailedSubjects,
  deduplicateStudentProfiles,
  formatDateDMY,
  formatOrdinalRank,
  formatTutorialExamName,
  isMeritEligiblePassed,
  isStudentEnrolledInYear,
  matchesExamFilter,
  mergeAndRecalculateTabulationResults,
  mergeSubjectMarksList,
  normalizeClassNameKey,
  normalizeSubjectKey,
  resolveExamSubjectRule,
  scoreToGrade,
} from '../lib/utils';
import {
  type ClassSubjectMarkRule,
  type ExamResultRecord,
  type SubjectMark,
  type UserRole,
} from '../types';
import {
  buildMarkDraftKey,
  clearStudentMarkDraft,
  readMarkDraftBucket,
  saveStudentMarkDraft,
} from '../lib/markDraftStorage';

export interface MarkEditPanelProps {
  effectiveRole: UserRole;
  teacherAssignments: {
    classSet: Set<string>;
    subjectSet: Set<string>;
  };
  yearOptions: string[];
  initialYear: string;
  initialExamKey: string;
  initialTutorialDate: string;
  initialClass: string;
  onMarksUpdated?: (ctx: {
    examKey: string;
    className: string;
    tutorialDate: string;
    year: string;
  }) => void;
}

function parseOptionalMark(raw: string): number {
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

export const MarkEditPanel: React.FC<MarkEditPanelProps> = ({
  effectiveRole,
  teacherAssignments,
  yearOptions,
  initialYear,
  initialExamKey,
  initialTutorialDate,
  initialClass,
  onMarksUpdated,
}) => {
  const {
    language,
    currentProfile,
    staff,
    settings,
    markSystem,
    students,
    results,
    adminApprovalRequests,
    saveSubjectMarksBatch,
    submitAdminApprovalRequest,
    pushToast,
  } = useSchool();

  const isStrictHeadteacher = effectiveRole === 'headteacher';
  const allowedMarkClasses = useMemo(
    () => getAllowedMarkEntryClasses(effectiveRole, currentProfile, staff, settings),
    [currentProfile, effectiveRole, settings, staff]
  );
  const markLockedNotice = tx(
    language,
    'Saved marks require a mandatory Reason for Edit and approval from Headteacher Md. Sohel Rana before taking effect.',
    'সংরক্ষিত নম্বর পরিবর্তনের জন্য কারণ উল্লেখসহ প্রধান শিক্ষক Md. Sohel Rana-এর অনুমোদন প্রয়োজন।'
  );

  const [editYear, setEditYear] = useState<string>(initialYear);
  const [editExamKey, setEditExamKey] = useState<string>(initialExamKey || 'first_terminal');
  const [editTutorialDate, setEditTutorialDate] = useState<string>(initialTutorialDate || '');

  // Step 1 -> Step 2 -> Step 3 cascading selectors
  const [editClass, setEditClass] = useState<string>(() =>
    initialClass && allowedMarkClasses.includes(initialClass) ? initialClass : ''
  );
  const [editStudentId, setEditStudentId] = useState<string>('');
  const [editSubject, setEditSubject] = useState<string>('');

  // Editable numeric mark fields (isolated from background cloud sync via local draft tracking)
  const [writtenInput, setWrittenInput] = useState<string>('');
  const [oralInput, setOralInput] = useState<string>('');
  const [practicalInput, setPracticalInput] = useState<string>('');
  const [editReason, setEditReason] = useState<string>('');
  const isDraftDirtyRef = React.useRef<boolean>(false);
  const lastDraftTargetKeyRef = React.useRef<string>('');

  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (editClass && !allowedMarkClasses.includes(editClass)) {
      setEditClass('');
      setEditStudentId('');
      setEditSubject('');
    }
  }, [allowedMarkClasses, editClass]);

  const examOptions = useMemo(
    () => buildExaminationOptions(editYear, language),
    [editYear, language]
  );

  const selectedExamOption = useMemo(
    () => examOptions.find((e) => e.key === editExamKey) || examOptions[1] || examOptions[0],
    [editExamKey, examOptions]
  );

  const isTutorialExam = editExamKey === 'tutorial';
  const isExamReady = Boolean(editExamKey && (!isTutorialExam || editTutorialDate.trim().length > 0));

  const resolvedExamName = useMemo(() => {
    if (!editExamKey) return '';
    if (isTutorialExam) {
      if (!editTutorialDate.trim()) return '';
      return formatTutorialExamName(editYear, editTutorialDate.trim());
    }
    return selectedExamOption?.value || '';
  }, [editExamKey, editTutorialDate, editYear, isTutorialExam, selectedExamOption?.value]);

  // Active students per class count for the selected Education Year (for Class dropdown labels)
  const canonicalActiveStudents = useMemo(
    () =>
      deduplicateStudentProfiles(
        students.filter((s) => s.status !== 'alumni' && s.status !== 'left'),
        results
      ).students.filter((s) => s.status !== 'alumni' && s.status !== 'left'),
    [results, students]
  );

  const activeCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of canonicalActiveStudents) {
      if (!isStudentEnrolledInYear(s, editYear, settings.academicSession)) continue;
      const key = normalizeClassNameKey(s.className);
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [canonicalActiveStudents, editYear, settings.academicSession]);

  // Step 2 list: active students in the selected class & Education Year sorted strictly by Roll No. ascending
  const classStudents = useMemo(() => {
    if (!editClass) return [];
    return canonicalActiveStudents
      .filter(
        (s) =>
          normalizeClassNameKey(s.className) === normalizeClassNameKey(editClass) &&
          isStudentEnrolledInYear(s, editYear, settings.academicSession)
      )
      .sort((a, b) => compareRollAsc(a.rollNumber, b.rollNumber));
  }, [canonicalActiveStudents, editClass, editYear, settings.academicSession]);

  useEffect(() => {
    if (editStudentId && !classStudents.some((s) => s.id === editStudentId)) {
      setEditStudentId('');
    }
  }, [classStudents, editStudentId]);

  const selectedStudent = useMemo(
    () => classStudents.find((s) => s.id === editStudentId) || null,
    [classStudents, editStudentId]
  );

  // Merged & recalculated results for ALL active students in (editClass, resolvedExamName, editYear)
  const classExamResults = useMemo(() => {
    if (!editClass || !resolvedExamName || !isExamReady) return [] as ExamResultRecord[];
    const leftIds = new Set(students.filter((s) => s.status === 'left').map((s) => s.id));
    const rawMatching = results.filter((r) =>
      matchesExamFilter(r, {
        className: editClass,
        examKey: editExamKey,
        examName: resolvedExamName,
        educationYear: editYear,
        tutorialDate: isTutorialExam ? editTutorialDate.trim() : '',
        fallbackYear: editYear,
      })
    );
    return mergeAndRecalculateTabulationResults(
      rawMatching,
      markSystem.gradeScale,
      students,
      false,
      { activeStudentsOnly: true }
    ).filter((rec) => !leftIds.has(rec.studentId));
  }, [
    editClass,
    editExamKey,
    editTutorialDate,
    editYear,
    isExamReady,
    isTutorialExam,
    markSystem.gradeScale,
    resolvedExamName,
    results,
    students,
  ]);

  const resultByStudentId = useMemo(() => {
    const map = new Map<string, ExamResultRecord>();
    for (const rec of classExamResults) {
      if (rec.studentId) map.set(rec.studentId, rec);
    }
    return map;
  }, [classExamResults]);

  const currentMeritRankByStudentId = useMemo(() => {
    const sorted = [...classExamResults].sort(compareStudentsByMerit);
    const map = new Map<string, number>();
    let nextRank = 1;
    for (const rec of sorted) {
      if (rec.studentId && isMeritEligiblePassed(rec)) {
        map.set(rec.studentId, nextRank++);
      }
    }
    return map;
  }, [classExamResults]);

  const selectedStudentResult = useMemo(
    () => (editStudentId ? resultByStudentId.get(editStudentId) || null : null),
    [editStudentId, resultByStudentId]
  );

  // Step 3 list: subjects configured for the selected class
  const classSubjectRules = useMemo<ClassSubjectMarkRule[]>(
    () => (editClass ? markSystem.classes[editClass] || [] : []),
    [editClass, markSystem]
  );

  const subjectGroups = useMemo(() => {
    const isTeacher = effectiveRole === 'teacher';
    const assigned: ClassSubjectMarkRule[] = [];
    const otherEnabled: ClassSubjectMarkRule[] = [];
    const disabled: ClassSubjectMarkRule[] = [];
    for (const r of classSubjectRules) {
      if (isTeacher && teacherAssignments.subjectSet.has(r.name)) {
        assigned.push(r);
      } else if (r.enabled) {
        otherEnabled.push(r);
      } else {
        disabled.push(r);
      }
    }
    return { assigned, otherEnabled, disabled };
  }, [classSubjectRules, effectiveRole, teacherAssignments.subjectSet]);

  // Effective rule for (resolvedExamName, editClass, editSubject)
  const activeRule = useMemo<ClassSubjectMarkRule | null>(() => {
    if (!editClass || !editSubject) return null;
    if (resolvedExamName) {
      return resolveExamSubjectRule(markSystem, resolvedExamName, editClass, editSubject);
    }
    return classSubjectRules.find((r) => r.name === editSubject) || null;
  }, [classSubjectRules, editClass, editSubject, markSystem, resolvedExamName]);

  const showWritten = Boolean(activeRule && activeRule.writtenMarks > 0);
  const showOral = Boolean(activeRule && activeRule.oralMarks > 0);
  const showPractical = Boolean(activeRule && activeRule.practicalMarks > 0);
  const isSingleComponent =
    (showWritten ? 1 : 0) + (showOral ? 1 : 0) + (showPractical ? 1 : 0) === 1;

  // Lookup currently saved SubjectMark for the selected (Student, Subject)
  const savedSubjectMark = useMemo<SubjectMark | null>(() => {
    if (!selectedStudentResult || !activeRule) return null;
    const targetKey = normalizeSubjectKey(activeRule.name, activeRule.code);
    return (
      selectedStudentResult.subjects.find(
        (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === targetKey
      ) || null
    );
  }, [activeRule, selectedStudentResult]);

  const requiresHeadteacherApproval = !isStrictHeadteacher && Boolean(savedSubjectMark);

  const pendingMarkEditReq = useMemo(() => {
    if (!selectedStudent || !activeRule || !resolvedExamName) return null;
    const targetSubKey = normalizeSubjectKey(activeRule.name, activeRule.code);
    return (
      adminApprovalRequests.find((req) => {
        if (req.type !== 'EDIT_EXAM_MARK' || req.status !== 'PENDING') return false;
        if (!req.payload || req.payload.kind !== 'EDIT_EXAM_MARK') return false;
        return (
          req.payload.studentId === selectedStudent.id &&
          normalizeClassNameKey(req.payload.className) === normalizeClassNameKey(editClass) &&
          req.payload.examName === resolvedExamName &&
          normalizeSubjectKey(req.payload.subject, req.payload.subjectCode) === targetSubKey
        );
      }) || null
    );
  }, [activeRule, adminApprovalRequests, editClass, resolvedExamName, selectedStudent]);

  // Helper to show saved mark inline inside Step 3 Subject dropdown options
  const formatSubjectOptionSuffix = (rule: ClassSubjectMarkRule): string => {
    if (!selectedStudentResult) return '';
    const key = normalizeSubjectKey(rule.name, rule.code);
    const found = selectedStudentResult.subjects.find(
      (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === key
    );
    if (!found) {
      return ` · ${tx(language, 'Not entered', 'নম্বর নেই')}`;
    }
    return ` · ${tx(language, 'Saved', 'সংরক্ষিত')}: ${fmtDigits(found.obtainedMarks, language)}/${fmtDigits(found.fullMarks, language)} (${found.grade})`;
  };

  const editDraftContextKey = useMemo(
    () =>
      buildMarkDraftKey(
        editYear,
        editExamKey,
        editClass,
        activeRule?.code || editSubject,
        isTutorialExam ? editTutorialDate.trim() : ''
      ),
    [activeRule?.code, editClass, editExamKey, editSubject, editTutorialDate, editYear, isTutorialExam]
  );

  // Auto-load saved mark or localStorage draft when target selection changes,
  // while NEVER overwriting unsaved numbers currently being typed during background cloud sync.
  useEffect(() => {
    const targetKey =
      editDraftContextKey && selectedStudent?.id
        ? `${editDraftContextKey}::${selectedStudent.id}`
        : '';

    const targetChanged = lastDraftTargetKeyRef.current !== targetKey;
    if (targetChanged) {
      lastDraftTargetKeyRef.current = targetKey;
      isDraftDirtyRef.current = false;
      setSavedFeedback(null);
      setEditReason('');
    }

    if (!activeRule || !selectedStudent || !isExamReady || !editDraftContextKey) {
      if (targetChanged) {
        setWrittenInput('');
        setOralInput('');
        setPracticalInput('');
      }
      return;
    }

    // Never wipe or overwrite values currently being typed when background sync fires
    if (!targetChanged && isDraftDirtyRef.current) {
      return;
    }

    const storedDraft = readMarkDraftBucket(editDraftContextKey)[selectedStudent.id];
    if (storedDraft) {
      isDraftDirtyRef.current = true;
      setWrittenInput(storedDraft.written ?? '');
      setOralInput(storedDraft.oral ?? '');
      setPracticalInput(storedDraft.practical ?? '');
      return;
    }

    if (!savedSubjectMark) {
      setWrittenInput('');
      setOralInput('');
      setPracticalInput('');
      return;
    }

    if (isSingleComponent) {
      setWrittenInput(showWritten ? String(savedSubjectMark.obtainedMarks) : '');
      setOralInput(showOral ? String(savedSubjectMark.obtainedMarks) : '');
      setPracticalInput(showPractical ? String(savedSubjectMark.obtainedMarks) : '');
      return;
    }

    const wVal =
      savedSubjectMark.writtenMarks !== undefined
        ? savedSubjectMark.writtenMarks
        : activeRule.writtenMarks > 0
          ? Math.min(activeRule.writtenMarks, savedSubjectMark.obtainedMarks)
          : 0;
    const oVal = savedSubjectMark.oralMarks ?? 0;
    const pVal = savedSubjectMark.practicalMarks ?? 0;
    setWrittenInput(showWritten ? String(wVal) : '');
    setOralInput(showOral ? String(oVal) : '');
    setPracticalInput(showPractical ? String(pVal) : '');
  }, [
    activeRule,
    editDraftContextKey,
    isExamReady,
    isSingleComponent,
    savedSubjectMark,
    selectedStudent,
    showOral,
    showPractical,
    showWritten,
  ]);

  // Live validation + live Subject Grade/GP + live Student Overall & Merit Rank preview
  const livePreview = useMemo(() => {
    if (!activeRule || !selectedStudent || !isExamReady) {
      return null;
    }

    const hasInput =
      (showWritten && writtenInput.trim() !== '') ||
      (showOral && oralInput.trim() !== '') ||
      (showPractical && practicalInput.trim() !== '');

    const wNum = showWritten ? parseOptionalMark(writtenInput) : 0;
    const oNum = showOral ? parseOptionalMark(oralInput) : 0;
    const pNum = showPractical ? parseOptionalMark(practicalInput) : 0;

    let errorMessage = '';
    if (!hasInput) {
      errorMessage = '';
    } else if (
      Number.isNaN(wNum) ||
      Number.isNaN(oNum) ||
      Number.isNaN(pNum) ||
      wNum < 0 ||
      oNum < 0 ||
      pNum < 0
    ) {
      errorMessage = tx(
        language,
        'Marks must be valid non-negative numbers.',
        'নম্বর অবশ্যই ০ বা তার বেশি সঠিক সংখ্যা হতে হবে।'
      );
    } else if (showWritten && wNum > activeRule.writtenMarks) {
      errorMessage = tx(
        language,
        `Written mark cannot exceed ${activeRule.writtenMarks}.`,
        `লিখিত নম্বর ${fmtDigits(activeRule.writtenMarks, 'bn')}-এর বেশি হতে পারবে না।`
      );
    } else if (showOral && oNum > activeRule.oralMarks) {
      errorMessage = tx(
        language,
        `Oral mark cannot exceed ${activeRule.oralMarks}.`,
        `মৌখিক নম্বর ${fmtDigits(activeRule.oralMarks, 'bn')}-এর বেশি হতে পারবে না।`
      );
    } else if (showPractical && pNum > activeRule.practicalMarks) {
      errorMessage = tx(
        language,
        `Practical mark cannot exceed ${activeRule.practicalMarks}.`,
        `ব্যবহারিক নম্বর ${fmtDigits(activeRule.practicalMarks, 'bn')}-এর বেশি হতে পারবে না।`
      );
    }

    const totalObtained = Math.max(0, (Number.isFinite(wNum) ? wNum : 0) + (Number.isFinite(oNum) ? oNum : 0) + (Number.isFinite(pNum) ? pNum : 0));
    if (!errorMessage && hasInput && totalObtained > activeRule.fullMarks) {
      errorMessage = tx(
        language,
        `Total obtained mark (${totalObtained}) cannot exceed Full Marks (${activeRule.fullMarks}).`,
        `মোট প্রাপ্ত নম্বর (${fmtDigits(totalObtained, 'bn')}) পূর্ণমান (${fmtDigits(activeRule.fullMarks, 'bn')})-এর বেশি হতে পারবে না।`
      );
    }

    const subjectEval =
      hasInput && !errorMessage
        ? scoreToGrade(
            totalObtained,
            activeRule.fullMarks,
            activeRule.passMarks,
            markSystem.gradeScale
          )
        : null;

    const isClearingSavedMark = Boolean(savedSubjectMark && !hasInput);

    // Simulate updated student record & recalculate overall Grand Total, GPA, Failed Subjects & Merit Rank
    let projectedOverall: {
      totalMarks: number;
      obtainedTotal: number;
      gpa: number;
      letterGrade: string;
      failedCount: number;
      meritRank: number | null;
      totalPeers: number;
      previousMeritRank: number | null;
    } | null = null;

    if (subjectEval || isClearingSavedMark) {
      const targetKey = normalizeSubjectKey(activeRule.name, activeRule.code);
      const baseSubjects = mergeSubjectMarksList(
        selectedStudentResult ? [selectedStudentResult.subjects] : [],
        markSystem.gradeScale
      );

      let nextSubjects: SubjectMark[];
      if (isClearingSavedMark) {
        nextSubjects = baseSubjects.filter(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) !== targetKey
        );
      } else {
        const updatedSubMark: SubjectMark = {
          subjectId: targetKey,
          subjectCode: activeRule.code,
          subject: activeRule.name,
          fullMarks: activeRule.fullMarks,
          passMarks: activeRule.passMarks,
          writtenFull: activeRule.writtenMarks,
          oralFull: activeRule.oralMarks,
          practicalFull: activeRule.practicalMarks,
          writtenMarks: showWritten ? wNum : 0,
          oralMarks: showOral ? oNum : 0,
          practicalMarks: showPractical ? pNum : 0,
          obtainedMarks: totalObtained,
          grade: subjectEval!.grade,
          gpa: subjectEval!.gpa,
        };
        nextSubjects = [...baseSubjects];
        const sIdx = nextSubjects.findIndex(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === targetKey
        );
        if (sIdx >= 0) nextSubjects[sIdx] = updatedSubMark;
        else nextSubjects.push(updatedSubMark);
      }

      const peersWithoutSelf = classExamResults.filter(
        (rec) => rec.studentId !== selectedStudent.id
      );

      if (nextSubjects.length === 0) {
        projectedOverall = {
          totalMarks: 0,
          obtainedTotal: 0,
          gpa: 0,
          letterGrade: '—',
          failedCount: 0,
          meritRank: null,
          totalPeers: peersWithoutSelf.length,
          previousMeritRank: currentMeritRankByStudentId.get(selectedStudent.id) ?? null,
        };
      } else {
        const overall = calculateOverallResult(nextSubjects, markSystem.gradeScale);
        const simulatedRec: ExamResultRecord = {
          id: selectedStudentResult?.id || `preview_${selectedStudent.id}`,
          examName: resolvedExamName,
          session: editYear || settings.academicSession,
          className: editClass,
          studentId: selectedStudent.id,
          studentName: selectedStudent.fullName,
          rollNumber: selectedStudent.rollNumber,
          subjects: nextSubjects,
          totalMarks: overall.totalMarks,
          obtainedTotal: overall.obtainedTotal,
          gpa: overall.gpa,
          letterGrade: overall.letterGrade,
          published: true,
          enteredBy: selectedStudentResult?.enteredBy || '',
          schoolId: 'ccs_main',
        };
        const simulatedRanked = [...peersWithoutSelf, simulatedRec].sort(compareStudentsByMerit);
        const newRankIdx = simulatedRanked.findIndex((rec) => rec.studentId === selectedStudent.id);
        const simulatedPassed = isMeritEligiblePassed(simulatedRec);

        projectedOverall = {
          totalMarks: overall.totalMarks,
          obtainedTotal: overall.obtainedTotal,
          gpa: overall.gpa,
          letterGrade: overall.letterGrade,
          failedCount: countFailedSubjects(simulatedRec),
          meritRank: simulatedPassed && newRankIdx >= 0 ? newRankIdx + 1 : null,
          totalPeers: simulatedRanked.length,
          previousMeritRank: currentMeritRankByStudentId.get(selectedStudent.id) ?? null,
        };
      }
    }

    return {
      hasInput,
      isClearingSavedMark,
      wNum,
      oNum,
      pNum,
      totalObtained,
      errorMessage,
      subjectEval,
      projectedOverall,
    };
  }, [
    activeRule,
    classExamResults,
    currentMeritRankByStudentId,
    editClass,
    editYear,
    isExamReady,
    language,
    markSystem.gradeScale,
    oralInput,
    practicalInput,
    resolvedExamName,
    savedSubjectMark,
    selectedStudent,
    selectedStudentResult,
    settings.academicSession,
    showOral,
    showPractical,
    showWritten,
    writtenInput,
  ]);

  const handleResetToSaved = () => {
    if (!activeRule) return;
    isDraftDirtyRef.current = false;
    if (editDraftContextKey && selectedStudent?.id) {
      clearStudentMarkDraft(editDraftContextKey, selectedStudent.id);
    }
    setSavedFeedback(null);
    if (!savedSubjectMark) {
      setWrittenInput('');
      setOralInput('');
      setPracticalInput('');
      return;
    }
    if (isSingleComponent) {
      setWrittenInput(showWritten ? String(savedSubjectMark.obtainedMarks) : '');
      setOralInput(showOral ? String(savedSubjectMark.obtainedMarks) : '');
      setPracticalInput(showPractical ? String(savedSubjectMark.obtainedMarks) : '');
      return;
    }
    setWrittenInput(
      showWritten
        ? String(
            savedSubjectMark.writtenMarks !== undefined
              ? savedSubjectMark.writtenMarks
              : Math.min(activeRule.writtenMarks, savedSubjectMark.obtainedMarks)
          )
        : ''
    );
    setOralInput(showOral ? String(savedSubjectMark.oralMarks ?? 0) : '');
    setPracticalInput(showPractical ? String(savedSubjectMark.practicalMarks ?? 0) : '');
  };

  const handleClearMarkInputs = () => {
    if (!isStrictHeadteacher) {
      pushToast('error', markLockedNotice);
      return;
    }
    isDraftDirtyRef.current = true;
    setSavedFeedback(null);
    setWrittenInput('');
    setOralInput('');
    setPracticalInput('');
    if (editDraftContextKey && selectedStudent?.id) {
      saveStudentMarkDraft(editDraftContextKey, selectedStudent.id, {
        written: '',
        oral: '',
        practical: '',
      });
    }
  };

  const handleSaveEditedMark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isExamReady || !resolvedExamName || !editClass || !selectedStudent || !activeRule) {
      pushToast(
        'error',
        tx(
          language,
          'Please select Examination, Class, Student Name, and Subject first.',
          'অনুগ্রহ করে আগে পরীক্ষা, শ্রেণি, শিক্ষার্থীর নাম ও বিষয় নির্বাচন করুন।'
        )
      );
      return;
    }

    const clearingNow = Boolean(livePreview?.isClearingSavedMark);
    if (!isStrictHeadteacher && clearingNow) {
      pushToast('error', markLockedNotice);
      return;
    }

    if (!clearingNow && (!livePreview || !livePreview.hasInput || !livePreview.subjectEval)) {
      pushToast(
        'error',
        livePreview?.errorMessage ||
          tx(
            language,
            'Please enter a valid mark before saving.',
            'সংরক্ষণের আগে অনুগ্রহ করে সঠিক নম্বর লিখুন।'
          )
      );
      return;
    }
    if (livePreview?.errorMessage) {
      pushToast('error', livePreview.errorMessage);
      return;
    }

    // Non-Headteacher editing an already-saved mark: require mandatory reason & submit approval request
    if (requiresHeadteacherApproval && savedSubjectMark) {
      const cleanReason = editReason.trim();
      if (cleanReason.length < 3) {
        pushToast(
          'error',
          tx(
            language,
            'Please provide a clear Reason for Edit (at least 3 characters) before submitting for Headteacher approval.',
            'প্রধান শিক্ষকের অনুমোদনের জন্য পাঠানোর আগে অনুগ্রহ করে পরিবর্তনের কারণ (কমপক্ষে ৩ অক্ষর) লিখুন।'
          )
        );
        return;
      }

      const prevWritten =
        savedSubjectMark.writtenMarks !== undefined
          ? savedSubjectMark.writtenMarks
          : showWritten
            ? Math.min(activeRule.writtenMarks, savedSubjectMark.obtainedMarks)
            : 0;
      const prevOral = savedSubjectMark.oralMarks ?? 0;
      const prevPractical = savedSubjectMark.practicalMarks ?? 0;
      const proposedObtained = Math.min(activeRule.fullMarks, livePreview!.totalObtained);
      const proposedW = showWritten ? livePreview!.wNum : 0;
      const proposedO = showOral ? livePreview!.oNum : 0;
      const proposedP = showPractical ? livePreview!.pNum : 0;

      const isUnchanged =
        proposedObtained === savedSubjectMark.obtainedMarks &&
        (isSingleComponent ||
          (proposedW === prevWritten && proposedO === prevOral && proposedP === prevPractical));

      if (isUnchanged) {
        pushToast(
          'error',
          tx(
            language,
            'Proposed mark is identical to the saved mark. Enter a new mark to request an edit.',
            'প্রস্তাবিত নম্বরটি বর্তমান সংরক্ষিত নম্বরের সমান। পরিবর্তনের জন্য নতুন নম্বর লিখুন।'
          )
        );
        return;
      }

      setSaving(true);
      try {
        const payload: AdminApprovalEditExamMarkPayload = {
          kind: 'EDIT_EXAM_MARK',
          examKey: editExamKey,
          examName: resolvedExamName,
          session: editYear || settings.academicSession,
          ...(isTutorialExam && editTutorialDate.trim()
            ? { tutorialDate: editTutorialDate.trim() }
            : {}),
          className: editClass,
          studentId: selectedStudent.id,
          studentName: selectedStudent.fullName,
          ...(selectedStudent.fullNameBn ? { studentNameBn: selectedStudent.fullNameBn } : {}),
          rollNumber: selectedStudent.rollNumber,
          subjectCode: activeRule.code,
          subject: activeRule.name,
          fullMarks: activeRule.fullMarks,
          passMarks: activeRule.passMarks,
          writtenFull: activeRule.writtenMarks,
          oralFull: activeRule.oralMarks,
          practicalFull: activeRule.practicalMarks,
          previousWrittenMarks: prevWritten,
          previousOralMarks: prevOral,
          previousPracticalMarks: prevPractical,
          previousObtainedMarks: savedSubjectMark.obtainedMarks,
          previousGrade: savedSubjectMark.grade,
          previousGpa: savedSubjectMark.gpa,
          proposedWrittenMarks: proposedW,
          proposedOralMarks: proposedO,
          proposedPracticalMarks: proposedP,
          proposedObtainedMarks: proposedObtained,
          proposedGrade: livePreview!.subjectEval!.grade,
          proposedGpa: livePreview!.subjectEval!.gpa,
          reason: cleanReason.slice(0, 400),
        };
        const details = `${selectedStudent.fullName} (${editClass}, Roll ${selectedStudent.rollNumber}) · ${activeRule.name} (${resolvedExamName}): ${savedSubjectMark.obtainedMarks} → ${proposedObtained}/${activeRule.fullMarks} | Reason: ${cleanReason.slice(0, 180)}`;
        await submitAdminApprovalRequest({
          actionType: 'EDIT_EXAM_MARK',
          targetId: `${selectedStudent.id}_${activeRule.code}`,
          details: details.slice(0, 580),
          payload,
        });

        isDraftDirtyRef.current = false;
        if (editDraftContextKey) {
          clearStudentMarkDraft(editDraftContextKey, selectedStudent.id);
        }
        setEditReason('');
        setSavedFeedback(
          tx(
            language,
            `Edit request sent to Headteacher Md. Sohel Rana for Roll ${selectedStudent.rollNumber} (${selectedStudent.fullName}) · ${activeRule.name}: ${savedSubjectMark.obtainedMarks} → ${proposedObtained}/${activeRule.fullMarks}. Original mark stays unchanged until approved.`,
            `রোল ${fmtDigits(selectedStudent.rollNumber, 'bn')} (${selectedStudent.fullNameBn || selectedStudent.fullName})-এর ${activeRule.name} নম্বর পরিবর্তনের অনুরোধ প্রধান শিক্ষক Md. Sohel Rana-এর কাছে পাঠানো হয়েছে (${fmtDigits(savedSubjectMark.obtainedMarks, 'bn')} → ${fmtDigits(proposedObtained, 'bn')})। অনুমোদন না হওয়া পর্যন্ত পূর্বের নম্বর অপরিবর্তিত থাকবে।`
          )
        );
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error
            ? err.message
            : tx(language, 'Failed to submit mark edit request.', 'নম্বর পরিবর্তনের অনুরোধ পাঠানো যায়নি।')
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      if (clearingNow) {
        await saveSubjectMarksBatch({
          examName: resolvedExamName,
          session: editYear || settings.academicSession,
          className: editClass,
          subjectCode: activeRule.code,
          subject: activeRule.name,
          fullMarks: activeRule.fullMarks,
          passMarks: activeRule.passMarks,
          writtenFull: activeRule.writtenMarks,
          oralFull: activeRule.oralMarks,
          practicalFull: activeRule.practicalMarks,
          entries: [],
          clearStudentIds: [selectedStudent.id],
        });

        isDraftDirtyRef.current = false;
        if (editDraftContextKey) {
          clearStudentMarkDraft(editDraftContextKey, selectedStudent.id);
        }

        onMarksUpdated?.({
          examKey: editExamKey,
          className: editClass,
          tutorialDate: isTutorialExam ? editTutorialDate.trim() : '',
          year: editYear,
        });

        setSavedFeedback(
          tx(
            language,
            `Deleted ${activeRule.name} mark for Roll ${selectedStudent.rollNumber} (${selectedStudent.fullName}) — marked Absent / Not Attempted (Tabulation cell is now blank) ✓`,
            `রোল ${fmtDigits(selectedStudent.rollNumber, 'bn')} (${selectedStudent.fullNameBn || selectedStudent.fullName})-এর ${activeRule.name} নম্বর মুছে ফেলা হয়েছে (ট্যাবুলেশনে ঘরটি ফাঁকা থাকবে) ✓`
          )
        );
        return;
      }

      await saveSubjectMarksBatch({
        examName: resolvedExamName,
        session: editYear || settings.academicSession,
        className: editClass,
        subjectCode: activeRule.code,
        subject: activeRule.name,
        fullMarks: activeRule.fullMarks,
        passMarks: activeRule.passMarks,
        writtenFull: activeRule.writtenMarks,
        oralFull: activeRule.oralMarks,
        practicalFull: activeRule.practicalMarks,
        entries: [
          {
            studentId: selectedStudent.id,
            studentName: selectedStudent.fullName,
            rollNumber: selectedStudent.rollNumber,
            writtenMarks: showWritten ? livePreview!.wNum : 0,
            oralMarks: showOral ? livePreview!.oNum : 0,
            practicalMarks: showPractical ? livePreview!.pNum : 0,
            obtainedMarks: Math.min(activeRule.fullMarks, livePreview!.totalObtained),
            grade: livePreview!.subjectEval!.grade,
            gpa: livePreview!.subjectEval!.gpa,
          },
        ],
      });

      isDraftDirtyRef.current = false;
      if (editDraftContextKey) {
        clearStudentMarkDraft(editDraftContextKey, selectedStudent.id);
      }

      onMarksUpdated?.({
        examKey: editExamKey,
        className: editClass,
        tutorialDate: isTutorialExam ? editTutorialDate.trim() : '',
        year: editYear,
      });

      const po = livePreview!.projectedOverall;
      setSavedFeedback(
        po && po.meritRank !== null
          ? tx(
              language,
              `Updated Roll ${selectedStudent.rollNumber} (${selectedStudent.fullName}) · ${activeRule.name}: ${livePreview!.totalObtained}/${activeRule.fullMarks} (${livePreview!.subjectEval!.grade}) · Grand Total: ${po.obtainedTotal}/${po.totalMarks} · GPA ${po.gpa.toFixed(2)} (${po.letterGrade}) · Merit: ${formatOrdinalRank(po.meritRank, 'en')} ✓`,
              `রোল ${fmtDigits(selectedStudent.rollNumber, 'bn')} (${selectedStudent.fullNameBn || selectedStudent.fullName}) · ${activeRule.name}: ${fmtDigits(livePreview!.totalObtained, 'bn')}/${fmtDigits(activeRule.fullMarks, 'bn')} (${livePreview!.subjectEval!.grade}) · মোট: ${fmtDigits(po.obtainedTotal, 'bn')}/${fmtDigits(po.totalMarks, 'bn')} · GPA ${fmtDigits(po.gpa.toFixed(2), 'bn')} · মেধাক্রম: ${formatOrdinalRank(po.meritRank, 'bn')} ✓`
            )
          : tx(
              language,
              `Updated ${activeRule.name} mark for ${selectedStudent.fullName} ✓`,
              `${selectedStudent.fullNameBn || selectedStudent.fullName}-এর ${activeRule.name} নম্বর হালনাগাদ হয়েছে ✓`
            )
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : tx(language, 'Failed to update edited mark.', 'সম্পাদিত নম্বর সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Main Selection Card: Exam/Session Strip + 3 Cascading Dropdowns (1. Class -> 2. Student -> 3. Subject) */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-4 border border-[#1877F2]/15">
        <div className="flex items-start justify-between gap-3 flex-wrap border-b border-[#E4E6EB] pb-3.5">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-[#050505] flex items-center gap-2">
              <Pencil className="w-4 h-4 text-[#1877F2] shrink-0" />
              {isStrictHeadteacher
                ? tx(language, 'Edit Entered Marks (Step-by-Step)', 'প্রদত্ত নম্বর সম্পাদনা (ধাপে ধাপে)')
                : tx(
                    language,
                    'Request Mark Edit (Headteacher Approval)',
                    'নম্বর পরিবর্তনের অনুরোধ (প্রধান শিক্ষকের অনুমোদন)'
                  )}
            </h2>
            <p className="text-xs text-[#65676B] mt-0.5">
              {isStrictHeadteacher
                ? tx(
                    language,
                    'Select Class, Student Name, and Subject to load saved marks, edit numbers, and automatically recalculate GPA, Grade, Grand Total, and Merit Position everywhere.',
                    'শ্রেণি, শিক্ষার্থীর নাম ও বিষয় নির্বাচন করে সংরক্ষিত নম্বর পরিবর্তন করুন। সংরক্ষণের সাথে সাথে মার্কশিট, ট্যাবুলেশন ও মেধাক্রম স্বয়ংক্রিয়ভাবে হালনাগাদ হবে।'
                  )
                : tx(
                    language,
                    'Select Class, Student Name, and Subject to propose a correction with a mandatory Reason for Edit. Headteacher Md. Sohel Rana will review and approve or reject it.',
                    'শ্রেণি, শিক্ষার্থীর নাম ও বিষয় নির্বাচন করে কারণসহ নম্বর সংশোধনের অনুরোধ পাঠান। প্রধান শিক্ষক Md. Sohel Rana অনুমোদন করলে নতুন নম্বর কার্যকর হবে।'
                  )}
            </p>
          </div>

          {/* Exam & Education Year Selector */}
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={editYear}
              onChange={(e) => {
                setEditYear(e.target.value);
                setSavedFeedback(null);
              }}
              aria-label={tx(language, 'Education Year', 'শিক্ষাবর্ষ')}
              className="h-9 px-2.5 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs font-extrabold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {fmtDigits(yr, language)}
                </option>
              ))}
            </select>

            <select
              value={editExamKey}
              onChange={(e) => {
                const nextKey = e.target.value;
                setEditExamKey(nextKey);
                if (nextKey !== 'tutorial') {
                  setEditTutorialDate('');
                }
                setSavedFeedback(null);
              }}
              aria-label={tx(language, 'Select Examination', 'পরীক্ষা নির্বাচন করুন')}
              className="h-9 px-3 rounded-xl bg-[#F0F2F5] border border-[#E4E6EB] text-xs font-extrabold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              {examOptions.map((ex) => (
                <option key={ex.key} value={ex.key}>
                  {ex.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tutorial Exam Date Picker (only when Tutorial Examination is selected) */}
        {isTutorialExam && (
          <div
            className={`rounded-xl p-3 border flex items-center justify-between gap-3 flex-wrap ${
              editTutorialDate
                ? 'bg-emerald-50/60 border-emerald-200'
                : 'bg-amber-50 border-amber-300'
            }`}
          >
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1877F2] shrink-0" />
              <div>
                <p className="text-xs font-extrabold text-[#050505]">
                  {tx(language, 'Tutorial Exam Date', 'টিউটোরিয়াল পরীক্ষার তারিখ')}{' '}
                  <span className="text-[#E41E3F]">*</span>
                </p>
                <p className="text-[11px] text-[#65676B]">
                  {editTutorialDate
                    ? `${tx(language, 'Selected Date:', 'নির্বাচিত তারিখ:')} ${formatDateDMY(editTutorialDate, language)}`
                    : tx(
                        language,
                        'Select the Tutorial Exam Date to load saved tutorial marks.',
                        'সংরক্ষিত টিউটোরিয়াল নম্বর দেখতে তারিখ নির্বাচন করুন।'
                      )}
                </p>
              </div>
            </div>
            <input
              type="date"
              value={editTutorialDate}
              onChange={(e) => {
                setEditTutorialDate(e.target.value);
                setSavedFeedback(null);
              }}
              aria-label={tx(language, 'Tutorial Exam Date', 'টিউটোরিয়াল পরীক্ষার তারিখ')}
              className="h-10 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold font-mono-num text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>
        )}

        {/* 3 Sequential Cascading Dropdowns: 1. Select Class -> 2. Select Student Name -> 3. Select Subject */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* STEP 1: Select Class */}
          <div className="rounded-xl border border-[#1877F2]/30 bg-[#F7FAFF] p-3 space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
              <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                {fmtDigits(1, language)}
              </span>
              {tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
            </label>
            <select
              value={editClass}
              onChange={(e) => {
                setEditClass(e.target.value);
                setEditStudentId('');
                setEditSubject('');
                setSavedFeedback(null);
              }}
              aria-label={tx(language, 'Select Class', 'শ্রেণি নির্বাচন করুন')}
              className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            >
              <option value="">
                {allowedMarkClasses.length === 0
                  ? tx(language, 'No assigned class found', 'কোনো নির্ধারিত শ্রেণি নেই')
                  : tx(language, '-- Select Class --', '-- শ্রেণি নির্বাচন করুন --')}
              </option>
              {allowedMarkClasses.map((cls) => {
                const count = activeCountByClass.get(normalizeClassNameKey(cls)) || 0;
                const label = localizeClassName(cls, language);
                return (
                  <option key={cls} value={cls}>
                    {label} ({fmtDigits(count, language)})
                  </option>
                );
              })}
            </select>
            {effectiveRole === 'teacher' && allowedMarkClasses.length === 0 && (
              <p className="text-[11px] font-semibold text-amber-800">
                {tx(
                  language,
                  'No class assigned yet. Ask Headteacher Md. Sohel Rana to assign your class.',
                  'এখনো কোনো শ্রেণি নির্ধারিত হয়নি। প্রধান শিক্ষকের সাথে যোগাযোগ করুন।'
                )}
              </p>
            )}
          </div>

          {/* STEP 2: Select Student Name */}
          {editClass ? (
            <div className="rounded-xl border border-[#1877F2]/30 bg-[#F7FAFF] p-3 space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
                <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                  {fmtDigits(2, language)}
                </span>
                {tx(language, 'Select Student Name', 'শিক্ষার্থীর নাম নির্বাচন করুন')}
              </label>
              <select
                value={editStudentId}
                onChange={(e) => {
                  setEditStudentId(e.target.value);
                  setSavedFeedback(null);
                }}
                aria-label={tx(language, 'Select Student Name', 'শিক্ষার্থীর নাম নির্বাচন করুন')}
                className="w-full h-11 px-3 rounded-xl bg-white border border-[#CED0D4] text-sm font-bold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
              >
                <option value="">
                  {classStudents.length === 0
                    ? tx(language, 'No active students in this class', 'এই শ্রেণিতে কোনো সক্রিয় শিক্ষার্থী নেই')
                    : tx(language, '-- Select Student Name --', '-- শিক্ষার্থীর নাম নির্বাচন করুন --')}
                </option>
                {classStudents.map((stu) => {
                  const rec = resultByStudentId.get(stu.id);
                  const subCount = rec?.subjects.length || 0;
                  const displayName =
                    language === 'bn' && stu.fullNameBn ? stu.fullNameBn : stu.fullName;
                  return (
                    <option key={stu.id} value={stu.id}>
                      {tx(language, 'Roll', 'রোল')} {fmtDigits(stu.rollNumber, language)} —{' '}
                      {displayName}
                      {subCount > 0
                        ? ` (${fmtDigits(subCount, language)} ${tx(language, 'sub', 'বিষয়')})`
                        : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#CED0D4] bg-[#F7F8FA] p-3 flex flex-col justify-center">
              <p className="text-xs font-bold text-[#65676B]">
                {tx(language, 'Step 2: Select Student Name', 'ধাপ ২: শিক্ষার্থীর নাম নির্বাচন')}
              </p>
              <p className="text-[11px] text-[#65676B] mt-0.5">
                {tx(language, 'Select a class first.', 'আগে একটি শ্রেণি নির্বাচন করুন।')}
              </p>
            </div>
          )}

          {/* STEP 3: Select Subject */}
          {editClass && selectedStudent ? (
            <div className="rounded-xl border border-[#1877F2]/30 bg-[#F7FAFF] p-3 space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#050505]">
                <span className="w-5 h-5 rounded-full bg-[#1877F2] text-white text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                  {fmtDigits(3, language)}
                </span>
                {tx(language, 'Select Subject', 'বিষয় নির্বাচন করুন')}
              </label>
              <select
                value={editSubject}
                onChange={(e) => {
                  setEditSubject(e.target.value);
                  setSavedFeedback(null);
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
                      <option key={`edit-assigned-${r.name}`} value={r.name}>
                        ★ {fmtDigits(r.code, language)} - {r.name}
                        {formatSubjectOptionSuffix(r)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {subjectGroups.otherEnabled.length > 0 && (
                  <optgroup
                    label={`${tx(language, 'Active Subjects', 'সক্রিয় বিষয়সমূহ')} (${localizeClassName(editClass, language)})`}
                  >
                    {subjectGroups.otherEnabled.map((r) => (
                      <option key={`edit-enabled-${r.name}`} value={r.name}>
                        {fmtDigits(r.code, language)} - {r.name}
                        {formatSubjectOptionSuffix(r)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {subjectGroups.disabled.length > 0 && (
                  <optgroup label={tx(language, 'Other Official Subjects', 'অন্যান্য অফিসিয়াল বিষয়')}>
                    {subjectGroups.disabled.map((r) => (
                      <option key={`edit-other-${r.name}`} value={r.name}>
                        {fmtDigits(r.code, language)} - {r.name}
                        {formatSubjectOptionSuffix(r)}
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
                {!editClass
                  ? tx(language, 'Select Class and Student first.', 'আগে শ্রেণি ও শিক্ষার্থী নির্বাচন করুন।')
                  : tx(language, 'Choose a student first.', 'আগে একজন শিক্ষার্থী নির্বাচন করুন।')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Step 4: Loaded Editable Mark Card (appears automatically once Class, Student Name & Subject are selected) */}
      {isExamReady && editClass && selectedStudent && activeRule && (
        <form
          onSubmit={handleSaveEditedMark}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-[#E4E6EB] overflow-hidden"
        >
          {/* Student & Subject Header */}
          <div className="px-4 sm:px-5 py-3.5 bg-[#FAFBFD] border-b border-[#E4E6EB] flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-extrabold text-[#050505] truncate">
                  {selectedStudent.fullName}
                  <span className="ml-2 text-xs font-mono-num font-bold text-[#1877F2]">
                    ({tx(language, 'Roll', 'রোল')}: {fmtDigits(selectedStudent.rollNumber, language)})
                  </span>
                </p>
                <p className="text-xs text-[#65676B] flex items-center gap-1.5 flex-wrap">
                  <BookOpen className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                  <span className="font-bold text-[#050505]">
                    {fmtDigits(activeRule.code, language)} - {activeRule.name}
                  </span>
                  <span>·</span>
                  <span>{localizeClassName(editClass, language)}</span>
                  <span>·</span>
                  <span>{resolvedExamName}</span>
                </p>
              </div>
            </div>

            {/* Currently Saved Mark Badge */}
            <div className="text-right">
              {savedSubjectMark ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tx(language, 'Currently Saved:', 'বর্তমান সংরক্ষিত:')}{' '}
                    {fmtDigits(savedSubjectMark.obtainedMarks, language)}/
                    {fmtDigits(savedSubjectMark.fullMarks, language)} ({savedSubjectMark.grade} · GP{' '}
                    {savedSubjectMark.gpa.toFixed(2)})
                  </span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tx(
                      language,
                      'No mark saved yet — enter mark below to add',
                      'এখনো নম্বর সংরক্ষিত নেই — নিচে নম্বর দিয়ে সংরক্ষণ করুন'
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Mark Rule Summary Strip */}
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-[#F0F2F5] font-bold text-[#050505]">
                {tx(language, 'Full Marks:', 'পূর্ণমান:')}{' '}
                <span className="font-mono-num">{fmtDigits(activeRule.fullMarks, language)}</span>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#F0F2F5] font-bold text-[#050505]">
                {tx(language, 'Pass Marks:', 'পাশ নম্বর:')}{' '}
                <span className="font-mono-num">{fmtDigits(activeRule.passMarks, language)}</span>
              </span>
              {showWritten && !isSingleComponent && (
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 font-semibold">
                  {tx(language, 'Written Max:', 'লিখিত সর্বোচ্চ:')}{' '}
                  {fmtDigits(activeRule.writtenMarks, language)}
                </span>
              )}
              {showOral && !isSingleComponent && (
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-semibold">
                  {tx(language, 'Oral Max:', 'মৌখিক সর্বোচ্চ:')}{' '}
                  {fmtDigits(activeRule.oralMarks, language)}
                </span>
              )}
              {showPractical && !isSingleComponent && (
                <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-800 font-semibold">
                  {tx(language, 'Practical Max:', 'ব্যবহারিক সর্বোচ্চ:')}{' '}
                  {fmtDigits(activeRule.practicalMarks, language)}
                </span>
              )}
            </div>

            {/* Editable Numeric Input Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {showWritten && (
                <div className="space-y-1">
                  <label
                    htmlFor="edit-mark-written"
                    className="block text-xs font-extrabold text-[#050505]"
                  >
                    {isSingleComponent
                      ? tx(
                          language,
                          `Obtained Mark (0 – ${activeRule.fullMarks})`,
                          `প্রাপ্ত নম্বর (০ – ${fmtDigits(activeRule.fullMarks, 'bn')})`
                        )
                      : tx(
                          language,
                          `Written Mark (0 – ${activeRule.writtenMarks})`,
                          `লিখিত নম্বর (০ – ${fmtDigits(activeRule.writtenMarks, 'bn')})`
                        )}
                  </label>
                  <input
                    id="edit-mark-written"
                    type="number"
                    min={0}
                    max={activeRule.writtenMarks}
                    step="any"
                    inputMode="decimal"
                    value={writtenInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      isDraftDirtyRef.current = true;
                      setWrittenInput(nextVal);
                      setSavedFeedback(null);
                      if (editDraftContextKey && selectedStudent?.id) {
                        saveStudentMarkDraft(editDraftContextKey, selectedStudent.id, {
                          written: nextVal,
                          oral: oralInput,
                          practical: practicalInput,
                        });
                      }
                    }}
                    placeholder=""
                    className="w-full h-12 px-3.5 rounded-xl bg-white border-2 border-[#1877F2]/40 focus:border-[#1877F2] text-base font-extrabold font-mono-num text-[#050505] focus:outline-none"
                  />
                </div>
              )}

              {showOral && (
                <div className="space-y-1">
                  <label
                    htmlFor="edit-mark-oral"
                    className="block text-xs font-extrabold text-[#050505]"
                  >
                    {isSingleComponent
                      ? tx(
                          language,
                          `Obtained Mark (0 – ${activeRule.fullMarks})`,
                          `প্রাপ্ত নম্বর (০ – ${fmtDigits(activeRule.fullMarks, 'bn')})`
                        )
                      : tx(
                          language,
                          `Oral Mark (0 – ${activeRule.oralMarks})`,
                          `মৌখিক নম্বর (০ – ${fmtDigits(activeRule.oralMarks, 'bn')})`
                        )}
                  </label>
                  <input
                    id="edit-mark-oral"
                    type="number"
                    min={0}
                    max={activeRule.oralMarks}
                    step="any"
                    inputMode="decimal"
                    value={oralInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      isDraftDirtyRef.current = true;
                      setOralInput(nextVal);
                      setSavedFeedback(null);
                      if (editDraftContextKey && selectedStudent?.id) {
                        saveStudentMarkDraft(editDraftContextKey, selectedStudent.id, {
                          written: writtenInput,
                          oral: nextVal,
                          practical: practicalInput,
                        });
                      }
                    }}
                    placeholder=""
                    className="w-full h-12 px-3.5 rounded-xl bg-white border-2 border-[#1877F2]/40 focus:border-[#1877F2] text-base font-extrabold font-mono-num text-[#050505] focus:outline-none"
                  />
                </div>
              )}

              {showPractical && (
                <div className="space-y-1">
                  <label
                    htmlFor="edit-mark-practical"
                    className="block text-xs font-extrabold text-[#050505]"
                  >
                    {isSingleComponent
                      ? tx(
                          language,
                          `Obtained Mark (0 – ${activeRule.fullMarks})`,
                          `প্রাপ্ত নম্বর (০ – ${fmtDigits(activeRule.fullMarks, 'bn')})`
                        )
                      : tx(
                          language,
                          `Practical Mark (0 – ${activeRule.practicalMarks})`,
                          `ব্যবহারিক নম্বর (০ – ${fmtDigits(activeRule.practicalMarks, 'bn')})`
                        )}
                  </label>
                  <input
                    id="edit-mark-practical"
                    type="number"
                    min={0}
                    max={activeRule.practicalMarks}
                    step="any"
                    inputMode="decimal"
                    value={practicalInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      isDraftDirtyRef.current = true;
                      setPracticalInput(nextVal);
                      setSavedFeedback(null);
                      if (editDraftContextKey && selectedStudent?.id) {
                        saveStudentMarkDraft(editDraftContextKey, selectedStudent.id, {
                          written: writtenInput,
                          oral: oralInput,
                          practical: nextVal,
                        });
                      }
                    }}
                    placeholder=""
                    className="w-full h-12 px-3.5 rounded-xl bg-white border-2 border-[#1877F2]/40 focus:border-[#1877F2] text-base font-extrabold font-mono-num text-[#050505] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Validation Error */}
            {livePreview?.errorMessage && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-700">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{livePreview.errorMessage}</span>
              </div>
            )}

            {/* Live Automatic Recalculation Preview (Edit OR Clear/Delete Mark) */}
            {(livePreview?.subjectEval || livePreview?.isClearingSavedMark) &&
              livePreview?.projectedOverall &&
              !livePreview.errorMessage && (
                <div
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    livePreview.isClearingSavedMark
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-[#F7FAFF] border-[#1877F2]/25'
                  }`}
                >
                  <p
                    className={`text-[11px] font-extrabold uppercase tracking-wide flex items-center gap-1.5 ${
                      livePreview.isClearingSavedMark ? 'text-amber-900' : 'text-[#0B3B8C]'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    {livePreview.isClearingSavedMark
                      ? tx(
                          language,
                          'Mark Cleared (Absent / Not Attempted) — Subject Will Be Removed & Left Blank in Tabulation',
                          'নম্বর মুছে ফেলা হয়েছে (অনুপস্থিত) — সংরক্ষণ করলে নম্বরটি ডাটাবেস থেকে মুছে যাবে ও ট্যাবুলেশনে ঘর ফাঁকা থাকবে'
                        )
                      : tx(
                          language,
                          'Live Recalculated Result Preview (Applied Everywhere on Save)',
                          'লাইভ ফলাফল প্রিভিউ (সংরক্ষণের সাথে সাথে সর্বত্র হালনাগাদ হবে)'
                        )}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-xl bg-white border border-[#E4E6EB] p-2.5">
                      <p className="text-[10px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Subject Grade & GP', 'বিষয়ের গ্রেড ও GP')}
                      </p>
                      {livePreview.isClearingSavedMark ? (
                        <p className="text-sm font-black text-amber-800 mt-0.5">
                          {tx(language, 'Absent / Blank', 'অনুপস্থিত / ফাঁকা')}
                        </p>
                      ) : (
                        <p
                          className={`text-sm font-black font-mono-num mt-0.5 ${
                            livePreview.subjectEval!.grade === 'F'
                              ? 'text-rose-600'
                              : 'text-emerald-700'
                          }`}
                        >
                          {fmtDigits(livePreview.totalObtained, language)}/
                          {fmtDigits(activeRule.fullMarks, language)} ·{' '}
                          {livePreview.subjectEval!.grade} ({livePreview.subjectEval!.gpa.toFixed(2)})
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl bg-white border border-[#E4E6EB] p-2.5">
                      <p className="text-[10px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Student Grand Total', 'মোট প্রাপ্ত নম্বর')}
                      </p>
                      <p className="text-sm font-black font-mono-num text-[#050505] mt-0.5">
                        {livePreview.projectedOverall.totalMarks > 0
                          ? `${fmtDigits(livePreview.projectedOverall.obtainedTotal, language)} / ${fmtDigits(livePreview.projectedOverall.totalMarks, language)}`
                          : '—'}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-[#E4E6EB] p-2.5">
                      <p className="text-[10px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Overall GPA & Failed', 'সর্বমোট GPA ও ফেল')}
                      </p>
                      <p
                        className={`text-sm font-black font-mono-num mt-0.5 ${
                          livePreview.projectedOverall.totalMarks === 0
                            ? 'text-[#65676B]'
                            : livePreview.projectedOverall.failedCount > 0
                              ? 'text-rose-600'
                              : 'text-emerald-700'
                        }`}
                      >
                        {livePreview.projectedOverall.totalMarks > 0 ? (
                          <>
                            GPA {livePreview.projectedOverall.gpa.toFixed(2)} (
                            {livePreview.projectedOverall.letterGrade})
                            {livePreview.projectedOverall.failedCount > 0
                              ? ` · ${fmtDigits(livePreview.projectedOverall.failedCount, language)} ${tx(language, 'Fail', 'ফেল')}`
                              : ` · ${tx(language, 'Pass', 'পাশ')}`}
                          </>
                        ) : (
                          '—'
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-[#E4E6EB] p-2.5">
                      <p className="text-[10px] font-bold uppercase text-[#65676B]">
                        {tx(language, 'Projected Merit Rank', 'নতুন মেধাক্রম')}
                      </p>
                      <p className="text-sm font-black font-mono-num text-[#1877F2] mt-0.5">
                        {livePreview.projectedOverall.meritRank !== null ? (
                          <>
                            {formatOrdinalRank(livePreview.projectedOverall.meritRank, language)}
                            <span className="text-[11px] font-semibold text-[#65676B]">
                              {' '}
                              / {fmtDigits(livePreview.projectedOverall.totalPeers, language)}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}

            {/* Pending Mark Edit Request Alert */}
            {pendingMarkEditReq && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold">
                    {tx(
                      language,
                      'A Mark Edit Request is already pending Headteacher approval for this subject.',
                      'এই বিষয়ের জন্য একটি নম্বর পরিবর্তনের অনুরোধ ইতিমধ্যেই প্রধান শিক্ষকের অনুমোদনের অপেক্ষায় রয়েছে।'
                    )}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">{pendingMarkEditReq.details}</p>
                </div>
              </div>
            )}

            {/* Mandatory Reason for Edit (for non-Headteachers editing an already-saved mark) */}
            {requiresHeadteacherApproval && (
              <div className="rounded-xl bg-amber-50/75 border border-amber-200 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-amber-950">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="font-bold">
                    {tx(
                      language,
                      'Editing a saved mark requires Headteacher Md. Sohel Rana’s approval. Original mark will stay intact until approved.',
                      'সংরক্ষিত নম্বর পরিবর্তন করতে প্রধান শিক্ষক Md. Sohel Rana-এর অনুমোদন প্রয়োজন। অনুমোদন না হওয়া পর্যন্ত পূর্বের নম্বর অপরিবর্তিত থাকবে।'
                    )}
                  </p>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="panel-mark-edit-reason"
                    className="block text-xs font-extrabold text-[#050505]"
                  >
                    {tx(language, 'Reason for Edit', 'নম্বর পরিবর্তনের কারণ')}{' '}
                    <span className="text-[#E41E3F]">*</span>
                  </label>
                  <textarea
                    id="panel-mark-edit-reason"
                    required
                    rows={2}
                    maxLength={400}
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder={tx(
                      language,
                      'State why this mark needs correction (mandatory)...',
                      'নম্বর সংশোধনের সুস্পষ্ট কারণ লিখুন (বাধ্যতামূলক)...'
                    )}
                    className="w-full p-2.5 rounded-xl bg-white border border-amber-300 focus:border-[#1877F2] focus:ring-2 focus:ring-[#1877F2]/20 text-sm text-[#050505] focus:outline-none resize-none"
                  />
                </div>
              </div>
            )}

            {/* Saved Success Banner */}
            {savedFeedback && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-extrabold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{savedFeedback}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleResetToSaved}
                  disabled={saving}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {tx(language, 'Reset to Saved', 'পূর্বের নম্বরে ফিরুন')}
                </button>

                {isStrictHeadteacher && (savedSubjectMark || livePreview?.hasInput) && (
                  <button
                    type="button"
                    onClick={handleClearMarkInputs}
                    disabled={saving || !livePreview?.hasInput}
                    className="min-h-[42px] px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-45 text-[#E41E3F] border border-rose-200 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <X className="w-3.5 h-3.5" />
                    {tx(language, 'Clear / Delete Mark (Absent)', 'নম্বর মুছুন (অনুপস্থিত)')}
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={
                  saving ||
                  Boolean(livePreview?.errorMessage) ||
                  (!livePreview?.isClearingSavedMark &&
                    (!livePreview?.hasInput || !livePreview?.subjectEval)) ||
                  (requiresHeadteacherApproval &&
                    (editReason.trim().length < 3 || Boolean(livePreview?.isClearingSavedMark)))
                }
                className={`min-h-[44px] px-5 rounded-xl disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer ${
                  livePreview?.isClearingSavedMark && isStrictHeadteacher
                    ? 'bg-[#E41E3F] hover:bg-rose-700'
                    : requiresHeadteacherApproval
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#1877F2] hover:bg-[#166FE5]'
                }`}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : livePreview?.isClearingSavedMark && isStrictHeadteacher ? (
                  <X className="w-4 h-4" />
                ) : requiresHeadteacherApproval ? (
                  <Send className="w-4 h-4" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {saving
                  ? livePreview?.isClearingSavedMark && isStrictHeadteacher
                    ? tx(language, 'Deleting Mark...', 'নম্বর মুছে ফেলা হচ্ছে...')
                    : requiresHeadteacherApproval
                      ? tx(language, 'Sending Request...', 'অনুরোধ পাঠানো হচ্ছে...')
                      : tx(language, 'Saving Edited Mark...', 'সংরক্ষণ হচ্ছে...')
                  : livePreview?.isClearingSavedMark && isStrictHeadteacher
                    ? tx(language, 'Delete Mark & Recalculate', 'নম্বর মুছে ফলাফল হালনাগাদ করুন')
                    : requiresHeadteacherApproval
                      ? tx(
                          language,
                          'Send Edit Request to Headteacher',
                          'প্রধান শিক্ষকের অনুমোদনের জন্য পাঠান'
                        )
                      : tx(language, 'Update / Save Edited Mark', 'সম্পাদিত নম্বর সংরক্ষণ করুন')}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
