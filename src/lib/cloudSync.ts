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
import {
  normalizeBdPhone,
  normalizePhone,
  toE164Phone,
  toSubscriberNumber,
} from './phone';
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

function normalizePhoneKey(record: Record<string, unknown>): string {
  const code = String(record.phoneCode || record.guardianPhoneCode || '').trim();
  const isBdCode = !code || ['+880', '+88', '880', '88'].includes(code);
  const direct = String(
    record.normalizedPhone || record.guardianNormalizedPhone || ''
  ).trim();
  if (direct) {
    return isBdCode ? normalizeBdPhone(direct) : normalizePhone(direct, code);
  }
  const raw = String(
    record.phone ||
      record.guardianPhone ||
      record.phoneNumber ||
      record.guardianPhoneNumber ||
      record.mobile ||
      ''
  ).trim();
  if (!raw) return '';
  return isBdCode ? normalizeBdPhone(raw) : normalizePhone(raw, code);
}

/**
 * Canonicalizes phone fields on synced records so two copies differing only by
 * `+88`, `+880`, `88`, `880`, or missing leading `0` resolve identically in
 * Google Drive sync diffs and deduplication.
 */
function canonicalizeSyncRecordPhoneFields<T extends Record<string, unknown>>(record: T): T {
  const rawCode = String(record.phoneCode || '+880').trim() || '+880';
  const rawSource = String(record.normalizedPhone || '').trim() || String(record.phoneNumber || '').trim();
  let next: Record<string, unknown> | null = null;

  if (rawSource) {
    const bdCanon = normalizeBdPhone(rawSource);
    const isBd =
      ['+880', '+88', '880', '88'].includes(rawCode) ||
      (bdCanon.startsWith('01') && bdCanon.length === 11);
    const cleanCode = isBd ? '+880' : rawCode;
    const cleanE164 = toE164Phone(rawSource, cleanCode);
    const cleanSub = toSubscriberNumber(rawSource, cleanCode);
    if (
      (cleanE164 && record.normalizedPhone !== cleanE164) ||
      (cleanSub && record.phoneNumber !== undefined && record.phoneNumber !== cleanSub) ||
      (record.phoneCode !== undefined && record.phoneCode !== cleanCode)
    ) {
      next = {
        ...record,
        ...(cleanE164 ? { normalizedPhone: cleanE164 } : {}),
        ...(cleanSub && record.phoneNumber !== undefined ? { phoneNumber: cleanSub } : {}),
        ...(record.phoneCode !== undefined ? { phoneCode: cleanCode } : {}),
      };
    }
  }

  const rawGuardianSource =
    String(record.guardianNormalizedPhone || '').trim() ||
    String(record.guardianPhoneNumber || '').trim();
  if (rawGuardianSource) {
    const rawGCode = String(record.guardianPhoneCode || record.phoneCode || '+880').trim() || '+880';
    const gBdCanon = normalizeBdPhone(rawGuardianSource);
    const gIsBd =
      ['+880', '+88', '880', '88'].includes(rawGCode) ||
      (gBdCanon.startsWith('01') && gBdCanon.length === 11);
    const cleanGCode = gIsBd ? '+880' : rawGCode;
    const cleanGE164 = toE164Phone(rawGuardianSource, cleanGCode);
    const cleanGSub = toSubscriberNumber(rawGuardianSource, cleanGCode);
    if (
      (cleanGE164 && record.guardianNormalizedPhone !== cleanGE164) ||
      (cleanGSub && record.guardianPhoneNumber !== undefined && record.guardianPhoneNumber !== cleanGSub)
    ) {
      next = {
        ...(next || record),
        ...(cleanGE164 ? { guardianNormalizedPhone: cleanGE164 } : {}),
        ...(cleanGSub && record.guardianPhoneNumber !== undefined
          ? { guardianPhoneNumber: cleanGSub }
          : {}),
        ...(record.guardianPhoneCode !== undefined ? { guardianPhoneCode: cleanGCode } : {}),
      };
    }
  }

  return (next as T) || record;
}

function deduplicatePhoneRegistryRecords(
  records: Array<Record<string, unknown>>,
  deletedSet: Set<string>
): Array<Record<string, unknown>> {
  const byPhone = new Map<string, Record<string, unknown>>();
  for (const raw of records || []) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '').trim();
    if (id && deletedSet.has(id)) continue;
    const item = canonicalizeSyncRecordPhoneFields(raw);
    const phoneKey =
      normalizeBdPhone(item.normalizedPhone || (id.startsWith('p_') ? id.slice(2) : id)) || id;
    if (!phoneKey) continue;
    const prev = byPhone.get(phoneKey);
    if (!prev) {
      byPhone.set(phoneKey, item);
    } else {
      const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
      const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
      if (nextTs >= prevTs) {
        byPhone.set(phoneKey, item);
      }
    }
  }
  return Array.from(byPhone.values());
}

function normalizeIsoDateKey(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s.toLowerCase();
}

function mergeRecordMediaPreserve<T extends Record<string, unknown>>(winner: T, loser: T): T {
  const needsAvatar =
    !winner.avatarUrl && typeof loser.avatarUrl === 'string' && loser.avatarUrl.length > 0;
  const needsSig =
    !winner.signatureDataUrl &&
    typeof loser.signatureDataUrl === 'string' &&
    loser.signatureDataUrl.length > 0;
  if (!needsAvatar && !needsSig) return winner;
  return {
    ...winner,
    ...(needsAvatar ? { avatarUrl: loser.avatarUrl } : {}),
    ...(needsSig ? { signatureDataUrl: loser.signatureDataUrl } : {}),
  };
}

/**
 * Strictly deduplicates attendance records by `(personId + date)` (and `targetType`),
 * keeping the newest `updatedAt` (or richer check-out record on timestamp tie).
 */
export function deduplicateAttendanceRecords(
  records: Array<Record<string, unknown>>,
  deletedSet: Set<string>,
  studentIdRemap?: Map<string, string>
): Array<Record<string, unknown>> {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const raw of records || []) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '').trim();
    if (id && deletedSet.has(id)) continue;

    const rawPersonId = String(raw.targetId || raw.personId || raw.studentId || raw.staffId || '').trim();
    const mappedPersonId =
      (rawPersonId && studentIdRemap?.get(rawPersonId)) || rawPersonId;
    const dateKey = normalizeIsoDateKey(raw.date);
    const targetType = String(raw.targetType || 'student').trim().toLowerCase();
    const item =
      mappedPersonId && mappedPersonId !== rawPersonId
        ? { ...raw, targetId: mappedPersonId }
        : raw;

    const dedupKey =
      mappedPersonId && dateKey
        ? `${targetType}|${mappedPersonId.toLowerCase()}|${dateKey}`
        : id
          ? `id|${id}`
          : '';
    if (!dedupKey) continue;

    const prev = byKey.get(dedupKey);
    if (!prev) {
      byKey.set(dedupKey, item);
      continue;
    }

    const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
    const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
    if (nextTs > prevTs) {
      byKey.set(dedupKey, item);
    } else if (nextTs === prevTs) {
      const prevScore = (prev.checkOutTime ? 2 : 0) + (prev.checkInTime ? 1 : 0);
      const nextScore = (item.checkOutTime ? 2 : 0) + (item.checkInTime ? 1 : 0);
      if (nextScore > prevScore) {
        byKey.set(dedupKey, item);
      }
    }
  }
  return Array.from(byKey.values());
}

/**
 * Strictly deduplicates staff/teacher records by `id` and normalized `phone`,
 * preserving newest `updatedAt` and non-empty photo/signature media.
 */
export function deduplicateStaffRecords(
  records: Array<Record<string, unknown>>,
  deletedSet: Set<string>
): Array<Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of records || []) {
    const id = String(item?.id || '').trim();
    if (!id || deletedSet.has(id)) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, item);
    } else {
      const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
      const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
      byId.set(
        id,
        nextTs >= prevTs ? mergeRecordMediaPreserve(item, prev) : mergeRecordMediaPreserve(prev, item)
      );
    }
  }

  const byPhone = new Map<string, Record<string, unknown>>();
  const withoutPhone: Array<Record<string, unknown>> = [];
  for (const item of byId.values()) {
    const phoneKey = normalizePhoneKey(item);
    if (!phoneKey) {
      withoutPhone.push(item);
      continue;
    }
    const prev = byPhone.get(phoneKey);
    if (!prev) {
      byPhone.set(phoneKey, item);
    } else {
      const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
      const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
      byPhone.set(
        phoneKey,
        nextTs >= prevTs ? mergeRecordMediaPreserve(item, prev) : mergeRecordMediaPreserve(prev, item)
      );
    }
  }

  return [...Array.from(byPhone.values()), ...withoutPhone];
}

/**
 * Strictly deduplicates user accounts by `uid`/`id`, and by normalized `phone` (+ `class` + `roll`
 * for students so distinct siblings sharing a guardian phone are never collapsed).
 */
export function deduplicateUserRecords(
  records: Array<Record<string, unknown>>,
  deletedSet: Set<string>
): Array<Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of records || []) {
    const id = String(item?.uid || item?.id || '').trim();
    if (!id || deletedSet.has(id)) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, item);
    } else {
      const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
      const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
      byId.set(
        id,
        nextTs >= prevTs ? mergeRecordMediaPreserve(item, prev) : mergeRecordMediaPreserve(prev, item)
      );
    }
  }

  const byComposite = new Map<string, Record<string, unknown>>();
  for (const item of byId.values()) {
    const id = String(item.uid || item.id || '').trim();
    const role = String(item.role || 'student').trim().toLowerCase();
    const phoneKey = normalizePhoneKey(item);
    let compKey = `id|${id}`;

    if (phoneKey) {
      if (role === 'student') {
        const cls = normalizeClassNameKey(String(item.studentClass || item.className || ''));
        const roll = normalizeRollKey(String(item.rollNumber || ''));
        if (cls && roll) {
          compKey = `stu|${phoneKey}|${cls}|${roll}`;
        }
      } else {
        compKey = `staff|${phoneKey}|${role}`;
      }
    }

    const prev = byComposite.get(compKey);
    if (!prev) {
      byComposite.set(compKey, item);
    } else {
      const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
      const nextTs = Math.max(toTimestampMs(item.updatedAt), toTimestampMs(item.createdAt));
      byComposite.set(
        compKey,
        nextTs >= prevTs ? mergeRecordMediaPreserve(item, prev) : mergeRecordMediaPreserve(prev, item)
      );
    }
  }

  return Array.from(byComposite.values());
}

/**
 * Deduplicates students by `id`, `(class + section + roll + session)`, AND normalized
 * `(phone + roll + class)` so duplicate student rows never accumulate across Drive syncs.
 */
function deduplicateStudentsStrict(
  studentsList: StudentRecord[],
  resultsList: ExamResultRecord[]
): {
  students: StudentRecord[];
  idRemap: Map<string, string>;
  removedStudentIds: string[];
} {
  const firstPass = deduplicateStudentProfiles(studentsList, resultsList);
  const idRemap = new Map<string, string>(firstPass.idRemap);
  const removedStudentIds = [...firstPass.removedStudentIds];

  // Second pass: collapse any remaining active students sharing identical (normalizedPhone + roll + class)
  const byPhoneRollClass = new Map<string, StudentRecord>();
  const finalStudents: StudentRecord[] = [];
  for (const stu of firstPass.students) {
    const isInactive = stu.status === 'left' || stu.status === 'alumni';
    const phoneKey = normalizePhoneKey(stu as unknown as Record<string, unknown>);
    const cls = normalizeClassNameKey(stu.className);
    const roll = normalizeRollKey(stu.rollNumber);
    if (isInactive || !phoneKey || !cls || !roll) {
      finalStudents.push(stu);
      continue;
    }
    const key = `${phoneKey}|${cls}|${roll}`;
    const prev = byPhoneRollClass.get(key);
    if (!prev) {
      byPhoneRollClass.set(key, stu);
    } else {
      const prevTs = Math.max(toTimestampMs(prev.updatedAt), toTimestampMs(prev.createdAt));
      const nextTs = Math.max(toTimestampMs(stu.updatedAt), toTimestampMs(stu.createdAt));
      if (nextTs > prevTs) {
        const merged = mergeRecordMediaPreserve(
          stu as unknown as Record<string, unknown>,
          prev as unknown as Record<string, unknown>
        ) as unknown as StudentRecord;
        byPhoneRollClass.set(key, merged);
        idRemap.set(prev.id, merged.id);
        removedStudentIds.push(prev.id);
      } else {
        const merged = mergeRecordMediaPreserve(
          prev as unknown as Record<string, unknown>,
          stu as unknown as Record<string, unknown>
        ) as unknown as StudentRecord;
        byPhoneRollClass.set(key, merged);
        idRemap.set(stu.id, merged.id);
        removedStudentIds.push(stu.id);
      }
    }
  }

  return {
    students: [...Array.from(byPhoneRollClass.values()), ...finalStudents],
    idRemap,
    removedStudentIds,
  };
}

/**
 * Performs a non-destructive multi-device merge between a local snapshot and a remote cloud snapshot
 * with strict per-collection deduplication:
 * - Students & Teachers: by `id` (and normalized `phone` + `roll` + `class`)
 * - Marks (`results`): by `(studentId + examId + subjectId)`
 * - Attendance: by `(personId + date)`
 * - Notices, Fees, Receipts & Approvals: by unique `id`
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

  const studentDedup = deduplicateStudentsStrict(mergedStudentsRaw, mergedResultsRaw);
  const resultDedup = deduplicateAndCanonicalizeResults(
    mergedResultsRaw,
    studentDedup.students,
    gradeScale,
    studentDedup.idRemap
  );
  for (const id of studentDedup.removedStudentIds) deletedSet.add(id);
  for (const id of resultDedup.removedResultIds) deletedSet.add(id);
  const mergedResults = resultDedup.results;

  const mergedUsersRaw = mergeCollectionRecordsById(
    asList(localSnap.users),
    asList(remoteSnap.users),
    deletedSet,
    preferLocalOnTie
  );
  const mergedStaffRaw = mergeCollectionRecordsById(
    asList(localSnap.staff),
    asList(remoteSnap.staff),
    deletedSet,
    preferLocalOnTie
  );
  const mergedAttendanceRaw = mergeCollectionRecordsById(
    asList(localSnap.attendance),
    asList(remoteSnap.attendance),
    deletedSet,
    preferLocalOnTie
  );

  return {
    settings: mergedSettings,
    users: deduplicateUserRecords(mergedUsersRaw, deletedSet).map(canonicalizeSyncRecordPhoneFields),
    students: (studentDedup.students as unknown as Array<Record<string, unknown>>).map(
      canonicalizeSyncRecordPhoneFields
    ),
    staff: deduplicateStaffRecords(mergedStaffRaw, deletedSet).map(canonicalizeSyncRecordPhoneFields),
    attendance: deduplicateAttendanceRecords(mergedAttendanceRaw, deletedSet, studentDedup.idRemap),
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
    ).map(canonicalizeSyncRecordPhoneFields),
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
    phoneRegistry: deduplicatePhoneRegistryRecords(
      mergeCollectionRecordsById(
        asList(localSnap.phoneRegistry),
        asList(remoteSnap.phoneRegistry),
        deletedSet,
        preferLocalOnTie
      ),
      deletedSet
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

/**
 * Strictly deduplicates a single school snapshot across every collection prior to upload or diffing.
 */
export function deduplicateSchoolSnapshot(
  snap: CloudSnapshotCollections,
  extraDeletedIds: string[] = [],
  gradeScale?: MarkSystemConfig['gradeScale']
): CloudSnapshotCollections {
  return mergeCloudSnapshots(snap, {}, extraDeletedIds, gradeScale, true);
}

function stableRecordSignature(item: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = {};
  const keys = Object.keys(item || {}).sort();
  for (const k of keys) {
    if (k === 'googleDriveLastSyncAt') continue;
    normalized[k] = item[k];
  }
  try {
    return JSON.stringify(normalized);
  } catch {
    return String(item.id || item.uid || '');
  }
}

function countCollectionDiff(
  baseList: Array<Record<string, unknown>> | undefined,
  mergedList: Array<Record<string, unknown>> | undefined,
  keyExtractor?: (item: Record<string, unknown>) => string
): number {
  const baseArr = Array.isArray(baseList) ? baseList : [];
  const mergedArr = Array.isArray(mergedList) ? mergedList : [];
  const getKey =
    keyExtractor ||
    ((item: Record<string, unknown>) => String(item?.id || item?.uid || '').trim());

  const baseMap = new Map<string, string>();
  for (const item of baseArr) {
    const k = getKey(item);
    if (k) baseMap.set(k, stableRecordSignature(item));
  }

  let diffs = 0;
  const mergedKeys = new Set<string>();
  for (const item of mergedArr) {
    const k = getKey(item);
    if (!k) continue;
    mergedKeys.add(k);
    const prevSig = baseMap.get(k);
    if (prevSig === undefined) {
      diffs += 1;
    } else if (prevSig !== stableRecordSignature(item)) {
      diffs += 1;
    }
  }
  for (const k of baseMap.keys()) {
    if (!mergedKeys.has(k)) {
      diffs += 1;
    }
  }
  return diffs;
}

function areSettingsDifferent(
  a: Partial<SchoolSettings> | undefined,
  b: Partial<SchoolSettings> | undefined
): boolean {
  const stripVolatile = (s: Partial<SchoolSettings> | undefined) => {
    const copy = { ...(s || {}) } as Record<string, unknown>;
    delete copy.googleDriveLastSyncAt;
    delete copy.updatedAt;
    delete copy.language;
    return copy;
  };
  try {
    return (
      stableRecordSignature(stripVolatile(a)) !== stableRecordSignature(stripVolatile(b))
    );
  } catch {
    return false;
  }
}

export interface TwoWayDriveSyncDiffResult {
  merged: CloudSnapshotCollections;
  remoteChangesCount: number;
  localChangesCount: number;
  hasRemoteChanges: boolean;
  hasLocalChanges: boolean;
}

/**
 * Computes a strict two-way diff & deduplicated merge between the local state and the remote
 * `ccsc_school_master_data.json` copy in Google Drive:
 * - `hasRemoteChanges`: true ONLY if Google Drive has records/fields newer or absent locally.
 * - `hasLocalChanges`: true ONLY if local state has new/modified records or deletions not yet in Drive.
 */
export function diffAndMergeDriveSnapshots(
  localSnap: CloudSnapshotCollections,
  remoteSnap: CloudSnapshotCollections | null,
  extraDeletedIds: string[] = [],
  gradeScale?: MarkSystemConfig['gradeScale']
): TwoWayDriveSyncDiffResult {
  const combinedDeleted = Array.from(
    new Set<string>([
      ...(extraDeletedIds || []),
      ...(Array.isArray(localSnap.deletedIds) ? localSnap.deletedIds : []),
      ...(Array.isArray(remoteSnap?.deletedIds) ? remoteSnap.deletedIds : []),
    ])
  );

  const dedupedLocal = deduplicateSchoolSnapshot(localSnap, combinedDeleted, gradeScale);

  // If remote file doesn't exist or is empty yet, push local data once to initialize master JSON
  if (!remoteSnap) {
    const localCount =
      (dedupedLocal.students?.length || 0) +
      (dedupedLocal.staff?.length || 0) +
      (dedupedLocal.notices?.length || 0) +
      (dedupedLocal.attendance?.length || 0) +
      (dedupedLocal.results?.length || 0) +
      (dedupedLocal.admissions?.length || 0) +
      (dedupedLocal.fees?.length || 0) +
      (dedupedLocal.adminApprovalRequests?.length || 0);
    return {
      merged: dedupedLocal,
      remoteChangesCount: 0,
      localChangesCount: Math.max(1, localCount),
      hasRemoteChanges: false,
      hasLocalChanges: true,
    };
  }

  const dedupedRemote = deduplicateSchoolSnapshot(remoteSnap, combinedDeleted, gradeScale);
  const merged = mergeCloudSnapshots(dedupedLocal, dedupedRemote, combinedDeleted, gradeScale, true);

  const attendanceKey = (item: Record<string, unknown>) =>
    `${String(item.targetType || 'student').toLowerCase()}|${String(item.targetId || item.personId || item.id || '').toLowerCase()}|${normalizeIsoDateKey(item.date)}`;

  const collections: Array<{
    key: keyof CloudSnapshotCollections;
    keyExtractor?: (item: Record<string, unknown>) => string;
  }> = [
    { key: 'users' },
    { key: 'students' },
    { key: 'staff' },
    { key: 'attendance', keyExtractor: attendanceKey },
    { key: 'notices' },
    { key: 'admissions' },
    { key: 'examRoutines' },
    { key: 'examRoutineSheets' },
    { key: 'examSchedules' },
    { key: 'results' },
    { key: 'fees' },
    { key: 'teacherSalaries' },
    { key: 'schoolExpenses' },
    { key: 'leaves' },
    { key: 'certificates' },
    { key: 'notifications' },
    { key: 'phoneRegistry' },
    { key: 'adminApprovalRequests' },
  ];

  let remoteChangesCount = 0;
  let localChangesCount = 0;

  for (const { key, keyExtractor } of collections) {
    const localArr = dedupedLocal[key] as Array<Record<string, unknown>> | undefined;
    const remoteArr = dedupedRemote[key] as Array<Record<string, unknown>> | undefined;
    const mergedArr = merged[key] as Array<Record<string, unknown>> | undefined;

    remoteChangesCount += countCollectionDiff(localArr, mergedArr, keyExtractor);
    localChangesCount += countCollectionDiff(remoteArr, mergedArr, keyExtractor);
  }

  if (areSettingsDifferent(dedupedLocal.settings, merged.settings)) {
    remoteChangesCount += 1;
  }
  if (areSettingsDifferent(dedupedRemote.settings, merged.settings)) {
    localChangesCount += 1;
  }

  // Also detect if local has newly added explicit deletions not yet recorded in remote
  const remoteDeletedSet = new Set(Array.isArray(remoteSnap.deletedIds) ? remoteSnap.deletedIds : []);
  const newLocalDeletions = (merged.deletedIds || []).filter((id) => !remoteDeletedSet.has(id)).length;
  if (newLocalDeletions > 0) {
    localChangesCount += newLocalDeletions;
  }

  return {
    merged,
    remoteChangesCount,
    localChangesCount,
    hasRemoteChanges: remoteChangesCount > 0,
    hasLocalChanges: localChangesCount > 0,
  };
}
