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

async function apiJson<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchSession(): Promise<SessionResponse> {
  return apiJson<SessionResponse>('/api/auth/session', { method: 'GET' });
}

export function loginWithMobileApi(input: {
  phoneCode: string;
  phoneNumber: string;
  password: string;
}): Promise<{ user: UserProfile }> {
  return apiJson<{ user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function registerWithMobileApi(input: {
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
  return apiJson<{ user: UserProfile; pendingApproval?: boolean; message?: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function logoutApi(): Promise<{ ok: boolean }> {
  return apiJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function changePasswordApi(input: {
  currentPassword?: string;
  otpResetToken?: string;
  newPassword: string;
  confirmNewPassword: string;
}): Promise<{ ok: boolean; user: UserProfile; message: string }> {
  return apiJson<{ ok: boolean; user: UserProfile; message: string }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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

export function fetchSchoolStateApi(): Promise<ServerSchoolState> {
  return apiJson<ServerSchoolState>('/api/school/state', { method: 'GET' });
}

export function runSchoolActionApi<T = { ok: boolean; record?: unknown }>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  return apiJson<T>('/api/school/action', {
    method: 'POST',
    body: JSON.stringify({ action, payload }),
  });
}

export function restoreInitialBackupApi(payload: {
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
  return apiJson('/api/school/restore-initial', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function autoRestoreFromDriveApi(url?: string): Promise<{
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
  return apiJson('/api/gdrive/auto-restore', {
    method: 'POST',
    body: JSON.stringify(url ? { url } : {}),
  });
}
