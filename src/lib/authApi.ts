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
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(base));
      return base;
    }
    const mergedUsers =
      Array.isArray(parsed.users) && parsed.users.length > 0
        ? parsed.users
        : Array.isArray(parsedSnap?.users) && parsedSnap.users.length > 0
          ? parsedSnap.users
          : base.users;
    return {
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

function syncServerStateToLocalStore(data: ServerSchoolState): void {
  try {
    const existing = readLocalStore();
    const passwordMap = new Map<string, string>();
    for (const u of existing.users) {
      if (u.password) {
        if (u.uid) passwordMap.set(u.uid, u.password);
        if (u.id) passwordMap.set(u.id, u.password);
      }
    }
    const hydratedUsers = (Array.isArray(data.users) && data.users.length > 0
      ? data.users
      : existing.users
    ).map((u) => {
      const savedPwd = passwordMap.get(u.uid) || passwordMap.get(u.id);
      return savedPwd ? { ...u, password: savedPwd } : u;
    });
    const nextStore: LocalStoreShape = {
      ...existing,
      settings: (data.settings as Record<string, unknown>) || existing.settings,
      users: hydratedUsers,
      students: Array.isArray(data.students) ? data.students : existing.students,
      staff: Array.isArray(data.staff) && data.staff.length > 0 ? data.staff : existing.staff,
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
      leaves: Array.isArray(data.leaves) ? data.leaves : existing.leaves,
      certificates: Array.isArray(data.certificates) ? data.certificates : existing.certificates,
      notifications: Array.isArray(data.notifications) ? data.notifications : existing.notifications,
      phoneRegistry: Array.isArray(data.phoneRegistry) ? data.phoneRegistry : existing.phoneRegistry,
      deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : existing.deletedIds,
    };
    writeLocalStore(nextStore);
    if (data.currentProfile?.uid) {
      localStorage.setItem(LOCAL_SESSION_KEY, data.currentProfile.uid);
    }
  } catch {
    // Non-fatal cache sync error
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
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg === 'NO_BACKEND_SERVER' ||
    /failed to fetch|networkerror|load failed|unexpected token|aborterror|timeout|econnrefused|request failed \((404|502|503|504)\)/i.test(
      msg
    )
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

    if (action === 'collectFee') {
      const activeUser =
        store.users.find((u) => u.uid === activeUid || u.id === activeUid) || store.users[0];
      const matchedStudent = store.students.find((s) => s.id === payload.studentId);
      const year = new Date().getFullYear();
      const receiptNo = `CCS-${year}-${String((store.fees?.length || 0) + 1001)}`;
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
        session: String(payload.session || store.settings?.academicSession || String(year)),
        amount: Math.max(0, Math.round(Number(payload.amount) || 0)),
        ...(Number(payload.discountApplied) > 0
          ? { discountApplied: Math.round(Number(payload.discountApplied)) }
          : {}),
        ...(payload.discountNote ? { discountNote: String(payload.discountNote) } : {}),
        paymentMethod: (payload.paymentMethod as FeeReceiptRecord['paymentMethod']) || 'Cash',
        notes: String(payload.notes || ''),
        collectedBy: activeUser?.uid || activeUid || 'core_headteacher_sohel',
        collectedByName: activeUser?.fullName || 'Headteacher',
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
      const examName = String(payload.examName || '').trim();
      const session = String(payload.session || store.settings?.academicSession || '').trim();
      const className = String(payload.className || '').trim();
      const subjectCode = String(payload.subjectCode || '').trim();
      const subjectName = String(payload.subject || '').trim();
      const fullMarks = Number(payload.fullMarks) || 100;
      const passMarks = Number(payload.passMarks) || 33;
      const entries = Array.isArray(payload.entries)
        ? (payload.entries as Array<Record<string, unknown>>)
        : [];
      const norm = (v: unknown) => String(v || '').trim().toLowerCase();
      const calcGrade = (obtained: number, full: number, pass: number) => {
        if (obtained < pass) return { grade: 'F', gpa: 0 };
        const pct = full > 0 ? (obtained / full) * 100 : 0;
        if (pct >= 80) return { grade: 'A+', gpa: 5 };
        if (pct >= 70) return { grade: 'A', gpa: 4 };
        if (pct >= 60) return { grade: 'A-', gpa: 3.5 };
        if (pct >= 50) return { grade: 'B', gpa: 3 };
        if (pct >= 40) return { grade: 'C', gpa: 2 };
        if (pct >= 33) return { grade: 'D', gpa: 1 };
        return { grade: 'F', gpa: 0 };
      };
      const updatedRecords: ExamResultRecord[] = [];
      for (const entry of entries) {
        const studentId = String(entry.studentId || '');
        if (!studentId) continue;
        const idx = store.results.findIndex(
          (r) =>
            r.studentId === studentId &&
            norm(r.examName) === norm(examName) &&
            norm(r.session) === norm(session)
        );
        const existing = idx >= 0 ? store.results[idx] : null;
        const obtainedMarks = Number(entry.obtainedMarks ?? entry.obtained ?? 0);
        const written = entry.writtenMarks !== undefined ? Number(entry.writtenMarks) : undefined;
        const oral = entry.oralMarks !== undefined ? Number(entry.oralMarks) : undefined;
        const practical =
          entry.practicalMarks !== undefined ? Number(entry.practicalMarks) : undefined;
        const subGrade = calcGrade(obtainedMarks, fullMarks, passMarks);
        const subObj = {
          subjectCode,
          subject: subjectName,
          fullMarks,
          passMarks,
          obtainedMarks,
          grade: subGrade.grade,
          gpa: subGrade.gpa,
          ...(written !== undefined ? { writtenMarks: written } : {}),
          ...(oral !== undefined ? { oralMarks: oral } : {}),
          ...(practical !== undefined ? { practicalMarks: practical } : {}),
        };
        const prevSubs = Array.isArray(existing?.subjects) ? [...existing.subjects] : [];
        const sIdx = prevSubs.findIndex(
          (s) =>
            (subjectCode && norm(s.subjectCode) === norm(subjectCode)) ||
            norm(s.subject) === norm(subjectName)
        );
        if (sIdx >= 0) prevSubs[sIdx] = { ...prevSubs[sIdx], ...subObj };
        else prevSubs.push(subObj);
        const totalMarks = prevSubs.reduce((acc, s) => acc + (Number(s.fullMarks) || 0), 0);
        const obtainedTotal = prevSubs.reduce((acc, s) => acc + (Number(s.obtainedMarks) || 0), 0);
        const pct = totalMarks > 0 ? (obtainedTotal / totalMarks) * 100 : 0;
        const anyFailed = prevSubs.some(
          (s) => Number(s.obtainedMarks) < (Number(s.passMarks) || 33)
        );
        const gpa = anyFailed
          ? 0
          : pct >= 80
            ? 5
            : pct >= 70
              ? 4
              : pct >= 60
                ? 3.5
                : pct >= 50
                  ? 3
                  : pct >= 40
                    ? 2
                    : pct >= 33
                      ? 1
                      : 0;
        const letterGrade = anyFailed
          ? 'F'
          : pct >= 80
            ? 'A+'
            : pct >= 70
              ? 'A'
              : pct >= 60
                ? 'A-'
                : pct >= 50
                  ? 'B'
                  : pct >= 40
                    ? 'C'
                    : pct >= 33
                      ? 'D'
                      : 'F';
        const student = store.students.find((s) => s.id === studentId);
        const rec: ExamResultRecord = {
          id: existing?.id || `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          studentId,
          studentName: String(entry.studentName || student?.fullName || existing?.studentName || ''),
          className: className || student?.className || existing?.className || '',
          rollNumber: String(entry.rollNumber || student?.rollNumber || existing?.rollNumber || ''),
          examName,
          session,
          subjects: prevSubs,
          totalMarks,
          obtainedTotal,
          gpa,
          letterGrade,
          published: true,
          enteredBy: existing?.enteredBy || activeUser?.uid || activeUid || 'core_headteacher_sohel',
          schoolId: 'ccs_main',
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        };
        if (idx >= 0) store.results[idx] = rec;
        else store.results.unshift(rec);
        updatedRecords.push(rec);
      }
      writeLocalStore(store);
      return { ok: true, updatedCount: updatedRecords.length, records: updatedRecords } as unknown as T;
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
        const assignedSession = String(payload.session || store.settings.academicSession || '2026').trim();
        const assignedRoll = String(payload.rollNumber || store.students.length + 1).trim();

        store.admissions[idx] = {
          ...adm,
          status: 'approved',
          admissionFeeAmount: grossFee,
          ...(discount > 0 ? { admissionFeeDiscount: discount } : {}),
          admissionFeeStatus: feeStatus,
          admissionFeePaidAmount: feePaid,
          ...(feePaid > 0 ? { admissionFeePaymentMethod: method } : {}),
          ...(receiptNo ? { admissionFeeReceiptNo: receiptNo } : {}),
          updatedAt: now,
        };

        const stuId = `stu-${Date.now().toString(36)}`;
        store.students.push({
          id: stuId,
          fullName: adm.applicantName,
          fullNameBn: adm.applicantNameBn,
          fatherName: adm.fatherName,
          fatherNameBn: adm.fatherNameBn,
          motherName: adm.motherName,
          motherNameBn: adm.motherNameBn,
          className: adm.appliedClass,
          section: assignedSection,
          rollNumber: assignedRoll,
          session: assignedSession,
          guardianName: adm.guardianName,
          phoneCode: adm.phoneCode || '+880',
          phoneNumber: adm.phoneNumber || '',
          normalizedPhone: adm.normalizedPhone,
          address: adm.address || '',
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
        });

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

        writeLocalStore(store);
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
      const dateStr = String(payload.date || '').slice(0, 10);
      const targetId = String(payload.targetId || '').trim();
      const deterministicId = `${dateStr}_${targetId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const rec = {
        ...payload,
        id: deterministicId,
        targetType,
        targetId,
        date: dateStr,
        status: action === 'markBypassPresent' ? 'present' : payload.status || 'present',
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
        if (s.status === 'alumni' || existingStudentIds.has(s.id)) continue;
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
