import type { Timestamp } from 'firebase/firestore';
import type {
  ExamResultRecord,
  MarkSystemConfig,
  NotificationRecord,
  SchoolSettings,
  StudentRecord,
  SubjectMark,
} from '../types';
import {
  calculateOverallResult,
  deduplicateAndCanonicalizeResults,
  deduplicateStudentProfiles,
  extractEducationYear,
  extractTutorialExamDate,
  mergeExamResultLists,
  normalizeClassNameKey,
  normalizeExamKey,
  normalizeMarkSystemConfig,
  normalizeRollKey,
  normalizeSubjectKey,
  resolveOfficialSubject,
} from './utils';
import { pickNewestMarkSystem } from './markSystemStorage';
import { mergeNotificationLists } from './notificationEngine';

export interface SubjectMarkCloudDoc {
  id: string;
  session: string;
  examKey: string;
  examName: string;
  className: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  subjectKey: string;
  subjectCode?: string;
  subject: string;
  fullMarks: number;
  passMarks: number;
  writtenFull?: number;
  oralFull?: number;
  practicalFull?: number;
  writtenMarks?: number;
  oralMarks?: number;
  practicalMarks?: number;
  obtainedMarks: number;
  grade: string;
  gpa: number;
  enteredBy: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

function sanitizeDocSegment(raw: string, maxLen: number): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  return (cleaned || 'x').slice(0, maxLen);
}

function stableShortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Deterministic Firestore document ID for an atomic per-student, per-subject exam mark:
 * `marks_${year}_${examId}_${className}_${studentId}_${subjectId}`
 * Guaranteed to match `^[a-zA-Z0-9_-]+$` and stay <= 128 chars so saving one subject
 * NEVER overwrites another subject's marks.
 */
export function buildDeterministicMarkDocId(input: {
  session?: string;
  examName: string;
  className: string;
  studentId: string;
  subject: string;
  subjectCode?: string;
}): string {
  const year = sanitizeDocSegment(input.session || '2026', 12);
  const normExam = normalizeExamKey(input.examName);
  const tutDate = normExam === 'tutorial' ? extractTutorialExamDate(input.examName) : '';
  const examId = sanitizeDocSegment(tutDate ? `${normExam}_${tutDate}` : normExam, 26);
  const cls = sanitizeDocSegment(input.className, 14);
  const stu = sanitizeDocSegment(input.studentId, 34);
  const subjKey = normalizeSubjectKey(input.subject, input.subjectCode);
  const subj = sanitizeDocSegment(subjKey, 24);
  const candidate = `marks_${year}_${examId}_${cls}_${stu}_${subj}`;
  if (candidate.length <= 128) return candidate;
  const suffix = stableShortHash(
    `${year}|${examId}|${cls}|${input.studentId}|${subjKey}`
  );
  return `${candidate.slice(0, 118)}_${suffix}`;
}

/**
 * Deterministic Firestore document ID for a student's combined exam result document:
 * `res_${year}_${examId}_${className}_${studentId}`
 */
export function buildDeterministicResultDocId(input: {
  session?: string;
  examName: string;
  className: string;
  studentId: string;
}): string {
  const year = sanitizeDocSegment(input.session || '2026', 12);
  const normExam = normalizeExamKey(input.examName);
  const tutDate = normExam === 'tutorial' ? extractTutorialExamDate(input.examName) : '';
  const examId = sanitizeDocSegment(tutDate ? `${normExam}_${tutDate}` : normExam, 30);
  const cls = sanitizeDocSegment(input.className, 14);
  const stu = sanitizeDocSegment(input.studentId, 52);
  const candidate = `res_${year}_${examId}_${cls}_${stu}`;
  if (candidate.length <= 128) return candidate;
  const suffix = stableShortHash(`${year}|${examId}|${cls}|${input.studentId}`);
  return `${candidate.slice(0, 118)}_${suffix}`;
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

/**
 * Merges live atomic `/marks/{markId}` documents into the student-level `ExamResultRecord[]`
 * list consumed by Tabulation-1, Tabulation-2, MarkSheet, Mark Entry, and Mark Edit.
 *
 * - Preserves all historical `results` records seamlessly.
 * - Overlays every live atomic `/marks` document by `(studentId, className, examBucket, session)`
 *   and canonical `subjectKey` so concurrent multi-teacher subject entries never clobber each other.
 * - Automatically recalculates `totalMarks`, `obtainedTotal`, `gpa`, and `letterGrade`.
 */
export function mergeAtomicMarksIntoResults(
  baseResults: ExamResultRecord[],
  atomicMarks: SubjectMarkCloudDoc[],
  gradeScale?: MarkSystemConfig['gradeScale'],
  students?: StudentRecord[]
): ExamResultRecord[] {
  const studentDedup = deduplicateStudentProfiles(students || [], baseResults);
  const canonicalStudents = studentDedup.students;
  const idRemap = studentDedup.idRemap;

  const studentLookup = new Map<string, StudentRecord>();
  const activeByClassRollYear = new Map<string, StudentRecord>();
  const activeByClassRoll = new Map<string, StudentRecord>();
  for (const s of canonicalStudents) {
    if (!s?.id) continue;
    studentLookup.set(s.id, s);
    if (s.status !== 'left' && s.status !== 'alumni') {
      const cls = normalizeClassNameKey(s.className);
      const roll = normalizeRollKey(s.rollNumber);
      const yr = extractEducationYear(s.session || '');
      if (cls && roll) {
        if (yr && !activeByClassRollYear.has(`${cls}|${roll}|${yr}`)) {
          activeByClassRollYear.set(`${cls}|${roll}|${yr}`, s);
        }
        if (!activeByClassRoll.has(`${cls}|${roll}`)) {
          activeByClassRoll.set(`${cls}|${roll}`, s);
        }
      }
    }
  }

  const resolveStudent = (
    rawStudentId: string,
    className: string,
    rollNumber?: string,
    session?: string
  ): { studentId: string; student?: StudentRecord } => {
    const trimmed = String(rawStudentId || '').trim();
    const remapped = (trimmed && idRemap.get(trimmed)) || trimmed;
    const direct = remapped ? studentLookup.get(remapped) : undefined;
    if (direct) return { studentId: direct.id, student: direct };
    const cls = normalizeClassNameKey(className);
    const roll = normalizeRollKey(rollNumber);
    if (cls && roll) {
      const yr = extractEducationYear(session || '');
      const byYr = yr ? activeByClassRollYear.get(`${cls}|${roll}|${yr}`) : undefined;
      if (byYr) return { studentId: byYr.id, student: byYr };
      const byCr = activeByClassRoll.get(`${cls}|${roll}`);
      if (byCr) return { studentId: byCr.id, student: byCr };
    }
    return { studentId: remapped, student: undefined };
  };

  const canonicalBase = deduplicateAndCanonicalizeResults(
    baseResults || [],
    canonicalStudents,
    gradeScale,
    idRemap
  ).results;

  if (!atomicMarks || atomicMarks.length === 0) {
    return canonicalBase;
  }

  const bucketKeyFor = (
    studentId: string,
    className: string,
    examName: string,
    session?: string
  ): string => {
    const ex = normalizeExamKey(examName);
    const tut = ex === 'tutorial' ? extractTutorialExamDate(examName) : '';
    const yr = extractEducationYear(session || '') || extractEducationYear(examName) || '2026';
    return `${String(studentId || '').trim().toLowerCase()}|${normalizeClassNameKey(className)}|${ex}|${yr}|${tut}`;
  };

  const byBucket = new Map<string, ExamResultRecord>();
  for (const r of canonicalBase) {
    if (!r?.studentId) continue;
    const key = bucketKeyFor(r.studentId, r.className, r.examName, r.session);
    const existing = byBucket.get(key);
    if (!existing) {
      byBucket.set(key, {
        ...r,
        subjects: Array.isArray(r.subjects) ? [...r.subjects] : [],
      });
    } else {
      const merged = mergeExamResultLists([existing], [r], gradeScale);
      if (merged[0]) byBucket.set(key, merged[0]);
    }
  }

  // Group atomic marks by canonical student bucket and keep the latest doc per subjectKey
  const atomicByBucket = new Map<
    string,
    { studentId: string; student?: StudentRecord; subjects: Map<string, SubjectMarkCloudDoc> }
  >();
  for (const m of atomicMarks) {
    if (!m?.studentId || !m.subject) continue;
    const resolved = resolveStudent(m.studentId, m.className, m.rollNumber, m.session);
    const canonicalStuId = resolved.studentId || m.studentId;
    const bKey = bucketKeyFor(canonicalStuId, m.className, m.examName, m.session);
    let bucketEntry = atomicByBucket.get(bKey);
    if (!bucketEntry) {
      bucketEntry = {
        studentId: canonicalStuId,
        student: resolved.student,
        subjects: new Map<string, SubjectMarkCloudDoc>(),
      };
      atomicByBucket.set(bKey, bucketEntry);
    }
    const sKey = normalizeSubjectKey(m.subject, m.subjectCode);
    const prev = bucketEntry.subjects.get(sKey);
    if (!prev || toTimestampMs(m.updatedAt) >= toTimestampMs(prev.updatedAt)) {
      bucketEntry.subjects.set(sKey, m);
    }
  }

  for (const [bKey, { studentId: canonicalStuId, student: stu, subjects: subjMap }] of atomicByBucket.entries()) {
    const firstMark = Array.from(subjMap.values())[0];
    if (!firstMark) continue;
    const existingRec = byBucket.get(bKey);
    const resolvedStu = stu || studentLookup.get(canonicalStuId);

    const subjectList: SubjectMark[] = existingRec ? [...(existingRec.subjects || [])] : [];
    const clearedKeys = new Set(
      (existingRec?.clearedSubjectKeys || []).map((k) => String(k || '').trim().toLowerCase())
    );
    let latestUpdatedAt: Timestamp | string | undefined = existingRec?.updatedAt || firstMark.updatedAt;
    let latestUpdatedMs = toTimestampMs(latestUpdatedAt);

    for (const [sKey, markDoc] of subjMap.entries()) {
      const official = resolveOfficialSubject(markDoc.subject, markDoc.subjectCode);
      const nextSubj: SubjectMark = {
        subjectCode: markDoc.subjectCode || official.code,
        subject: official.name,
        fullMarks: Number(markDoc.fullMarks) || 100,
        passMarks: Number(markDoc.passMarks) || 33,
        ...(markDoc.writtenFull !== undefined ? { writtenFull: Number(markDoc.writtenFull) } : {}),
        ...(markDoc.oralFull !== undefined ? { oralFull: Number(markDoc.oralFull) } : {}),
        ...(markDoc.practicalFull !== undefined ? { practicalFull: Number(markDoc.practicalFull) } : {}),
        ...(markDoc.writtenMarks !== undefined ? { writtenMarks: Number(markDoc.writtenMarks) } : {}),
        ...(markDoc.oralMarks !== undefined ? { oralMarks: Number(markDoc.oralMarks) } : {}),
        ...(markDoc.practicalMarks !== undefined ? { practicalMarks: Number(markDoc.practicalMarks) } : {}),
        obtainedMarks: Number(markDoc.obtainedMarks) || 0,
        grade: markDoc.grade || 'F',
        gpa: Number(markDoc.gpa) || 0,
      };

      // An active atomic `/marks` doc supersedes any stale clearedSubjectKeys marker
      clearedKeys.delete(sKey);

      const idx = subjectList.findIndex(
        (s) => normalizeSubjectKey(s.subject, s.subjectCode) === sKey
      );
      if (idx >= 0) {
        subjectList[idx] = nextSubj;
      } else {
        subjectList.push(nextSubj);
      }

      const markMs = toTimestampMs(markDoc.updatedAt);
      if (markMs > latestUpdatedMs) {
        latestUpdatedMs = markMs;
        latestUpdatedAt = markDoc.updatedAt;
      }
    }

    if (subjectList.length === 0) continue;
    const summary = calculateOverallResult(subjectList, gradeScale);
    const detId =
      existingRec?.id ||
      buildDeterministicResultDocId({
        session: firstMark.session,
        examName: firstMark.examName,
        className: firstMark.className,
        studentId: canonicalStuId,
      });

    byBucket.set(bKey, {
      id: detId,
      examName: existingRec?.examName || firstMark.examName,
      session: existingRec?.session || firstMark.session || '2026',
      className: existingRec?.className || firstMark.className,
      studentId: canonicalStuId,
      studentName: resolvedStu?.fullName || existingRec?.studentName || firstMark.studentName,
      rollNumber: resolvedStu?.rollNumber || existingRec?.rollNumber || firstMark.rollNumber,
      subjects: subjectList.slice(0, 15),
      ...(clearedKeys.size > 0 ? { clearedSubjectKeys: Array.from(clearedKeys) } : {}),
      totalMarks: summary.totalMarks,
      obtainedTotal: summary.obtainedTotal,
      gpa: summary.gpa,
      letterGrade: summary.letterGrade,
      published: Boolean(existingRec?.published),
      enteredBy: existingRec?.enteredBy || firstMark.enteredBy,
      schoolId: existingRec?.schoolId || firstMark.schoolId || 'ccs_main',
      createdAt: existingRec?.createdAt || firstMark.createdAt,
      updatedAt: latestUpdatedAt,
    });
  }

  return deduplicateAndCanonicalizeResults(
    Array.from(byBucket.values()),
    canonicalStudents,
    gradeScale,
    idRemap
  ).results;
}

/**
 * Merges two entity arrays by `id` (or `uid`), keeping the newer record based on `updatedAt`
 * / `createdAt`, while honoring explicit deletions (`deletedSet`). Never wipes or drops records
 * that only exist on another device!
 */
export function mergeCollectionRecordsById<
  T extends { id?: string; uid?: string; updatedAt?: unknown; createdAt?: unknown }
>(
  localList: T[],
  remoteList: T[],
  deletedSet: Set<string>,
  preferLocalOnTie = true
): T[] {
  const map = new Map<string, T>();
  const getKey = (item: T): string => String(item?.id || item?.uid || '').trim();

  const insert = (item: T, isLocal: boolean) => {
    const key = getKey(item);
    if (!key || deletedSet.has(key)) return;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
      return;
    }
    const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
    const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
    const preserveMediaOnTie = (winner: T, loser: T): T => {
      const w = winner as Record<string, unknown>;
      const l = loser as Record<string, unknown>;
      const needsAvatar = !w.avatarUrl && typeof l.avatarUrl === 'string' && l.avatarUrl.length > 0;
      const needsSig =
        !w.signatureDataUrl &&
        typeof l.signatureDataUrl === 'string' &&
        l.signatureDataUrl.length > 0;
      if (!needsAvatar && !needsSig) return winner;
      return {
        ...winner,
        ...(needsAvatar ? { avatarUrl: l.avatarUrl } : {}),
        ...(needsSig ? { signatureDataUrl: l.signatureDataUrl } : {}),
      };
    };

    if (nextTs > prevTs) {
      map.set(key, item);
    } else if (nextTs === prevTs) {
      if ((isLocal && preferLocalOnTie) || (!isLocal && !preferLocalOnTie)) {
        map.set(key, preserveMediaOnTie(item, prev));
      } else {
        map.set(key, preserveMediaOnTie(prev, item));
      }
    }
  };

  for (const r of remoteList || []) insert(r, false);
  for (const l of localList || []) insert(l, true);

  return Array.from(map.values());
}

export interface CloudSnapshotCollections {
  settings?: Partial<SchoolSettings>;
  users?: Array<Record<string, unknown>>;
  students?: Array<Record<string, unknown>>;
  staff?: Array<Record<string, unknown>>;
  attendance?: Array<Record<string, unknown>>;
  notices?: Array<Record<string, unknown>>;
  admissions?: Array<Record<string, unknown>>;
  examRoutines?: Array<Record<string, unknown>>;
  examRoutineSheets?: Array<Record<string, unknown>>;
  examSchedules?: Array<Record<string, unknown>>;
  results?: ExamResultRecord[];
  fees?: Array<Record<string, unknown>>;
  teacherSalaries?: Array<Record<string, unknown>>;
  schoolExpenses?: Array<Record<string, unknown>>;
  leaves?: Array<Record<string, unknown>>;
  certificates?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
  phoneRegistry?: Array<Record<string, unknown>>;
  adminApprovalRequests?: Array<Record<string, unknown>>;
  deletedIds?: string[];
}

/**
 * Performs a non-destructive multi-device merge between a local snapshot and a remote cloud snapshot.
 * - Combines `deletedIds` so explicit deletions propagate across devices.
 * - Merges `results` subject-by-subject (`mergeExamResultLists`), preserving Teacher A's Bangla
 *   marks alongside Teacher B's English marks AND respecting `clearedSubjectKeys`.
 * - Merges every other collection by ID + newest `updatedAt` timestamp.
 * - Preserves the newest `markSystem` and non-empty institutional settings.
 */
export function mergeCloudSnapshots(
  localSnap: CloudSnapshotCollections,
  remoteSnap: CloudSnapshotCollections,
  extraDeletedIds: string[] = [],
  gradeScale?: MarkSystemConfig['gradeScale'],
  preferLocalOnTie = true
): CloudSnapshotCollections {
  const deletedSet = new Set<string>([
    ...(extraDeletedIds || []),
    ...(Array.isArray(localSnap.deletedIds) ? localSnap.deletedIds : []),
    ...(Array.isArray(remoteSnap.deletedIds) ? remoteSnap.deletedIds : []),
  ]);

  const asList = (val: unknown): Array<Record<string, unknown>> =>
    Array.isArray(val) ? (val as Array<Record<string, unknown>>) : [];

  const localSettings = (localSnap.settings || {}) as Partial<SchoolSettings>;
  const remoteSettings = (remoteSnap.settings || {}) as Partial<SchoolSettings>;
  const localSettingsTs = toTimestampMs(localSettings.updatedAt);
  const remoteSettingsTs = toTimestampMs(remoteSettings.updatedAt);
  const mergedSettingsBase =
    remoteSettingsTs > localSettingsTs
      ? { ...localSettings, ...remoteSettings }
      : { ...remoteSettings, ...localSettings };

  const localMs = localSettings.markSystem
    ? normalizeMarkSystemConfig(localSettings.markSystem)
    : null;
  const remoteMs = remoteSettings.markSystem
    ? normalizeMarkSystemConfig(remoteSettings.markSystem)
    : null;
  const bestMarkSystem = pickNewestMarkSystem(localMs, remoteMs);

  const mergedSettings: Partial<SchoolSettings> = {
    ...mergedSettingsBase,
    ...(bestMarkSystem ? { markSystem: bestMarkSystem } : {}),
    schoolLogoUrl:
      mergedSettingsBase.schoolLogoUrl ||
      localSettings.schoolLogoUrl ||
      remoteSettings.schoolLogoUrl ||
      '',
    headteacherSignature:
      mergedSettingsBase.headteacherSignature ||
      localSettings.headteacherSignature ||
      remoteSettings.headteacherSignature ||
      '',
  };

  const localResults = Array.isArray(localSnap.results) ? localSnap.results : [];
  const remoteResults = Array.isArray(remoteSnap.results) ? remoteSnap.results : [];
  const mergedResultsRaw = preferLocalOnTie
    ? mergeExamResultLists(localResults, remoteResults, gradeScale, deletedSet)
    : mergeExamResultLists(remoteResults, localResults, gradeScale, deletedSet);

  const mergedStudentsRaw = mergeCollectionRecordsById(
    asList(localSnap.students),
    asList(remoteSnap.students),
    deletedSet,
    preferLocalOnTie
  ) as unknown as StudentRecord[];

  const studentDedup = deduplicateStudentProfiles(mergedStudentsRaw, mergedResultsRaw);
  const resultDedup = deduplicateAndCanonicalizeResults(
    mergedResultsRaw,
    studentDedup.students,
    gradeScale,
    studentDedup.idRemap
  );
  for (const id of studentDedup.removedStudentIds) deletedSet.add(id);
  for (const id of resultDedup.removedResultIds) deletedSet.add(id);
  const mergedResults = resultDedup.results;

  return {
    settings: mergedSettings,
    users: mergeCollectionRecordsById(
      asList(localSnap.users),
      asList(remoteSnap.users),
      deletedSet,
      preferLocalOnTie
    ),
    students: studentDedup.students as unknown as Array<Record<string, unknown>>,
    staff: mergeCollectionRecordsById(
      asList(localSnap.staff),
      asList(remoteSnap.staff),
      deletedSet,
      preferLocalOnTie
    ),
    attendance: mergeCollectionRecordsById(
      asList(localSnap.attendance),
      asList(remoteSnap.attendance),
      deletedSet,
      preferLocalOnTie
    ),
    notices: mergeCollectionRecordsById(
      asList(localSnap.notices),
      asList(remoteSnap.notices),
      deletedSet,
      preferLocalOnTie
    ),
    admissions: mergeCollectionRecordsById(
      asList(localSnap.admissions),
      asList(remoteSnap.admissions),
      deletedSet,
      preferLocalOnTie
    ),
    examRoutines: mergeCollectionRecordsById(
      asList(localSnap.examRoutines),
      asList(remoteSnap.examRoutines),
      deletedSet,
      preferLocalOnTie
    ),
    examRoutineSheets: mergeCollectionRecordsById(
      asList(localSnap.examRoutineSheets),
      asList(remoteSnap.examRoutineSheets),
      deletedSet,
      preferLocalOnTie
    ),
    examSchedules: mergeCollectionRecordsById(
      asList(localSnap.examSchedules),
      asList(remoteSnap.examSchedules),
      deletedSet,
      preferLocalOnTie
    ),
    results: mergedResults,
    fees: mergeCollectionRecordsById(
      asList(localSnap.fees),
      asList(remoteSnap.fees),
      deletedSet,
      preferLocalOnTie
    ),
    teacherSalaries: mergeCollectionRecordsById(
      asList(localSnap.teacherSalaries),
      asList(remoteSnap.teacherSalaries),
      deletedSet,
      preferLocalOnTie
    ),
    schoolExpenses: mergeCollectionRecordsById(
      asList(localSnap.schoolExpenses),
      asList(remoteSnap.schoolExpenses),
      deletedSet,
      preferLocalOnTie
    ),
    leaves: mergeCollectionRecordsById(
      asList(localSnap.leaves),
      asList(remoteSnap.leaves),
      deletedSet,
      preferLocalOnTie
    ),
    certificates: mergeCollectionRecordsById(
      asList(localSnap.certificates),
      asList(remoteSnap.certificates),
      deletedSet,
      preferLocalOnTie
    ),
    notifications: (preferLocalOnTie
      ? mergeNotificationLists(
          asList(localSnap.notifications) as unknown as NotificationRecord[],
          asList(remoteSnap.notifications) as unknown as NotificationRecord[]
        )
      : mergeNotificationLists(
          asList(remoteSnap.notifications) as unknown as NotificationRecord[],
          asList(localSnap.notifications) as unknown as NotificationRecord[]
        )
    ).filter((n) => !deletedSet.has(n.id)) as unknown as Array<Record<string, unknown>>,
    phoneRegistry: mergeCollectionRecordsById(
      asList(localSnap.phoneRegistry),
      asList(remoteSnap.phoneRegistry),
      deletedSet,
      preferLocalOnTie
    ),
    adminApprovalRequests: mergeCollectionRecordsById(
      asList(localSnap.adminApprovalRequests),
      asList(remoteSnap.adminApprovalRequests),
      deletedSet,
      preferLocalOnTie
    ),
    deletedIds: Array.from(deletedSet).slice(-2000),
  };
}
