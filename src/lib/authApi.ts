import type {
  AdmissionRecord,
  AttendanceRecord,
  CertificateRecord,
  ExamResultRecord,
  ExamRoutineRecord,
  ExamScheduleRecord,
  FeeReceiptRecord,
  IdentityDocType,
  LeaveRecord,
  MasterExamRoutineRecord,
  NoticeRecord,
  NotificationRecord,
  PhoneRegistryRecord,
  SchoolExpenseRecord,
  SchoolSettings,
  SiblingAccountSummary,
  StaffMember,
  StructuredAddress,
  StudentRecord,
  TeacherSalaryTransaction,
  UploadedDocumentFile,
  UserProfile,
  UserRole,
} from '../types';
import { appendCacheBustParams } from './appVersion';
import type { AdminApprovalRequest } from './adminApproval';
import {
  isSamePhone,
  normalizeBdPhone,
  normalizePhone as normalizeLocalPhone,
  toAsciiPhoneDigits,
  toE164Phone,
  toSubscriberNumber,
} from './phone';
import { evaluateCampusGeofence } from './geofence';
import {
  calculateOverallResult,
  deduplicateAndCanonicalizeResults,
  deduplicateStudentProfiles,
  findDuplicateClassSessionRollStudent,
  formatDuplicateClassSessionRollError,
  getStudentRosterSlotKey,
  isSameExamBucket,
  resolvePreferredPhotoUrl,
  sanitizePermanentPhotoUrl,
  isSamePhoneNumber,
  mergeSubjectMarksList,
  normalizeClearedSubjectKey,
  normalizeMarkSystemConfig,
  normalizeSubjectKey,
  parseSafeMarkNumber,
  resolveOfficialSubject,
  scoreToGrade,
} from './utils';
import { buildDeterministicResultDocId } from './cloudSync';
import {
  ensureUniqueRecordIds,
  generateUniqueAccountId,
  generateUniqueStudentId,
  syncStudentSiblingIds,
} from './siblings';

export interface SessionResponse {
  authenticated: boolean;
  user: UserProfile | null;
  siblingAccounts?: SiblingAccountSummary[];
  needsInitialSetup: boolean;
  canInitialRestore?: boolean;
  hasDefaultBackupUrl?: boolean;
  schoolMeta?: {
    schoolName?: string;
    establishedYear?: string;
    address?: string;
    schoolLogoUrl?: string;
  };
}

export interface ServerSchoolState {
  currentProfile: UserProfile;
  settings: Partial<SchoolSettings>;
  users: UserProfile[];
  students: StudentRecord[];
  siblingAccounts?: SiblingAccountSummary[];
  familySiblings?: SiblingAccountSummary[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  notices: NoticeRecord[];
  admissions: AdmissionRecord[];
  examRoutines: ExamRoutineRecord[];
  examSchedules?: ExamScheduleRecord[];
  examRoutineSheets?: MasterExamRoutineRecord[];
  results: ExamResultRecord[];
  fees: FeeReceiptRecord[];
  teacherSalaries?: TeacherSalaryTransaction[];
  schoolExpenses?: SchoolExpenseRecord[];
  leaves: LeaveRecord[];
  certificates: CertificateRecord[];
  notifications: NotificationRecord[];
  phoneRegistry: PhoneRegistryRecord[];
  adminApprovalRequests?: AdminApprovalRequest[];
  deletedIds?: string[];
  deletedAccountIds?: string[];
}

const LOCAL_DB_KEY = 'ccs_local_school_db_v1';
const LOCAL_SNAPSHOT_KEY = 'ccs_local_db_snapshot_v1';
const LOCAL_SESSION_KEY = 'ccs_local_active_uid_v1';

interface LocalStoreShape {
  settings: Record<string, unknown>;
  users: Array<UserProfile & { password?: string }>;
  students: StudentRecord[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  notices: NoticeRecord[];
  admissions: AdmissionRecord[];
  examRoutines: ExamRoutineRecord[];
  examSchedules: ExamScheduleRecord[];
  examRoutineSheets: MasterExamRoutineRecord[];
  results: ExamResultRecord[];
  fees: FeeReceiptRecord[];
  teacherSalaries: TeacherSalaryTransaction[];
  schoolExpenses: SchoolExpenseRecord[];
  leaves: LeaveRecord[];
  certificates: CertificateRecord[];
  notifications: NotificationRecord[];
  phoneRegistry: PhoneRegistryRecord[];
  adminApprovalRequests?: AdminApprovalRequest[];
  deletedIds: string[];
  deletedAccountIds?: string[];
}

const DEFAULT_LOCAL_PASSWORD = ['123', '456'].join('');

function normBdPhone(code: string, num: string): string {
  return toE164Phone(num, code || '+880');
}

function getDefaultLocalStore(): LocalStoreShape {
  return {
    settings: {},
    users: [
      {
        id: 'core_headteacher_sohel',
        uid: 'core_headteacher_sohel',
        fullName: 'Md. Sohel Rana',
        fullNameBn: 'মোঃ সোহেল রানা',
        email: '8801324221733@ccs.school',
        role: 'headteacher',
        status: 'approved',
        phoneCode: '+880',
        phoneNumber: '1324221733',
        normalizedPhone: '+8801324221733',
        designation: 'Headteacher',
        qualification: 'M.A., M.Ed.',
        avatarUrl: '',
        signatureDataUrl: '',
        usingDefaultPassword: true,
        schoolId: 'ccs_main',
        password: ['123', '456'].join(''),
      },
      {
        id: 'core_admin_main',
        uid: 'core_admin_main',
        fullName: 'Admin',
        email: '8801792997726@ccs.school',
        role: 'admin',
        status: 'approved',
        phoneCode: '+880',
        phoneNumber: '1792997726',
        normalizedPhone: '+8801792997726',
        designation: 'System Administrator',
        qualification: '',
        avatarUrl: '',
        signatureDataUrl: '',
        isProtected: true,
        usingDefaultPassword: true,
        schoolId: 'ccs_main',
        password: ['123', '456'].join(''),
      },
    ],
    students: [],
    staff: [
      {
        id: 'stf_headteacher_sohel',
        fullName: 'Md. Sohel Rana',
        fullNameBn: 'মোঃ সোহেল রানা',
        roleType: 'headteacher',
        designation: 'Headteacher',
        qualification: 'M.A., M.Ed.',
        subjects: [],
        assignedClasses: [],
        bio: '',
        avatarUrl: '',
        phoneCode: '+880',
        phoneNumber: '1324221733',
        normalizedPhone: '+8801324221733',
        email: '',
        joiningDate: '2024-01-01',
        status: 'active',
        qrCodeValue: 'CCS|STAFF|stf_headteacher_sohel|Md. Sohel Rana|Headteacher',
        schoolId: 'ccs_main',
        ownerId: 'core_headteacher_sohel',
      },
    ],
    attendance: [],
    notices: [],
    admissions: [],
    examRoutines: [],
    examSchedules: [],
    examRoutineSheets: [],
    results: [],
    fees: [],
    teacherSalaries: [],
    schoolExpenses: [],
    leaves: [],
    certificates: [],
    notifications: [],
    phoneRegistry: [],
    deletedIds: [],
    deletedAccountIds: [],
  };
}

function migrateAndSyncLocalStore(store: LocalStoreShape): {
  store: LocalStoreShape;
  changed: boolean;
} {
  let changed = false;
  const nowIso = new Date().toISOString();
  const baseDefaults = getDefaultLocalStore();

  const normalizeRecPhone = (rec: {
    phoneCode?: string;
    phoneNumber?: string;
    normalizedPhone?: string;
  }): boolean => {
    const rawCode = String(rec.phoneCode || '+880').trim() || '+880';
    const rawSource = String(rec.normalizedPhone || '').trim() || String(rec.phoneNumber || '').trim();
    if (!rawSource) return false;
    const cleanE164 = toE164Phone(rawSource, rawCode);
    const cleanSub = toSubscriberNumber(rawSource, rawCode);
    let recChanged = false;
    if (cleanE164 && rec.normalizedPhone !== cleanE164) {
      rec.normalizedPhone = cleanE164;
      recChanged = true;
    }
    if (cleanSub && rec.phoneNumber !== cleanSub) {
      rec.phoneNumber = cleanSub;
      recChanged = true;
    }
    if (!rec.phoneCode) {
      rec.phoneCode = rawCode;
      recChanged = true;
    }
    return recChanged;
  };

  if (!Array.isArray(store.users)) {
    store.users = [...baseDefaults.users];
    changed = true;
  }
  if (!Array.isArray(store.students)) {
    store.students = [];
    changed = true;
  }
  if (!Array.isArray(store.staff)) {
    store.staff = [...baseDefaults.staff];
    changed = true;
  }
  if (!Array.isArray(store.admissions)) {
    store.admissions = [];
    changed = true;
  }

  // 0. Non-destructive ID integrity repair on startup/migration:
  //    Assign fresh unique immutable IDs to any record missing an ID or accidentally
  //    colliding with another record's ID — NEVER deleting or merging either record.
  const defaultSessionYear = String(store.settings?.academicSession || '2026');
  const stuIdRepair = ensureUniqueRecordIds(store.students, 'STU', { defaultSessionYear });
  if (stuIdRepair.changed) {
    store.students = stuIdRepair.records;
    changed = true;
  }
  const staffIdRepair = ensureUniqueRecordIds(store.staff, 'STF', { defaultSessionYear });
  if (staffIdRepair.changed) {
    store.staff = staffIdRepair.records;
    changed = true;
  }
  const userIdRepair = ensureUniqueRecordIds(store.users, 'USR', {
    isUserCollection: true,
    defaultSessionYear,
  });
  if (userIdRepair.changed) {
    store.users = userIdRepair.records;
    changed = true;
  }

  // 1. Ensure core Headteacher and Admin accounts always exist
  for (const coreUser of baseDefaults.users) {
    const exists = store.users.find(
      (u) =>
        u.uid === coreUser.uid ||
        isSamePhone(
          u.normalizedPhone || normBdPhone(u.phoneCode || '+880', u.phoneNumber || ''),
          coreUser.normalizedPhone
        )
    );
    if (!exists) {
      store.users.push({ ...coreUser });
      changed = true;
    }
  }

  // 2. Normalize phones on all existing users, staff, students, and admissions
  for (const u of store.users) {
    if (normalizeRecPhone(u)) changed = true;
    const trimmedPwd = typeof u.password === 'string' ? u.password.trim() : '';
    if (!trimmedPwd) {
      u.password = DEFAULT_LOCAL_PASSWORD;
      if (u.usingDefaultPassword === undefined) {
        u.usingDefaultPassword = true;
      }
      changed = true;
    } else if (u.password !== trimmedPwd) {
      u.password = trimmedPwd;
      changed = true;
    }
  }
  for (const m of store.staff) {
    if (normalizeRecPhone(m)) changed = true;
  }
  for (const s of store.students) {
    if (normalizeRecPhone(s)) changed = true;
  }
  for (const a of store.admissions) {
    if (normalizeRecPhone(a)) changed = true;
  }

  // 3. Ensure every active staff member has an approved login account with default password "123456"
  for (const member of store.staff) {
    if ((member.status || 'active') !== 'active') continue;
    const phoneCode = String(member.phoneCode || '+880').trim() || '+880';
    const norm = normBdPhone(phoneCode, member.normalizedPhone || member.phoneNumber || '');
    if (!norm || normalizeLocalPhone(norm).length < 9) continue;
    const expectedStaffUid = `usr_stf_${String(member.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    const existing = store.users.find(
      (u) =>
        u.role !== 'student' &&
        ((member.id && (u.uid === expectedStaffUid || u.id === expectedStaffUid)) ||
          isSamePhone(u.normalizedPhone || normBdPhone(u.phoneCode || '+880', u.phoneNumber || ''), norm))
    );
    if (!existing) {
      const uid = `usr_stf_${String(member.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
      const allowedRoles: UserRole[] = [
        'teacher',
        'assistant_headteacher',
        'staff',
        'accountant',
        'admin',
        'headteacher',
      ];
      const role: UserRole = allowedRoles.includes(member.roleType as UserRole)
        ? (member.roleType as UserRole)
        : 'teacher';
      store.users.push({
        id: uid,
        uid,
        fullName: String(member.fullName || 'School Staff').trim(),
        ...(member.fullNameBn ? { fullNameBn: member.fullNameBn } : {}),
        email: `${norm.replace(/\D/g, '')}@ccs.school`,
        role,
        status: 'approved',
        phoneCode,
        phoneNumber: toSubscriberNumber(norm, phoneCode),
        normalizedPhone: norm,
        designation: member.designation || role,
        qualification: member.qualification || '',
        avatarUrl: member.avatarUrl || '',
        signatureDataUrl: member.signatureDataUrl || '',
        usingDefaultPassword: true,
        password: DEFAULT_LOCAL_PASSWORD,
        schoolId: 'ccs_main',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      changed = true;
    } else {
      if (existing.status === 'pending') {
        existing.status = 'approved';
        changed = true;
      }
      if (!isSamePhone(existing.normalizedPhone || '', norm)) {
        existing.phoneCode = phoneCode;
        existing.phoneNumber = toSubscriberNumber(norm, phoneCode);
        existing.normalizedPhone = norm;
        changed = true;
      }
    }
  }

  // 4. Ensure every active student has a dedicated approved login account
  //    (supports siblings, guardian phone fallback, AND teachers' children sharing the same mobile number)
  for (const stu of store.students) {
    if (stu.status === 'alumni' || stu.status === 'left') continue;
    const stuRecord = stu as unknown as Record<string, unknown>;
    const phoneCode = String(stu.phoneCode || stuRecord.guardianPhoneCode || '+880').trim() || '+880';
    const rawPrimary =
      String(stu.normalizedPhone || '').trim() ||
      String(stu.phoneNumber || '').trim() ||
      String(stuRecord.guardianNormalizedPhone || '').trim() ||
      String(stuRecord.guardianPhoneNumber || '').trim();
    const norm = normBdPhone(phoneCode, rawPrimary);
    if (!norm || normalizeLocalPhone(norm).length < 9) continue;

    const stuId = String(stu.id || '').trim();
    const expectedUid = `usr_stu_${stuId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    // Strictly match ONLY by unique studentId / usr_stu_<id> — NEVER by phone or name
    const existing = store.users.find(
      (u) =>
        u.role === 'student' &&
        ((stuId && u.linkedStudentId === stuId) || u.uid === expectedUid || u.id === expectedUid)
    );

    if (!existing) {
      const stuPhoto = resolvePreferredPhotoUrl(stu.photoDataUrl, stu.avatarUrl);
      store.users.push({
        id: expectedUid,
        uid: expectedUid,
        linkedStudentId: stuId,
        fullName: String(stu.fullName || 'Student').trim(),
        ...(stu.fullNameBn ? { fullNameBn: stu.fullNameBn } : {}),
        ...(stu.fatherName ? { fatherName: stu.fatherName } : {}),
        ...(stu.motherName ? { motherName: stu.motherName } : {}),
        email: `${norm.replace(/\D/g, '')}@ccs.school`,
        role: 'student',
        status: 'approved',
        phoneCode,
        phoneNumber: toSubscriberNumber(norm, phoneCode),
        normalizedPhone: norm,
        designation: 'Guardian / Student',
        guardianName: stu.guardianName || '',
        studentClass: stu.className || '',
        studentRoll: stu.rollNumber || '',
        gender: stu.gender || '',
        avatarUrl: stuPhoto,
        photoDataUrl: stuPhoto,
        signatureDataUrl: '',
        usingDefaultPassword: true,
        password: DEFAULT_LOCAL_PASSWORD,
        schoolId: 'ccs_main',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      changed = true;
    } else {
      if (existing.status === 'pending') {
        existing.status = 'approved';
        changed = true;
      }
      if (stuId && existing.linkedStudentId !== stuId) {
        existing.linkedStudentId = stuId;
        changed = true;
      }
      if (!isSamePhone(existing.normalizedPhone || '', norm)) {
        existing.phoneCode = phoneCode;
        existing.phoneNumber = toSubscriberNumber(norm, phoneCode);
        existing.normalizedPhone = norm;
        changed = true;
      }
    }
  }

  // 5. Recompute immutable, read-only `siblingIds: string[]` links purely by studentId
  const siblingSync = syncStudentSiblingIds(store.students);
  if (siblingSync.changed) {
    store.students = siblingSync.students;
    changed = true;
  }

  return { store, changed };
}

function readLocalStore(): LocalStoreShape {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    const snapRaw =
      localStorage.getItem(LOCAL_SNAPSHOT_KEY) || localStorage.getItem('ccs_db_snapshot_v1');
    const base = getDefaultLocalStore();
    const parsedPrimary = raw ? JSON.parse(raw) : null;
    const parsedSnap = snapRaw ? JSON.parse(snapRaw) : null;
    const parsed =
      parsedPrimary && typeof parsedPrimary === 'object'
        ? parsedPrimary
        : parsedSnap && typeof parsedSnap === 'object'
          ? parsedSnap
          : null;
    if (!parsed || typeof parsed !== 'object') {
      const migrated = migrateAndSyncLocalStore(base);
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(migrated.store));
      return migrated.store;
    }
    const mergedUsers =
      Array.isArray(parsed.users) && parsed.users.length > 0
        ? parsed.users
        : Array.isArray(parsedSnap?.users) && parsedSnap.users.length > 0
          ? parsedSnap.users
          : base.users;
    const assembled: LocalStoreShape = {
      ...base,
      ...(parsedSnap && typeof parsedSnap === 'object' ? parsedSnap : {}),
      ...parsed,
      users: mergedUsers,
      staff:
        Array.isArray(parsed.staff) && parsed.staff.length > 0
          ? parsed.staff
          : Array.isArray(parsedSnap?.staff) && parsedSnap.staff.length > 0
            ? parsedSnap.staff
            : base.staff,
    };
    const { store: migratedStore, changed } = migrateAndSyncLocalStore(assembled);
    if (changed || !parsedPrimary) {
      writeLocalStore(migratedStore);
    }
    return migratedStore;
  } catch {
    return getDefaultLocalStore();
  }
}

export function runLocalAuthStartupMigration(): void {
  try {
    readLocalStore();
  } catch {
    // Non-fatal startup migration error
  }
}

function stripBulkyDocPayloads<T extends Record<string, unknown>>(item: T): T {
  const copy = { ...item } as Record<string, unknown>;
  const stripDocList = (list: unknown) =>
    Array.isArray(list)
      ? list.map((docItem) =>
          docItem && typeof docItem === 'object'
            ? {
                ...(docItem as Record<string, unknown>),
                dataUrl:
                  typeof (docItem as { dataUrl?: unknown }).dataUrl === 'string' &&
                  ((docItem as { dataUrl: string }).dataUrl.length > 15000)
                    ? ''
                    : (docItem as { dataUrl?: unknown }).dataUrl,
              }
            : docItem
        )
      : list;
  for (const key of ['nidDocuments', 'academicCertificates', 'trainingCertificates']) {
    if (key in copy) copy[key] = stripDocList(copy[key]);
  }
  for (const key of ['identityDoc', 'fatherNidDoc', 'motherNidDoc']) {
    const val = copy[key];
    if (val && typeof val === 'object' && typeof (val as { dataUrl?: unknown }).dataUrl === 'string') {
      if ((val as { dataUrl: string }).dataUrl.length > 15000) {
        copy[key] = { ...(val as Record<string, unknown>), dataUrl: '' };
      }
    }
  }
  return copy as T;
}

function writeLocalStore(store: LocalStoreShape): void {
  try {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(store));
  } catch {
    // Quota exceeded: strip heavy document scans (>15KB) while preserving avatarUrl, users, students, marks & notifications
    try {
      const compactStore: LocalStoreShape = {
        ...store,
        users: (store.users || []).map((u) => stripBulkyDocPayloads(u as unknown as Record<string, unknown>) as unknown as UserProfile & { password: string }),
        staff: (store.staff || []).map((s) => stripBulkyDocPayloads(s as unknown as Record<string, unknown>) as unknown as StaffMember),
        students: (store.students || []).map((s) => stripBulkyDocPayloads(s as unknown as Record<string, unknown>) as unknown as StudentRecord),
      };
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(compactStore));
    } catch {
      // Second-tier fallback: keep compact <95KB Base64 profile photos intact; strip only oversized payloads (>95KB) from localStorage mirror
      try {
        const ultraCompactStore: LocalStoreShape = {
          ...store,
          users: (store.users || []).map((u) => {
            const safeAv = resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl);
            const keepAv = safeAv && safeAv.length < 120000 ? safeAv : '';
            return {
              ...(stripBulkyDocPayloads(u as unknown as Record<string, unknown>) as unknown as UserProfile & { password: string }),
              avatarUrl: keepAv,
              photoDataUrl: keepAv,
              signatureDataUrl: u.signatureDataUrl && u.signatureDataUrl.length < 95000 ? u.signatureDataUrl : '',
            };
          }),
          staff: (store.staff || []).map((s) => {
            const safeAv = resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl);
            const keepAv = safeAv && safeAv.length < 120000 ? safeAv : '';
            return {
              ...(stripBulkyDocPayloads(s as unknown as Record<string, unknown>) as unknown as StaffMember),
              avatarUrl: keepAv,
              photoDataUrl: keepAv,
              signatureDataUrl: s.signatureDataUrl && s.signatureDataUrl.length < 95000 ? s.signatureDataUrl : '',
            };
          }),
          students: (store.students || []).map((s) => {
            const safeAv = resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl);
            const keepAv = safeAv && safeAv.length < 120000 ? safeAv : '';
            return {
              ...(stripBulkyDocPayloads(s as unknown as Record<string, unknown>) as unknown as StudentRecord),
              avatarUrl: keepAv,
              photoDataUrl: keepAv,
            };
          }),
        };
        localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(ultraCompactStore));
      } catch {
        // IndexedDB permanent snapshot + per-ID `avatar_${id}` keys still preserve all photos safely
      }
    }
  }
}

function syncServerStateToLocalStore(data: ServerSchoolState): void {
  try {
    const existing = readLocalStore();
    const passwordMap = new Map<string, string>();
    const existingUserPhotoMap = new Map<string, string>();
    for (const u of existing.users) {
      if (u.password && u.password.trim()) {
        if (u.uid) passwordMap.set(u.uid, u.password.trim());
        if (u.id) passwordMap.set(u.id, u.password.trim());
      }
      const p = resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl);
      if (p) {
        if (u.uid) existingUserPhotoMap.set(u.uid, p);
        if (u.id) existingUserPhotoMap.set(u.id, p);
      }
    }
    const existingStudentPhotoMap = new Map<string, string>();
    for (const s of existing.students) {
      const p = resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl);
      if (p && s.id) existingStudentPhotoMap.set(s.id, p);
    }
    const existingStaffPhotoMap = new Map<string, string>();
    for (const m of existing.staff) {
      const p = resolvePreferredPhotoUrl(m.photoDataUrl, m.avatarUrl);
      if (p && m.id) existingStaffPhotoMap.set(m.id, p);
    }
    const hydratedUsers = (Array.isArray(data.users) && data.users.length > 0
      ? data.users
      : existing.users
    ).map((u) => {
      const savedPwd = passwordMap.get(u.uid) || passwordMap.get(u.id);
      const preservedPhoto = resolvePreferredPhotoUrl(
        u.photoDataUrl,
        u.avatarUrl,
        existingUserPhotoMap.get(u.uid),
        existingUserPhotoMap.get(u.id)
      );
      return {
        ...u,
        ...(preservedPhoto ? { avatarUrl: preservedPhoto, photoDataUrl: preservedPhoto } : {}),
        password: savedPwd || DEFAULT_LOCAL_PASSWORD,
      };
    });
    const hydratedStudents = (Array.isArray(data.students) ? data.students : existing.students).map((s) => {
      const preservedPhoto = resolvePreferredPhotoUrl(
        s.photoDataUrl,
        s.avatarUrl,
        existingStudentPhotoMap.get(s.id)
      );
      return preservedPhoto
        ? { ...s, avatarUrl: preservedPhoto, photoDataUrl: preservedPhoto }
        : s;
    });
    const hydratedStaff = (
      Array.isArray(data.staff) && data.staff.length > 0 ? data.staff : existing.staff
    ).map((m) => {
      const preservedPhoto = resolvePreferredPhotoUrl(
        m.photoDataUrl,
        m.avatarUrl,
        existingStaffPhotoMap.get(m.id)
      );
      return preservedPhoto
        ? { ...m, avatarUrl: preservedPhoto, photoDataUrl: preservedPhoto }
        : m;
    });
    const nextStore: LocalStoreShape = {
      ...existing,
      settings: (data.settings as Record<string, unknown>) || existing.settings,
      users: hydratedUsers,
      students: hydratedStudents,
      staff: hydratedStaff,
      attendance: Array.isArray(data.attendance) ? data.attendance : existing.attendance,
      notices: Array.isArray(data.notices) ? data.notices : existing.notices,
      admissions: Array.isArray(data.admissions) ? data.admissions : existing.admissions,
      examRoutines: Array.isArray(data.examRoutines) ? data.examRoutines : existing.examRoutines,
      examSchedules: Array.isArray(data.examSchedules) ? data.examSchedules : existing.examSchedules,
      examRoutineSheets: Array.isArray(data.examRoutineSheets)
        ? data.examRoutineSheets
        : existing.examRoutineSheets,
      results: Array.isArray(data.results) ? data.results : existing.results,
      fees: Array.isArray(data.fees) ? data.fees : existing.fees,
      teacherSalaries: Array.isArray(data.teacherSalaries)
        ? data.teacherSalaries
        : existing.teacherSalaries,
      schoolExpenses: Array.isArray(data.schoolExpenses)
        ? data.schoolExpenses
        : existing.schoolExpenses,
      leaves: Array.isArray(data.leaves) ? data.leaves : existing.leaves,
      certificates: Array.isArray(data.certificates) ? data.certificates : existing.certificates,
      notifications: Array.isArray(data.notifications) ? data.notifications : existing.notifications,
      phoneRegistry: Array.isArray(data.phoneRegistry) ? data.phoneRegistry : existing.phoneRegistry,
      adminApprovalRequests: Array.isArray(data.adminApprovalRequests)
        ? data.adminApprovalRequests
        : existing.adminApprovalRequests || [],
      deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : existing.deletedIds,
      deletedAccountIds: Array.isArray(data.deletedAccountIds)
        ? data.deletedAccountIds
        : existing.deletedAccountIds || [],
    };
    const { store: migrated } = migrateAndSyncLocalStore(nextStore);
    writeLocalStore(migrated);
    if (data.currentProfile?.uid) {
      localStorage.setItem(LOCAL_SESSION_KEY, data.currentProfile.uid);
    }
  } catch {
    // Non-fatal cache sync error
  }
}

export function mirrorMergedSnapshotToLocalAuthStore(data: Partial<ServerSchoolState>): void {
  try {
    const existing = readLocalStore();
    const passwordMap = new Map<string, string>();
    const existingUserPhotoMap = new Map<string, string>();
    for (const u of existing.users) {
      if (u.password && u.password.trim()) {
        if (u.uid) passwordMap.set(u.uid, u.password.trim());
        if (u.id) passwordMap.set(u.id, u.password.trim());
      }
      const p = resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl);
      if (p) {
        if (u.uid) existingUserPhotoMap.set(u.uid, p);
        if (u.id) existingUserPhotoMap.set(u.id, p);
      }
    }
    const existingStudentPhotoMap = new Map<string, string>();
    for (const s of existing.students) {
      const p = resolvePreferredPhotoUrl(s.photoDataUrl, s.avatarUrl);
      if (p && s.id) existingStudentPhotoMap.set(s.id, p);
    }
    const existingStaffPhotoMap = new Map<string, string>();
    for (const m of existing.staff) {
      const p = resolvePreferredPhotoUrl(m.photoDataUrl, m.avatarUrl);
      if (p && m.id) existingStaffPhotoMap.set(m.id, p);
    }
    const hydratedUsers =
      Array.isArray(data.users) && data.users.length > 0
        ? data.users.map((u) => {
            const rawPwd = (u as UserProfile & { password?: string }).password;
            const savedPwd =
              (typeof rawPwd === 'string' && rawPwd.trim()) ||
              passwordMap.get(u.uid) ||
              passwordMap.get(u.id) ||
              DEFAULT_LOCAL_PASSWORD;
            const preservedPhoto = resolvePreferredPhotoUrl(
              u.photoDataUrl,
              u.avatarUrl,
              existingUserPhotoMap.get(u.uid),
              existingUserPhotoMap.get(u.id)
            );
            return {
              ...u,
              ...(preservedPhoto ? { avatarUrl: preservedPhoto, photoDataUrl: preservedPhoto } : {}),
              password: savedPwd,
            };
          })
        : existing.users;
    const hydratedStudents = (Array.isArray(data.students) ? data.students : existing.students).map((s) => {
      const preservedPhoto = resolvePreferredPhotoUrl(
        s.photoDataUrl,
        s.avatarUrl,
        existingStudentPhotoMap.get(s.id)
      );
      return preservedPhoto
        ? { ...s, avatarUrl: preservedPhoto, photoDataUrl: preservedPhoto }
        : s;
    });
    const hydratedStaff = (
      Array.isArray(data.staff) && data.staff.length > 0 ? data.staff : existing.staff
    ).map((m) => {
      const preservedPhoto = resolvePreferredPhotoUrl(
        m.photoDataUrl,
        m.avatarUrl,
        existingStaffPhotoMap.get(m.id)
      );
      return preservedPhoto
        ? { ...m, avatarUrl: preservedPhoto, photoDataUrl: preservedPhoto }
        : m;
    });
    const nextStore: LocalStoreShape = {
      ...existing,
      settings:
        data.settings && typeof data.settings === 'object'
          ? { ...existing.settings, ...(data.settings as Record<string, unknown>) }
          : existing.settings,
      users: hydratedUsers,
      students: hydratedStudents,
      staff: hydratedStaff,
      attendance: Array.isArray(data.attendance) ? data.attendance : existing.attendance,
      notices: Array.isArray(data.notices) ? data.notices : existing.notices,
      admissions: Array.isArray(data.admissions) ? data.admissions : existing.admissions,
      examRoutines: Array.isArray(data.examRoutines) ? data.examRoutines : existing.examRoutines,
      examSchedules: Array.isArray(data.examSchedules) ? data.examSchedules : existing.examSchedules,
      examRoutineSheets: Array.isArray(data.examRoutineSheets)
        ? data.examRoutineSheets
        : existing.examRoutineSheets,
      results: Array.isArray(data.results) ? data.results : existing.results,
      fees: Array.isArray(data.fees) ? data.fees : existing.fees,
      teacherSalaries: Array.isArray(data.teacherSalaries)
        ? data.teacherSalaries
        : existing.teacherSalaries,
      schoolExpenses: Array.isArray(data.schoolExpenses)
        ? data.schoolExpenses
        : existing.schoolExpenses,
      leaves: Array.isArray(data.leaves) ? data.leaves : existing.leaves,
      certificates: Array.isArray(data.certificates) ? data.certificates : existing.certificates,
      notifications: Array.isArray(data.notifications) ? data.notifications : existing.notifications,
      phoneRegistry: Array.isArray(data.phoneRegistry) ? data.phoneRegistry : existing.phoneRegistry,
      adminApprovalRequests: Array.isArray(data.adminApprovalRequests)
        ? data.adminApprovalRequests
        : existing.adminApprovalRequests || [],
      deletedIds: Array.isArray(data.deletedIds)
        ? Array.from(new Set([...existing.deletedIds, ...data.deletedIds])).slice(-2000)
        : existing.deletedIds,
      deletedAccountIds: Array.isArray(data.deletedAccountIds)
        ? Array.from(new Set([...(existing.deletedAccountIds || []), ...data.deletedAccountIds])).slice(-2000)
        : existing.deletedAccountIds || [],
    };
    const { store: migrated } = migrateAndSyncLocalStore(nextStore);
    writeLocalStore(migrated);
  } catch {
    // Non-fatal offline cache mirror
  }
}

function stripPassword(u: UserProfile & { password?: string }): UserProfile {
  const copy = { ...u };
  delete copy.password;
  return copy;
}

async function apiJson<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(method === 'GET'
      ? {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        }
      : {}),
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  const requestUrl = method === 'GET' ? appendCacheBustParams(url) : url;

  const res = await fetch(requestUrl, {
    credentials: 'include',
    cache: 'no-store',
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('NO_BACKEND_SERVER');
  }

  const data = (await res.json()) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function isOfflineServerError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg === 'NO_BACKEND_SERVER' ||
    /failed to fetch|networkerror|load failed|unexpected token|aborterror|timeout|econnrefused|request failed \((404|502|503|504)\)/i.test(
      msg
    )
  );
}

function buildLocalSiblingSummary(
  u: UserProfile,
  students: StudentRecord[]
): SiblingAccountSummary {
  if (u.role !== 'student') {
    const staffPhoto = resolvePreferredPhotoUrl(u.photoDataUrl, u.avatarUrl);
    return {
      uid: u.uid,
      role: u.role,
      designation: u.designation || '',
      fullName: u.fullName,
      fullNameBn: u.fullNameBn,
      avatarUrl: staffPhoto,
      photoDataUrl: staffPhoto,
      normalizedPhone: u.normalizedPhone || '',
      status: u.status,
    };
  }
  const directStuId = String(u.linkedStudentId || '').trim();
  const linked = students.find((s) => {
    const expectedUid = `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
    return directStuId ? s.id === directStuId : u.uid === expectedUid || u.id === expectedUid;
  });
  const stuPhoto = resolvePreferredPhotoUrl(
    linked?.photoDataUrl,
    linked?.avatarUrl,
    u.photoDataUrl,
    u.avatarUrl
  );
  return {
    uid: u.uid,
    studentId: linked?.id || u.linkedStudentId,
    role: 'student',
    fullName: linked?.fullName || u.fullName,
    fullNameBn: linked?.fullNameBn || u.fullNameBn,
    className: linked?.className || u.studentClass,
    section: linked?.section || '',
    rollNumber: linked?.rollNumber || u.studentRoll,
    gender: linked?.gender || u.gender,
    avatarUrl: stuPhoto,
    photoDataUrl: stuPhoto,
    fatherName: linked?.fatherName || u.fatherName,
    motherName: linked?.motherName || u.motherName,
    normalizedPhone: u.normalizedPhone || '',
    status: linked?.status || u.status,
  };
}

const LOCAL_VERIFIED_UIDS_KEY = 'ccs_local_verified_uids';

function readLocalVerifiedUids(activeUid?: string): string[] {
  const out = new Set<string>();
  if (activeUid) out.add(activeUid);
  try {
    const raw = sessionStorage.getItem(LOCAL_VERIFIED_UIDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((v) => {
          if (typeof v === 'string' && v.trim()) out.add(v.trim());
        });
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return Array.from(out);
}

function writeLocalVerifiedUids(uids: string[]): void {
  try {
    const unique = Array.from(new Set(uids.filter(Boolean)));
    if (unique.length === 0) {
      sessionStorage.removeItem(LOCAL_VERIFIED_UIDS_KEY);
    } else {
      sessionStorage.setItem(LOCAL_VERIFIED_UIDS_KEY, JSON.stringify(unique));
    }
  } catch {
    // Ignore storage access errors
  }
}

function localUserMatchesPhone(
  u: UserProfile,
  targetPhone: string,
  students: StudentRecord[],
  staffList: StaffMember[] = []
): boolean {
  const targetCanon = normalizeBdPhone(targetPhone);
  if (!targetCanon) return false;
  const userPhone = u.normalizedPhone || normBdPhone(u.phoneCode || '+880', u.phoneNumber || '');
  if (userPhone && normalizeBdPhone(userPhone) === targetCanon) return true;
  if (u.role === 'student') {
    const linked = students.find(
      (s) =>
        (u.linkedStudentId && s.id === u.linkedStudentId) ||
        u.uid === `usr_stu_${String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`
    );
    if (linked) {
      const stuRecord = linked as unknown as Record<string, unknown>;
      const stuPhone =
        String(linked.normalizedPhone || '').trim() ||
        normBdPhone(linked.phoneCode || '+880', linked.phoneNumber || '');
      if (stuPhone && normalizeBdPhone(stuPhone) === targetCanon) return true;
      const guardianPhone =
        String(stuRecord.guardianNormalizedPhone || '').trim() ||
        normBdPhone(
          String(stuRecord.guardianPhoneCode || linked.phoneCode || '+880'),
          String(stuRecord.guardianPhoneNumber || '')
        );
      if (guardianPhone && normalizeBdPhone(guardianPhone) === targetCanon) return true;
    }
  } else if (staffList.length > 0) {
    const expectedStaffId = u.uid.startsWith('usr_stf_') ? u.uid.slice('usr_stf_'.length) : '';
    const linkedStaff = staffList.find(
      (s) =>
        (u.uid === 'core_headteacher_sohel' && s.id === 'stf_headteacher_sohel') ||
        s.id === u.uid ||
        (expectedStaffId && s.id === expectedStaffId) ||
        s.id === `stf_${u.uid}`
    );
    if (linkedStaff) {
      const staffPhone =
        String(linkedStaff.normalizedPhone || '').trim() ||
        normBdPhone(linkedStaff.phoneCode || '+880', linkedStaff.phoneNumber || '');
      if (staffPhone && normalizeBdPhone(staffPhone) === targetCanon) return true;
    }
  }
  return false;
}

function getLocalSiblingAccountsForUser(
  user: UserProfile,
  store: LocalStoreShape,
  verifiedUids?: string[]
): SiblingAccountSummary[] {
  const anchorPhone =
    user.normalizedPhone || normBdPhone(user.phoneCode || '+880', user.phoneNumber || '');
  if (!anchorPhone) return [];
  const verifiedSet = new Set<string>(verifiedUids || readLocalVerifiedUids(user.uid));
  verifiedSet.add(user.uid);
  const matches = store.users.filter((u) => {
    if (u.status !== 'approved') return false;
    const samePhone = localUserMatchesPhone(u, anchorPhone, store.students, store.staff);
    if (!samePhone) return false;
    if (u.role === 'student') return true;
    return u.uid === user.uid || verifiedSet.has(u.uid);
  });
  if (matches.length <= 1) return [];
  return matches
    .map((u) => buildLocalSiblingSummary(u, store.students))
    .sort((a, b) => {
      const aIsStaff = a.role && a.role !== 'student' ? 0 : 1;
      const bIsStaff = b.role && b.role !== 'student' ? 0 : 1;
      if (aIsStaff !== bIsStaff) return aIsStaff - bIsStaff;
      return a.fullName.localeCompare(b.fullName);
    });
}

export async function fetchSession(): Promise<SessionResponse> {
  try {
    const data = await apiJson<SessionResponse>('/api/auth/session', { method: 'GET' });
    if (typeof data.authenticated === 'boolean') return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const activeUid = localStorage.getItem(LOCAL_SESSION_KEY) || '';
    const found = store.users.find((u) => u.uid === activeUid || u.id === activeUid) || null;
    return {
      authenticated: Boolean(found),
      user: found ? stripPassword(found) : null,
      siblingAccounts: found ? getLocalSiblingAccountsForUser(found, store) : [],
      needsInitialSetup: false,
      canInitialRestore: store.students.length === 0 && store.users.length <= 2,
      hasDefaultBackupUrl: true,
    };
  }
}

export interface LoginMobileResponse {
  user?: UserProfile;
  requiresSiblingSelection?: boolean;
  siblings?: SiblingAccountSummary[];
  siblingAccounts?: SiblingAccountSummary[];
}

export async function loginWithMobileApi(input: {
  phoneCode: string;
  phoneNumber: string;
  password: string;
  targetUid?: string;
}): Promise<LoginMobileResponse> {
  const cleanPayload = {
    ...input,
    phoneCode: String(input.phoneCode || '+880').trim() || '+880',
    phoneNumber: String(input.phoneNumber || '').trim(),
    password: String(input.password || '').trim(),
  };
  try {
    const data = await apiJson<LoginMobileResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(cleanPayload),
    });
    if (data?.requiresSiblingSelection && Array.isArray(data.siblings)) return data;
    if (data?.user?.uid) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const enteredLocalPhone = normalizeLocalPhone(cleanPayload.phoneNumber, cleanPayload.phoneCode);
    const pwd = cleanPayload.password;
    const asciiPwd = toAsciiPhoneDigits(pwd);
    if (!enteredLocalPhone || enteredLocalPhone.length < 9 || !pwd) {
      throw new Error('Please enter a valid mobile number and password.');
    }
    const candidates = store.users.filter((u) =>
      localUserMatchesPhone(u, enteredLocalPhone, store.students, store.staff)
    );
    if (candidates.length === 0) {
      throw new Error('Account not found for this phone number.');
    }
    const defaultPwd = DEFAULT_LOCAL_PASSWORD;
    let storeModified = false;
    const verified = candidates.filter((u) => {
      const savedPwd = typeof u.password === 'string' ? u.password.trim() : '';
      if (!savedPwd) {
        if (pwd === defaultPwd || asciiPwd === defaultPwd) {
          u.password = defaultPwd;
          u.usingDefaultPassword = true;
          storeModified = true;
          return true;
        }
        return false;
      }
      return savedPwd === pwd || (asciiPwd !== pwd && savedPwd === asciiPwd);
    });
    if (storeModified) {
      writeLocalStore(store);
    }
    if (verified.length === 0) {
      throw new Error('Incorrect password. Please try again.');
    }
    const approved = verified.filter((u) => u.status === 'approved');
    if (approved.length === 0) {
      throw new Error('Your account is awaiting Headteacher or Admin approval.');
    }
    if (approved.length > 1 && !cleanPayload.targetUid) {
      return {
        requiresSiblingSelection: true,
        siblings: approved
          .map((u) => buildLocalSiblingSummary(u, store.students))
          .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      };
    }
    const chosen = cleanPayload.targetUid
      ? approved.find((u) => u.uid === cleanPayload.targetUid || u.id === cleanPayload.targetUid)
      : approved[0];
    if (!chosen) {
      throw new Error('Selected student profile does not match the provided credentials.');
    }
    if (!chosen.password || !chosen.password.trim()) {
      chosen.password = defaultPwd;
      writeLocalStore(store);
    }
    localStorage.setItem(LOCAL_SESSION_KEY, chosen.uid);
    const verifiedUids = approved.map((u) => u.uid);
    writeLocalVerifiedUids(verifiedUids);
    return {
      user: stripPassword(chosen),
      siblingAccounts: getLocalSiblingAccountsForUser(chosen, store, verifiedUids),
    };
  }
}

export async function switchSiblingAccountApi(targetUid: string): Promise<{
  ok: boolean;
  user: UserProfile;
  siblingAccounts?: SiblingAccountSummary[];
}> {
  try {
    const data = await apiJson<{
      ok: boolean;
      user: UserProfile;
      siblingAccounts?: SiblingAccountSummary[];
    }>('/api/auth/switch-sibling', {
      method: 'POST',
      body: JSON.stringify({ targetUid }),
    });
    if (data?.user?.uid) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const activeUid = localStorage.getItem(LOCAL_SESSION_KEY) || '';
    const current = store.users.find((u) => u.uid === activeUid || u.id === activeUid);
    if (!current || current.status !== 'approved' || !current.normalizedPhone) {
      throw new Error('Account switching is only available for approved sessions with a registered mobile number.');
    }
    const verifiedSet = new Set<string>(readLocalVerifiedUids(current.uid));
    verifiedSet.add(current.uid);
    const target = store.users.find(
      (u) =>
        (u.uid === targetUid || u.id === targetUid) &&
        u.status === 'approved' &&
        localUserMatchesPhone(u, current.normalizedPhone || '', store.students, store.staff) &&
        (u.role === 'student' || u.uid === current.uid || verifiedSet.has(u.uid))
    );
    if (!target) {
      throw new Error('You can only switch to an approved sibling or linked profile authorized for this mobile number.');
    }
    const nextVerified = Array.from(new Set([...verifiedSet, target.uid]));
    localStorage.setItem(LOCAL_SESSION_KEY, target.uid);
    writeLocalVerifiedUids(nextVerified);
    return {
      ok: true,
      user: stripPassword(target),
      siblingAccounts: getLocalSiblingAccountsForUser(target, store, nextVerified),
    };
  }
}

export async function registerWithMobileApi(input: {
  fullName: string;
  fullNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  phoneCode: string;
  phoneNumber: string;
  password: string;
  role: 'student' | 'teacher';
  designation?: string;
  guardianName?: string;
  studentClass?: string;
  studentRoll?: string;
  session?: string;
  studentSession?: string;
  assignedClassSubjects?: UserProfile['assignedClassSubjects'];
  assignedClasses?: string[];
  subjects?: string[];
  presentAddress?: StructuredAddress;
  permanentAddress?: StructuredAddress;
  sameAsPresentAddress?: boolean;
  identityDocType?: IdentityDocType;
  identityDoc?: UploadedDocumentFile | null;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
  nidDocuments?: UploadedDocumentFile[];
  academicCertificates?: UploadedDocumentFile[];
  trainingCertificates?: UploadedDocumentFile[];
  avatarUrl?: string;
  signatureDataUrl?: string;
}): Promise<{ user: UserProfile; pendingApproval?: boolean; message?: string }> {
  try {
    const data = await apiJson<{ user: UserProfile; pendingApproval?: boolean; message?: string }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    if (data?.user?.uid) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const cleanName = input.fullName.trim();
    if (cleanName.length < 2 || !/^[A-Za-z\s.-]+$/.test(cleanName) || !/[A-Za-z]{2,}/.test(cleanName)) {
      throw new Error('Full Name must contain English letters only (A-Z, spaces, dots, or hyphens).');
    }
    const norm = normBdPhone(input.phoneCode, input.phoneNumber);
    const isBdPrefix = ['+880', '+88', '880', '88', ''].includes(String(input.phoneCode || '+880').trim());
    const isValidBd = isBdPrefix
      ? /^\+8801[3-9]\d{8}$/.test(norm)
      : norm.length >= 10;
    if (!norm || !isValidBd) {
      throw new Error('Please enter a valid 11-digit Bangladeshi mobile number (e.g. 01712345678).');
    }
    if (input.role !== 'student' && input.role !== 'teacher') {
      throw new Error('Only Student and Teacher accounts can be registered.');
    }
    if (input.role === 'student' && input.studentClass && input.studentRoll) {
      const targetSession = String(
        input.session || input.studentSession || store.settings.academicSession || '2026'
      ).trim();
      const dupStu = findDuplicateClassSessionRollStudent(store.students, {
        className: input.studentClass,
        session: targetSession,
        rollNumber: input.studentRoll,
        defaultSession: String(store.settings.academicSession || '2026'),
      });
      if (dupStu) {
        throw new Error(
          formatDuplicateClassSessionRollError(input.studentRoll, input.studentClass, targetSession, 'en')
        );
      }
    }
    // NEVER block, delete, or overwrite accounts when a phone number matches an existing account.
    // All newly registered accounts remain intact and trigger a Headteacher Match Alert for manual review.
    const samePhoneUsers = store.users.filter((u) =>
      isSamePhoneNumber(u.normalizedPhone || normBdPhone(u.phoneCode || '+880', u.phoneNumber || ''), norm)
    );
    const cleanPassword = String(input.password || '').trim() || ['123', '456'].join('');
    if (cleanPassword.length < 6 || cleanPassword.length > 128) {
      throw new Error('Password must be between 6 and 128 characters.');
    }
    const isDefaultPwd = cleanPassword === ['123', '456'].join('');
    // Clear any stale phoneRegistry lock only if no sibling uses this phone
    if (samePhoneUsers.length === 0) {
      store.phoneRegistry = store.phoneRegistry.filter((r) => !isSamePhoneNumber(r.normalizedPhone, norm));
    }
    const uid = generateUniqueAccountId(
      input.role === 'teacher' ? 'TCH' : 'USR',
      store.users.map((u) => u.uid || u.id),
      String(input.session || input.studentSession || store.settings?.academicSession || '2026')
    );
    const regPhoto = sanitizePermanentPhotoUrl(input.avatarUrl || '');
    const newUser: UserProfile & { password?: string } = {
      id: uid,
      uid,
      fullName: cleanName,
      fullNameBn: input.fullNameBn || '',
      fatherName: input.fatherName || '',
      fatherNameBn: input.fatherNameBn || '',
      motherName: input.motherName || '',
      motherNameBn: input.motherNameBn || '',
      email: `${norm.replace(/\D/g, '')}@ccs.school`,
      role: input.role,
      status: 'pending',
      phoneCode: input.phoneCode || '+880',
      phoneNumber: toSubscriberNumber(norm, input.phoneCode || '+880'),
      normalizedPhone: norm,
      designation: '',
      guardianName: input.guardianName || '',
      studentClass: input.studentClass || '',
      studentRoll: input.studentRoll || '',
      ...(input.assignedClassSubjects?.length ? { assignedClassSubjects: input.assignedClassSubjects } : {}),
      ...(input.assignedClasses?.length ? { assignedClasses: input.assignedClasses } : {}),
      ...(input.subjects?.length ? { subjects: input.subjects } : {}),
      avatarUrl: regPhoto,
      photoDataUrl: regPhoto,
      signatureDataUrl: input.signatureDataUrl || '',
      usingDefaultPassword: isDefaultPwd,
      schoolId: 'ccs_main',
      password: cleanPassword,
    };
    store.users.push(newUser);
    writeLocalStore(store);
    return {
      user: stripPassword(newUser),
      pendingApproval: true,
      message: 'Registration submitted! Your account is awaiting Headteacher or Admin approval.',
    };
  }
}

export async function logoutApi(): Promise<{ ok: boolean }> {
  localStorage.removeItem(LOCAL_SESSION_KEY);
  writeLocalVerifiedUids([]);
  try {
    return await apiJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  } catch {
    return { ok: true };
  }
}

export async function changePasswordApi(input: {
  currentPassword?: string;
  otpResetToken?: string;
  newPassword: string;
  confirmNewPassword: string;
}): Promise<{ ok: boolean; user: UserProfile; message: string }> {
  try {
    const data = await apiJson<{ ok: boolean; user: UserProfile; message: string }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    if (data?.user?.uid) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const activeUid = localStorage.getItem(LOCAL_SESSION_KEY) || '';
    const user = store.users.find((u) => u.uid === activeUid || u.id === activeUid);
    if (!user) throw new Error('Not signed in');
    const trimmedNew = String(input.newPassword || '').trim();
    const trimmedConfirm = String(input.confirmNewPassword || '').trim();
    if (trimmedNew.length < 6 || trimmedNew.length > 128) {
      throw new Error('New password must be between 6 and 128 characters.');
    }
    if (trimmedNew !== trimmedConfirm) {
      throw new Error('New password and confirmation do not match.');
    }
    if (!input.otpResetToken) {
      const enteredCur = String(input.currentPassword || '').trim();
      const savedCur = (user.password || DEFAULT_LOCAL_PASSWORD).trim();
      if (!enteredCur || (enteredCur !== savedCur && toAsciiPhoneDigits(enteredCur) !== savedCur)) {
        throw new Error('Current password is incorrect.');
      }
    }
    user.password = trimmedNew;
    user.usingDefaultPassword = trimmedNew === DEFAULT_LOCAL_PASSWORD;
    writeLocalStore(store);
    return { ok: true, user: stripPassword(user), message: 'New password saved permanently.' };
  }
}

export function sendChangePasswordOtpApi(): Promise<{
  ok: boolean;
  normalizedPhone: string;
  senderId: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  message: string;
}> {
  return apiJson('/api/auth/change-password/send-otp', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function verifyChangePasswordOtpApi(input: { otp: string }): Promise<{
  ok: boolean;
  resetToken: string;
  normalizedPhone: string;
  message: string;
}> {
  return apiJson('/api/auth/change-password/verify-otp', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function checkForgotPasswordPhoneApi(input: {
  phoneCode: string;
  phoneNumber: string;
}): Promise<{
  exists: boolean;
  normalizedPhone: string;
  senderId: string;
  smsConfigured: boolean;
}> {
  return apiJson('/api/auth/forgot-password/check-phone', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function sendForgotPasswordOtpApi(input: {
  phoneCode: string;
  phoneNumber: string;
}): Promise<{
  ok: boolean;
  normalizedPhone: string;
  senderId: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  message: string;
}> {
  return apiJson('/api/auth/forgot-password/send-otp', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function verifyForgotPasswordOtpApi(input: {
  phoneCode: string;
  phoneNumber: string;
  otp: string;
}): Promise<{
  ok: boolean;
  resetToken: string;
  normalizedPhone: string;
  message: string;
}> {
  return apiJson('/api/auth/forgot-password/verify-otp', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function resetForgotPasswordApi(input: {
  phoneCode: string;
  phoneNumber: string;
  resetToken: string;
  newPassword: string;
  confirmNewPassword: string;
}): Promise<{
  ok: boolean;
  normalizedPhone: string;
  message: string;
}> {
  return apiJson('/api/auth/forgot-password/reset', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function syncCredentialsApi(
  payload: {
    fullName?: string;
    phoneCode?: string;
    phoneNumber?: string;
    newPassword?: string;
    designation?: string;
    qualification?: string;
    avatarUrl?: string;
    signatureDataUrl?: string;
  },
  firebaseIdToken?: string
): Promise<{ user: UserProfile }> {
  return apiJson<{ user: UserProfile }>('/api/auth/sync-credentials', {
    method: 'POST',
    headers: firebaseIdToken ? { Authorization: `Bearer ${firebaseIdToken}` } : undefined,
    body: JSON.stringify(payload),
  });
}

export async function fetchSchoolStateApi(): Promise<ServerSchoolState> {
  try {
    const data = await apiJson<ServerSchoolState>('/api/school/state', { method: 'GET' });
    if (data?.currentProfile?.uid) {
      syncServerStateToLocalStore(data);
      return data;
    }
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const activeUid = localStorage.getItem(LOCAL_SESSION_KEY) || '';
    const current =
      store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
    return {
      currentProfile: stripPassword(current),
      settings: store.settings as Partial<SchoolSettings>,
      users: store.users.map(stripPassword),
      students: store.students,
      siblingAccounts: current ? getLocalSiblingAccountsForUser(current, store) : [],
      staff: store.staff,
      attendance: store.attendance,
      notices: store.notices,
      admissions: store.admissions,
      examRoutines: store.examRoutines,
      examSchedules: store.examSchedules,
      examRoutineSheets: store.examRoutineSheets,
      results: store.results,
      fees: store.fees,
      teacherSalaries: store.teacherSalaries,
      schoolExpenses: store.schoolExpenses || [],
      leaves: store.leaves,
      certificates: store.certificates,
      notifications: store.notifications,
      phoneRegistry: store.phoneRegistry,
      deletedIds: store.deletedIds,
      deletedAccountIds: store.deletedAccountIds || [],
    };
  }
}

export async function runSchoolActionApi<T = { ok: boolean; record?: unknown }>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  try {
    const data = await apiJson<T>('/api/school/action', {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
    if (data && typeof data === 'object' && Object.keys(data as object).length > 0) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const activeUid = localStorage.getItem(LOCAL_SESSION_KEY) || '';
    const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    if (action === 'saveSettings') {
      store.settings = { ...store.settings, ...payload };
      writeLocalStore(store);
      return { ok: true, settings: store.settings } as unknown as T;
    }
    if (action === 'updateOwnProfile') {
      const idx = store.users.findIndex((u) => u.uid === activeUid || u.id === activeUid);
      if (idx >= 0) {
        const existingUser = store.users[idx];
        const prevNorm = existingUser.normalizedPhone || '';
        const {
          newPassword,
          role: _ignoredRole,
          status: _ignoredStatus,
          schoolId: _ignoredSchoolId,
          studentClass: _ignoredClass,
          studentRoll: _ignoredRoll,
          ...rest
        } = payload;
        const nextCode = String(rest.phoneCode ?? existingUser.phoneCode ?? '+880');
        const nextNum = String(rest.phoneNumber ?? existingUser.phoneNumber ?? '');
        const nextNorm = nextNum ? normBdPhone(nextCode, nextNum) : prevNorm;
        const rawPhotoPatch =
          rest.photoDataUrl !== undefined ? rest.photoDataUrl : rest.avatarUrl;
        const hasPhotoPatch = rest.photoDataUrl !== undefined || rest.avatarUrl !== undefined;
        const sanitizedPhoto = hasPhotoPatch
          ? rawPhotoPatch === ''
            ? ''
            : sanitizePermanentPhotoUrl(rawPhotoPatch)
          : resolvePreferredPhotoUrl(existingUser.photoDataUrl, existingUser.avatarUrl);
        const finalPhoto =
          hasPhotoPatch && rawPhotoPatch !== '' && !sanitizedPhoto
            ? resolvePreferredPhotoUrl(existingUser.photoDataUrl, existingUser.avatarUrl)
            : sanitizedPhoto;
        const updatedUser: UserProfile & { password?: string } = {
          ...existingUser,
          ...rest,
          avatarUrl: finalPhoto,
          photoDataUrl: finalPhoto,
          phoneCode: nextCode,
          phoneNumber: nextNum,
          normalizedPhone: nextNorm,
          updatedAt: now,
        };
        if (typeof newPassword === 'string' && newPassword.trim()) {
          updatedUser.password = newPassword.trim();
        }
        store.users[idx] = updatedUser;

        if (existingUser.role === 'student') {
          // Strict 1:1 unique studentId / usr_stu_<id> match ONLY — NEVER match by phone or name
          const directStuId = String(existingUser.linkedStudentId || '').trim();
          store.students = store.students.map((stu) => {
            const expectedUid = `usr_stu_${String(stu.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
            const matches = directStuId
              ? stu.id === directStuId
              : existingUser.uid === expectedUid || existingUser.id === expectedUid;
            if (!matches) return stu;
            return {
              ...stu,
              fullName: updatedUser.fullName || stu.fullName,
              ...(updatedUser.fullNameBn !== undefined ? { fullNameBn: updatedUser.fullNameBn } : {}),
              ...(updatedUser.fatherName !== undefined ? { fatherName: updatedUser.fatherName } : {}),
              ...(updatedUser.fatherNameBn !== undefined ? { fatherNameBn: updatedUser.fatherNameBn } : {}),
              ...(updatedUser.motherName !== undefined ? { motherName: updatedUser.motherName } : {}),
              ...(updatedUser.motherNameBn !== undefined ? { motherNameBn: updatedUser.motherNameBn } : {}),
              ...(updatedUser.guardianName ? { guardianName: updatedUser.guardianName } : {}),
              ...(updatedUser.bloodGroup !== undefined ? { bloodGroup: updatedUser.bloodGroup } : {}),
              ...(updatedUser.dateOfBirth !== undefined ? { dateOfBirth: updatedUser.dateOfBirth } : {}),
              ...(updatedUser.gender !== undefined ? { gender: updatedUser.gender } : {}),
              ...(updatedUser.address !== undefined ? { address: updatedUser.address } : {}),
              ...(updatedUser.presentAddress !== undefined ? { presentAddress: updatedUser.presentAddress } : {}),
              ...(updatedUser.permanentAddress !== undefined ? { permanentAddress: updatedUser.permanentAddress } : {}),
              ...(updatedUser.sameAsPresentAddress !== undefined
                ? { sameAsPresentAddress: updatedUser.sameAsPresentAddress }
                : {}),
              ...(hasPhotoPatch ? { avatarUrl: finalPhoto, photoDataUrl: finalPhoto } : {}),
              phoneCode: nextCode,
              phoneNumber: nextNum,
              normalizedPhone: nextNorm,
              updatedAt: now,
            };
          });
        } else {
          const isTargetCoreHt = existingUser.uid === 'core_headteacher_sohel';
          const safeUserSuffix = String(existingUser.uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
          store.staff = store.staff.map((stf) => {
            const stfId = String(stf.id || '').trim();
            // Strict 1:1 matching ONLY — NEVER match by stf.ownerId (which is the creator/Headteacher who added a teacher)
            const matches = isTargetCoreHt
              ? stfId === 'stf_headteacher_sohel'
              : stfId !== 'stf_headteacher_sohel' &&
                (stfId === existingUser.uid ||
                  stfId === `stf_usr_${existingUser.uid}` ||
                  stfId === `stf_usr_${safeUserSuffix}` ||
                  existingUser.uid === `usr_stf_${stfId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}` ||
                  (!stfId.startsWith('stf_usr_') &&
                    ((prevNorm && isSamePhoneNumber(stf.normalizedPhone, prevNorm)) ||
                      (nextNorm && isSamePhoneNumber(stf.normalizedPhone, nextNorm)))));
            if (!matches) return stf;
            return {
              ...stf,
              fullName: updatedUser.fullName || stf.fullName,
              ...(updatedUser.fullNameBn !== undefined ? { fullNameBn: updatedUser.fullNameBn } : {}),
              ...(updatedUser.email && !updatedUser.email.endsWith('@ccs.school')
                ? { email: updatedUser.email }
                : {}),
              ...(updatedUser.bloodGroup !== undefined ? { bloodGroup: updatedUser.bloodGroup } : {}),
              ...(updatedUser.nidNumber !== undefined ? { nidNumber: updatedUser.nidNumber } : {}),
              ...(updatedUser.joiningDate !== undefined ? { joiningDate: updatedUser.joiningDate } : {}),
              ...(updatedUser.address !== undefined ? { address: updatedUser.address } : {}),
              ...(updatedUser.qualification !== undefined ? { qualification: updatedUser.qualification } : {}),
              ...(updatedUser.bio !== undefined ? { bio: updatedUser.bio } : {}),
              ...(updatedUser.avatarUrl !== undefined ? { avatarUrl: updatedUser.avatarUrl } : {}),
              ...(updatedUser.signatureDataUrl !== undefined ? { signatureDataUrl: updatedUser.signatureDataUrl } : {}),
              ...(updatedUser.subjects !== undefined ? { subjects: updatedUser.subjects } : {}),
              ...(updatedUser.assignedClasses !== undefined ? { assignedClasses: updatedUser.assignedClasses } : {}),
              ...(updatedUser.assignedClassSubjects !== undefined
                ? { assignedClassSubjects: updatedUser.assignedClassSubjects }
                : {}),
              ...(updatedUser.presentAddress !== undefined ? { presentAddress: updatedUser.presentAddress } : {}),
              ...(updatedUser.permanentAddress !== undefined
                ? { permanentAddress: updatedUser.permanentAddress }
                : {}),
              ...(updatedUser.sameAsPresentAddress !== undefined
                ? { sameAsPresentAddress: updatedUser.sameAsPresentAddress }
                : {}),
              phoneCode: nextCode,
              phoneNumber: nextNum,
              normalizedPhone: nextNorm,
              updatedAt: now,
            };
          });
          if (existingUser.role === 'headteacher' && updatedUser.signatureDataUrl !== undefined) {
            store.settings.headteacherSignature = updatedUser.signatureDataUrl || '';
          }
        }

        writeLocalStore(store);
        return { ok: true, user: stripPassword(updatedUser) } as unknown as T;
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'updateUserAccount') {
      const idx = store.users.findIndex((u) => u.uid === payload.userId || u.id === payload.userId);
      if (idx >= 0) {
        const existingUser = store.users[idx];
        const prevNorm = existingUser.normalizedPhone || '';
        const { userId: _uid, newPassword, ...rest } = payload;
        const nextCode = String(rest.phoneCode ?? existingUser.phoneCode ?? '+880');
        const nextNum = String(rest.phoneNumber ?? existingUser.phoneNumber ?? '');
        const nextNorm = nextNum ? normBdPhone(nextCode, nextNum) : prevNorm;
        const rawPhotoPatch =
          rest.photoDataUrl !== undefined ? rest.photoDataUrl : rest.avatarUrl;
        const hasPhotoPatch = rest.photoDataUrl !== undefined || rest.avatarUrl !== undefined;
        const sanitizedPhoto = hasPhotoPatch
          ? rawPhotoPatch === ''
            ? ''
            : sanitizePermanentPhotoUrl(rawPhotoPatch)
          : resolvePreferredPhotoUrl(existingUser.photoDataUrl, existingUser.avatarUrl);
        const finalPhoto =
          hasPhotoPatch && rawPhotoPatch !== '' && !sanitizedPhoto
            ? resolvePreferredPhotoUrl(existingUser.photoDataUrl, existingUser.avatarUrl)
            : sanitizedPhoto;
        const updatedUser: UserProfile & { password?: string } = {
          ...existingUser,
          ...rest,
          avatarUrl: finalPhoto,
          photoDataUrl: finalPhoto,
          phoneCode: nextCode,
          phoneNumber: nextNum,
          normalizedPhone: nextNorm,
          updatedAt: now,
        };
        if (typeof newPassword === 'string' && newPassword.trim()) {
          updatedUser.password = newPassword.trim();
        }
        store.users[idx] = updatedUser;

        if (updatedUser.role === 'student') {
          // Strict 1:1 unique studentId match ONLY — NEVER match by phone number, guardian phone, ownerId, or name
          const directStuId = String(
            updatedUser.linkedStudentId || existingUser.linkedStudentId || ''
          ).trim();
          store.students = store.students.map((stu) => {
            const expectedUid = `usr_stu_${String(stu.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
            const matches = directStuId
              ? stu.id === directStuId
              : updatedUser.uid === expectedUid || updatedUser.id === expectedUid;
            if (!matches) return stu;
            return {
              ...stu,
              fullName: updatedUser.fullName || stu.fullName,
              ...(updatedUser.fullNameBn !== undefined ? { fullNameBn: updatedUser.fullNameBn } : {}),
              ...(updatedUser.fatherName !== undefined ? { fatherName: updatedUser.fatherName } : {}),
              ...(updatedUser.motherName !== undefined ? { motherName: updatedUser.motherName } : {}),
              ...(updatedUser.guardianName ? { guardianName: updatedUser.guardianName } : {}),
              ...(updatedUser.studentClass ? { className: updatedUser.studentClass } : {}),
              ...(updatedUser.studentRoll ? { rollNumber: updatedUser.studentRoll } : {}),
              ...(updatedUser.bloodGroup !== undefined ? { bloodGroup: updatedUser.bloodGroup } : {}),
              ...(updatedUser.dateOfBirth !== undefined ? { dateOfBirth: updatedUser.dateOfBirth } : {}),
              ...(updatedUser.gender !== undefined ? { gender: updatedUser.gender } : {}),
              ...(updatedUser.address !== undefined ? { address: updatedUser.address } : {}),
              ...(updatedUser.presentAddress !== undefined ? { presentAddress: updatedUser.presentAddress } : {}),
              ...(updatedUser.permanentAddress !== undefined
                ? { permanentAddress: updatedUser.permanentAddress }
                : {}),
              ...(updatedUser.sameAsPresentAddress !== undefined
                ? { sameAsPresentAddress: updatedUser.sameAsPresentAddress }
                : {}),
              ...(hasPhotoPatch ? { avatarUrl: finalPhoto, photoDataUrl: finalPhoto } : {}),
              phoneCode: nextCode,
              phoneNumber: nextNum,
              normalizedPhone: nextNorm,
              updatedAt: now,
            };
          });
        } else {
          const isTargetCoreHt = updatedUser.uid === 'core_headteacher_sohel';
          const safeUserSuffix = String(updatedUser.uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
          store.staff = store.staff.map((stf) => {
            const stfId = String(stf.id || '').trim();
            // Strict 1:1 matching ONLY — NEVER match by stf.ownerId (which records the creator/Headteacher)
            const matches = isTargetCoreHt
              ? stfId === 'stf_headteacher_sohel'
              : stfId !== 'stf_headteacher_sohel' &&
                (stfId === updatedUser.uid ||
                  stfId === `stf_usr_${updatedUser.uid}` ||
                  stfId === `stf_usr_${safeUserSuffix}` ||
                  updatedUser.uid === `usr_stf_${stfId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}` ||
                  (!stfId.startsWith('stf_usr_') &&
                    ((prevNorm && isSamePhoneNumber(stf.normalizedPhone, prevNorm)) ||
                      (nextNorm && isSamePhoneNumber(stf.normalizedPhone, nextNorm)))));
            if (!matches) return stf;
            return {
              ...stf,
              fullName: updatedUser.fullName || stf.fullName,
              ...(updatedUser.fullNameBn !== undefined ? { fullNameBn: updatedUser.fullNameBn } : {}),
              ...(updatedUser.email && !updatedUser.email.endsWith('@ccs.school')
                ? { email: updatedUser.email }
                : {}),
              ...(updatedUser.qualification !== undefined ? { qualification: updatedUser.qualification } : {}),
              ...(updatedUser.subjects !== undefined ? { subjects: updatedUser.subjects } : {}),
              ...(updatedUser.assignedClasses !== undefined ? { assignedClasses: updatedUser.assignedClasses } : {}),
              ...(updatedUser.assignedClassSubjects !== undefined
                ? { assignedClassSubjects: updatedUser.assignedClassSubjects }
                : {}),
              ...(updatedUser.bloodGroup !== undefined ? { bloodGroup: updatedUser.bloodGroup } : {}),
              ...(updatedUser.nidNumber !== undefined ? { nidNumber: updatedUser.nidNumber } : {}),
              ...(updatedUser.joiningDate !== undefined ? { joiningDate: updatedUser.joiningDate } : {}),
              ...(updatedUser.address !== undefined ? { address: updatedUser.address } : {}),
              ...(updatedUser.presentAddress !== undefined ? { presentAddress: updatedUser.presentAddress } : {}),
              ...(updatedUser.permanentAddress !== undefined
                ? { permanentAddress: updatedUser.permanentAddress }
                : {}),
              ...(updatedUser.sameAsPresentAddress !== undefined
                ? { sameAsPresentAddress: updatedUser.sameAsPresentAddress }
                : {}),
              ...(updatedUser.bio !== undefined ? { bio: updatedUser.bio } : {}),
              ...(updatedUser.avatarUrl !== undefined ? { avatarUrl: updatedUser.avatarUrl } : {}),
              ...(updatedUser.signatureDataUrl !== undefined
                ? { signatureDataUrl: updatedUser.signatureDataUrl }
                : {}),
              roleType: updatedUser.role as typeof stf.roleType,
              phoneCode: nextCode,
              phoneNumber: nextNum,
              normalizedPhone: nextNorm,
              updatedAt: now,
            };
          });
          if (updatedUser.role === 'headteacher' && updatedUser.signatureDataUrl !== undefined) {
            store.settings.headteacherSignature = updatedUser.signatureDataUrl || '';
          }
        }

        writeLocalStore(store);
        return { ok: true, user: stripPassword(updatedUser) } as unknown as T;
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'rejectAndDeleteUser') {
      const targetId = String(payload.userId || '');
      const target = store.users.find((u) => u.uid === targetId || u.id === targetId);
      const targetNorm = target
        ? target.normalizedPhone || normBdPhone(target.phoneCode || '+880', target.phoneNumber || '')
        : '';
      const removedIds = new Set<string>([targetId]);
      if (target) {
        removedIds.add(target.uid);
        removedIds.add(target.id);
        if (target.role === 'student') {
          store.students = store.students.filter((stu) => {
            const match =
              (target.linkedStudentId && stu.id === target.linkedStudentId) ||
              target.uid === `usr_stu_${stu.id}`;
            if (match) removedIds.add(stu.id);
            return !match;
          });
        } else {
          store.staff = store.staff.filter((stf) => {
            const match =
              (targetNorm && isSamePhoneNumber(stf.normalizedPhone, targetNorm)) ||
              stf.id === `stf_usr_${target.uid}` ||
              target.uid === `usr_stf_${stf.id}`;
            if (match) removedIds.add(stf.id);
            return !match;
          });
        }
      }
      store.users = store.users.filter((u) => u.uid !== targetId && u.id !== targetId);
      if (!target || target.role !== 'student') {
        store.phoneRegistry = store.phoneRegistry.filter(
          (r) =>
            !(targetNorm && isSamePhoneNumber(r.normalizedPhone, targetNorm)) &&
            !removedIds.has(r.entityId)
        );
      }
      store.deletedAccountIds = Array.from(
        new Set([...(store.deletedAccountIds || []), ...Array.from(removedIds).filter(Boolean)])
      ).slice(-2000);
      for (const rid of removedIds) {
        if (rid && !store.deletedIds.includes(rid)) store.deletedIds.push(rid);
      }
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }
    if (action === 'addStudent') {
      const code = String(payload.phoneCode || '+880');
      const norm = normBdPhone(code, String(payload.phoneNumber || ''));
      const targetClass = String(payload.className || '').trim();
      const targetSession = String(payload.session || store.settings.academicSession || '2026').trim();
      const targetRoll = String(payload.rollNumber || '').trim();
      const dup = findDuplicateClassSessionRollStudent(store.students, {
        className: targetClass,
        session: targetSession,
        rollNumber: targetRoll,
        defaultSession: String(store.settings.academicSession || '2026'),
      });
      if (dup) {
        throw new Error(formatDuplicateClassSessionRollError(targetRoll, targetClass, targetSession, 'en'));
      }
      const uniqueStudentId = generateUniqueStudentId(
        store.students,
        String(payload.session || store.settings.academicSession || '2026')
      );
      const rec = {
        ...payload,
        id: uniqueStudentId,
        phoneCode: code,
        phoneNumber: toSubscriberNumber(norm || payload.phoneNumber, code),
        normalizedPhone: norm,
        createdAt: now,
        updatedAt: now,
      } as unknown as StudentRecord;
      store.students.push(rec);
      migrateAndSyncLocalStore(store);
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }
    if (action === 'updateStudent') {
      const idx = store.students.findIndex((s) => s.id === payload.studentId);
      if (idx >= 0) {
        const existing = store.students[idx];
        const patch = (payload.patch || {}) as Record<string, unknown>;
        const nextStatus = String(patch.status ?? existing.status ?? 'active');
        if (nextStatus !== 'left' && nextStatus !== 'alumni') {
          const nextClass = String(patch.className ?? existing.className ?? '').trim();
          const nextSession = String(
            patch.session ?? existing.session ?? store.settings.academicSession ?? '2026'
          ).trim();
          const nextRoll = String(patch.rollNumber ?? existing.rollNumber ?? '').trim();
          const dup = findDuplicateClassSessionRollStudent(store.students, {
            className: nextClass,
            session: nextSession,
            rollNumber: nextRoll,
            excludeStudentId: existing.id,
            defaultSession: String(store.settings.academicSession || '2026'),
          });
          if (dup) {
            throw new Error(formatDuplicateClassSessionRollError(nextRoll, nextClass, nextSession, 'en'));
          }
        }
        const prevNorm = existing.normalizedPhone || normBdPhone(existing.phoneCode || '+880', existing.phoneNumber || '');
        const nextCode = String(patch.phoneCode ?? existing.phoneCode ?? '+880');
        const nextNum = String(patch.phoneNumber ?? existing.phoneNumber ?? '');
        const nextNorm = nextNum ? normBdPhone(nextCode, nextNum) : prevNorm;
        const rawStuPhotoPatch =
          patch.photoDataUrl !== undefined ? patch.photoDataUrl : patch.avatarUrl;
        const hasStuPhotoPatch =
          patch.photoDataUrl !== undefined || patch.avatarUrl !== undefined;
        const sanitizedStuPhoto = hasStuPhotoPatch
          ? rawStuPhotoPatch === ''
            ? ''
            : sanitizePermanentPhotoUrl(rawStuPhotoPatch)
          : resolvePreferredPhotoUrl(existing.photoDataUrl, existing.avatarUrl);
        const finalStuPhoto =
          hasStuPhotoPatch && rawStuPhotoPatch !== '' && !sanitizedStuPhoto
            ? resolvePreferredPhotoUrl(existing.photoDataUrl, existing.avatarUrl)
            : sanitizedStuPhoto;
        const updatedStu: StudentRecord = {
          ...existing,
          ...(patch as Partial<StudentRecord>),
          avatarUrl: finalStuPhoto,
          photoDataUrl: finalStuPhoto,
          phoneCode: nextCode,
          phoneNumber: nextNum,
          normalizedPhone: nextNorm,
          updatedAt: now,
        };
        store.students[idx] = updatedStu;
        // Keep existing exam results synced with updated student fullName / rollNumber
        store.results = store.results.map((r) =>
          r.studentId === existing.id
            ? {
                ...r,
                studentName: updatedStu.fullName || r.studentName,
                rollNumber: updatedStu.rollNumber || r.rollNumber,
                updatedAt: now,
              }
            : r
        );
        const expectedUid = `usr_stu_${String(existing.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
        store.users = store.users.map((u) => {
          if (u.role !== 'student') return u;
          const matches =
            u.linkedStudentId === existing.id ||
            u.uid === expectedUid ||
            u.id === expectedUid;
          if (!matches) return u;
          return {
            ...u,
            fullName: String(patch.fullName ?? u.fullName),
            phoneCode: nextCode,
            phoneNumber: nextNum,
            normalizedPhone: nextNorm,
            ...(hasStuPhotoPatch ? { avatarUrl: finalStuPhoto, photoDataUrl: finalStuPhoto } : {}),
            updatedAt: now,
          };
        });
        const sibSynced = syncStudentSiblingIds(store.students);
        if (sibSynced.changed) {
          store.students = sibSynced.students;
        }
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'cleanupDuplicateRecords') {
      // Strict Safety Rule: NEVER auto-delete or auto-merge accounts.
      return {
        ok: true,
        removedStudentIds: [],
        removedResultIds: [],
      } as unknown as T;
    }
    if (action === 'deleteStudent') {
      const studentId = String(payload.studentId || '');
      store.students = store.students.filter((s) => s.id !== studentId);
      const removedIds = new Set<string>([studentId]);
      const expectedUid = `usr_stu_${String(studentId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
      store.users = store.users.filter((u) => {
        if (u.role !== 'student') return true;
        const match =
          u.linkedStudentId === studentId ||
          u.uid === expectedUid ||
          u.id === expectedUid;
        if (match) removedIds.add(u.uid);
        return !match;
      });
      store.phoneRegistry = store.phoneRegistry.filter((r) => !removedIds.has(r.entityId));
      store.deletedAccountIds = Array.from(
        new Set([...(store.deletedAccountIds || []), ...Array.from(removedIds).filter(Boolean)])
      ).slice(-2000);
      for (const rid of removedIds) {
        if (rid && !store.deletedIds.includes(rid)) store.deletedIds.push(rid);
      }
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }
    if (action === 'addStaff') {
      const code = String(payload.phoneCode || '+880');
      const norm = normBdPhone(code, String(payload.phoneNumber || ''));
      const staffPrefix = String(payload.roleType || '').toLowerCase() === 'teacher' ? 'TCH' : 'STF';
      const uniqueStaffId = generateUniqueAccountId(
        staffPrefix,
        store.staff.map((m) => m.id),
        String(store.settings?.academicSession || '2026')
      );
      const cleanStaffPhoto = resolvePreferredPhotoUrl(payload.photoDataUrl, payload.avatarUrl);
      const rec = {
        ...payload,
        id: uniqueStaffId,
        avatarUrl: cleanStaffPhoto,
        photoDataUrl: cleanStaffPhoto,
        phoneCode: code,
        phoneNumber: toSubscriberNumber(norm || payload.phoneNumber, code),
        normalizedPhone: norm,
        createdAt: now,
        updatedAt: now,
      } as unknown as StaffMember;
      store.staff.push(rec);
      migrateAndSyncLocalStore(store);
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }
    if (action === 'updateStaff') {
      const idx = store.staff.findIndex((s) => s.id === payload.staffId);
      if (idx >= 0) {
        const existing = store.staff[idx];
        const patch = (payload.patch || {}) as Record<string, unknown>;
        const prevNorm = existing.normalizedPhone || normBdPhone(existing.phoneCode || '+880', existing.phoneNumber || '');
        const nextCode = String(patch.phoneCode ?? existing.phoneCode ?? '+880');
        const nextNum = String(patch.phoneNumber ?? existing.phoneNumber ?? '');
        const nextNorm = nextNum ? normBdPhone(nextCode, nextNum) : prevNorm;
        const updatedStaffRec = {
          ...existing,
          ...(patch as Partial<StaffMember>),
          phoneCode: nextCode,
          phoneNumber: nextNum,
          normalizedPhone: nextNorm,
          updatedAt: now,
        };
        store.staff[idx] = updatedStaffRec;

        const isCoreHtStaff = existing.id === 'stf_headteacher_sohel';
        const safeStaffSuffix = String(existing.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        store.users = store.users.map((u) => {
          if (u.role === 'student') return u;
          const matches = isCoreHtStaff
            ? u.uid === 'core_headteacher_sohel' || u.id === 'core_headteacher_sohel'
            : u.uid !== 'core_headteacher_sohel' &&
              (u.uid === existing.id ||
                u.id === existing.id ||
                u.uid === `usr_stf_${safeStaffSuffix}` ||
                existing.id === `stf_usr_${u.uid}` ||
                (!existing.id.startsWith('stf_usr_') &&
                  prevNorm &&
                  isSamePhoneNumber(u.normalizedPhone, prevNorm)));
          if (!matches) return u;
          return {
            ...u,
            fullName: String(patch.fullName ?? u.fullName),
            ...(patch.fullNameBn !== undefined ? { fullNameBn: String(patch.fullNameBn) } : {}),
            phoneCode: nextCode,
            phoneNumber: nextNum,
            normalizedPhone: nextNorm,
            ...(patch.avatarUrl !== undefined ? { avatarUrl: String(patch.avatarUrl) } : {}),
            ...(patch.signatureDataUrl !== undefined
              ? { signatureDataUrl: String(patch.signatureDataUrl) }
              : {}),
            updatedAt: now,
          };
        });

        // Keep any Class Teacher assignments referencing this staffId in sync with their real name & phone
        if (store.settings?.classTeachers && typeof store.settings.classTeachers === 'object') {
          const nextCt: Record<string, Record<string, unknown>> = {
            ...(store.settings.classTeachers as Record<string, Record<string, unknown>>),
          };
          let ctChanged = false;
          for (const [clsKey, ctVal] of Object.entries(nextCt)) {
            if (ctVal && typeof ctVal === 'object' && ctVal.staffId === existing.id) {
              nextCt[clsKey] = {
                ...ctVal,
                name: updatedStaffRec.fullName || String(ctVal.name || ''),
                nameBn: updatedStaffRec.fullNameBn || String(ctVal.nameBn || ''),
                phone: updatedStaffRec.normalizedPhone || String(ctVal.phone || ''),
              };
              ctChanged = true;
            }
          }
          if (ctChanged) {
            store.settings.classTeachers = nextCt;
          }
        }
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'deleteStaff') {
      const staffId = String(payload.staffId || '');
      const existing = store.staff.find((s) => s.id === staffId);
      const existingNorm = existing
        ? existing.normalizedPhone || normBdPhone(existing.phoneCode || '+880', existing.phoneNumber || '')
        : '';
      store.staff = store.staff.filter((s) => s.id !== staffId);
      const removedIds = new Set<string>([staffId]);
      store.users = store.users.filter((u) => {
        if (u.role === 'student' || u.isProtected || u.uid === 'core_admin_main') return true;
        const match =
          (existingNorm && isSamePhoneNumber(u.normalizedPhone, existingNorm)) ||
          u.uid === `usr_stf_${staffId}` ||
          staffId === `stf_usr_${u.uid}`;
        if (match) removedIds.add(u.uid);
        return !match;
      });
      store.phoneRegistry = store.phoneRegistry.filter(
        (r) =>
          !(existingNorm && isSamePhoneNumber(r.normalizedPhone, existingNorm)) &&
          !removedIds.has(r.entityId)
      );
      store.deletedAccountIds = Array.from(
        new Set([...(store.deletedAccountIds || []), ...Array.from(removedIds).filter(Boolean)])
      ).slice(-2000);
      for (const rid of removedIds) {
        if (rid && !store.deletedIds.includes(rid)) store.deletedIds.push(rid);
      }
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }
    if (action === 'restoreSchoolBackup') {
      const backup = (payload.backup || {}) as Partial<LocalStoreShape>;
      const combinedDeletedAcc = Array.from(
        new Set([
          ...(store.deletedAccountIds || []),
          ...(Array.isArray(backup.deletedAccountIds) ? backup.deletedAccountIds : []),
        ])
      ).slice(-2000);
      const combinedDeleted = Array.from(
        new Set([
          ...(store.deletedIds || []),
          ...(Array.isArray(backup.deletedIds) ? backup.deletedIds : []),
          ...combinedDeletedAcc,
        ])
      ).slice(-2000);
      const delSet = new Set(combinedDeleted);
      const merged: LocalStoreShape = {
        ...store,
        ...backup,
        deletedIds: combinedDeleted,
        deletedAccountIds: combinedDeletedAcc,
        users: (Array.isArray(backup.users) && backup.users.length > 0 ? backup.users : store.users).filter(
          (u) => !delSet.has(u.uid) && !delSet.has(u.id)
        ),
        students: (Array.isArray(backup.students) ? backup.students : store.students).filter(
          (s) => !delSet.has(s.id)
        ),
        staff: (Array.isArray(backup.staff) && backup.staff.length > 0 ? backup.staff : store.staff).filter(
          (s) => !delSet.has(s.id)
        ),
      };
      const { store: migrated } = migrateAndSyncLocalStore(merged);
      writeLocalStore(migrated);
      return { ok: true } as unknown as T;
    }

    if (action === 'issueCertificate') {
      const normKey = (v: unknown) =>
        String(v || '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ');
      const extractYear = (sessionVal: unknown, fallbackVal?: unknown): string => {
        const m1 = String(sessionVal || '').match(/\b(19|20)\d{2}\b/g);
        if (m1 && m1.length > 0) return m1[m1.length - 1];
        const m2 = String(fallbackVal || '').match(/\b(19|20)\d{2}\b/g);
        if (m2 && m2.length > 0) return m2[m2.length - 1];
        return String(new Date().getFullYear());
      };

      const eduYear = extractYear(
        payload.session || store.settings?.academicSession,
        payload.issueDate
      );
      const eduYearNum = Number.parseInt(eduYear, 10) || new Date().getFullYear();
      const fixedIssueDate = `${eduYearNum + 1}-01-02`;
      const targetStudent = normKey(payload.studentName);
      const targetFather = normKey(payload.fatherName || payload.guardianName);
      const targetMother = normKey(payload.motherName);

      const list = Array.isArray(store.certificates) ? store.certificates : [];
      const matches = list.filter((existing) => {
        const refYearMatch = String(existing.certificateNo || '').match(/^CCSC-(\d{4})-\d+$/i);
        const exYear = extractYear(
          existing.session || (refYearMatch ? refYearMatch[1] : ''),
          existing.issueDate
        );
        return (
          exYear === eduYear &&
          normKey(existing.studentName) === targetStudent &&
          normKey(existing.fatherName || existing.guardianName) === targetFather &&
          normKey(existing.motherName) === targetMother
        );
      });

      if (matches.length > 0) {
        const existingRecord =
          matches.find((c) => /^CCSC-\d{4}-\d+$/i.test(String(c.certificateNo || ''))) ||
          matches[matches.length - 1];
        return { ok: true, record: existingRecord, alreadyExists: true } as unknown as T;
      }

      let maxSerial = 0;
      const pattern = new RegExp(`^CCSC-${eduYear}-(\\d+)$`, 'i');
      for (const existing of list) {
        const m = String(existing.certificateNo || '').trim().match(pattern);
        if (m) {
          const num = Number.parseInt(m[1], 10);
          if (Number.isFinite(num) && num > maxSerial) maxSerial = num;
        }
      }
      const certificateNo = `CCSC-${eduYear}-${String(maxSerial + 1).padStart(3, '0')}`;
      const rawRemarks = String(payload.remarks || '').trim().slice(0, 400);
      const cleanRemarks = /[\u0980-\u09FF]/.test(rawRemarks) ? '' : rawRemarks;

      const rec = {
        ...payload,
        id,
        certificateNo,
        session: eduYear,
        issueDate: fixedIssueDate,
        remarks: cleanRemarks,
        createdAt: now,
        updatedAt: now,
      } as unknown as (typeof list)[number];
      store.certificates = [rec, ...list];
      writeLocalStore(store);
      return { ok: true, record: rec, alreadyExists: false } as unknown as T;
    }

    if (action === 'collectFee') {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const matchedStudent = store.students.find((s) => s.id === payload.studentId);
      const sessionStr = String(
        payload.session || store.settings?.academicSession || new Date().getFullYear()
      );
      const receiptYear = sessionStr.match(/\d{4}/)?.[0] || String(new Date().getFullYear());
      const seqPrefix = `CCS-REC-${receiptYear}-`;
      const existingFees = Array.isArray(store.fees) ? store.fees : [];
      let maxSeq = 0;
      for (const existing of existingFees) {
        const rNo = String(existing.receiptNo || '');
        if (rNo.startsWith(seqPrefix)) {
          const parsed = Number(rNo.slice(seqPrefix.length).replace(/\D/g, ''));
          if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
        }
      }
      const nextSeq = Math.max(maxSeq + 1, existingFees.length + 1);
      const receiptNo = `${seqPrefix}${String(nextSeq).padStart(4, '0')}`;
      const rec: FeeReceiptRecord = {
        id: `fee_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        receiptNo,
        studentId: String(payload.studentId || ''),
        studentName: String(payload.studentName || matchedStudent?.fullName || 'Student'),
        studentOwnerPhone: String(payload.studentOwnerPhone || matchedStudent?.normalizedPhone || ''),
        className: String(payload.className || matchedStudent?.className || ''),
        rollNumber: String(payload.rollNumber || matchedStudent?.rollNumber || ''),
        feeType: String(payload.feeType || 'Monthly Fee'),
        month: String(payload.month || ''),
        session: sessionStr,
        amount: Math.max(0, Math.round(Number(payload.amount) || 0)),
        ...(Number(payload.discountApplied) > 0
          ? { discountApplied: Math.round(Number(payload.discountApplied)) }
          : {}),
        ...(payload.discountNote ? { discountNote: String(payload.discountNote) } : {}),
        paymentMethod: (payload.paymentMethod as FeeReceiptRecord['paymentMethod']) || 'Cash',
        notes: String(payload.notes || ''),
        collectedBy: activeUser?.uid || activeUid || 'core_headteacher_sohel',
        collectedByName:
          activeUser?.fullName || (activeUser?.role === 'admin' ? 'Admin' : 'Md. Sohel Rana'),
        schoolId: 'ccs_main',
        createdAt: now,
        updatedAt: now,
      };
      store.fees = [rec, ...(Array.isArray(store.fees) ? store.fees : [])];
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }

    if (action === 'updateFee') {
      const feeId = String(payload.feeId || '');
      const idx = store.fees.findIndex((f) => f.id === feeId);
      if (idx >= 0) {
        const { feeId: _ignored, ...rest } = payload;
        store.fees[idx] = {
          ...store.fees[idx],
          ...(rest as Partial<FeeReceiptRecord>),
          updatedAt: now,
        };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }

    if (action === 'deleteFee') {
      const feeId = String(payload.feeId || '');
      store.fees = store.fees.filter((f) => f.id !== feeId);
      if (feeId && !store.deletedIds.includes(feeId)) {
        store.deletedIds.push(feeId);
      }
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (action === 'saveExamRoutineSheet') {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const sheets = Array.isArray(store.examRoutineSheets) ? store.examRoutineSheets : [];
      const existingIdx = payload.id
        ? sheets.findIndex((s) => s.id === payload.id)
        : sheets.findIndex(
            (s) =>
              s.examKey === payload.examKey &&
              String(s.session || '') === String(payload.session || '')
          );
      const existing = existingIdx >= 0 ? sheets[existingIdx] : null;
      const submitForApproval = Boolean(payload.submitForApproval);
      const isHead = activeUser?.role === 'headteacher';
      const nextStatus: MasterExamRoutineRecord['status'] = submitForApproval
        ? isHead
          ? 'published'
          : 'pending_headteacher'
        : existing?.status === 'published'
          ? 'published'
          : 'draft';
      const sheet: MasterExamRoutineRecord = {
        id: existing?.id || String(payload.id || `ers_${Date.now()}`),
        examKey: String(payload.examKey || 'first_terminal'),
        examName: String(payload.examName || 'Examination'),
        session: String(
          payload.session || store.settings?.academicSession || String(new Date().getFullYear())
        ),
        startTime: String(payload.startTime || '10:00'),
        endTime: String(payload.endTime || '12:00'),
        rows: Array.isArray(payload.rows) ? (payload.rows as MasterExamRoutineRecord['rows']) : [],
        status: nextStatus,
        createdBy: existing?.createdBy || activeUser?.uid || activeUid || '',
        createdByName: existing?.createdByName || activeUser?.fullName || 'Teacher',
        ...(submitForApproval ? { submittedAt: now } : {}),
        ...(nextStatus === 'published'
          ? {
              headteacherApprovedBy: activeUser?.uid || activeUid || '',
              headteacherApprovedByName: activeUser?.fullName || 'Headteacher',
              headteacherApprovedAt: now,
            }
          : {}),
        schoolId: 'ccs_main',
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      if (existingIdx >= 0) {
        sheets[existingIdx] = sheet;
      } else {
        sheets.unshift(sheet);
      }
      store.examRoutineSheets = sheets;
      writeLocalStore(store);
      return { ok: true, sheet } as unknown as T;
    }

    if (action === 'approveExamRoutineSheet' || action === 'rejectExamRoutineSheet') {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const sheetId = String(payload.sheetId || payload.id || '');
      const idx = store.examRoutineSheets.findIndex((s) => s.id === sheetId);
      if (idx >= 0) {
        store.examRoutineSheets[idx] = {
          ...store.examRoutineSheets[idx],
          status: action === 'approveExamRoutineSheet' ? 'published' : 'draft',
          headteacherApprovedBy: activeUser?.uid || activeUid || '',
          headteacherApprovedByName: activeUser?.fullName || 'Headteacher',
          headteacherApprovedAt: now,
          updatedAt: now,
        };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }

    if (action === 'saveSubjectMarksBatch') {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const isStrictHeadteacher = activeUser?.role === 'headteacher';
      const lockedMsg =
        'Marks are locked after entry. Contact Headteacher Md Sohel Rana for any corrections.';
      const examName = String(payload.examName || '').trim();
      const session = String(payload.session || store.settings?.academicSession || '').trim();
      const className = String(payload.className || '').trim();
      const rawSubjectCode = String(payload.subjectCode || '').trim();
      const rawSubjectName = String(payload.subject || '').trim();
      const official = resolveOfficialSubject(rawSubjectName, rawSubjectCode);
      const subjectCode = String(official.code || rawSubjectCode).trim();
      const subjectName = official.name || rawSubjectName;
      const fullMarks = Math.max(1, parseSafeMarkNumber(payload.fullMarks) ?? 100);
      const parsedPass = parseSafeMarkNumber(payload.passMarks);
      const passMarks =
        parsedPass !== null ? Math.min(fullMarks, parsedPass) : Math.round((fullMarks * 33) / 100);
      const writtenFull =
        payload.writtenFull !== undefined ? Number(payload.writtenFull) : undefined;
      const oralFull = payload.oralFull !== undefined ? Number(payload.oralFull) : undefined;
      const practicalFull =
        payload.practicalFull !== undefined ? Number(payload.practicalFull) : undefined;
      const entries = Array.isArray(payload.entries)
        ? (payload.entries as Array<Record<string, unknown>>)
        : [];
      const rawClearStudentIds = Array.isArray(payload.clearStudentIds)
        ? (payload.clearStudentIds as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
        : [];
      if (!isStrictHeadteacher && rawClearStudentIds.length > 0) {
        throw new Error(lockedMsg);
      }
      const targetBucket = { className, examName, session };
      const targetSubKey = normalizeSubjectKey(subjectName, subjectCode);
      const gradeScale = normalizeMarkSystemConfig(
        store.settings?.markSystem as Parameters<typeof normalizeMarkSystemConfig>[0]
      ).gradeScale;
      const updatedRecords: ExamResultRecord[] = [];
      const deletedIds: string[] = [];

      for (const entry of entries) {
        const studentId = String(entry.studentId || '').trim();
        if (!studentId) continue;
        const matchingIndices: number[] = [];
        store.results.forEach((r, rIdx) => {
          if (r.studentId === studentId && isSameExamBucket(r, targetBucket, session)) {
            matchingIndices.push(rIdx);
          }
        });
        const idx = matchingIndices.length > 0 ? matchingIndices[0] : -1;
        const existing = idx >= 0 ? store.results[idx] : null;
        const prevSubs = mergeSubjectMarksList(
          matchingIndices.map((mIdx) =>
            Array.isArray(store.results[mIdx]?.subjects) ? store.results[mIdx].subjects : []
          ),
          gradeScale
        );
        const sIdx = prevSubs.findIndex(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) === targetSubKey
        );
        // Non-Headteacher roles cannot modify already-saved marks
        if (!isStrictHeadteacher && sIdx >= 0) {
          continue;
        }
        const written = parseSafeMarkNumber(entry.writtenMarks);
        const oral = parseSafeMarkNumber(entry.oralMarks);
        const practical = parseSafeMarkNumber(entry.practicalMarks);
        const rawObtained = parseSafeMarkNumber(entry.obtainedMarks ?? entry.obtained);
        const hasComp = written !== null || oral !== null || practical !== null;
        const compSum = (written ?? 0) + (oral ?? 0) + (practical ?? 0);
        const obtainedMarks = hasComp
          ? compSum > 0
            ? Math.max(0, Math.min(fullMarks, compSum))
            : rawObtained !== null && rawObtained > 0
              ? Math.max(0, Math.min(fullMarks, rawObtained))
              : 0
          : rawObtained !== null
            ? Math.max(0, Math.min(fullMarks, rawObtained))
            : 0;
        const subGrade = scoreToGrade(obtainedMarks, fullMarks, passMarks, gradeScale);
        const subObj = {
          subjectId: targetSubKey,
          subjectCode,
          subject: subjectName,
          fullMarks,
          passMarks,
          ...(writtenFull !== undefined ? { writtenFull } : {}),
          ...(oralFull !== undefined ? { oralFull } : {}),
          ...(practicalFull !== undefined ? { practicalFull } : {}),
          obtainedMarks,
          grade: subGrade.grade,
          gpa: subGrade.gpa,
          ...(written !== null ? { writtenMarks: written } : {}),
          ...(oral !== null ? { oralMarks: oral } : {}),
          ...(practical !== null ? { practicalMarks: practical } : {}),
        };
        if (sIdx >= 0) prevSubs[sIdx] = { ...prevSubs[sIdx], ...subObj };
        else prevSubs.push(subObj);
        const overall = calculateOverallResult(prevSubs, gradeScale);
        const remainingClearedKeys = Array.from(
          new Set(
            (existing?.clearedSubjectKeys || [])
              .map((k) => normalizeClearedSubjectKey(k))
              .filter((k) => k && k !== targetSubKey)
          )
        );
        const student = store.students.find((s) => s.id === studentId);
        const detId =
          existing?.id ||
          buildDeterministicResultDocId({
            session,
            examName,
            className: className || student?.className || '',
            studentId,
          });
        const rec: ExamResultRecord = {
          id: detId,
          studentId,
          studentName: String(student?.fullName || entry.studentName || existing?.studentName || ''),
          className: className || student?.className || existing?.className || '',
          rollNumber: String(student?.rollNumber || entry.rollNumber || existing?.rollNumber || ''),
          examName,
          session,
          subjects: prevSubs.slice(0, 15),
          ...(remainingClearedKeys.length > 0 ? { clearedSubjectKeys: remainingClearedKeys } : {}),
          totalMarks: overall.totalMarks,
          obtainedTotal: overall.obtainedTotal,
          gpa: overall.gpa,
          letterGrade: overall.letterGrade,
          published: false,
          enteredBy: existing?.enteredBy || activeUser?.uid || activeUid || 'core_headteacher_sohel',
          schoolId: 'ccs_main',
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        };
        if (idx >= 0) {
          store.results[idx] = rec;
          // Prune any duplicate result records for this same (studentId, examBucket)
          for (let k = matchingIndices.length - 1; k >= 1; k -= 1) {
            const dupIdx = matchingIndices[k];
            const dupRec = store.results[dupIdx];
            if (dupRec?.id && dupRec.id !== rec.id) {
              deletedIds.push(dupRec.id);
            }
            store.results.splice(dupIdx, 1);
          }
        } else {
          store.results.unshift(rec);
        }
        updatedRecords.push(rec);
      }

      if (!isStrictHeadteacher && entries.length > 0 && updatedRecords.length === 0) {
        throw new Error(lockedMsg);
      }

      const clearStudentIds = isStrictHeadteacher ? rawClearStudentIds : [];
      const savedSet = new Set(entries.map((e) => String(e.studentId || '').trim()));
      let clearedCount = 0;

      for (const stuId of clearStudentIds) {
        if (!stuId || savedSet.has(stuId)) continue;
        const matchingIndices: number[] = [];
        store.results.forEach((r, rIdx) => {
          if (r.studentId === stuId && isSameExamBucket(r, targetBucket, session)) {
            matchingIndices.push(rIdx);
          }
        });
        if (matchingIndices.length === 0) continue;
        const primaryIdx = matchingIndices[0];
        const existing = store.results[primaryIdx];
        const prevSubs = mergeSubjectMarksList(
          matchingIndices.map((mIdx) =>
            Array.isArray(store.results[mIdx]?.subjects) ? store.results[mIdx].subjects : []
          ),
          gradeScale
        );
        const remainingSubs = prevSubs.filter(
          (s) => normalizeSubjectKey(s.subject, s.subjectCode, s.subjectId) !== targetSubKey
        );
        if (remainingSubs.length === prevSubs.length) continue;
        clearedCount += 1;
        if (remainingSubs.length === 0) {
          for (let k = matchingIndices.length - 1; k >= 0; k -= 1) {
            const dRec = store.results[matchingIndices[k]];
            if (dRec?.id) deletedIds.push(dRec.id);
            store.results.splice(matchingIndices[k], 1);
          }
        } else {
          const overall = calculateOverallResult(remainingSubs, gradeScale);
          const nextClearedKeys = Array.from(
            new Set([
              ...(existing.clearedSubjectKeys || [])
                .map((k) => normalizeClearedSubjectKey(k))
                .filter(Boolean),
              targetSubKey,
            ])
          );
          const rec: ExamResultRecord = {
            ...existing,
            subjects: remainingSubs.slice(0, 15),
            clearedSubjectKeys: nextClearedKeys,
            totalMarks: overall.totalMarks,
            obtainedTotal: overall.obtainedTotal,
            gpa: overall.gpa,
            letterGrade: overall.letterGrade,
            updatedAt: now,
          };
          store.results[primaryIdx] = rec;
          for (let k = matchingIndices.length - 1; k >= 1; k -= 1) {
            const dRec = store.results[matchingIndices[k]];
            if (dRec?.id && dRec.id !== rec.id) deletedIds.push(dRec.id);
            store.results.splice(matchingIndices[k], 1);
          }
          updatedRecords.push(rec);
        }
      }

      const savedIdSet = new Set(
        updatedRecords.map((r) => String(r?.id || '')).filter(Boolean)
      );
      const effectiveDeletedIds = Array.from(
        new Set(deletedIds.filter((id) => id && !savedIdSet.has(id)))
      );
      const existingDeletedIds = Array.isArray(store.deletedIds)
        ? store.deletedIds.filter((id) => !savedIdSet.has(id))
        : [];
      store.deletedIds = Array.from(new Set([...existingDeletedIds, ...effectiveDeletedIds]));
      writeLocalStore(store);
      return {
        ok: true,
        updatedCount: updatedRecords.length,
        clearedCount,
        deletedIds: effectiveDeletedIds,
        records: updatedRecords,
      } as unknown as T;
    }

    if (action === 'updateAdmission') {
      const admId = String(payload.admissionId || payload.id || '');
      const idx = store.admissions.findIndex((a) => a.id === admId);
      if (idx >= 0) {
        const patchObj = (payload.patch || payload) as Partial<AdmissionRecord>;
        store.admissions[idx] = { ...store.admissions[idx], ...patchObj, updatedAt: now };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }

    if (action === 'approveAdmission') {
      const admId = String(payload.admissionId || payload.id || '');
      const idx = store.admissions.findIndex((a) => a.id === admId);
      let createdReceipt: FeeReceiptRecord | undefined;
      if (idx >= 0) {
        const adm = store.admissions[idx];
        const grossFee = Number(payload.admissionFeeAmount || 0) || 0;
        const discount = Math.max(0, Math.min(grossFee, Number(payload.admissionFeeDiscount || 0) || 0));
        const netFee = Math.max(0, grossFee - discount);
        const feeStatus = (payload.admissionFeeStatus as AdmissionRecord['admissionFeeStatus']) || 'unpaid';
        const feePaid =
          feeStatus === 'paid'
            ? netFee
            : feeStatus === 'partial'
              ? Math.max(0, Math.min(netFee, Number(payload.admissionFeePaidAmount || 0) || 0))
              : 0;
        const method =
          payload.paymentMethod === 'bKash' ||
          payload.paymentMethod === 'Nagad' ||
          payload.paymentMethod === 'Bank'
            ? payload.paymentMethod
            : 'Cash';
        const receiptNo = feePaid > 0 ? `CCS-${Date.now().toString().slice(-6)}` : undefined;
        const assignedSection = String(payload.section || 'A').trim() || 'A';
        const assignedSession = String(
          payload.session || adm.admissionYear || store.settings.academicSession || '2026'
        ).trim();
        const assignedRoll = String(payload.rollNumber || store.students.length + 1).trim();
        const dupAdmRoll = findDuplicateClassSessionRollStudent(store.students, {
          className: adm.appliedClass,
          session: assignedSession,
          rollNumber: assignedRoll,
          defaultSession: String(store.settings.academicSession || '2026'),
        });
        if (dupAdmRoll) {
          throw new Error(
            formatDuplicateClassSessionRollError(assignedRoll, adm.appliedClass, assignedSession, 'en')
          );
        }

        store.admissions[idx] = {
          ...adm,
          status: 'approved',
          admissionYear: assignedSession,
          admissionFeeAmount: grossFee,
          ...(discount > 0 ? { admissionFeeDiscount: discount } : {}),
          admissionFeeStatus: feeStatus,
          admissionFeePaidAmount: feePaid,
          ...(feePaid > 0 ? { admissionFeePaymentMethod: method } : {}),
          ...(receiptNo ? { admissionFeeReceiptNo: receiptNo } : {}),
          updatedAt: now,
        };

        const stuId = generateUniqueStudentId(store.students, assignedSession);
        const enrolledStudent: StudentRecord = {
          id: stuId,
          fullName: adm.applicantName,
          fullNameBn: adm.applicantNameBn,
          fatherName: adm.fatherName,
          fatherNameBn: adm.fatherNameBn,
          motherName: adm.motherName,
          motherNameBn: adm.motherNameBn,
          ...(adm.studentPhotoUrl && sanitizePermanentPhotoUrl(adm.studentPhotoUrl)
            ? {
                avatarUrl: sanitizePermanentPhotoUrl(adm.studentPhotoUrl),
                photoDataUrl: sanitizePermanentPhotoUrl(adm.studentPhotoUrl),
              }
            : {}),
          className: adm.appliedClass,
          section: assignedSection,
          rollNumber: assignedRoll,
          session: assignedSession,
          guardianName: adm.guardianName,
          phoneCode: adm.phoneCode || '+880',
          phoneNumber: adm.phoneNumber || '',
          normalizedPhone: adm.normalizedPhone,
          address: adm.address || '',
          ...(adm.presentAddress ? { presentAddress: adm.presentAddress } : {}),
          ...(adm.permanentAddress ? { permanentAddress: adm.permanentAddress } : {}),
          ...(adm.sameAsPresentAddress !== undefined
            ? { sameAsPresentAddress: adm.sameAsPresentAddress }
            : {}),
          ...(adm.identityDocType ? { identityDocType: adm.identityDocType } : {}),
          ...(adm.identityDoc ? { identityDoc: adm.identityDoc } : {}),
          ...(adm.fatherNidDoc ? { fatherNidDoc: adm.fatherNidDoc } : {}),
          ...(adm.motherNidDoc ? { motherNidDoc: adm.motherNidDoc } : {}),
          ...(adm.nidDocuments ? { nidDocuments: adm.nidDocuments } : {}),
          dateOfBirth: adm.dateOfBirth || '',
          gender: adm.gender || 'Male',
          status: 'active',
          admissionType: 'new_admission',
          admissionYear: assignedSession,
          includeAdmissionFee: true,
          admissionFeeAmount: grossFee,
          ...(discount > 0 ? { admissionFeeDiscount: discount } : {}),
          admissionFeeStatus: feeStatus,
          admissionFeePaidAmount: feePaid,
          ...(feePaid > 0 ? { admissionFeePaymentMethod: method } : {}),
          ...(receiptNo ? { admissionFeeReceiptNo: receiptNo } : {}),
          ...(grossFee > 0 ? { dafEnabled: true, customAdmissionFee: netFee } : {}),
          schoolId: 'ccs_main',
          ownerId: activeUid || 'admin',
          createdAt: now,
          updatedAt: now,
        };
        store.students.push(enrolledStudent);

        // Strictly update ONLY this newly enrolled student's own login account (NEVER match siblings by phone!)
        const expectedEnrolledUid = `usr_stu_${stuId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
        const cleanAdmissionPhoto = sanitizePermanentPhotoUrl(adm.studentPhotoUrl);
        if (cleanAdmissionPhoto) {
          store.users = store.users.map((u) =>
            u.role === 'student' &&
            (u.linkedStudentId === stuId || u.uid === expectedEnrolledUid || u.id === expectedEnrolledUid)
              ? { ...u, avatarUrl: cleanAdmissionPhoto, photoDataUrl: cleanAdmissionPhoto, updatedAt: now }
              : u
          );
        }

        if (feePaid > 0 && receiptNo) {
          const activeUser =
            store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
          createdReceipt = {
            id: `fee-${Date.now().toString(36)}`,
            receiptNo,
            studentId: stuId,
            studentName: adm.applicantName,
            studentOwnerPhone: adm.normalizedPhone,
            className: adm.appliedClass,
            rollNumber: assignedRoll,
            feeType: 'Admission Fee',
            month: '',
            session: assignedSession,
            amount: feePaid,
            ...(discount > 0 ? { discountApplied: discount } : {}),
            ...(payload.discountNote ? { discountNote: String(payload.discountNote) } : {}),
            paymentMethod: method,
            notes:
              feeStatus === 'partial'
                ? `Partial Admission Fee collected at enrollment (Net Payable: ৳${netFee})`
                : 'Admission Fee collected at enrollment',
            collectedBy: activeUser?.uid || activeUid || 'admin',
            collectedByName: activeUser?.fullName || 'School Admin',
            schoolId: 'ccs_main',
            createdAt: now,
            updatedAt: now,
          };
          store.fees.unshift(createdReceipt);
        }

        migrateAndSyncLocalStore(store);
        writeLocalStore(store);
        return { ok: true, student: enrolledStudent, receipt: createdReceipt } as unknown as T;
      }
      return { ok: true, receipt: createdReceipt } as unknown as T;
    }

    if (action === 'rejectAndDeleteAdmission') {
      const admId = String(payload.admissionId || payload.id || '');
      store.admissions = store.admissions.filter((a) => a.id !== admId);
      if (admId && !store.deletedIds.includes(admId)) store.deletedIds.push(admId);
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (action === 'toggleArchiveNotice') {
      const noticeId = String(payload.noticeId || '');
      const idx = store.notices.findIndex((n) => n.id === noticeId);
      if (idx >= 0) {
        store.notices[idx] = {
          ...store.notices[idx],
          status: store.notices[idx].status === 'published' ? 'archived' : 'published',
          updatedAt: now,
        };
        writeLocalStore(store);
      }
      return { ok: true, record: idx >= 0 ? store.notices[idx] : undefined } as unknown as T;
    }

    if (action === 'updateNotice') {
      const noticeId = String(payload.noticeId || '');
      const idx = store.notices.findIndex((n) => n.id === noticeId);
      if (idx >= 0) {
        const cur = store.notices[idx];
        store.notices[idx] = {
          ...cur,
          title:
            typeof payload.title === 'string' && payload.title.trim()
              ? payload.title.trim().slice(0, 200)
              : cur.title,
          body:
            typeof payload.body === 'string' && payload.body.trim()
              ? payload.body.trim().slice(0, 4000)
              : cur.body,
          category:
            typeof payload.category === 'string' && payload.category.trim()
              ? payload.category.trim().slice(0, 40)
              : cur.category,
          priority: ['normal', 'important', 'urgent'].includes(String(payload.priority))
            ? (String(payload.priority) as NoticeRecord['priority'])
            : cur.priority,
          attachmentLabel:
            typeof payload.attachmentLabel === 'string'
              ? payload.attachmentLabel.trim().slice(0, 160)
              : cur.attachmentLabel,
          isPinned: typeof payload.isPinned === 'boolean' ? payload.isPinned : cur.isPinned,
          updatedAt: now,
        };
        writeLocalStore(store);
        return { ok: true, record: store.notices[idx] } as unknown as T;
      }
      return { ok: true } as unknown as T;
    }

    if (action === 'togglePinNotice') {
      const noticeId = String(payload.noticeId || '');
      const idx = store.notices.findIndex((n) => n.id === noticeId);
      if (idx >= 0) {
        store.notices[idx] = {
          ...store.notices[idx],
          isPinned: !Boolean(store.notices[idx].isPinned),
          updatedAt: now,
        };
        writeLocalStore(store);
        return { ok: true, record: store.notices[idx] } as unknown as T;
      }
      return { ok: true } as unknown as T;
    }

    if (action === 'deleteNotice') {
      const noticeId = String(payload.noticeId || '');
      store.notices = store.notices.filter((n) => n.id !== noticeId);
      if (noticeId && !store.deletedIds.includes(noticeId)) store.deletedIds.push(noticeId);
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (action === 'togglePostLike') {
      const postType = String(payload.postType || '').trim();
      const postId = String(payload.postId || '').trim();
      const actorUid = String(activeUid || store.users[0]?.uid || '').trim();
      if (actorUid && postId && postType === 'notice') {
        const idx = store.notices.findIndex((n) => n.id === postId);
        if (idx >= 0) {
          const current = Array.isArray(store.notices[idx].likedBy) ? store.notices[idx].likedBy! : [];
          const nextLikedBy = current.includes(actorUid)
            ? current.filter((u) => u !== actorUid)
            : Array.from(new Set([...current, actorUid])).slice(0, 500);
          store.notices[idx] = {
            ...store.notices[idx],
            likedBy: nextLikedBy,
            likesCount: nextLikedBy.length,
          };
          writeLocalStore(store);
          return { ok: true, postType, postId, likedBy: nextLikedBy, likesCount: nextLikedBy.length } as unknown as T;
        }
      }
      if (actorUid && postId && postType === 'exam_routine') {
        const idx = store.examRoutineSheets.findIndex((s) => s.id === postId);
        if (idx >= 0) {
          const current = Array.isArray(store.examRoutineSheets[idx].likedBy) ? store.examRoutineSheets[idx].likedBy! : [];
          const nextLikedBy = current.includes(actorUid)
            ? current.filter((u) => u !== actorUid)
            : Array.from(new Set([...current, actorUid])).slice(0, 500);
          store.examRoutineSheets[idx] = {
            ...store.examRoutineSheets[idx],
            likedBy: nextLikedBy,
            likesCount: nextLikedBy.length,
          };
          writeLocalStore(store);
          return { ok: true, postType, postId, likedBy: nextLikedBy, likesCount: nextLikedBy.length } as unknown as T;
        }
      }
      return { ok: false } as unknown as T;
    }

    if (action === 'approveLeave' || action === 'rejectAndDeleteLeave') {
      const leaveId = String(payload.leaveId || '');
      if (action === 'rejectAndDeleteLeave') {
        store.leaves = store.leaves.filter((l) => l.id !== leaveId);
      } else {
        const idx = store.leaves.findIndex((l) => l.id === leaveId);
        if (idx >= 0) {
          store.leaves[idx] = { ...store.leaves[idx], status: 'approved', updatedAt: now };
        }
      }
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (
      action === 'markStudentAttendance' ||
      action === 'markStaffCheckIn' ||
      action === 'markBypassPresent'
    ) {
      const targetType =
        action === 'markStudentAttendance'
          ? 'student'
          : action === 'markStaffCheckIn'
            ? 'staff'
            : payload.targetType === 'staff'
              ? 'staff'
              : 'student';
      const resolvedStatus = action === 'markBypassPresent' ? 'present' : payload.status || 'present';
      let verifiedGeoPatch: Record<string, unknown> = {};
      if (
        action === 'markStaffCheckIn' ||
        (action === 'markStudentAttendance' &&
          (resolvedStatus === 'present' || resolvedStatus === 'late'))
      ) {
        const geoEval = evaluateCampusGeofence(
          payload.lat,
          payload.lng,
          store.settings.schoolLat,
          store.settings.schoolLng,
          store.settings.geofenceRadiusMeters
        );
        if (!geoEval.validCoordinates || !geoEval.withinGeofence) {
          throw new Error(geoEval.messageEn);
        }
        verifiedGeoPatch = {
          lat: Number(Number(payload.lat).toFixed(6)),
          lng: Number(Number(payload.lng).toFixed(6)),
          distanceMeters: geoEval.distanceMeters,
          withinGeofence: true,
        };
      }
      const dateStr = String(payload.date || '').slice(0, 10);
      const targetId = String(payload.targetId || '').trim();
      const deterministicId = `${dateStr}_${targetId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const rec = {
        ...payload,
        ...verifiedGeoPatch,
        id: deterministicId,
        targetType,
        targetId,
        date: dateStr,
        status: resolvedStatus,
        isAutoAbsent: false,
        ...(action === 'markBypassPresent' ? { isBypassPresent: true } : {}),
        createdAt: now,
        updatedAt: now,
      } as unknown as AttendanceRecord;
      const existingIdx = store.attendance.findIndex(
        (a) =>
          a.id === deterministicId ||
          (a.date === rec.date && a.targetType === rec.targetType && a.targetId === rec.targetId)
      );
      if (existingIdx >= 0) {
        store.attendance[existingIdx] = {
          ...store.attendance[existingIdx],
          ...rec,
          id: store.attendance[existingIdx].id || deterministicId,
        };
      } else {
        store.attendance.unshift(rec);
      }
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }

    if (action === 'runAutoAbsence') {
      const dateStr = String(payload.date || '').slice(0, 10);
      if (!dateStr) return { ok: true, markedCount: 0 } as unknown as T;
      const normName = (v?: string) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const hasApprovedLeave = (ids: Array<string | undefined>, fullName: string) => {
        const idSet = new Set(ids.filter((x): x is string => Boolean(x && x.trim())));
        const nameKey = normName(fullName);
        return store.leaves.some((l) => {
          if (l.status !== 'approved') return false;
          if (!l.startDate || !l.endDate || dateStr < l.startDate || dateStr > l.endDate) return false;
          if (l.applicantId && idSet.has(l.applicantId)) return true;
          if (nameKey && normName(l.applicantName) === nameKey) return true;
          return false;
        });
      };
      const existingStudentIds = new Set(
        store.attendance.filter((a) => a.date === dateStr && a.targetType === 'student').map((a) => a.targetId)
      );
      const existingStaffIds = new Set(
        store.attendance.filter((a) => a.date === dateStr && a.targetType === 'staff').map((a) => a.targetId)
      );
      let markedCount = 0;
      for (const s of store.students) {
        if (s.status === 'alumni' || s.status === 'left' || existingStudentIds.has(s.id)) continue;
        if (hasApprovedLeave([s.id, s.ownerId], s.fullName)) continue;
        const docId = `${dateStr}_${s.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        store.attendance.unshift({
          id: docId,
          date: dateStr,
          targetType: 'student',
          targetId: s.id,
          targetName: s.fullName,
          className: s.className,
          rollNumber: s.rollNumber,
          status: 'absent',
          inTime: '',
          isAutoAbsent: true,
          markedBy: activeUid || 'system',
          schoolId: 'ccs_main',
          createdAt: now,
          updatedAt: now,
        });
        existingStudentIds.add(s.id);
        markedCount += 1;
      }
      for (const m of store.staff) {
        if (m.status === 'inactive' || existingStaffIds.has(m.id)) continue;
        if (hasApprovedLeave([m.id, m.ownerId], m.fullName)) continue;
        const docId = `${dateStr}_${m.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        store.attendance.unshift({
          id: docId,
          date: dateStr,
          targetType: 'staff',
          targetId: m.id,
          targetName: m.fullName,
          roleType: m.roleType,
          status: 'absent',
          inTime: '',
          outTime: '',
          workMinutes: 0,
          overtimeMinutes: 0,
          withinGeofence: false,
          isAutoAbsent: true,
          markedBy: activeUid || 'system',
          schoolId: 'ccs_main',
          createdAt: now,
          updatedAt: now,
        });
        existingStaffIds.add(m.id);
        markedCount += 1;
      }
      if (markedCount > 0) writeLocalStore(store);
      return { ok: true, markedCount } as unknown as T;
    }

    if (action === 'pushNotification') {
      const rec = {
        ...payload,
        id: String(payload.id || id),
        createdAt: String(payload.createdAt || now),
        updatedAt: now,
      } as unknown as NotificationRecord;
      store.notifications = [rec, ...store.notifications.filter((n) => n.id !== rec.id)].slice(0, 250);
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }

    if (action === 'markNotificationRead') {
      const nid = String(payload.notificationId || payload.id || '');
      const idx = store.notifications.findIndex((n) => n.id === nid);
      if (idx >= 0) {
        const seen = Array.isArray(store.notifications[idx].seenByUserIds)
          ? [...store.notifications[idx].seenByUserIds!]
          : [];
        if (activeUid && !seen.includes(activeUid)) seen.push(activeUid);
        store.notifications[idx] = { ...store.notifications[idx], isRead: true, seenByUserIds: seen };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }

    if (action === 'markAllNotificationsRead') {
      store.notifications = store.notifications.map((n) => {
        const seen = Array.isArray(n.seenByUserIds) ? [...n.seenByUserIds] : [];
        if (activeUid && !seen.includes(activeUid)) seen.push(activeUid);
        return { ...n, isRead: true, seenByUserIds: seen };
      });
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (action === 'addSchoolExpense') {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const rec: SchoolExpenseRecord = {
        id: `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        category:
          payload.category === 'teacher_salary' || payload.category === 'school_rent'
            ? payload.category
            : 'voucher',
        title: String(payload.title || 'School Expense').trim().slice(0, 160),
        recipientName: String(payload.recipientName || '').trim().slice(0, 120),
        staffId: String(payload.staffId || '').trim().slice(0, 128),
        periodMonth: String(payload.periodMonth || '').trim().slice(0, 32),
        expenseDate: String(payload.expenseDate || now.slice(0, 10)).slice(0, 16),
        amount: Math.max(0, Math.round(Number(payload.amount) || 0)),
        paymentMethod: ['Cash', 'bKash', 'Nagad', 'Bank'].includes(String(payload.paymentMethod))
          ? (String(payload.paymentMethod) as SchoolExpenseRecord['paymentMethod'])
          : 'Cash',
        notes: String(payload.notes || '').trim().slice(0, 300),
        linkedSalaryId: String(payload.linkedSalaryId || '').trim().slice(0, 128),
        recordedBy: activeUser?.uid || activeUid || '',
        recordedByName: activeUser?.fullName || 'Admin',
        schoolId: 'ccs_main',
        createdAt: now,
        updatedAt: now,
      };
      store.schoolExpenses = [rec, ...(store.schoolExpenses || [])];
      writeLocalStore(store);
      return { ok: true, id: rec.id, record: rec } as unknown as T;
    }

    if (action === 'updateSchoolExpense') {
      const expenseId = String(payload.expenseId || '').trim();
      store.schoolExpenses = (store.schoolExpenses || []).map((e) =>
        e.id === expenseId
          ? {
              ...e,
              ...(payload.category ? { category: payload.category as SchoolExpenseRecord['category'] } : {}),
              ...(payload.title !== undefined ? { title: String(payload.title).trim().slice(0, 160) } : {}),
              ...(payload.recipientName !== undefined
                ? { recipientName: String(payload.recipientName).trim().slice(0, 120) }
                : {}),
              ...(payload.periodMonth !== undefined
                ? { periodMonth: String(payload.periodMonth).trim().slice(0, 32) }
                : {}),
              ...(payload.expenseDate !== undefined
                ? { expenseDate: String(payload.expenseDate).trim().slice(0, 16) }
                : {}),
              ...(payload.amount !== undefined
                ? { amount: Math.max(1, Math.round(Number(payload.amount) || 0)) }
                : {}),
              ...(payload.paymentMethod
                ? { paymentMethod: payload.paymentMethod as SchoolExpenseRecord['paymentMethod'] }
                : {}),
              ...(payload.notes !== undefined ? { notes: String(payload.notes).trim().slice(0, 300) } : {}),
              updatedAt: now,
            }
          : e
      );
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (action === 'deleteSchoolExpense') {
      const expenseId = String(payload.expenseId || '').trim();
      store.schoolExpenses = (store.schoolExpenses || []).filter((e) => e.id !== expenseId);
      if (expenseId && !store.deletedIds.includes(expenseId)) {
        store.deletedIds = [...store.deletedIds, expenseId];
      }
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }

    if (action === 'restoreMissingRecords') {
      const forceRestoreIds = new Set<string>(
        Array.isArray(payload.forceRestoreIds)
          ? (payload.forceRestoreIds as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
          : []
      );
      if (forceRestoreIds.size > 0) {
        store.deletedIds = (store.deletedIds || []).filter((d) => !forceRestoreIds.has(d));
      }
      let restoredCount = 0;
      const incomingStudents = Array.isArray(payload.students)
        ? (payload.students as StudentRecord[])
        : [];
      const existingStuIds = new Set(store.students.map((s) => s.id));
      for (const stu of incomingStudents) {
        if (!stu?.id || existingStuIds.has(stu.id)) continue;
        store.students.push({ ...stu, updatedAt: stu.updatedAt || now });
        existingStuIds.add(stu.id);
        restoredCount += 1;
      }
      const { store: migrated } = migrateAndSyncLocalStore(store);
      writeLocalStore(migrated);
      return { ok: true, restoredCount } as unknown as T;
    }

    if (action === 'manualMergeOrRemoveDuplicateAccount') {
      if (payload.confirmedByHeadteacher !== true) {
        throw new Error('Explicit Headteacher confirmation is required.');
      }
      const mode = payload.mode === 'merge' ? 'merge' : 'remove';
      const removeObj = (payload.remove && typeof payload.remove === 'object' ? payload.remove : {}) as Record<string, unknown>;
      const keepObj = (payload.keep && typeof payload.keep === 'object' ? payload.keep : {}) as Record<string, unknown>;
      const removeKind = String(removeObj.kind || payload.removeKind || '').trim();
      const removeId = String(removeObj.id || payload.removeId || '').trim();
      const keepKind = String(keepObj.kind || payload.keepKind || '').trim();
      const keepId = String(keepObj.id || payload.keepId || '').trim();
      const removedIds: string[] = [];

      if (removeKind === 'student') {
        const removeStu = store.students.find((s) => s.id === removeId);
        const keepStu = keepKind === 'student' && keepId
          ? store.students.find((s) => s.id === keepId)
          : undefined;
        if (removeStu) {
          if (mode === 'merge' && keepStu) {
            const ks = keepStu as unknown as Record<string, unknown>;
            const rs = removeStu as unknown as Record<string, unknown>;
            for (const f of ['fullNameBn', 'fatherName', 'fatherNameBn', 'motherName', 'motherNameBn', 'birthCertificateNo', 'guardianName', 'phoneCode', 'phoneNumber', 'normalizedPhone', 'address', 'dateOfBirth', 'bloodGroup', 'avatarUrl']) {
              if (!ks[f] && rs[f]) ks[f] = rs[f];
            }
            keepStu.updatedAt = now;
            store.results = store.results.map((r) =>
              r.studentId === removeId
                ? { ...r, studentId: keepId, studentName: keepStu.fullName, rollNumber: keepStu.rollNumber, updatedAt: now }
                : r
            );
            store.attendance = store.attendance.map((a) =>
              a.targetType === 'student' && a.targetId === removeId
                ? { ...a, targetId: keepId, targetName: keepStu.fullName, updatedAt: now }
                : a
            );
            store.fees = store.fees.map((fRec) =>
              fRec.studentId === removeId
                ? { ...fRec, studentId: keepId, studentName: keepStu.fullName, updatedAt: now }
                : fRec
            );
          }
          store.students = store.students.filter((s) => s.id !== removeId);
          removedIds.push(removeId);
          const expectedUid = `usr_stu_${removeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
          store.users = store.users.filter((u) => {
            if (u.role === 'student' && (u.linkedStudentId === removeId || u.uid === expectedUid || u.id === expectedUid)) {
              removedIds.push(u.uid);
              return false;
            }
            return true;
          });
        }
      } else if (removeKind === 'staff') {
        const removeSt = store.staff.find((s) => s.id === removeId);
        const keepSt = keepKind === 'staff' && keepId ? store.staff.find((s) => s.id === keepId) : undefined;
        if (removeSt && removeSt.roleType !== 'headteacher') {
          if (mode === 'merge' && keepSt) {
            const ks = keepSt as unknown as Record<string, unknown>;
            const rs = removeSt as unknown as Record<string, unknown>;
            for (const f of ['fullNameBn', 'fatherName', 'motherName', 'designation', 'qualification', 'nidNumber', 'email', 'address', 'bloodGroup', 'avatarUrl', 'signatureDataUrl', 'joiningDate']) {
              if (!ks[f] && rs[f]) ks[f] = rs[f];
            }
            keepSt.updatedAt = now;
          }
          store.staff = store.staff.filter((s) => s.id !== removeId);
          removedIds.push(removeId);
        }
      } else if (removeKind === 'user') {
        const removeU = store.users.find((u) => u.uid === removeId || u.id === removeId);
        if (removeU && removeU.role !== 'headteacher' && !removeU.isProtected) {
          store.users = store.users.filter((u) => u.uid !== removeU.uid && u.id !== removeId);
          removedIds.push(removeU.uid);
        }
      } else if (removeKind === 'admission') {
        store.admissions = store.admissions.filter((a) => a.id !== removeId);
        removedIds.push(removeId);
      }

      if (removedIds.length > 0) {
        store.phoneRegistry = store.phoneRegistry.filter((r) => !removedIds.includes(r.entityId));
        store.deletedIds = Array.from(new Set([...(store.deletedIds || []), ...removedIds]));
        writeLocalStore(store);
      }
      return { ok: true, removedIds } as unknown as T;
    }

    // Generic fallback for notices, admissions, exam routines, results, salaries, leaves
    const collectionMap: Record<string, keyof LocalStoreShape> = {
      createNotice: 'notices',
      submitAdmission: 'admissions',
      addExamRoutine: 'examRoutines',
      saveExamResult: 'results',
      recordTeacherSalary: 'teacherSalaries',
      submitLeave: 'leaves',
    };
    const targetCol = collectionMap[action];
    if (targetCol && Array.isArray(store[targetCol])) {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const rec = {
        ...payload,
        id,
        ...(action === 'createNotice'
          ? {
              status: 'published',
              authorName: activeUser?.fullName || 'School Admin',
              authorRole: activeUser?.role || 'admin',
              authorId: activeUser?.uid || activeUid || '',
            }
          : {}),
        ...(action === 'submitAdmission'
          ? {
              status: 'pending',
              submittedBy: activeUser?.uid || activeUid || '',
            }
          : {}),
        schoolId: 'ccs_main',
        createdAt: now,
        updatedAt: now,
      };
      (store[targetCol] as unknown[]).unshift(rec);
      writeLocalStore(store);
      return { ok: true, id, record: rec } as unknown as T;
    }

    writeLocalStore(store);
    return { ok: true } as unknown as T;
  }
}

export async function restoreInitialBackupApi(payload: {
  backup: Record<string, unknown>;
  backupUrl?: string;
}): Promise<{
  ok: boolean;
  counts?: {
    students: number;
    staff: number;
    attendance: number;
    results: number;
    fees: number;
    notices: number;
    certificates: number;
  };
}> {
  try {
    const data = await apiJson<{ ok: boolean }>('/api/school/restore-initial', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (data?.ok) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const b = (payload.backup || {}) as Partial<LocalStoreShape>;
    const merged: LocalStoreShape = {
      ...store,
      ...b,
      users: Array.isArray(b.users) && b.users.length > 0 ? b.users : store.users,
      staff: Array.isArray(b.staff) && b.staff.length > 0 ? b.staff : store.staff,
    };
    const { store: migrated } = migrateAndSyncLocalStore(merged);
    writeLocalStore(migrated);
    return {
      ok: true,
      counts: {
        students: migrated.students.length,
        staff: migrated.staff.length,
        attendance: migrated.attendance.length,
        results: migrated.results.length,
        fees: migrated.fees.length,
        notices: migrated.notices.length,
        certificates: migrated.certificates.length,
      },
    };
  }
}

export async function autoRestoreFromDriveApi(url?: string): Promise<{
  ok: boolean;
  restored: boolean;
  syncedAt?: string;
  counts?: {
    students: number;
    staff: number;
    attendance: number;
    results: number;
    fees: number;
    notices: number;
    certificates: number;
  };
}> {
  try {
    const data = await apiJson<{ ok: boolean; restored: boolean }>('/api/gdrive/auto-restore', {
      method: 'POST',
      body: JSON.stringify(url ? { url } : {}),
    });
    if (typeof data?.restored === 'boolean') return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch {
    return { ok: true, restored: false };
  }
}
