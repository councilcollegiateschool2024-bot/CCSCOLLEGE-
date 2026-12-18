import {
  ACADEMIC_CERTIFICATE_TYPES,
  NID_CATEGORY_TYPES,
  STAFF_DOCUMENT_TYPES,
  STUDENT_DOCUMENT_TYPES,
  type AttendanceRecord,
  type ExamResultRecord,
  type LeaveRecord,
  type NoticeRecord,
  type SchoolSettings,
  type StaffMember,
  type StudentRecord,
  type UploadedDocumentFile,
  type UserProfile,
} from '../types';
import { isSamePhone } from './phone';

export interface PersonAttendanceStats {
  totalDays: number;
  present: number; // Includes Right-Time + Late (school standard)
  rightTime: number;
  late: number;
  absent: number;
  leave: number;
  presentPercent: number;
  punctualityPercent: number;
}

export type TeacherPerformanceTier = 'professional' | 'good' | 'normal';

export interface TeacherPerformanceEvaluation {
  tier: TeacherPerformanceTier;
  /** Exact bracketed title required beside teacher's name */
  bracketTitle: '(Professional Teacher)' | '(Good Teacher)' | '(Normal Teacher)';
  titleEn: 'Professional Teacher' | 'Good Teacher' | 'Normal Teacher';
  titleBn: string;
  score: number; // 0 - 100
  attendanceScore: number; // max 55
  workScore: number; // max 45
  attendanceStats: PersonAttendanceStats;
  workMetrics: {
    studentAttendanceDays: number;
    markEntriesCount: number;
    noticesPublished: number;
    profileCompletenessPercent: number;
    isClassTeacher: boolean;
  };
}

export interface LabeledDocumentItem {
  doc: UploadedDocumentFile;
  labelEn: string;
  labelBn: string;
  group: 'nid' | 'academic' | 'training';
}

/**
 * Computes overall attendance counts & Present Percentage for any student or teacher/staff member.
 * Late arrivals are counted inside Total Present AND tracked separately as Late.
 */
export function computePersonAttendanceStats(
  attendance: AttendanceRecord[],
  leaves: LeaveRecord[],
  targetType: 'student' | 'staff',
  targetIds: string[]
): PersonAttendanceStats {
  const idSet = new Set(targetIds.filter(Boolean));
  if (idSet.size === 0) {
    return {
      totalDays: 0,
      present: 0,
      rightTime: 0,
      late: 0,
      absent: 0,
      leave: 0,
      presentPercent: 0,
      punctualityPercent: 0,
    };
  }

  // Deduplicate by date (latest status per date if multiple IDs match)
  const byDate = new Map<string, AttendanceRecord>();
  for (const rec of attendance) {
    if (rec.targetType !== targetType) continue;
    if (!idSet.has(rec.targetId)) continue;
    const prev = byDate.get(rec.date);
    if (!prev) {
      byDate.set(rec.date, rec);
    } else {
      // Prefer explicit in-time / present / late over absent
      const rank = (s: AttendanceRecord['status']) =>
        s === 'present' ? 4 : s === 'late' ? 3 : s === 'leave' ? 2 : 1;
      if (rank(rec.status) >= rank(prev.status)) {
        byDate.set(rec.date, rec);
      }
    }
  }

  let rightTime = 0;
  let late = 0;
  let absent = 0;
  let leave = 0;

  for (const rec of byDate.values()) {
    if (rec.status === 'present') rightTime += 1;
    else if (rec.status === 'late') late += 1;
    else if (rec.status === 'absent') absent += 1;
    else if (rec.status === 'leave') leave += 1;
  }

  // Include approved leave days that don't already have an attendance record on those dates
  if (targetType === 'staff') {
    const leaveDates = new Set<string>();
    for (const lv of leaves) {
      if (lv.status !== 'approved') continue;
      if (!idSet.has(lv.applicantId)) continue;
      const start = new Date(`${lv.startDate}T00:00:00`);
      const end = new Date(`${lv.endDate || lv.startDate}T00:00:00`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
      const cursor = new Date(start);
      let guard = 0;
      while (cursor <= end && guard < 60) {
        const y = cursor.getFullYear();
        const m = String(cursor.getMonth() + 1).padStart(2, '0');
        const d = String(cursor.getDate()).padStart(2, '0');
        const iso = `${y}-${m}-${d}`;
        if (!byDate.has(iso)) {
          leaveDates.add(iso);
        }
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
    }
    leave += leaveDates.size;
  }

  const present = rightTime + late;
  const totalDays = present + absent + leave;
  const presentPercent = totalDays > 0 ? Math.round((present / totalDays) * 100) : 0;
  const punctualityPercent = present > 0 ? Math.round((rightTime / present) * 100) : 0;

  return {
    totalDays,
    present,
    rightTime,
    late,
    absent,
    leave,
    presentPercent,
    punctualityPercent,
  };
}

/**
 * Checks whether a role qualifies for the automated Teacher Performance Title
 * (Teachers and Assistant Headteachers).
 */
export function isEvaluatedTeacherRole(role?: string): boolean {
  return role === 'teacher' || role === 'assistant_headteacher';
}

/**
 * Automatically evaluates a Teacher or Assistant Headteacher's performance based on:
 * 1. Attendance Present Percentage & Punctuality (Right-Time vs Late) — up to 55 pts
 * 2. Regular App Work Updates (student attendance submissions, exam mark entries,
 *    notices published, profile & document completeness) — up to 45 pts
 *
 * Returns exact bracketed title:
 * - (Professional Teacher) — score >= 75 (and strong attendance when recorded)
 * - (Good Teacher)         — score >= 45
 * - (Normal Teacher)       — score < 45
 */
export function evaluateTeacherPerformance(params: {
  staffMember?: StaffMember | null;
  linkedUser?: UserProfile | null;
  attendance: AttendanceRecord[];
  leaves: LeaveRecord[];
  results: ExamResultRecord[];
  notices: NoticeRecord[];
  settings: SchoolSettings;
}): TeacherPerformanceEvaluation | null {
  const { staffMember, linkedUser, attendance, leaves, results, notices, settings } = params;
  const roleType = staffMember?.roleType || linkedUser?.role;
  if (!isEvaluatedTeacherRole(roleType)) return null;

  const actorIds = Array.from(
    new Set([staffMember?.id, linkedUser?.uid, linkedUser?.id].filter(Boolean) as string[])
  );
  const fullNameLower = (staffMember?.fullName || linkedUser?.fullName || '').trim().toLowerCase();

  // 1. Attendance & Punctuality (max 55 points)
  const attendanceStats = computePersonAttendanceStats(attendance, leaves, 'staff', actorIds);
  let attendanceScore = 0;
  if (attendanceStats.totalDays > 0) {
    const presentPts = (attendanceStats.presentPercent / 100) * 35;
    const punctualityPts = (attendanceStats.punctualityPercent / 100) * 20;
    attendanceScore = Math.round(presentPts + punctualityPts);
  } else {
    // Neutral starter attendance baseline if no attendance logs exist yet
    attendanceScore = 0;
  }

  // 2. App Work Updates (max 45 points)
  // 2a. Student Attendance Submissions (distinct dates marked by this teacher) — max 15 pts
  const studentAttendanceDates = new Set<string>();
  for (const a of attendance) {
    if (a.targetType === 'student' && actorIds.includes(a.markedBy)) {
      studentAttendanceDates.add(a.date);
    }
  }
  const studentAttendanceDays = studentAttendanceDates.size;
  const studentAttPts = Math.min(15, studentAttendanceDays * 3);

  // 2b. Exam Mark Entries / Assigned Class Result Maintenance — max 12 pts
  const assignedClassTeacherClasses: string[] = [];
  if (settings.classTeachers) {
    for (const [cls, ct] of Object.entries(settings.classTeachers)) {
      if (
        (staffMember?.id && ct.staffId === staffMember.id) ||
        (linkedUser?.uid && ct.userId === linkedUser.uid)
      ) {
        assignedClassTeacherClasses.push(cls);
      }
    }
  }
  const isClassTeacher = assignedClassTeacherClasses.length > 0;
  const teacherClasses = new Set<string>([
    ...(staffMember?.assignedClasses || []),
    ...(linkedUser?.assignedClasses || []),
    ...assignedClassTeacherClasses,
  ]);
  let markEntriesCount = 0;
  for (const r of results) {
    if (
      (r.enteredBy && actorIds.includes(r.enteredBy)) ||
      (teacherClasses.size > 0 && teacherClasses.has(r.className))
    ) {
      markEntriesCount += 1;
    }
  }
  const markEntryPts = Math.min(12, markEntriesCount * 2);

  // 2c. Notices Published — max 8 pts
  let noticesPublished = 0;
  for (const n of notices) {
    if (
      actorIds.includes(n.authorId) ||
      (n.authorName && fullNameLower && n.authorName.toLowerCase() === fullNameLower)
    ) {
      noticesPublished += 1;
    }
  }
  const noticesPts = Math.min(8, noticesPublished * 4);

  // 2d. Profile & Document Completeness — max 10 pts
  const checks = [
    Boolean(staffMember?.avatarUrl || linkedUser?.avatarUrl),
    Boolean(staffMember?.fullNameBn || linkedUser?.fullNameBn),
    Boolean(staffMember?.qualification || linkedUser?.qualification),
    Boolean(
      staffMember?.presentAddress?.district ||
        linkedUser?.presentAddress?.district ||
        staffMember?.address
    ),
    Boolean(staffMember?.signatureDataUrl || linkedUser?.signatureDataUrl),
    Boolean(
      (staffMember?.nidDocuments?.length || 0) > 0 ||
        (linkedUser?.nidDocuments?.length || 0) > 0 ||
        staffMember?.identityDoc ||
        linkedUser?.identityDoc
    ),
    Boolean(
      (staffMember?.academicCertificates?.length || 0) > 0 ||
        (linkedUser?.academicCertificates?.length || 0) > 0
    ),
  ];
  const completedCount = checks.filter(Boolean).length;
  const profileCompletenessPercent = Math.round((completedCount / checks.length) * 100);
  const profilePts = Math.round((completedCount / checks.length) * 10);

  const workScore = Math.min(45, studentAttPts + markEntryPts + noticesPts + profilePts);
  const score = Math.min(100, attendanceScore + workScore);

  let tier: TeacherPerformanceTier = 'normal';
  if (
    score >= 75 &&
    attendanceStats.totalDays > 0 &&
    attendanceStats.presentPercent >= 80
  ) {
    tier = 'professional';
  } else if (score >= 45 || (attendanceStats.totalDays > 0 && attendanceStats.presentPercent >= 70 && workScore >= 12)) {
    tier = 'good';
  } else {
    tier = 'normal';
  }

  const bracketTitle =
    tier === 'professional'
      ? '(Professional Teacher)'
      : tier === 'good'
        ? '(Good Teacher)'
        : '(Normal Teacher)';

  const titleEn =
    tier === 'professional'
      ? 'Professional Teacher'
      : tier === 'good'
        ? 'Good Teacher'
        : 'Normal Teacher';

  const titleBn =
    tier === 'professional'
      ? 'প্রফেশনাল শিক্ষক'
      : tier === 'good'
        ? 'ভালো শিক্ষক'
        : 'সাধারণ শিক্ষক';

  return {
    tier,
    bracketTitle,
    titleEn,
    titleBn,
    score,
    attendanceScore,
    workScore,
    attendanceStats,
    workMetrics: {
      studentAttendanceDays,
      markEntriesCount,
      noticesPublished,
      profileCompletenessPercent,
      isClassTeacher,
    },
  };
}

/**
 * Returns the badge CSS classes for a Teacher Performance Tier.
 */
export function getPerformanceTierBadgeClass(tier: TeacherPerformanceTier): string {
  if (tier === 'professional') {
    return 'text-emerald-700 bg-emerald-50 border border-emerald-200';
  }
  if (tier === 'good') {
    return 'text-[#1877F2] bg-[#E7F3FF] border border-blue-200';
  }
  return 'text-slate-600 bg-slate-100 border border-slate-200';
}

export function resolveNidCategoryLabel(
  category?: string,
  fallbackLabel?: string
): { labelEn: string; labelBn: string } {
  const match =
    STUDENT_DOCUMENT_TYPES.find((c) => c.value === category) ||
    STAFF_DOCUMENT_TYPES.find((c) => c.value === category) ||
    NID_CATEGORY_TYPES.find((c) => c.value === category) ||
    ACADEMIC_CERTIFICATE_TYPES.find((c) => c.value === category);
  if (match) return { labelEn: match.labelEn, labelBn: match.labelBn };
  if (fallbackLabel) return { labelEn: fallbackLabel, labelBn: fallbackLabel };
  return { labelEn: 'NID / Identity Document', labelBn: 'এনআইডি / পরিচয়পত্র' };
}

export function resolveAcademicCategoryLabel(
  category?: string,
  fallbackLabel?: string
): { labelEn: string; labelBn: string } {
  const match =
    STAFF_DOCUMENT_TYPES.find((c) => c.value === category) ||
    ACADEMIC_CERTIFICATE_TYPES.find((c) => c.value === category);
  if (match) return { labelEn: match.labelEn, labelBn: match.labelBn };
  if (fallbackLabel) return { labelEn: fallbackLabel, labelBn: fallbackLabel };
  return { labelEn: 'Other Education-Related Certificate', labelBn: 'অন্যান্য শিক্ষা সংক্রান্ত সনদ' };
}

/**
 * Merges categorized `nidDocuments` with legacy `identityDoc`, `fatherNidDoc`, and `motherNidDoc`
 * without duplicates, preserving backward compatibility for all historical records.
 */
export function collectPersonNidDocuments(source: {
  nidDocuments?: UploadedDocumentFile[];
  identityDocType?: 'nid' | 'birth_certificate';
  identityDoc?: UploadedDocumentFile | null;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
}): LabeledDocumentItem[] {
  const seenIds = new Set<string>();
  const items: LabeledDocumentItem[] = [];

  for (const doc of source.nidDocuments || []) {
    if (!doc || !doc.dataUrl || seenIds.has(doc.id)) continue;
    seenIds.add(doc.id);
    const labels = resolveNidCategoryLabel(doc.category, doc.categoryLabel);
    items.push({ doc, ...labels, group: 'nid' });
  }

  if (source.identityDoc && source.identityDoc.dataUrl && !seenIds.has(source.identityDoc.id)) {
    seenIds.add(source.identityDoc.id);
    const cat =
      source.identityDoc.category ||
      (source.identityDocType === 'birth_certificate' ? 'birth_certificate' : 'nid');
    const labels = resolveNidCategoryLabel(cat, source.identityDoc.categoryLabel);
    items.push({ doc: source.identityDoc, ...labels, group: 'nid' });
  }

  if (source.fatherNidDoc && source.fatherNidDoc.dataUrl && !seenIds.has(source.fatherNidDoc.id)) {
    seenIds.add(source.fatherNidDoc.id);
    const labels = resolveNidCategoryLabel(
      source.fatherNidDoc.category || 'father_nid',
      source.fatherNidDoc.categoryLabel
    );
    items.push({ doc: source.fatherNidDoc, ...labels, group: 'nid' });
  }

  if (source.motherNidDoc && source.motherNidDoc.dataUrl && !seenIds.has(source.motherNidDoc.id)) {
    seenIds.add(source.motherNidDoc.id);
    const labels = resolveNidCategoryLabel(
      source.motherNidDoc.category || 'mother_nid',
      source.motherNidDoc.categoryLabel
    );
    items.push({ doc: source.motherNidDoc, ...labels, group: 'nid' });
  }

  return items;
}

/**
 * Merges categorized `academicCertificates` and `trainingCertificates` without duplicates.
 */
export function collectPersonAcademicCertificates(source: {
  academicCertificates?: UploadedDocumentFile[];
  trainingCertificates?: UploadedDocumentFile[];
}): LabeledDocumentItem[] {
  const seenIds = new Set<string>();
  const items: LabeledDocumentItem[] = [];

  for (const doc of source.academicCertificates || []) {
    if (!doc || !doc.dataUrl || seenIds.has(doc.id)) continue;
    seenIds.add(doc.id);
    const labels = resolveAcademicCategoryLabel(doc.category || 'academic_certificate', doc.categoryLabel);
    items.push({ doc, ...labels, group: 'academic' });
  }

  for (const doc of source.trainingCertificates || []) {
    if (!doc || !doc.dataUrl || seenIds.has(doc.id)) continue;
    seenIds.add(doc.id);
    const labels = resolveAcademicCategoryLabel(
      doc.category || 'training_certificate',
      doc.categoryLabel || 'Training Certificate'
    );
    items.push({ doc, ...labels, group: 'training' });
  }

  return items;
}

/**
 * Finds the linked UserProfile for a StaffMember (by uid/id or normalized phone/email).
 */
export function findLinkedUserForStaff(
  staffMember: StaffMember,
  users: UserProfile[]
): UserProfile | null {
  return (
    users.find(
      (u) =>
        u.uid === staffMember.id ||
        u.id === staffMember.id ||
        (staffMember.normalizedPhone &&
          u.normalizedPhone &&
          isSamePhone(u.normalizedPhone, staffMember.normalizedPhone)) ||
        (staffMember.email && u.email && u.email.toLowerCase() === staffMember.email.toLowerCase())
    ) || null
  );
}

/**
 * Finds the linked StaffMember for a UserProfile.
 */
export function findLinkedStaffForUser(
  user: UserProfile,
  staff: StaffMember[]
): StaffMember | null {
  return (
    staff.find(
      (m) =>
        m.id === user.uid ||
        m.id === user.id ||
        (user.normalizedPhone && m.normalizedPhone && isSamePhone(m.normalizedPhone, user.normalizedPhone)) ||
        (user.email && m.email && m.email.toLowerCase() === user.email.toLowerCase())
    ) || null
  );
}

/**
 * Finds linked UserProfile for a StudentRecord.
 */
export function findLinkedUserForStudent(
  student: StudentRecord,
  users: UserProfile[]
): UserProfile | null {
  const safeUid = `usr_stu_${String(student.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
  const exactById = users.find(
    (u) =>
      u.role === 'student' &&
      (u.linkedStudentId === student.id || u.uid === safeUid || u.id === safeUid)
  );
  if (exactById) return exactById;

  const studentName = String(student.fullName || '').trim().toLowerCase();
  const samePhoneUsers = student.normalizedPhone
    ? users.filter(
        (u) =>
          u.role === 'student' &&
          (!u.linkedStudentId || u.linkedStudentId === student.id) &&
          (!u.uid.startsWith('usr_stu_') || u.uid === safeUid) &&
          u.normalizedPhone &&
          isSamePhone(u.normalizedPhone, student.normalizedPhone)
      )
    : [];

  if (samePhoneUsers.length > 0) {
    const byName = samePhoneUsers.find(
      (u) => String(u.fullName || '').trim().toLowerCase() === studentName
    );
    if (byName) return byName;
    const byClassRoll = samePhoneUsers.find(
      (u) =>
        u.studentClass &&
        u.studentRoll &&
        u.studentClass.toLowerCase() === student.className.toLowerCase() &&
        String(u.studentRoll).trim().toLowerCase() === String(student.rollNumber).trim().toLowerCase()
    );
    if (byClassRoll) return byClassRoll;
    if (samePhoneUsers.length === 1 && !samePhoneUsers[0].linkedStudentId && !samePhoneUsers[0].uid.startsWith('usr_stu_')) {
      return samePhoneUsers[0];
    }
  }

  return (
    users.find(
      (u) =>
        u.role === 'student' &&
        u.studentClass === student.className &&
        u.studentRoll === student.rollNumber &&
        (!studentName || String(u.fullName || '').trim().toLowerCase() === studentName)
    ) || null
  );
}
