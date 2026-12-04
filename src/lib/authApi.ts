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
  SchoolSettings,
  StaffMember,
  StructuredAddress,
  StudentRecord,
  TeacherSalaryTransaction,
  UploadedDocumentFile,
  UserProfile,
  UserRole,
} from '../types';
import { appendCacheBustParams } from './appVersion';

export interface SessionResponse {
  authenticated: boolean;
  user: UserProfile | null;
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
  leaves: LeaveRecord[];
  certificates: CertificateRecord[];
  notifications: NotificationRecord[];
  phoneRegistry: PhoneRegistryRecord[];
  deletedIds?: string[];
}

const LOCAL_DB_KEY = 'ccs_local_school_db_v1';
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
  leaves: LeaveRecord[];
  certificates: CertificateRecord[];
  notifications: NotificationRecord[];
  phoneRegistry: PhoneRegistryRecord[];
  deletedIds: string[];
}

function normBdPhone(code: string, num: string): string {
  const digits = String(num || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880')) return `+${digits}`;
  if (digits.startsWith('0')) return `+880${digits.slice(1)}`;
  const cleanCode = String(code || '+880').startsWith('+') ? String(code || '+880') : `+${code}`;
  return `${cleanCode}${digits}`;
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
        schoolId: 'ccs_main',
        password: '',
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
        schoolId: 'ccs_main',
        password: '',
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
    leaves: [],
    certificates: [],
    notifications: [],
    phoneRegistry: [],
    deletedIds: [],
  };
}

function readLocalStore(): LocalStoreShape {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    const snapRaw = localStorage.getItem('ccs_db_snapshot_v1');
    const base = getDefaultLocalStore();
    const parsed = raw ? JSON.parse(raw) : snapRaw ? JSON.parse(snapRaw) : null;
    if (!parsed || typeof parsed !== 'object') {
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(base));
      return base;
    }
    const mergedUsers = Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : base.users;
    return {
      ...base,
      ...parsed,
      users: mergedUsers,
      staff: Array.isArray(parsed.staff) && parsed.staff.length > 0 ? parsed.staff : base.staff,
    };
  } catch {
    return getDefaultLocalStore();
  }
}

function writeLocalStore(store: LocalStoreShape): void {
  try {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors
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
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  const method = (options.method || 'GET').toUpperCase();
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
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg === 'NO_BACKEND_SERVER' ||
    /failed to fetch|networkerror|load failed|unexpected token/i.test(msg)
  );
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
      needsInitialSetup: false,
      canInitialRestore: store.students.length === 0 && store.users.length <= 2,
      hasDefaultBackupUrl: true,
    };
  }
}

export async function loginWithMobileApi(input: {
  phoneCode: string;
  phoneNumber: string;
  password: string;
}): Promise<{ user: UserProfile }> {
  try {
    const data = await apiJson<{ user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    if (data?.user?.uid) return data;
    throw new Error('NO_BACKEND_SERVER');
  } catch (err) {
    if (!isOfflineServerError(err)) throw err;
    const store = readLocalStore();
    const norm = normBdPhone(input.phoneCode, input.phoneNumber);
    const pwd = String(input.password || '').trim();
    if (!norm || pwd.length < 4) {
      throw new Error('Please enter a valid mobile number and password (at least 4 characters).');
    }
    let user = store.users.find((u) => u.normalizedPhone === norm);
    if (!user) {
      throw new Error('No account found with this mobile number. Please tap "Create Account" first.');
    }
    if (user.status === 'pending') {
      throw new Error('Your account is awaiting Headteacher or Admin approval.');
    }
    if (!user.password) {
      user.password = pwd;
      writeLocalStore(store);
    } else if (user.password !== pwd) {
      throw new Error('Incorrect password. Please try again.');
    }
    localStorage.setItem(LOCAL_SESSION_KEY, user.uid);
    return { user: stripPassword(user) };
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
  role: 'teacher' | 'staff' | 'student';
  designation?: string;
  guardianName?: string;
  studentClass?: string;
  studentRoll?: string;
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
    const norm = normBdPhone(input.phoneCode, input.phoneNumber);
    if (!norm || norm.length < 10) {
      throw new Error('Please enter a valid +880 mobile number.');
    }
    if (store.users.some((u) => u.normalizedPhone === norm)) {
      throw new Error('This mobile number is already registered. Please log in.');
    }
    const uid = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const isAutoApproved = (input.role as string) === 'admin' || (input.role as string) === 'headteacher';
    const newUser: UserProfile & { password?: string } = {
      id: uid,
      uid,
      fullName: input.fullName.trim(),
      fullNameBn: input.fullNameBn || '',
      fatherName: input.fatherName || '',
      fatherNameBn: input.fatherNameBn || '',
      motherName: input.motherName || '',
      motherNameBn: input.motherNameBn || '',
      email: `${norm.replace(/\D/g, '')}@ccs.school`,
      role: input.role,
      status: isAutoApproved ? 'approved' : 'pending',
      phoneCode: input.phoneCode || '+880',
      phoneNumber: input.phoneNumber.trim(),
      normalizedPhone: norm,
      designation: input.designation || input.role,
      guardianName: input.guardianName || '',
      studentClass: input.studentClass || '',
      studentRoll: input.studentRoll || '',
      avatarUrl: input.avatarUrl || '',
      signatureDataUrl: input.signatureDataUrl || '',
      schoolId: 'ccs_main',
      password: input.password,
    };
    store.users.push(newUser);
    writeLocalStore(store);
    if (isAutoApproved) {
      localStorage.setItem(LOCAL_SESSION_KEY, uid);
      return { user: stripPassword(newUser), pendingApproval: false, message: 'Account created and signed in.' };
    }
    return {
      user: stripPassword(newUser),
      pendingApproval: true,
      message: 'Registration submitted! Your account is awaiting Headteacher or Admin approval.',
    };
  }
}

export async function logoutApi(): Promise<{ ok: boolean }> {
  localStorage.removeItem(LOCAL_SESSION_KEY);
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
    user.password = input.newPassword;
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
    if (data?.currentProfile?.uid) return data;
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
      leaves: store.leaves,
      certificates: store.certificates,
      notifications: store.notifications,
      phoneRegistry: store.phoneRegistry,
      deletedIds: store.deletedIds,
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
        const { newPassword, ...rest } = payload;
        store.users[idx] = { ...store.users[idx], ...rest } as UserProfile & { password?: string };
        if (typeof newPassword === 'string' && newPassword.trim()) {
          store.users[idx].password = newPassword.trim();
        }
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'updateUserAccount') {
      const idx = store.users.findIndex((u) => u.uid === payload.userId || u.id === payload.userId);
      if (idx >= 0) {
        store.users[idx] = { ...store.users[idx], ...payload } as UserProfile & { password?: string };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'rejectAndDeleteUser') {
      store.users = store.users.filter((u) => u.uid !== payload.userId && u.id !== payload.userId);
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }
    if (action === 'addStudent') {
      const norm = normBdPhone(String(payload.phoneCode || '+880'), String(payload.phoneNumber || ''));
      const rec = { ...payload, id, normalizedPhone: norm, createdAt: now, updatedAt: now } as unknown as StudentRecord;
      store.students.push(rec);
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }
    if (action === 'updateStudent') {
      const idx = store.students.findIndex((s) => s.id === payload.studentId);
      if (idx >= 0) {
        store.students[idx] = { ...store.students[idx], ...(payload.patch as object), updatedAt: now };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'deleteStudent') {
      store.students = store.students.filter((s) => s.id !== payload.studentId);
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }
    if (action === 'addStaff') {
      const norm = normBdPhone(String(payload.phoneCode || '+880'), String(payload.phoneNumber || ''));
      const rec = { ...payload, id, normalizedPhone: norm, createdAt: now, updatedAt: now } as unknown as StaffMember;
      store.staff.push(rec);
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
    }
    if (action === 'updateStaff') {
      const idx = store.staff.findIndex((s) => s.id === payload.staffId);
      if (idx >= 0) {
        store.staff[idx] = { ...store.staff[idx], ...(payload.patch as object), updatedAt: now };
        writeLocalStore(store);
      }
      return { ok: true } as unknown as T;
    }
    if (action === 'deleteStaff') {
      store.staff = store.staff.filter((s) => s.id !== payload.staffId);
      writeLocalStore(store);
      return { ok: true } as unknown as T;
    }
    if (action === 'restoreSchoolBackup') {
      const backup = (payload.backup || {}) as Partial<LocalStoreShape>;
      const merged: LocalStoreShape = {
        ...store,
        ...backup,
        users: Array.isArray(backup.users) && backup.users.length > 0 ? backup.users : store.users,
        staff: Array.isArray(backup.staff) && backup.staff.length > 0 ? backup.staff : store.staff,
      };
      writeLocalStore(merged);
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

    // Generic fallback for notices, attendance, fees, results, leaves, etc.
    const collectionMap: Record<string, keyof LocalStoreShape> = {
      createNotice: 'notices',
      submitAdmission: 'admissions',
      addExamRoutine: 'examRoutines',
      saveExamResult: 'results',
      collectFee: 'fees',
      recordTeacherSalary: 'teacherSalaries',
      submitLeave: 'leaves',
    };
    const targetCol = collectionMap[action];
    if (targetCol && Array.isArray(store[targetCol])) {
      const rec = { ...payload, id, createdAt: now, updatedAt: now };
      (store[targetCol] as unknown[]).push(rec);
      writeLocalStore(store);
      return { ok: true, record: rec } as unknown as T;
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
    writeLocalStore(merged);
    return {
      ok: true,
      counts: {
        students: merged.students.length,
        staff: merged.staff.length,
        attendance: merged.attendance.length,
        results: merged.results.length,
        fees: merged.fees.length,
        notices: merged.notices.length,
        certificates: merged.certificates.length,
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
